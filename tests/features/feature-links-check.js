import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

// Sketch planes, end faces, holes and planes follow the face they were built on.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
let passed = 0,
  failed = 0;
const near = (a, b, eps = 1e-3) =>
  assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
function check(name, fn) {
  try {
    fn();
    passed++;
  } catch (e) {
    failed++;
    console.log("✗ " + name + ": ", process.env.TRACE ? e : e.message);
  }
}
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { datumPicks } = await server.ssrLoadModule("/src/features/datums.js");
  const { resolve, attach, attachPlane, propagate, numberOperations, extrudeEnds, lostReference } =
    await server.ssrLoadModule("/src/features/featureRefs.js");
  const { supportFromHit, facePatch, meshTriangles } =
    await server.ssrLoadModule("/src/geometry/faces.js");
  const { linkInstance, independentCopy, featureId } =
    await server.ssrLoadModule("/src/features/featureLinks.js");
  const bounds = (f) =>
    new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  const block = (rest) => ({ type: "Block", name: "Base", width: 60, height: 40, depth: 30, ...rest });
  const sketch = (entities, rest) => ({
    type: "Sketch",
    name: "Sketch1",
    plane: "Front",
    entities: entities.map((e, i) => ({ id: "e" + (i + 1), ...e })),
    relations: [],
    dimensions: [],
    closed: true,
    ...rest,
  });
  const rect = (x1, y1, x2, y2) => ({ kind: "rect", x1, y1, x2, y2 });
  const circle = (cx, cy, r) => ({ kind: "circle", cx, cy, r });
  // The support of a face, as a click in the graphics area reports it.
  const face = (f, test) => {
    const g = geometry(f);
    const i = meshTriangles(g).findIndex((t) => test(t.normal, t.verts));
    assert.ok(i >= 0, "face");
    const hit = {
      object: new T.Mesh(g),
      faceIndex: i,
      rayDirection: meshTriangles(g)[i].normal.clone().negate(),
    };
    return supportFromHit(hit, facePatch(hit));
  };
  const edit = (doc, fn) => {
    numberOperations(doc);
    const before = JSON.stringify(doc);
    fn();
    return propagate(doc, before);
  };
  const top = (n) => n.y > 0.9;
  const on = (doc, body, test, rest = {}) => ({
    ...rest,
    support: attach(doc, face(body, test), body),
  });

  check("boss on a face follows a taller base", () => {
    const base = block(), doc = { items: [base] };
    const pin = sketch([circle(0, 0, 5)], { depth: 10, ...on(doc, base, top) });
    doc.items.push(pin);
    near(bounds(pin).min.y, 20);
    edit(doc, () => (base.height = 100));
    near(bounds(pin).min.y, 50);
    near(bounds(pin).max.y, 60);
    edit(doc, () => (base.width = 80));
    assert.equal(pin.support.size[0], 80);
  });
  check("merged boss and a cut on it follow", () => {
    const base = block(), doc = { items: [base] };
    const pin = sketch([rect(-5, -5, 5, 5)], { name: "Boss", depth: 10, ...on(doc, base, top) });
    base.ops = [{ item: pin }];
    const cut = sketch([circle(0, 0, 2)], {
      name: "Cut", depth: 4, reverse: true, ...on(doc, base, (n, v) => n.y > 0.9 && v[0].y > 25),
    });
    base.ops.push({ item: cut, cut: true });
    const v = volume(base) - 60 * 40 * 30;
    edit(doc, () => (base.height = 90));
    near(volume(base) - 60 * 90 * 30, v, 0.05);
    edit(doc, () => (pin.depth = 25));
    near(volume(base) - 60 * 90 * 30, v + 1500, 0.05);
    edit(doc, () => (pin.entities[0].x2 = 9));
    near(volume(base) - 60 * 90 * 30, v + 1500 + 1000, 0.05);
  });
  check("a cap follows when the outline is redrawn", () => {
    const base = sketch([rect(-20, -20, 20, 20)], { name: "Base", depth: 10 });
    const doc = { items: [base] };
    const pin = sketch([circle(0, 0, 5)], { depth: 5, ...on(doc, base, (n) => n.z > 0.9) });
    doc.items.push(pin);
    edit(doc, () => {
      base.entities = [{ id: "e9", ...circle(0, 0, 30) }];
      base.depth = 33;
    });
    near(bounds(pin).min.z, 33);
  });
  check("up to surface follows the end face", () => {
    const wall = block({ name: "Wall", z: 60 }), doc = { items: [wall] };
    const rod = sketch([circle(0, 0, 5)], { endCondition: "Up to Surface" });
    rod.endRef = attach(doc, face(wall, (n) => n.z < -0.9), wall);
    Object.assign(rod, extrudeEnds(rod));
    near(rod.depth, 45);
    doc.items.push(rod);
    edit(doc, () => (wall.z = 90));
    near(bounds(rod).max.z, 75);
    edit(doc, () => (wall.depth = 50));
    near(bounds(rod).max.z, 65);
    edit(doc, () => (wall.z = -90));
    near(bounds(rod).min.z, -115);
  });
  check("up to a tilted surface trims the end", () => {
    const wall = block({ name: "Wall", width: 200, height: 200, z: 100, ry: 20 }), doc = { items: [wall] };
    const rod = sketch([rect(-10, -10, 10, 10)], { endCondition: "Up to Surface" });
    rod.endRef = attach(doc, face(wall, (n) => n.z < -0.8), wall);
    Object.assign(rod, extrudeEnds(rod));
    const at = 100 - 15 / Math.cos((20 * Math.PI) / 180);
    near(volume(rod), 400 * at, 0.5);
    doc.items.push(rod);
    edit(doc, () => (wall.z = 130));
    near(volume(rod), 400 * (at + 30), 0.5);
  });
  check("holes follow the face they were placed on", () => {
    const base = block(), doc = { items: [base] };
    const host = face(base, top);
    const m = new T.Matrix4().fromArray(host.matrix)
      .multiply(new T.Matrix4().makeTranslation(3, 4, -5))
      .multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
    base.ops = [{ cut: true, item: { type: "Cylinder", name: "Hole", radius: 3, height: 10,
      support: attach(doc, { matrix: m.toArray(), face: host.matrix }, base) } }];
    const removed = 72000 - volume(base);
    edit(doc, () => (base.height = 70));
    near(60 * 70 * 30 - volume(base), removed, 0.05);
    near(bounds(base.ops[0].item).max.y, 35);
  });
  check("moving a body moves what sits on it", () => {
    const base = block(), doc = { items: [base] };
    const pin = sketch([circle(0, 0, 5)], { depth: 10, ...on(doc, base, top) });
    doc.items.push(pin);
    edit(doc, () => Object.assign(base, { x: 25, rz: 90 }));
    const b = bounds(pin);
    near(b.min.x, -5);
    near(b.max.x, 5);
    near(b.max.y, 5);
  });
  check("deleting the feature flags what depended on it", () => {
    const base = block(), doc = { items: [base] };
    const boss = sketch([rect(-8, -8, 8, 8)], { name: "Boss", depth: 10, ...on(doc, base, top) });
    base.ops = [{ item: boss }];
    const pin = sketch([circle(0, 0, 3)], {
      name: "Pin", depth: 5, ...on(doc, base, (n, v) => n.y > 0.9 && v[0].y > 25),
    });
    doc.items.push(pin);
    const at = bounds(pin).min.y;
    edit(doc, () => (base.ops = []));
    assert.match(lostReference(pin), /no longer exists/);
    near(bounds(pin).min.y, at);
  });
  check("planes and sketches on planes follow", () => {
    const base = block(), doc = { items: [base], planes: [] };
    const s = face(base, top);
    const shifted = new T.Matrix4().fromArray(s.matrix).multiply(new T.Matrix4().makeTranslation(0, 0, 10));
    const cp = { name: "Plane1", base: "Face", offset: 10,
      support: attach(doc, { matrix: shifted.toArray(), face: s.matrix, loops: [] }, base) };
    doc.planes.push(cp);
    const pin = sketch([circle(0, 0, 3)], { depth: 5, support: attachPlane(doc, { matrix: cp.support.matrix, loops: [] }, cp) });
    doc.items.push(pin);
    edit(doc, () => (base.height = 60));
    near(cp.support.matrix[13], 40);
    near(bounds(pin).min.y, 40);
    edit(doc, () => (doc.planes = []));
    assert.ok(pin.support.lost);
  });
  check("pattern axis follows its hole", () => {
    const base = sketch([rect(-50, -50, 50, 50), circle(10, 0, 8)], { name: "Plate", depth: 10 });
    const doc = { items: [base] };
    const m = new T.Matrix4().makeTranslation(10, 0, 10).toArray();
    base.ops = [{ item: { type: "PatternFeature", command: "Circular Pattern", seeds: [], count: 2, angle: 360,
      axis: [0, 0, 1], center: [10, 0, 10], axisRef: attach(doc, { matrix: m }, base, "axis") } }];
    edit(doc, () => (base.entities[1].cx = 25));
    near(base.ops[0].item.center[0], 25);
  });
  check("axes and points made from two picks follow the model", () => {
    const base = block(), doc = { items: [base], datums: [] };
    const made = (axis, type, picks, percent) => {
      const d = { datum: { axis, type, percent } };
      datumPicks(axis, type, picks).forEach(({ role, matrix, loops, kind, item }, i) => (d["ref" + (i + 1)] = attach(doc, { matrix, role, ...(loops && { loops }) }, item, kind)));
      resolve(d, "ref1");
      doc.datums.push(d);
      return d;
    };
    const V = T.Vector3, pick = (test) => ({ support: face(base, test), item: base });
    const right = (n) => n.x > 0.9, a = new V(30, 20, 15), b = new V(-30, 20, 15);
    const corner = (v) => ({ vertex: v, item: base });
    const edge = { edge: { straight: true, a, b }, item: base };
    const line = made(true, 1, [pick(top), pick(right)]);
    const across = made(true, 2, [corner(a), corner(new V(-30, 20, -15))]);
    const cross = made(false, 2, [edge, pick(right)]);
    const drop = made(false, 3, [corner(a), pick((n) => n.x < -0.9)]);
    const along = made(false, 5, [edge], 25);
    const middle = made(false, 1, [{ ...pick(top), patch: {} }]);
    const same = (p, q) => p.forEach((x, i) => near(x, q[i]));
    near(line.center[0], 30); near(line.center[1], 20); same(line.direction.map(Math.abs), [0, 0, 1]);
    same(cross.center, [30, 20, 15]); same(drop.center, [-30, 20, 15]); same(along.center, [15, 20, 15]);
    edit(doc, () => { base.width = 100; base.height = 60; });
    near(line.center[0], 50); near(line.center[1], 30);
    same(across.center, [50, 30, 15]);
    same(across.direction.map(Math.abs), [100 / Math.hypot(100, 30), 0, 30 / Math.hypot(100, 30)]);
    same(cross.center, [50, 30, 15]); same(drop.center, [-50, 30, 15]); same(along.center, [25, 30, 15]);
    same(middle.center, [0, 30, 0]);
  });
  check("linked copies stay linked while faces move", () => {
    const base = block(), doc = { items: [base] };
    const pin = sketch([circle(0, 0, 5)], { name: "Boss", depth: 10, ...on(doc, base, top) });
    base.ops = [{ item: pin }];
    const copy = structuredClone(base);
    copy.x = 100;
    copy.ops[0].item.x = 100;
    linkInstance(doc, base, copy, "Linear Pattern");
    doc.items.push(copy);
    edit(doc, () => (base.height = 80));
    assert.ok(copy.instance);
    near(volume(copy), volume(base), 0.01);
    near(bounds(copy).max.y, 50);
    assert.ok(!copy.ops[0].item.support.rid);
  });
  check("up to body snapshot is refreshed", () => {
    const wall = block({ name: "Wall", z: 60 }), doc = { items: [wall] };
    featureId(doc, wall);
    const rod = sketch([circle(0, 0, 5)], { depth: 1, endCondition: "Up to Body", until: structuredClone(wall) });
    doc.items.push(rod);
    near(bounds(rod).max.z, 45);
    edit(doc, () => (wall.depth = 50));
    near(bounds(rod).max.z, 35);
  });
  console.log(passed + " feature link checks passed.");
  assert.equal(failed, 0);
} finally {
  await server.close();
}
