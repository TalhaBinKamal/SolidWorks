import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Weld beads found from the geometry of two touching bodies.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const { geometry } = await server.ssrLoadModule("/src/features/model.js");
  const { weldBead, weldRuns, spotIn } = await server.ssrLoadModule("/src/weldments/welds.js");
  const { checkGeometry } = await server.ssrLoadModule("/src/evaluate/evaluationReports.js");
  const near = (a, b, eps = 1e-2) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const box = (width, height, depth, x = 0, y = 0, z = 0) => new T.Mesh(new T.BoxGeometry(width, height, depth).translate(x, y, z));
  const w = (v) => ({ size: 5, mode: 0, partial: false, intermittent: false, ...v });
  const size = (g) => { g.computeBoundingBox(); return g.boundingBox.getSize(new T.Vector3()); };
  const plate = box(200, 10, 100), rib = box(80, 40, 6, 0, 25, 0);
  const pick = (x, y, z, n) => ({ at: spotIn(rib, new T.Vector3(x, y, z)), normal: n });

  check("a rib on a plate welds on one side, both sides and all around", () => {
    const at = pick(10, 20, 3, [0, 0, 1]);
    const one = weldBead(w(at), rib, plate);
    near(one.length, 80); near(size(one.geometry).y, 5); near(one.geometry.boundingBox.min.z, 3); near(one.geometry.boundingBox.min.y, 5);
    near(weldBead(w({ ...at, mode: 1 }), rib, plate).length, 160);
    const all = weldBead(w({ ...at, mode: 2 }), rib, plate);
    near(all.length, 172);
    near(size(all.geometry).x, 90); near(size(all.geometry).z, 16);
    const r = checkGeometry(all.geometry);
    assert.ok(!r.open, JSON.stringify(r));
  });
  check("either body can come first", () => {
    near(weldBead(w(), plate, rib).length, 80);
  });
  check("start point, length and intermittent welds", () => {
    const at = pick(10, 20, 3, [0, 0, 1]);
    near(weldBead(w({ ...at, partial: true, start: 10, length: 30 }), rib, plate).length, 30);
    near(weldBead(w({ ...at, intermittent: true, weld: 10, gap: 10 }), rib, plate).length, 40);
    near(weldBead(w({ ...at, intermittent: true, pitched: true, weld: 10, pitch: 30 }), rib, plate).length, 30);
    near(weldBead(w({ ...at, mode: 1, staggered: true, intermittent: true, pitched: true, weld: 10, pitch: 40 }), rib, plate).length, 40);
    assert.throws(() => weldBead(w({ ...at, intermittent: true, pitched: true, weld: 10, pitch: 5 }), rib, plate), /pitch/);
  });
  check("a tube on a plate welds around its circle", () => {
    const tube = new T.Mesh(new T.CylinderGeometry(15, 15, 40, 64).translate(0, 25, 0));
    const made = weldBead(w(), tube, plate);
    near(made.length, 2 * Math.PI * 15, 0.1); near(size(made.geometry).x, 40, 0.1);
  });
  check("two plates end to end make a butt weld", () => {
    const made = weldBead(w(), box(50, 10, 60, -25), box(50, 10, 60, 25));
    assert.ok(made.butt); near(made.length, 60);
  });
  check("a member standing on a plate, and bodies apart", () => {
    const m = { type: "Member", section: 0, width: 20, height: 20, wall: 2, x1: 0, y1: 5, z1: 0, x2: 0, y2: 105, z2: 0, trimStart: 0, trimEnd: 0, roll: 0 };
    near(weldBead(w({ mode: 2 }), new T.Mesh(geometry(m)), plate).length, 80, 12);
    assert.equal(weldRuns(rib, box(5, 5, 5, 200)).length, 0);
    assert.throws(() => weldBead(w(), rib, box(5, 5, 5, 200)), /do not touch/);
  });
  console.log("Weld bead checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
