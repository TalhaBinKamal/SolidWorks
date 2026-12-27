import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
  configFile: false,
});
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/model.js");
  const { facePatch, supportFromHit, profileFromLoop } =
    await server.ssrLoadModule("/faces.js");
  const { throughDepth } = await server.ssrLoadModule("/extrusion.js");
  const at = (mesh, normal, distance = 1000) => {
    const ray = new T.Raycaster(
      normal.clone().multiplyScalar(distance),
      normal.clone().negate(),
    );
    const hit = ray.intersectObject(mesh, false)[0];
    assert.ok(hit);
    hit.rayDirection = ray.ray.direction;
    return supportFromHit(hit, facePatch(hit));
  };
  const make = (f) =>
    new T.Mesh(geometry(f), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const vol = (f) => massProperties([make(f)], "Plain Carbon Steel").volumeMm3;
  for (const [x, y, z] of [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ]) {
    const body = { type: "Block", width: 210, height: 210, depth: 210 };
    const mesh = make(body);
    const n = new T.Vector3(x, y, z);
    const support = at(mesh, n);
    assert.ok(support);
    const m = new T.Matrix4().fromArray(support.matrix);
    assert.ok(
      new T.Vector3()
        .setFromMatrixPosition(m)
        .distanceTo(n.clone().multiplyScalar(105)) < 0.001,
    );
    assert.equal(profileFromLoop(support.loops[0]).kind, "rect");
    const depth = throughDepth(mesh, m, true, 0);
    assert.ok(depth > 210);
    const feature = {
      type: "Sketch",
      support,
      entities: [{ kind: "rect", id: "r", x1: -10, x2: 10, y1: -5, y2: 5 }],
      depth,
      reverse: true,
    };
    const diff = { ...body, ops: [{ cut: true, item: feature }] };
    const actual = vol(diff);

    assert.ok(Math.abs(actual - (210 ** 3 - 210 * 200)) < 1);
    const boss = {
      ...body,
      ops: [{ cut: false, item: { ...feature, depth: 10, reverse: false } }],
    };
    assert.ok(Math.abs(vol(boss) - (210 ** 3 + 2000)) < 1);
  }
  const rotated = make({
    type: "Block",
    width: 50,
    height: 50,
    depth: 50,
    ry: 30,
  });
  const support = at(rotated, new T.Vector3(0.5, 0, Math.sqrt(0.75)));
  assert.ok(support && Math.abs(support.matrix[8] - 0.5) < 1e-5);
  const cyl = make({ type: "Cylinder", radius: 10, height: 20 });
  assert.equal(at(cyl, new T.Vector3(1, 0, 0)), null);
  assert.equal(
    profileFromLoop(at(cyl, new T.Vector3(0, 1, 0)).loops[0]).kind,
    "circle",
  );
  console.log(
    "Verified all six face directions, through depths, cut and merged volumes, angled face, round and flat surfaces.",
  );
  const block = { type: "Block", width: 60, height: 40, depth: 30 };
  const face = at(make(block), new T.Vector3(0, 0, 1));
  function op(face, cut, depth) {
    return {
      cut,
      item: {
        type: "Sketch",
        support: face,
        entities: [{ kind: "circle", id: "c", cx: 0, cy: 0, r: 10 }],
        depth,
        reverse: cut,
      },
    };
  }
  block.ops = [op(face, true, 30.1)];
  const top = at(make(block), new T.Vector3(0, 1, 0));
  block.ops.push(op(top, false, 12));
  const drilled = make(block);
  assert.ok(Math.abs(vol(block) - (72000 - 18 * 100 * Math.PI)) < 6);
  for (let dx of [13, -20, 26, -15]) {
    const ray = new T.Raycaster(
      new T.Vector3(dx, 0, 1000),
      new T.Vector3(0, 0, -1),
    );
    const hit = ray.intersectObject(drilled, false)[0];
    hit.rayDirection = ray.ray.direction;
    const patch = facePatch(hit);
    const plane = supportFromHit(hit, patch);
    assert.ok(Math.abs(patch.area - (2400 - 100 * Math.PI)) < 1);
    assert.equal(plane.loops.length, 2);
  }
} finally {
  await server.close();
}
