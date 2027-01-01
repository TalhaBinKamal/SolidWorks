import assert from "node:assert/strict";
import { createServer } from "vite";

// Partial ellipse, parabola, conic, equation curves, jogs and editable splines.
const server = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); passed++; }
  catch (e) { failed++; console.log("FAIL " + name + "\n  " + e.stack.split("\n").slice(0, 4).join("\n  ")); }
};
const near = (a, b, tol = 1e-6, text = "") => assert.ok(Math.abs(a - b) <= tol, text + " " + a + " is not " + b);
const nearPoint = (p, q, tol = 1e-6) => near(Math.hypot(p[0] - q[0], p[1] - q[1]), 0, tol, p + " / " + q);
try {
  const load = (f) => server.ssrLoadModule(f);
  const { construct, trace, editEdge, transformEntity } = await load("/src/sketch/sketchCurves.js");
  const { compile, lawEntity, setLaw, jogLine, dragForm } = await load("/src/sketch/curveForms.js");
  const { solveSketch, mirrorSketchEntities, extractSketchShapes } = await load("/src/sketch/sketcher.js");
  const { editPanel, replaceEdges } = await load("/src/sketch/sketchEdits.js");
  const { getEntityParams, applyEntityParam } = await load("/src/sketch/sketchParams.js");
  const sk = (...entities) => ({ name: "S", entities: entities.map((e, i) => ({ id: "e" + (i + 2), ...e })), relations: [], dimensions: [] });
  const mm = { factor: 1, len: "mm" };
  const line = (x1, y1, x2, y2, kind = "line") => ({ kind, x1, y1, x2, y2 });

  const gap = (p, path) => Math.min(...path.slice(1).map((q, i) => {
    const a = path[i], v = [q[0] - a[0], q[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2)));
    return Math.hypot(a[0] + t * v[0] - p[0], a[1] + t * v[1] - p[1]);
  }));

  test("equations", () => {
    near(compile("2*sin(x)^2 + -x/4", "x")(1), 2 * Math.sin(1) ** 2 - 0.25);
    near(compile("-2^2", "x")(0), -4);
    near(compile("3e2+.5", "x")(0), 300.5);
    for (const s of ["2*", "x y", "foo(x)", "alert(1)", "(x"]) assert.throws(() => compile(s, "x"), /Check the equation/);
    const e = lawEntity({ type: "equation", y: "x^2/10", from: 0, to: 10 });
    nearPoint(trace(e)[0], [0, 0]);
    nearPoint(trace(e).at(-1), [10, 10]);
    assert.throws(() => lawEntity({ type: "equation", y: "sqrt(x)", from: -1, to: 1 }), /no value/);
    const circle = lawEntity({ type: "equation", x: "5*cos(t)", y: "5*sin(t)", from: 0, to: Math.PI });
    for (const p of trace(circle)) near(Math.hypot(...p), 5, 1e-9);
  });
  test("partial ellipse", () => {
    const pts = [[0, 0], [20, 0], [0, 10], [-20, 0.0001]];
    const e = construct("Partial Ellipse", pts);
    nearPoint(e.controls[0], [0, 10]);
    near(trace(e).at(-1)[0], -20, 1e-3);
    for (const [x, y] of trace(e)) near((x / 20) ** 2 + (y / 10) ** 2, 1, 1e-9);
    // Going on past half a turn keeps the long way around.
    const start = [0, 10];
    for (const a of [150, 200, 260, 300]) construct("Partial Ellipse", [[0, 0], [20, 0], start, [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]]);
    const long = construct("Partial Ellipse", [[0, 0], [20, 0], start, [20, -0.001]]);
    assert.ok(long.law.delta > Math.PI);
  });
  test("partial ellipse values and copies", () => {
    const s = sk(construct("Partial Ellipse", [[0, 0], [20, 0], [0, 10], [-20, 0]]), line(30, -5, 30, 5, "centerline"));
    mirrorSketchEntities(s, ["e2"]);
    const copy = s.entities.at(-1);
    nearPoint(copy.controls[0], [60, 10]);
    applyEntityParam(s, s.entities[0], "rx", 30);
    solveSketch(s);
    assert.ok(!s._conflicts);
    near(getEntityParams(s.entities[0]).fields[0].value, 30, 1e-6);
    near(getEntityParams(copy).fields[0].value, 30, 1e-6);
    near(trace(copy).at(-1)[0], 90, 1e-3);
    applyEntityParam(s, s.entities[0], "sweep", 270);
    near(getEntityParams(s.entities[0]).fields[3].value, 270, 1e-6);
  });
  test("parabola and conic", () => {
    const e = construct("Parabola", [[0, 5], [0, 0], [-10, 9], [10, 2]]);
    for (const [x, y] of trace(e)) near(y, (x * x) / 20, 1e-9);
    const c = construct("Conic", [[0, 0], [10, 0], [5, 10], [5, 5]]);
    near(c.rho, 0.5);
    nearPoint(trace(c)[64], [5, 5]);
    const s = sk(c);
    applyEntityParam(s, s.entities[0], "rho", 0.7);
    nearPoint(trace(s.entities[0])[64], [5, 7]);
  });
  test("trimming keeps the kind of curve", () => {
    const wall = line(3, -30, 3, 30);
    const c = construct("Conic", [[0, 0], [10, 0], [5, 10], [5, 7]]), whole = trace(c);
    const [piece] = editEdge(c, [8, 2], [c, wall], "Trim Entities");
    assert.equal(piece.form, "conic");
    near(piece.controls[2][0], 3, 1e-6);
    for (const p of trace(piece)) near(gap(p, whole), 0, 0.01);
    const ell = { kind: "ellipse", controls: [[0, 0], [20, 0], [0, 10]] };
    const [arc] = editEdge(ell, [20, 0], [ell, wall], "Trim Entities");
    assert.equal(arc.law.type, "ellipse");
    near(arc.controls[0][0], 3, 1e-6);
    near(arc.controls.at(-1)[0], 3, 1e-6);
    for (const [x, y] of trace(arc)) near((x / 20) ** 2 + (y / 10) ** 2, 1, 1e-6);
    const [grown] = editEdge(arc, arc.controls[0], [arc, line(15, -30, 15, 30)], "Extend Entities");
    near(grown.controls[0][0], 15, 1e-6);
  });
  test("a trimmed spline keeps its points and can still be shaped", () => {
    const e = { kind: "spline", closed: false, controls: [[0, 0], [10, 8], [20, 0], [30, 8]] }, whole = trace(e);
    const [piece] = editEdge(e, [28, 6], [e, line(25, -30, 25, 30)], "Trim Entities");
    assert.equal(piece.form, "bezier");
    assert.ok(!piece.fitted);
    assert.equal(piece.controls.length, 10);
    nearPoint(piece.controls[3], [10, 8]);
    nearPoint(piece.controls[6], [20, 0]);
    near(piece.controls[9][0], 25, 1e-6);
    for (const p of trace(piece)) near(gap(p, whole), 0, 0.02);
    const [long] = editEdge(e, [0, 0], [e, line(-5, -30, -5, 30)], "Extend Entities");
    near(long.controls[0][0], -5, 1e-6);
    assert.equal(long.controls.length, 13);
    const s = sk(piece), b = s.entities[0], before = structuredClone(b.controls);
    dragForm(b, 3, [0, 4]);
    solveSketch(s, { drag: { ids: [b.id] } });
    nearPoint(b.controls[3], [10, 12], 0.5);
    nearPoint(b.controls[6], before[6], 0.5);
    dragForm(b, 4, [0, 3]);
    solveSketch(s);
    const u = [b.controls[3][0] - b.controls[2][0], b.controls[3][1] - b.controls[2][1]], v = [b.controls[4][0] - b.controls[3][0], b.controls[4][1] - b.controls[3][1]];
    near((u[0] * v[1] - u[1] * v[0]) / Math.hypot(...u) / Math.hypot(...v), 0, 1e-6);
  });
  test("copies of an offset spline follow the offset", () => {
    let s = sk({ kind: "spline", closed: false, controls: [[0, 0], [10, 6], [20, 0]] });
    s = editPanel("Offset Entities", s, ["e2"], mm).plan({ distance: 2, link: true });
    const off = s.entities.at(-1).id;
    s = editPanel("Mirror Entities", s, [off], mm).plan({ axis: 1 });
    const mirrored = s.entities.at(-1).id;
    s = editPanel("Linear Sketch Pattern", s, [off], mm).plan({ count: 2, spacing: 50, angle: 0, rows: 1, pitch: 0, link: true });
    const stepped = s.entities.at(-1).id;
    s = editPanel("Circular Sketch Pattern", s, [off], mm).plan({ count: 4, angle: 360, cx: 0, cy: 0, link: true });
    const turned = s.entities.at(-3).id;
    const get = (id) => s.entities.find((e) => e.id === id);
    s.dimensions.find((d) => d.kind === "offset").value = 4;
    solveSketch(s);
    assert.ok(!s._conflicts, JSON.stringify(s._conflicts));
    const [a, m, p, t] = [off, mirrored, stepped, turned].map((id) => trace(get(id)));
    nearPoint(m[20], [a[20][0], -a[20][1]]);
    nearPoint(p[20], [a[20][0] + 50, a[20][1]]);
    nearPoint(t[20], [-a[20][1], a[20][0]], 1e-6);
    near(Math.hypot(a[0][0], a[0][1]), 4, 1e-6);
  });
  test("jog line", () => {
    const s = sk(line(0, 0, 40, 0));
    replaceEdges(s, ["e2"], jogLine(s.entities[0], [10, 0], [25, 6]), { join: true });
    solveSketch(s);
    assert.equal(s.entities.length, 5);
    assert.ok(s.relations.filter((r) => r.type === "Coincident").length >= 4);
    assert.throws(() => jogLine(line(0, 0, 40, 0), [10, 0], [45, 6]), /inside the line/);
  });
  test("closed profiles use the new curves", () => {
    const e = construct("Parabola", [[0, 5], [0, 0], [-10, 5], [10, 5]]);
    const [shape] = extractSketchShapes({ type: "Sketch", entities: [{ id: "a", ...e }, { id: "b", ...line(-10, 5, 10, 5) }] });
    let area = 0;
    const p = shape.getPoints();
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += (a.x * b.y - b.x * a.y) / 2; });
    near(Math.abs(area), (2 / 3) * 20 * 5, 0.1);
  });
  console.log(passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
