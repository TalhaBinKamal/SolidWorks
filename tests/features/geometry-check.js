import { createServer } from "vite";
import { modelEdges, updateSilhouette } from "../../src/geometry/modelEdges.js";
import * as T from "three";
import assert from "node:assert/strict";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { readParasolid } from "../../src/files/xtReader.js";
import { writeXT } from "../../src/files/xtWriter.js";
import { roundIntent } from "../../src/geometry/roundFaces.js";
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  appType: "custom",
  configFile: false,
});
try {
  const { hitTestEntity } = await server.ssrLoadModule("/src/drawing/drawing2d.js");
  for (const sign of [1, -1]) {
    const arc = {
      type: "3 Point Arc",
      p1: [-10, 0],
      p2: [10, 0],
      p3: [0, 10 * sign],
    };
    assert.equal(hitTestEntity([arc], [6, 8 * sign], 1), 0);
    assert.equal(hitTestEntity([arc], [6, -8 * sign], 1), -1);
  }
  const bom = { type: "BOM Table", x: 1, y: 2, rows: [[]] };
  assert.equal(hitTestEntity([bom], [10, 16]), -1);
  assert.equal(hitTestEntity([{ ...bom, rows: Array(9) }], [10, 60]), 0);
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { facePatch, supportFromHit, profileFromLoop } =
    await server.ssrLoadModule("/src/geometry/faces.js");
  const { throughDepth } = await server.ssrLoadModule("/src/features/extrusion.js");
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
  const { sliceMesh, newPlane, planeFrame, newSection, createSectionLayer } =
    await server.ssrLoadModule("/src/geometry/section.js");
  const area = ({ triangles }) => {
    let a = 0;
    for (let i = 0; i < triangles.length; i += 9) {
      const [x, y, , u, v, , m, n] = triangles.slice(i, i + 9);
      a += Math.abs((u - x) * (n - y) - (v - y) * (m - x)) / 2;
    }
    return a;
  };
  const center = new T.Vector3();
  const cube = new T.Mesh(
    new T.BoxGeometry(10, 20, 30),
    new T.MeshBasicMaterial(),
  );
  const sectionArea = (mesh, spec) =>
    area(sliceMesh(mesh, planeFrame(spec, center).frame));
  assert.equal(sectionArea(cube, newPlane()), 200);
  assert.equal(sectionArea(cube, newPlane(1)), 300);
  assert.equal(sectionArea(cube, newPlane(2)), 600);
  assert.equal(sectionArea(cube, { ...newPlane(), offset: 16 }), 0);
  assert.ok(
    Math.abs(
      sectionArea(cube, { ...newPlane(), turn: 45 }) - 200 * Math.SQRT2,
    ) < 0.01,
  );
  const bored = make({ ...block, ops: [block.ops[0]] });
  const a = sectionArea(bored, newPlane());
  assert.ok(
    Math.abs(a - (60 * 40 - 100 * Math.PI)) < 1,
    "Drilled section area " + a,
  );
  const scene = new T.Scene(),
    model = new T.Group();
  model.add(cube);
  scene.add(model);
  const layer = createSectionLayer(scene, model);
  const view = {
    ...newSection(),
    active: true,
    planes: [newPlane(), newPlane(2)],
  };
  const hit = { object: cube, point: new T.Vector3(-1, 0, 1) };
  // Independently tessellated faces can disagree by a few millionths
  // of a millimeter. Close those seams, but report a real gap.
  const positions = cube.geometry.attributes.position;
  for (const shift of [0.000007, 0.5, 0]) {
    for (let i = 0; i < 4; i++) positions.setX(i, 5 + shift);
    layer.update({ ...view, planes: [newPlane()] });
    assert.equal(layer.openContours, shift === 0.5);
    if (shift < 0.5)
      assert.ok(Math.abs(sectionArea(cube, newPlane()) - 200) < 0.001);
  }
  // Tangent contact must leave the entire retained face visible and
  // completely discard the neighboring body's coincident face.
  for (const side of [-1, 1]) {
    cube.position.z = side * (15 - 0.0000003);
    layer.update({ ...view, planes: [newPlane()] });
    const clip = cube.material.clippingPlanes[0];
    assert.ok(-side * clip.distanceToPoint(center) > 0.01);
    assert.equal(layer.visibleAt({ object: cube, point: center }), side < 0);
  }
  cube.position.z = 0;
  layer.update(view);
  assert.equal(layer.visibleAt(hit), false);
  layer.update({ ...view, zonal: true });
  assert.equal(layer.visibleAt(hit), true);
  layer.update({ ...view, planes: [{ ...newPlane(), flip: true }] });
  assert.equal(layer.visibleAt(hit), true);
  layer.update(newSection());
  assert.equal(cube.material.clippingPlanes.length, 0);
  console.log(
    "Verified orthogonal and tilted section areas, bore, planar and zonal clipping, flip and reset.",
  );

  const { pickReference, proposeDimension, measureDimension, dimensionSvg } =
    await server.ssrLoadModule("/src/sketch/dimensions.js");
  const { solveSketch } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const pair = (sk, p, q, pos) =>
    proposeDimension(
      sk,
      [pickReference(sk, p, 0.1), pickReference(sk, q, 0.1)],
      pos,
    );
  const set = (sk, d, value) => {
    sk.dimensions = [{ ...d, value }];
    solveSketch(sk);
    assert.ok(Math.abs(measureDimension(sk, d) - value) < 0.0001, d.kind);
  };
  const sk = {
    entities: [
      { kind: "line", id: "a", x1: 10, y1: 0, x2: 30, y2: 0 },
      { kind: "line", id: "b", x1: 10, y1: 10, x2: 30, y2: 10 },
      { kind: "line", id: "c", x1: 10, y1: 0, x2: 30, y2: -20 },
      { kind: "circle", id: "d", cx: 40, cy: 25, r: 5 },
      { kind: "arc", id: "e", x1: 60, y1: 0, x2: 80, y2: 0, x3: 70, y3: 10 },
    ],
  };
  const parallels = pair(sk, [20, 0], [20, 10], [40, 4]);
  assert.equal(parallels.value, 10);
  set(sk, parallels, 15);
  const angle = pair(sk, [20, 0], [20, -10], [25, -6]);
  assert.ok(Math.abs(angle.value - 45) < 0.001);
  const obtuse = pair(sk, [20, 0], [20, -10], [9, -8]);
  assert.ok(Math.abs(obtuse.value - 135) < 0.001);
  set(sk, angle, 30);
  assert.ok(sk.entities[2].y2 < 0);
  assert.match(
    dimensionSvg(sk, sk.dimensions[0], 0, (p) => p, 1, 1),
    /30.00°/,
  );
  const origin = pair(sk, [40, 25], [0, 0], [15, 50]);
  assert.equal(origin.kind, "originX");
  set(sk, origin, 52);
  const normal = pair(sk, [20, 0], [52, 25], [65, 20]);
  assert.equal(normal.value, 25);
  set(sk, normal, 33);
  const radius = proposeDimension(
    sk,
    [pickReference(sk, [70, 10], 0.1)],
    [75, 15],
  );
  assert.equal(radius.kind, "radius");
  set(sk, radius, 15);
  sk.dimensions = [{ ...normal, driven: true }];
  sk.entities[3].cy = 28;
  solveSketch(sk);
  assert.equal(sk.dimensions[0].value, 28);
  const sheet = await server.ssrLoadModule("/src/drawing/sheetDimensions.js");
  const items = [{ type: "Rectangle", x1: 12, y1: 15, x2: 65, y2: 80 }];
  const ref = sheet.sheetSketch(items, true);
  const selection = sheet.sheetPick(ref, [], [42, 15], 1);
  const { entity } = sheet.sheetPick(ref, selection.refs, [42, 8], 1);
  items.push(entity);
  items[0].x2 += 5;
  assert.match(
    sheet.sheetDimensionSvg(sheet.sheetSketch(items), entity, "MMGS"),
    /58.00/,
  );
  sheet.deleteSheetEntity(items, 0);
  assert.equal(items.length, 0);
  console.log(
    "Verified parallel spacing, angular sectors, center positioning, arc resizing, driven dimensions and linked drawing annotations.",
  );
  const { measure, displayRows, formatValue } =
    await server.ssrLoadModule("/src/measure/measureMath.js");
  const {
    measureFace,
    measureBody,
    lineEntity,
    pointEntity,
    sketchEdges,
    referenceEntity,
  } = await server.ssrLoadModule("/src/measure/measureGeometry.js");
  const near = (actual, expected, tolerance = 0.0001) =>
    assert.ok(
      Math.abs(actual - expected) < tolerance,
      actual + " != " + expected,
    );
  const result = (items, label, modes) =>
    displayRows(measure(items, { modes })).find((r) => r.label === label)
      ?.value;
  const v = (...args) => new T.Vector3(...args);
  const picked = (mesh, start, dir) => {
    mesh.updateMatrixWorld();
    const hit = new T.Raycaster(start, dir).intersectObject(mesh, false)[0];
    return measureFace(mesh, facePatch(hit), hit.point);
  };
  const cap = picked(cyl, v(0, 30, 0), v(0, -1, 0));
  const wall = picked(cyl, v(30, 0, 0), v(-1, 0, 0));
  near(result([cap], "Area"), Math.PI * 100);
  near(result([cap], "Perimeter"), 20 * Math.PI);
  near(result([wall], "Diameter"), 20);
  near(result([wall], "Length"), 20);
  near(result([wall], "Area"), 400 * Math.PI);
  const faceWithHole = picked(bored, v(20, 0, 30), v(0, 0, -1));
  near(faceWithHole.area, 2400 - 100 * Math.PI, 0.01);
  near(faceWithHole.perimeter, 200 + 20 * Math.PI, 0.01);
  const [rim, second, nested, partial] = sketchEdges({
    entities: [
      { kind: "circle", cx: 0, cy: 0, r: 3 },
      { kind: "circle", cx: 20, cy: 0, r: 2 },
      { kind: "circle", cx: 0, cy: 0, r: 2 },
      { kind: "arc", x1: 3, y1: 0, x2: -3, y2: 0, x3: 0, y3: 3 },
    ],
  });
  near(result([rim, second], "Center distance"), 20);
  near(result([rim, second], "Minimum distance", ["min", "min"]), 15);
  near(result([rim, second], "Maximum distance", ["max", "max"]), 25);
  near(result([rim, second], "Custom distance", ["max", "min"]), 21);
  near(result([rim, nested], "Minimum distance", ["min", "min"]), 1);
  near(result([partial], "Arc length"), 3 * Math.PI);
  near(
    result([partial, pointEntity(v(0, -4, 0))], "Minimum distance", [
      "min",
      "min",
    ]),
    5,
  );
  const sideA = lineEntity(v(0, 0, 0), v(3, 0, 0)),
    sideB = lineEntity(v(6, 4, 0), v(10, 4, 0));
  near(result([sideA, sideB], "Minimum distance"), 5);
  near(result([sideA, sideB], "Normal distance"), 4);
  near(result([sideA, lineEntity(v(0, 0, 0), v(-1, 1, 0))], "Angle"), 135);
  near(result([sideA, sideB, sideA], "Total length"), 10);
  near(
    result([pointEntity(v(0, 0, 30)), faceWithHole], "Minimum distance"),
    Math.hypot(15, 10),
    0.01,
  );
  near(
    result(
      [lineEntity(v(20, 1, 100), v(20, 1, 0)), faceWithHole],
      "Minimum distance",
    ),
    0,
  );
  const moved = make({ type: "Block", width: 60, height: 40, depth: 30 });
  moved.position.set(66, 48, 0);
  moved.updateMatrixWorld();
  near(
    result([measureBody(bored), measureBody(moved)], "Minimum distance"),
    10,
  );
  const planeRef = referenceEntity("Right", [], 100);
  near(result([planeRef, measureBody(moved)], "Minimum distance"), 36);
  const inchArea = formatValue(
    { kind: "area", value: 25.4 ** 2 },
    { unit: { factor: 1 / 25.4, len: "in" }, precision: 3 },
  );
  assert.equal(inchArea, "1.000 in²");
  console.log(
    "Verified cylindrical faces, drilled faces, arc distances, disconnected edges, finite surfaces, planes, body separation and square-inch conversion.",
  );

  // Test the exported topology, independent of how smooth the viewport looks.
  const { exportDocument } = await server.ssrLoadModule("/src/files/exportDocument.js");
  const stock = { type: "Block", height: 30, width: 60, depth: 42 };
  const shaft = { type: "Cylinder", height: 50, radius: 6 };
  const sketch = {
    type: "Sketch",
    plane: "Top",
    depth: 35,
    entities: [{ kind: "circle", r: 8, cx: 0, cy: 0 }],
  };
  const cut = (...items) => ({
    ...stock,
    ops: items.map((item) => ({ cut: true, item })),
  });
  const tilt = { rx: 30, ry: 12, rz: 10, x: 10, z: 5 };
  const slot = {
    ...sketch,
    depth: 55,
    y: -25,
    entities: [{ kind: "slot", x1: -12, x2: 12, y1: 0, y2: 0, r: 7 }],
  };
  // Import a real Parasolid slot. Both straight walls are tangent to both
  // rounded ends, so angular flood fill alone would select the whole loop.
  const slotted = cut(slot);
  const raw = geometry(slotted);
  raw.deleteAttribute("normal");
  raw.deleteAttribute("uv");
  const welded = mergeVertices(raw, 1e-5);
  const triples = (array) =>
    Array.from({ length: array.length / 3 }, (_, i) =>
      Array.from(array.slice(3 * i, 3 * i + 3)),
    );
  const xt = writeXT([
    {
      vertices: triples(welded.attributes.position.array),
      triangles: triples(welded.index.array),
      intent: roundIntent(slotted),
    },
  ]);
  const imported = readParasolid(Buffer.from(xt)).items[0];
  assert.equal(imported.faceEnds.length, 10);
  for (const feature of [imported, { ...imported, faceEnds: undefined }]) {
    const mesh = make(feature);
    // Four true tangent lines run through the cut. The other vertical
    // lines on its two semicircular ends are just tessellation seams.
    const edges = modelEdges(mesh.geometry);
    const corners = [];
    for (let i = 0; i < edges.drawRange.count; i += 2) {
      const a = v().fromBufferAttribute(
        edges.attributes.position,
        edges.index.getX(i),
      );
      const b = v().fromBufferAttribute(
        edges.attributes.position,
        edges.index.getX(i + 1),
      );
      if (Math.abs(a.y - b.y) > 29 && Math.abs(a.x) < 20)
        corners.push([Math.round(a.x), Math.round(a.z)]);
    }
    assert.deepEqual(
      corners.sort(),
      [
        [-12, -7],
        [-12, 7],
        [12, -7],
        [12, 7],
      ].sort(),
    );
    const side = (z) => picked(mesh, v(0, 0, 0), v(0, 0, z));
    const left = side(-1);
    const round = picked(mesh, v(0, 0, 0), v(1, 0, 0));
    const right = side(1);
    assert.equal(left.patch.curved, false);
    assert.equal(round.patch.curved, true);
    assert.notEqual(left.patch, right.patch);
    assert.equal(side(-1).patch, left.patch);
    near(left.area, 24 * 30);
    near(left.perimeter, 2 * (24 + 30));
    near(right.area, 24 * 30);
    near(result([left, right], "Minimum distance"), 14);
    assert.ok(at(mesh, v(0, 0, 1), 0));
  }
  console.log(
    "Verified separate planar sides, tangent rounds and slot width on Parasolid imports.",
  );
  assert.equal(modelEdges(geometry(stock)).drawRange.count, 24);
  const split = new T.PlaneGeometry(10, 10);
  assert.equal(modelEdges(split).drawRange.count, 8);
  split.userData.faceEnds = [1, 2];
  assert.equal(modelEdges(split).drawRange.count, 10);
  const shaftEdges = modelEdges(geometry(shaft));
  const cam = new T.OrthographicCamera();
  const rings = 2 * 72 * 2;
  assert.equal(shaftEdges.drawRange.count, rings);
  updateSilhouette(shaftEdges, cam);
  assert.equal(shaftEdges.drawRange.count, rings + 4);
  const frontLines = shaftEdges.index.array.slice(rings);
  cam.position.set(20, 0, 0);
  cam.lookAt(0, 0, 0);
  updateSilhouette(shaftEdges, cam);
  assert.equal(shaftEdges.drawRange.count, rings + 4);
  assert.notDeepEqual(shaftEdges.index.array.slice(rings), frontLines);
  cam.up.set(0, 0, -1);
  cam.position.set(0, 20, 0);
  cam.lookAt(0, 0, 0);
  updateSilhouette(shaftEdges, cam);
  assert.equal(shaftEdges.drawRange.count, rings);
  console.log(
    "Verified CAD boundaries, tangent edges and rotating cylinder silhouettes.",
  );
  const tube = {
    ...sketch,
    entities: [...sketch.entities, { kind: "circle", cx: 0, cy: 0, r: 3 }],
  };
  const counterbore = cut(shaft, { ...shaft, radius: 10, height: 10, y: 12 });
  const countersink = cut(shaft, {
    ...shaft,
    radiusBottom: 6,
    radiusTop: 10,
    height: 5.01,
    y: 12.505,
  });
  for (const [feature, faces, cylinders, cones = 0] of [
    [cut(sketch), 8, 1],
    [{ ...stock, ops: [{ item: sketch }] }, 8, 1],
    [{ ...cut({ ...shaft, ...tilt }), ...tilt }, 7, 1],
    [cut(slot), 10, 2],
    [tube, 4, 2],
    [counterbore, 9, 2],
    [countersink, 8, 1, 1],
    [{ ...shaft, radiusBottom: 6, radiusTop: 10 }, 3, 0, 1],
    [{ type: "Sphere", radius: 6 }, 1, 0],
  ]) {
    const { blob } = await exportDocument({
      doc: { name: "test", items: [feature] },
      meshes: [make(feature)],
      formatId: "step",
    });
    const step = await blob.text();
    const count = (type) => step.split("=" + type + "(").length - 1;
    assert.equal(count("MANIFOLD_SOLID_BREP"), 1);
    assert.equal(count("ADVANCED_FACE"), faces);
    assert.equal(count("CYLINDRICAL_SURFACE"), cylinders);
    assert.equal(count("CONICAL_SURFACE"), cones);
    if (feature.type === "Sphere") assert.equal(count("SPHERICAL_SURFACE"), 1);
  }
  const { blob } = await exportDocument({
    doc: { name: "test", items: [shaft] },
    meshes: [make(shaft)],
    formatId: "step203",
    options: { unit: "m" },
  });
  assert.match(await blob.text(), /CYLINDRICAL_SURFACE\('',#\d+,0\.006\)/);
  console.log(
    "Verified STEP holes, bosses, rotated parts, slots, tubes, counterbores, countersinks, tapers, spheres and metre conversion.",
  );
} finally {
  await server.close();
}
