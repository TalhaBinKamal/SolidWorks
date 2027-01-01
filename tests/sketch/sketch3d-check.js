import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { memberFrame } = await server.ssrLoadModule("/src/weldments/members.js");
  const { solveSpace, spacePath, spaceCurves, checkSpace, tidySpace } = await server.ssrLoadModule("/src/sketch/sketch3d.js");
  const near = (a, b, eps = 1e-5) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const l = (a, b, more) => ({ kind: "line", n: [a, b], ...more });
  const pipe = { nodes: [[0, 0, 0], [50, 0, 0], [50, 40, 0], [50, 40, 30]], curves: [l(0, 1, { along: 0 }), l(1, 2, { along: 1 }), l(2, 3, { along: 2 })], corners: {} };
  const length = (space) => spacePath(space).reduce((n, p, i, a) => (i ? n + p.distanceTo(a[i - 1]) : 0), 0);
  const item = (space) => ({ type: "Sketch", name: "3DSketch1", plane: "Front", entities: [], space });
  const made = (cmd, sk, v = {}) => {
    const panel = featurePanel(cmd, { item: sk, items: [sk], edit: false, orientation: 0 });
    const d = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields).map(([k, f]) => [k, f.value])));
    return panel.plan({ ...d, ...v }).items;
  };
  const { measureSpace } = await server.ssrLoadModule("/src/sketch/sketch3d.js");
  check("arcs, circles and dimensions between two entities", () => {
    const V = T.Vector3, pos = (s) => s.nodes.map((p) => new V(...p));
    const bend = { nodes: [[0, 0, 0], [50, 0, 0], [60, 0, 10], [50 + 10 / Math.SQRT2, 0, 10 - 10 / Math.SQRT2]], curves: [l(0, 1), { kind: "arc", n: [1, 3, 2] }], corners: {} };
    near(length(bend), 50 + 5 * Math.PI, 0.05);
    const ring = { nodes: [[0, 0, 0], [10, 0, 0], [0, 10, 0]], curves: [{ kind: "circle", n: [0, 1, 2] }], corners: {} };
    near(length(ring), 20 * Math.PI, 0.1);
    const big = solveSpace({ ...ring, curves: [{ ...ring.curves[0], radius: 15 }] });
    near(length(big), 30 * Math.PI, 0.15);
    const pair = { nodes: [[0, 0, 0], [50, 0, 0], [0, 20, 10], [50, 20, 10]], curves: [l(0, 1), l(2, 3)], corners: {} };
    const gap = { type: "distance", a: [0, 1], b: [2, 3], value: 40 };
    near(measureSpace(pos(pair), gap), Math.hypot(20, 10));
    const apart = solveSpace({ ...pair, dims: [gap] });
    near(measureSpace(pos(apart), gap), 40, 1e-4);
    near(measureSpace(pos(apart), { ...gap, b: [3] }), 40, 1e-4);
    const vee = { nodes: [[0, 0, 0], [50, 0, 0], [50, 40, 0]], curves: [l(0, 1, { length: 50 }), l(1, 2, { length: 40 })], corners: {} };
    const turn = { type: "angle", a: [0, 1], b: [1, 2], value: 60 };
    near(measureSpace(pos(vee), turn), 90);
    const sharp = solveSpace({ ...vee, dims: [turn] });
    near(measureSpace(pos(sharp), turn), 60, 1e-3);
    near(pos(sharp)[1].distanceTo(pos(sharp)[2]), 40, 1e-4);
    const home = solveSpace({ ...vee, dims: [{ type: "distance", a: [], b: [2], value: 80 }] });
    near(pos(home)[2].length(), 80, 1e-4);
    assert.throws(() => solveSpace({ ...vee, dims: [{ type: "distance", a: [0], b: [2], value: 95 }] }), /cannot all be met/);
    assert.equal(tidySpace({ ...vee, dims: [turn], curves: [vee.curves[0]] }).dims.length, 0);
  });
  check("a path through three axes, with fillets", () => {
    near(length(pipe), 120);
    const round = { ...pipe, corners: { 1: 10, 2: 10 } };
    near(length(round), 120 - 2 * (20 - 5 * Math.PI), 0.1);
    assert.equal(spaceCurves(round).filter((c) => c.kind === "arc").length, 2);
    assert.throws(() => checkSpace({ ...pipe, corners: { 1: 25, 2: 25 } }), /too large/);
  });
  check("relations and lengths hold after an edit", () => {
    const s = solveSpace({ ...pipe, curves: pipe.curves.map((c, i) => (i === 1 ? { ...c, length: 60 } : c)) });
    near(s.nodes[2][1] - s.nodes[1][1], 60); near(s.nodes[2][0], s.nodes[1][0]); near(s.nodes[3][1], s.nodes[2][1]);
    const moved = solveSpace({ ...pipe, nodes: pipe.nodes.map((p, i) => (i === 3 ? [70, 55, 90] : p)) }, [3]);
    assert.deepEqual(moved.nodes[3], [70, 55, 90]); assert.deepEqual(moved.nodes[0], [0, 0, 0]);
    near(moved.nodes[1][1], 0); near(moved.nodes[2][0], 70, 1e-4);
    assert.throws(() => solveSpace({ nodes: [[0, 0, 0], [1, 1, 0], [2, 0, 0]], curves: [l(0, 1, { length: 1 }), l(1, 2, { length: 1 }), l(2, 0, { length: 5 })] }), /cannot all be met/);
  });
  check("a pipe swept along a 3D sketch", () => {
    const [f] = made("Swept Boss/Base", item({ ...pipe, corners: { 1: 10, 2: 10 } }), { radius: 3 });
    const mp = massProperties([new T.Mesh(geometry(f))]);
    near(mp.volumeMm3, Math.PI * 9 * length({ ...pipe, corners: { 1: 10, 2: 10 } }), 60);
  });
  check("members along the lines of a 3D sketch", () => {
    const items = made("Structural Member", item(pipe), { corner: 0 });
    assert.deepEqual(items.map((m) => Math.round(memberFrame(m).length)), [50, 40, 30]);
  });
  check("unused points are dropped", () => {
    const t = tidySpace({ ...pipe, curves: pipe.curves.slice(1), corners: { 2: 5 } });
    assert.equal(t.nodes.length, 3); assert.deepEqual(t.corners, { 1: 5 }); assert.deepEqual(t.curves[0].n, [0, 1]);
  });
  console.log("3D sketch checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
