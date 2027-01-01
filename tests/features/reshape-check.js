import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

// Geometry of the curve and reshaping features, measured against exact values.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const test = (name, run) => {
  try {
    run();
    passed++;
  } catch (error) {
    failed++;
    console.error("FAIL " + name + "\n" + error.stack.split("\n").slice(0, 4).join("\n"));
  }
};
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { curveLength } = await server.ssrLoadModule("/src/geometry/curves3d.js");
  const { meshTriangles, facePatch } = await server.ssrLoadModule("/src/geometry/faces.js");
  const { modelEdges } = await server.ssrLoadModule("/src/geometry/modelEdges.js");
  const vol = (g) => massProperties([new T.Mesh(g)]).volumeMm3;
  const near = (a, b, d, label = "") => assert.ok(Math.abs(a - b) <= d, label + " " + a + " vs " + b);
  const closed = (g, label) => {
    const open = meshTriangles(g).filter((t) => t.normal.lengthSq()).flatMap((t) => t.edges).filter((e) => e.faces.length !== 2).length;
    assert.equal(open, 0, label + " has open edges");
  };
  const face = (g, x, y, z) => {
    const n = new T.Vector3(x, y, z), list = meshTriangles(g);
    let tri = -1, best = -Infinity;
    list.forEach((t, i) => {
      if (t.normal.dot(n) > 0.999 && t.verts[0].dot(n) > best) (best = t.verts[0].dot(n)), (tri = i);
    });
    return { tri, normal: list[tri].normal.toArray() };
  };
  const faceCount = (g) => new Set(meshTriangles(g).map((_, i) => facePatch({ object: new T.Mesh(g), faceIndex: i }))).size;
  const box = (width, height, depth, o = {}) => ({ type: "Block", name: "B", width, height, depth, ...o });
  const sk = (entities, o = {}) => ({ type: "Sketch", name: "S", plane: "Front", entities: entities.map((e, i) => ({ id: "e" + i, ...e })), ...o });
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const form = (command, source, o) => ({ type: "Form", command, source, name: command, ...o });
  const curve = (command, o) => ({ type: "Sketch", command, curve: true, space: { nodes: [], curves: [], corners: {} }, entities: [], plane: "Front", ...o });
  const circle = sk([{ kind: "circle", cx: 0, cy: 0, r: 20 }], { plane: "Top" });

  test("helix length for each definition", () => {
    const exact = (r, p, n) => n * Math.hypot(2 * Math.PI * r, p);
    near(curveLength(curve("Helix and Spiral", { path: circle, definedBy: 0, pitch: 8, turns: 5 }), geometry), exact(20, 8, 5), 2);
    near(curveLength(curve("Helix and Spiral", { path: circle, definedBy: 1, height: 40, turns: 5 }), geometry), exact(20, 8, 5), 2);
    near(curveLength(curve("Helix and Spiral", { path: circle, definedBy: 2, height: 40, pitch: 8 }), geometry), exact(20, 8, 5), 2);
  });
  test("helix rises from the circle plane, and a spiral stays flat", () => {
    const g = geometry(curve("Helix and Spiral", { path: circle, definedBy: 0, pitch: 8, turns: 5 }));
    g.computeBoundingBox();
    near(g.boundingBox.min.y, 0, 1e-4); near(g.boundingBox.max.y, 40, 1e-4);
    const s = geometry(curve("Helix and Spiral", { path: circle, definedBy: 3, pitch: 5, turns: 3 }));
    s.computeBoundingBox();
    near(s.boundingBox.max.y, 0, 1e-5); near(s.boundingBox.max.x, 35, 1e-4);
  });
  test("a sweep along a helix makes a spring", () => {
    const path = curve("Helix and Spiral", { path: circle, definedBy: 0, pitch: 10, turns: 4 });
    const g = geometry({ type: "Form", command: "Swept Boss/Base", path, radius: 2, orient: 0 });
    near(vol(g), Math.PI * 4 * 4 * Math.hypot(40 * Math.PI, 10), 120);
  });
  test("a sketch projects onto a cylinder", () => {
    const cyl = { type: "Cylinder", radius: 20, height: 60 };
    const f = curve("Projected Curve", { path: sk([line(-15, 0, 15, 0)], { planeOffset: 50 }), source: cyl, faces: undefined });
    near(curveLength(f, geometry), 2 * 20 * Math.asin(0.75), 0.15);
  });
  test("two sketches give the curve that shows both", () => {
    const f = curve("Projected Curve", { onSketch: true, path: sk([line(0, 0, 30, 30)]), profile: sk([line(0, 0, -40, 30)], { plane: "Right" }) });
    const len = curveLength(f, geometry);
    near(len, Math.hypot(30, 30, 40), 0.01);
  });
  test("split line divides faces and keeps the volume", () => {
    const b = box(60, 40, 30);
    const g = geometry(form("Split Line", b, { kind: 0, path: sk([line(0, -10, 0, 10)]), faces: [face(geometry(b), 0, 0, 1)] }));
    near(vol(g), 72000, 0.1); closed(g, "split"); assert.equal(faceCount(g), 7);
    const all = geometry(form("Split Line", b, { kind: 0, path: sk([line(0, -10, 0, 10)]) }));
    assert.equal(faceCount(all), 10);
    const ring = geometry(form("Split Line", b, { kind: 0, path: sk([{ kind: "circle", cx: 0, cy: 0, r: 8 }]), faces: [face(geometry(b), 0, 0, 1)] }));
    assert.equal(faceCount(ring), 7); closed(ring, "ring");
    assert.ok(modelEdges(ring).drawRange.count / 2 > 12 + 20);
  });
  test("silhouette and plane splits of a cylinder", () => {
    const c = { type: "Cylinder", radius: 20, height: 60 };
    const g = geometry(form("Split Line", c, { kind: 1, axis: 0 }));
    near(vol(g), vol(geometry(c)), 0.1); assert.equal(faceCount(g), 4);
    const p = geometry(form("Split Line", c, { kind: 2, trimPlane: { matrix: new T.Matrix4().makeRotationX(-Math.PI / 2).toArray() } }));
    assert.equal(faceCount(p), 4); closed(p, "plane");
  });
  test("splits survive a later cut and a move", () => {
    const b = box(60, 40, 30);
    const f = form("Split Line", b, { kind: 0, path: sk([line(0, -10, 0, 10)]), faces: [face(geometry(b), 0, 0, 1)], x: 15, rz: 90,
      ops: [{ cut: true, item: { type: "Cylinder", radius: 3, height: 90, x: 15, y: 15, rx: 90 } }] });
    const g = geometry(f);
    near(vol(g), 72000 - Math.PI * 9 * 30, 5); assert.equal(faceCount(g), 8);
  });
  test("a split face can be drafted alone", () => {
    const b = box(60, 40, 30);
    const s = form("Split Line", b, { kind: 2, trimPlane: { matrix: new T.Matrix4().makeRotationX(-Math.PI / 2).toArray() } });
    const g = geometry(s);
    assert.equal(faceCount(g), 10);
  });
  test("bending keeps the volume and reaches the angle", () => {
    const g = geometry(form("Flex", box(100, 4, 20), { kind: 0, axis: 0, angle: 90, trim1: 0, trim2: 0, turned: false }));
    near(vol(g), 8000, 10); closed(g, "bend");
    g.computeBoundingBox();
    const s = g.boundingBox.getSize(new T.Vector3()).toArray().sort((a, b) => a - b);
    assert.ok(s[2] > 90 && s[2] < 96, s.join());
  });
  test("twist, taper and stretch", () => {
    const b = box(100, 10, 20);
    const t = geometry(form("Flex", b, { kind: 1, axis: 0, angle: 180, trim1: 10, trim2: 10 }));
    near(vol(t), 20000, 40); closed(t, "twist");
    near(vol(geometry(form("Flex", b, { kind: 2, axis: 0, factor: 1, trim1: 0, trim2: 0 }))), 20000 * 7 / 3, 5);
    near(vol(geometry(form("Flex", b, { kind: 3, axis: 0, distance: 25, trim1: 20, trim2: 20 }))), 25000, 1);
  });
  test("point deform raises the picked face by its distance", () => {
    const g = geometry(form("Deform", box(80, 10, 80), { kind: 0, point: { at: [0, 5, 0], normal: [0, 1, 0] }, depth: 6, radius: 25, stiffness: 0 }));
    g.computeBoundingBox(); near(g.boundingBox.max.y, 11, 0.05); closed(g, "deform");
  });
  test("curve deform carries an edge onto the target", () => {
    const g = geometry(form("Deform", box(80, 20, 10), { kind: 1, radius: 15, stiffness: 2, path: sk([line(-40, 10, 40, 10)]),
      profile: sk([{ kind: "arc", x1: -40, y1: 10, x2: 40, y2: 10, x3: 0, y3: 22 }]) }));
    g.computeBoundingBox(); near(g.boundingBox.max.y, 22, 1.5); closed(g, "curve deform");
  });
  test("surface push makes room for the tool", () => {
    const g = geometry(form("Deform", box(80, 20, 80), { kind: 2, axis: 1, reverse: true, other: { type: "Sphere", radius: 12, y: 14 } }));
    g.computeBoundingBox(); near(g.boundingBox.max.y, 10, 1e-4);
    assert.ok(vol(g) < 128000 - 200); closed(g, "push");
  });
  test("indent forms a wall of constant thickness", () => {
    const plate = box(80, 4, 80), tool = box(20, 20, 20, { y: 5 });
    const g = geometry(form("Indent", plate, { other: tool, thickness: 2, clearance: 1 }));
    // The pocket runs from y = -6 to 2 and the wall from -8 to -2.
    near(vol(g), 80 * 80 * 4 + 26 * 26 * 6 - 22 * 22 * 8, 2); closed(g, "indent");
    near(vol(geometry(form("Indent", plate, { other: tool, cut: true, clearance: 1 }))), 80 * 80 * 4 - 22 * 22 * 4, 2);
  });
  test("indent keeps its faces pointing out, also in files with the old option", () => {
    const signed = (g) => meshTriangles(g).reduce((n, { verts: [a, b, c] }) => n + a.dot(b.clone().cross(c)) / 6, 0);
    const o = { other: box(20, 20, 20, { y: 5 }), thickness: 2, clearance: 1 }, plate = box(80, 4, 80);
    near(signed(geometry(form("Indent", plate, { ...o, otherSide: false }))), 25784, 2);
    near(signed(geometry(form("Indent", plate, { ...o, flip: false }))), 25784, 2);
    const other = (x) => signed(geometry(form("Indent", plate, { ...o, ...x })));
    assert.notEqual(Math.round(other({ otherSide: true })), 25784);
    near(other({ flip: true }), other({ otherSide: true }), 0.01);
  });
  test("face fillet on touching faces equals an edge fillet", () => {
    const b = box(40, 30, 20), s = geometry(b);
    const g = geometry(form("Face Fillet", b, { first: face(s, 0, 1, 0), second: face(s, 1, 0, 0), radius: 5 }));
    near(vol(g), 24000 - 25 * (1 - Math.PI / 4) * 20, 3);
  });
  test("face fillet swallows a bevel between its faces", () => {
    const p = [[0, 0], [40, 0], [40, 26], [36, 30], [0, 30]];
    const b = sk(p.map(([x, y], i) => line(x, y, ...p[(i + 1) % 5])), { depth: 20 }), s = geometry(b);
    const g = geometry(form("Face Fillet", b, { first: face(s, 0, 1, 0), second: face(s, 1, 0, 0), radius: 10 }));
    near(vol(g), 24000 - 100 * (1 - Math.PI / 4) * 20, 6); closed(g, "bevel");
  });
  test("face fillet fills an inside corner", () => {
    const p = [[0, 0], [40, 0], [40, 10], [13, 10], [10, 13], [10, 40], [0, 40]];
    const b = sk(p.map(([x, y], i) => line(x, y, ...p[(i + 1) % 7])), { depth: 20 }), s = geometry(b);
    const inner = meshTriangles(s).map((t, tri) => ({ t, tri }));
    const pick = (n, k, v) => { const { t, tri } = inner.find(({ t }) => t.normal.toArray()[n] > 0.999 && Math.abs(t.verts[0].toArray()[n] - v) < 1e-4); return { tri, normal: t.normal.toArray() }; };
    const g = geometry(form("Face Fillet", b, { first: pick(1, 0, 10), second: pick(0, 0, 10), radius: 8 }));
    near(vol(g), (400 + 300) * 20 + 64 * (1 - Math.PI / 4) * 20, 6);
  });
  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
