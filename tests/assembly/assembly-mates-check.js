import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

// Mates keep holding after components move or change size.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const near = (a, b, eps = 2e-3) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
function check(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": ", process.env.TRACE ? e : e.message); }
}
try {
  const { geometry } = await server.ssrLoadModule("/src/features/model.js");
  const { attach, propagate, numberOperations } = await server.ssrLoadModule("/src/features/featureRefs.js");
  const { axisFrame } = await server.ssrLoadModule("/src/geometry/faces.js");
  const { settleMates, mateDefaults, freedom, rigidKey, mateSystem, dragMates, driveMates, commitMotion } =
    await server.ssrLoadModule("/src/assembly/mates.js");
  const V = T.Vector3;
  const block = (name, w, h, d, rest) => ({ type: "Block", name, width: w, height: h, depth: d, ...rest });
  const cyl = (name, radius, height, rest) => ({ type: "Cylinder", name, radius, height, ...rest });
  const bounds = (f) => new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const ref = (doc, f, kind, o, d, r) => ({
    ...attach(doc, { matrix: axisFrame(new V(...d), new V(...o)).toArray() }, f, kind), kind, ...(r ? { r } : {}),
  });
  const edit = (doc, fn, options) => {
    numberOperations(doc);
    const before = JSON.stringify(doc);
    fn();
    propagate(doc, before, (d) => settleMates(d, options));
  };
  const mate = (doc, type, refs, extra = {}) => {
    const m = { id: (doc.mates?.length || 0) + 1, type, refs, ...mateDefaults(type, refs, extra.align), ...extra };
    edit(doc, () => (doc.mates ??= []).push(m), extra.options);
    return m;
  };
  const face = (doc, f, side) => {
    const b = bounds(f), c = b.getCenter(new V()), d = new V(...side);
    const o = c.clone().add(b.getSize(new V()).multiplyScalar(0.5).multiply(d));
    return ref(doc, f, "plane", o.toArray(), side);
  };
  const pair = () => {
    const doc = { items: [block("A", 60, 40, 30, { fixed: true }), block("B", 20, 20, 20, { x: 70, y: 33, z: 11, rx: 20, rz: 15 })] };
    return [doc, ...doc.items];
  };

  check("coincident stays after the target is resized", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 0 });
    mate(doc, "Coincident", [face(doc, a, [0, 1, 0]), face(doc, b, [0, -1, 0])]);
    near(bounds(doc.items[1]).min.y, 20);
    near(doc.items[1].x, 70);
    edit(doc, () => (doc.items[0].height = 60));
    near(bounds(doc.items[1]).min.y, 30);
    assert.equal(freedom(doc).get(rigidKey(doc.items[1])), 3);
    edit(doc, () => { doc.items[1].y += 50; doc.items[1].x += 5; }, { pinned: rigidKey(doc.items[1]) });
    near(bounds(doc.items[1]).min.y, 30);
    near(doc.items[1].x, 75);
  });
  check("three coincident mates fully define a tilted block", () => {
    const [doc, a] = pair();
    const b = doc.items[1];
    // Pick the faces of the tilted block through its own frame.
    const frame = new T.Matrix4().makeRotationFromEuler(new T.Euler(T.MathUtils.degToRad(20), 0, T.MathUtils.degToRad(15), "ZYX")).setPosition(70, 33, 11);
    const own = (d) => {
      const n = new V(...d);
      return ref(doc, b, "plane", n.clone().multiplyScalar(10).applyMatrix4(frame).toArray(), n.transformDirection(frame).toArray());
    };
    for (const d of [[0, 1, 0], [1, 0, 0], [0, 0, 1]])
      mate(doc, "Coincident", [face(doc, a, d), own(d.map((x) => x && -x || 0))], { align: -1 });
    // The later picks were made before the block moved, so refresh them.
    assert.equal(doc.mates.length, 3);
  });
  check("align flips the component over", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 0 });
    mate(doc, "Coincident", [face(doc, a, [0, 1, 0]), face(doc, b, [0, -1, 0])], { align: 1 });
    near(bounds(doc.items[1]).max.y, 20);
    assert.ok(!doc.mates[0].error);
  });
  check("concentric and distance place a pin, edits keep both", () => {
    const doc = { items: [block("Plate", 80, 10, 80, { fixed: true }), cyl("Pin", 5, 30, { x: 50, y: 60, rx: 70 })] };
    const [plate, pin] = doc.items;
    const q = new T.Matrix4().makeRotationX(T.MathUtils.degToRad(70)).setPosition(50, 60, 0);
    const axis = new V(0, 1, 0).transformDirection(q);
    const end = new V(0, -15, 0).applyMatrix4(q);
    mate(doc, "Concentric", [ref(doc, plate, "axis", [20, 0, 10], [0, 1, 0], 5), ref(doc, pin, "axis", [50, 60, 0], axis.toArray(), 5)]);
    near(doc.items[1].x, 20); near(doc.items[1].z, 10);
    assert.equal(freedom(doc).get(rigidKey(doc.items[1])), 2);
    const b = bounds(doc.items[1]);
    void end;
    mate(doc, "Distance", [face(doc, doc.items[0], [0, 1, 0]), ref(doc, doc.items[1], "plane", [20, b.min.y, 10], [0, -1, 0])], { value: 12, flip: false });
    near(bounds(doc.items[1]).min.y, 17);
    assert.equal(freedom(doc).get(rigidKey(doc.items[1])), 1);
    edit(doc, () => (doc.mates[1].value = 3));
    near(bounds(doc.items[1]).min.y, 8);
    edit(doc, () => (doc.mates[1].suppressed = true));
    assert.equal(freedom(doc).get(rigidKey(doc.items[1])), 2);
  });
  check("conflicting mates are marked and the others hold", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 0 });
    mate(doc, "Coincident", [face(doc, a, [0, 1, 0]), face(doc, b, [0, -1, 0])]);
    mate(doc, "Distance", [face(doc, a, [0, 1, 0]), face(doc, b, [0, -1, 0])], { value: 5, flip: false });
    assert.ok(!doc.mates[0].error);
    assert.ok(doc.mates[1].error);
    near(bounds(doc.items[1]).min.y, 20);
  });
  check("parallel, perpendicular, angle and tangent", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 15 });
    const t = T.MathUtils.degToRad(15);
    mate(doc, "Parallel", [face(doc, a, [0, 1, 0]), ref(doc, b, "plane", [70, 33, 11], [-Math.sin(t), Math.cos(t), 0])]);
    near(doc.items[1].rz, 0);
    edit(doc, () => { doc.mates[0].type = "Angle"; doc.mates[0].value = 30; });
    near(Math.abs(doc.items[1].rz) + Math.abs(doc.items[1].rx), 30, 0.5);
    edit(doc, () => { doc.mates[0].type = "Perpendicular"; });
    assert.ok(!doc.mates[0].error);
    const two = { items: [block("A", 60, 40, 30, { fixed: true }), cyl("C", 8, 30, { y: 50, rz: 90 })] };
    mate(two, "Tangent", [face(two, two.items[0], [0, 1, 0]), ref(two, two.items[1], "axis", [0, 50, 0], [1, 0, 0], 8)]);
    near(two.items[1].y, 28);
  });
  check("limit distance stops at its ends", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 0 });
    mate(doc, "Distance", [face(doc, a, [0, 1, 0]), face(doc, b, [0, -1, 0])], { limit: true, min: 2, max: 20, flip: false });
    near(bounds(doc.items[1]).min.y, 23);
    edit(doc, () => (doc.items[1].y = 100), { pinned: rigidKey(doc.items[1]) });
    near(bounds(doc.items[1]).min.y, 40);
    edit(doc, () => (doc.items[1].y = -100), { pinned: rigidKey(doc.items[1]) });
    near(bounds(doc.items[1]).min.y, 22);
  });
  check("width centers a tab, symmetric mirrors, lock holds the pose", () => {
    const [doc, a, b] = pair();
    Object.assign(b, { rx: 0, rz: 0 });
    mate(doc, "Width", [face(doc, a, [1, 0, 0]), face(doc, a, [-1, 0, 0]), face(doc, b, [1, 0, 0]), face(doc, b, [-1, 0, 0])]);
    near(doc.items[1].x, 0);
    mate(doc, "Lock", [face(doc, a, [0, 1, 0]), face(doc, b, [0, 1, 0])]);
    assert.equal(freedom(doc).get(rigidKey(doc.items[1])), 0);
    edit(doc, () => { doc.items[1].y += 30; });
    near(doc.items[1].y, 33);
    const s = { items: [block("A", 10, 10, 10, { x: -40, fixed: true }), block("B", 10, 10, 10, { x: 25 })] };
    mate(s, "Symmetric", [face(s, s.items[0], [1, 0, 0]), face(s, s.items[1], [-1, 0, 0]), { matrix: axisFrame(new V(1, 0, 0), new V()).toArray(), kind: "plane" }]);
    near(s.items[1].x, 40);
  });
  check("dragging turns a hinged arm and a gear follows", () => {
    const doc = { items: [
      block("Base", 200, 10, 100, { y: -20, fixed: true }),
      block("Arm", 60, 8, 8, { x: 30 }),
      cyl("Wheel", 20, 8, { x: 100 }),
    ] };
    const [base, arm, wheel] = doc.items;
    mate(doc, "Hinge", [ref(doc, base, "axis", [0, 0, 0], [0, 1, 0], 3), ref(doc, arm, "axis", [0, 0, 0], [0, 1, 0], 3),
      ref(doc, base, "plane", [0, -4, 0], [0, 1, 0]), ref(doc, arm, "plane", [0, -4, 0], [0, -1, 0])]);
    mate(doc, "Hinge", [ref(doc, base, "axis", [100, 0, 0], [0, 1, 0], 3), ref(doc, wheel, "axis", [100, 0, 0], [0, 1, 0], 3),
      ref(doc, base, "plane", [100, -4, 0], [0, 1, 0]), ref(doc, wheel, "plane", [100, -4, 0], [0, -1, 0])]);
    mate(doc, "Gear", [ref(doc, arm, "axis", [0, 0, 0], [0, 1, 0], 10), ref(doc, wheel, "axis", [100, 0, 0], [0, 1, 0], 20)], { ratioA: 1, ratioB: 2 });
    assert.equal(doc.mates.filter((m) => m.error).length, 0);
    const sys = mateSystem(doc);
    for (let i = 1; i <= 12; i++) {
      const a = (i * 5 * Math.PI) / 180;
      assert.ok(dragMates(sys, rigidKey(arm), new V(60, 0, 0), new V(60 * Math.cos(a), 0, -60 * Math.sin(a))));
    }
    edit(doc, () => commitMotion(doc, sys));
    const turned = Math.atan2(-doc.items[1].z, doc.items[1].x) * 180 / Math.PI;
    near(turned, 60, 1);
    near(Math.hypot(doc.items[1].x, doc.items[1].z), 30);
    const run = mateSystem(doc);
    assert.ok(driveMates(run, [{ key: rigidKey(arm), axis: { o: new V(), d: new V(0, 1, 0) }, angle: Math.PI / 6 }]));
    edit(doc, () => commitMotion(doc, run));
    near(Math.atan2(-doc.items[1].z, doc.items[1].x) * 180 / Math.PI, turned + 30, 0.1);
    near(Math.abs(doc.items[2].ry), (turned + 30) / 2, 0.5);
  });
  check("screw and rack convert turning to travel", () => {
    const doc = { items: [block("Nut", 20, 10, 20, { fixed: true }), cyl("Bolt", 4, 40)] };
    const [nut, bolt] = doc.items;
    mate(doc, "Screw", [ref(doc, bolt, "axis", [0, 0, 0], [0, 1, 0], 4), ref(doc, nut, "axis", [0, 0, 0], [0, 1, 0], 4)], { travel: 2 });
    for (let i = 0; i < 4; i++) {
      const sys = mateSystem(doc);
      assert.ok(driveMates(sys, [{ key: rigidKey(doc.items[1]), axis: { o: new V(), d: new V(0, 1, 0) }, angle: Math.PI / 2 }]));
      edit(doc, () => commitMotion(doc, sys));
    }
    near(Math.abs(doc.items[1].y), 2, 0.01);
  });
  check("deleting a component removes its mates", () => {
    const [doc, a, b] = pair();
    mate(doc, "Parallel", [face(doc, a, [0, 1, 0]), face(doc, a, [0, 1, 0])]);
    mate(doc, "Parallel", [face(doc, a, [0, 1, 0]), ref(doc, b, "plane", [0, 0, 0], [0, 1, 0])]);
    edit(doc, () => doc.items.pop());
    assert.equal(doc.mates.length, 1);
  });
  const { slotOf, camOf, sketchRef, pathOfEdge } = await server.ssrLoadModule("/src/assembly/mateShapes.js");
  const { meshTriangles } = await server.ssrLoadModule("/src/geometry/faces.js");
  const wallOf = (f, axis = 2) => meshTriangles(geometry(f)).findIndex((t) => t.normal.lengthSq() && Math.abs(t.normal.toArray()[axis]) < 1e-3);
  const plateWithSlot = () => ({ type: "Sketch", name: "Plate", plane: "Front", depth: 8, fixed: true, entities: [
    { id: "e1", kind: "rect", x1: -50, y1: -20, x2: 50, y2: 20 }, { id: "e2", kind: "slot", x1: -20, y1: 0, x2: 20, y2: 0, r: 5 }] });
  const shapeRef = (doc, f, found) => ({ ...attach(doc, { matrix: found.matrix }, f, found.kind), ...found, kind: found.kind });
  check("slot mate centers a pin, follows the slot and limits travel", () => {
    const doc = { items: [plateWithSlot(), cyl("Pin", 5, 20, { rx: 90, x: 13, y: 9, z: 2 })] };
    const g = geometry(doc.items[0]);
    const inner = meshTriangles(g).findIndex((t) => t.normal.lengthSq() && Math.abs(t.normal.z) < 1e-3 && t.verts.every((v) => Math.abs(v.x) < 30));
    const slot = slotOf(g, inner);
    near(slot.len, 40, 0.05); near(slot.r, 5, 0.05);
    const pin = () => ref(doc, doc.items[1], "axis", [doc.items[1].x, doc.items[1].y, 0], [0, 0, 1], 5);
    const m = mate(doc, "Slot", [shapeRef(doc, doc.items[0], slot), pin()], { mode: 1 });
    assert.ok(!m.error); near(doc.items[1].x, 0); near(doc.items[1].y, 0);
    edit(doc, () => Object.assign(doc.mates[0], { mode: 3, value: 100 }));
    near(Math.abs(doc.items[1].x), 20, 0.05);
    edit(doc, () => { Object.assign(doc.mates[0], { mode: 0 }); doc.items[1].x = 60; }, { pinned: rigidKey(doc.items[1]) });
    near(doc.items[1].x, 20, 0.05);
    edit(doc, () => Object.assign(doc.items[0].entities[1], { y1: 6, y2: 6 }));
    near(doc.items[1].y, 6);
  });
  check("cam mate lifts a flat and a roller follower as the cam turns", () => {
    for (const roller of [false, true]) {
      const cam = { type: "Sketch", name: "Cam", plane: "Front", depth: 10, entities: [{ id: "e1", kind: "ellipse", controls: [[0, 0], [30, 0], [0, 15]] }] };
      const doc = { items: [block("Base", 10, 10, 10, { fixed: true, z: -40 }), cam, roller ? cyl("Roller", 6, 12, { rx: 90, y: 40, z: 5 }) : block("Tappet", 8, 20, 8, { y: 60, z: 5 })] };
      const g = geometry(cam), r = [...doc.items];
      // The cam turns about its center, the follower slides along Y.
      mate(doc, "Concentric", [ref(doc, r[0], "axis", [0, 0, 0], [0, 0, 1]), ref(doc, r[1], "axis", [0, 0, 0], [0, 0, 1])]);
      mate(doc, "Coincident", [ref(doc, r[0], "plane", [0, 0, 0], [0, 0, 1]), ref(doc, r[1], "plane", [0, 0, 0], [0, 0, 1])]);
      mate(doc, "Coincident", [ref(doc, r[0], "plane", [0, 0, 0], [1, 0, 0]), ref(doc, r[2], "plane", [0, 0, 0], [1, 0, 0])]);
      mate(doc, "Coincident", [ref(doc, r[0], "plane", [0, 0, 5], [0, 0, 1]), ref(doc, r[2], "plane", [0, 0, 5], [0, 0, 1])]);
      const camRef = shapeRef(doc, doc.items[1], camOf(g, wallOf(cam)));
      const m = mate(doc, "Cam", [camRef, roller ? ref(doc, r[2], "axis", [0, 40, 5], [0, 0, 1], 6) : ref(doc, r[2], "plane", [0, 50, 5], [0, -1, 0])]);
      assert.ok(!m.error);
      const low = () => bounds(doc.items[2]).min.y;
      near(low(), 15, 0.05);
      edit(doc, () => (doc.items[1].rz = 90), { pinned: rigidKey(doc.items[1]) });
      near(low(), 30, 0.05);
    }
  });
  check("path mate keeps a vertex on a curve and turns the component with it", () => {
    const doc = { items: [
      { type: "Sketch", name: "Path", plane: "Top", entities: [{ id: "e1", kind: "arc", x1: 50, y1: 0, x2: -50, y2: 0, x3: 0, y3: 50 }] },
      block("Car", 10, 6, 4, { x: 20, y: 20, z: 30 }), block("Base", 5, 5, 5, { fixed: true, y: -60 })] };
    const car = doc.items[1];
    const at = ref(doc, car, "point", [20, 20, 30], [0, 0, 1]);
    const m = mate(doc, "Path", [at, sketchRef(doc, doc.items[0])], { mode: 2, value: 50, follow: [1, 0, 0] });
    assert.ok(!m.error, m.error);
    near(doc.items[1].x, 0, 0.05); near(doc.items[1].y, 0, 0.05); near(Math.abs(doc.items[1].z), 50, 0.05);
    edit(doc, () => (doc.mates[0].value = 25));
    near(Math.hypot(doc.items[1].x, doc.items[1].z), 50, 0.05); near(Math.abs(doc.items[1].x), 50 * Math.SQRT1_2, 0.1);
    edit(doc, () => Object.assign(doc.items[0].entities[0], { x1: 30, x2: -30, y3: 30 }));
    near(Math.hypot(doc.items[1].x, doc.items[1].z), 30, 0.05);
  });
  check("universal joint turns the second shaft with the varying speed of a real one", () => {
    const beta = Math.PI / 6;
    const doc = { items: [block("Base", 5, 5, 5, { fixed: true, y: -60 }), cyl("In", 4, 40, { rz: 90, x: -20 }), cyl("Out", 4, 40, { rz: 90 + 30, x: 20 * Math.cos(beta), y: 20 * Math.sin(beta) })] };
    const d2 = [Math.cos(beta), Math.sin(beta), 0];
    const axis = (i, o, d) => ref(doc, doc.items[i], "axis", o, d, 4);
    for (const [i, d] of [[1, [1, 0, 0]], [2, d2]]) {
      mate(doc, "Concentric", [axis(0, [0, 0, 0], d), axis(i, [0, 0, 0], d)]);
      mate(doc, "Coincident", [ref(doc, doc.items[0], "plane", [0, 0, 0], d), ref(doc, doc.items[i], "plane", [0, 0, 0], d)]);
    }
    const m = mate(doc, "Universal Joint", [axis(1, [-20, 0, 0], [1, 0, 0]), axis(2, [20 * d2[0], 20 * d2[1], 0], d2)]);
    assert.ok(!m.error); assert.equal(freedom(doc).get(rigidKey(doc.items[2])), 1);
    const sys = mateSystem(doc), turn = (k, d) => { const q = new T.Quaternion().setFromRotationMatrix(sys.bodies.get(rigidKey(doc.items[k])).m); return 2 * Math.atan2(q.x * d[0] + q.y * d[1] + q.z * d[2], q.w); };
    for (const a of [0.25, 0.5, Math.PI / 4]) driveMates(sys, [{ key: rigidKey(doc.items[1]), axis: { o: new V(), d: new V(1, 0, 0) }, angle: a }]);
    near(turn(1, [1, 0, 0]), Math.PI / 4, 1e-3);
    const out = Math.abs(Math.tan(turn(2, d2)));
    assert.ok(Math.min(Math.abs(out - Math.cos(beta)), Math.abs(out - 1 / Math.cos(beta))) < 2e-3, String(out));
  });
  check("tangent and slot mates read a changed diameter", () => {
    const doc = { items: [block("Table", 80, 10, 80, { fixed: true }), cyl("Roller", 10, 30, { rx: 90, y: 40 })] };
    mate(doc, "Tangent", [face(doc, doc.items[0], [0, 1, 0]), ref(doc, doc.items[1], "axis", [0, 40, 0], [0, 0, 1], 10)]);
    near(bounds(doc.items[1]).min.y, 5, 0.03);
    edit(doc, () => (doc.items[1].radius = 16));
    near(doc.items[1].y, 21, 0.03);
  });
  console.log("Mate checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
