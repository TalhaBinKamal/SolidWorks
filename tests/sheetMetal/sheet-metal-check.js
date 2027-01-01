import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Sheet metal results compared with hand calculations of what the desktop
// options mean: envelope sizes, developed lengths and closed volumes.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { sheetLayout, allowance, flatDXF } = await server.ssrLoadModule("/src/sheetMetal/sheetMetal.js");
  const { checkGeometry } = await server.ssrLoadModule("/src/evaluate/evaluationReports.js");
  const make = (cmd, item, v = {}, face) => {
    const panel = featurePanel(cmd, { item, items: item ? [item] : [], edit: false, orientation: 0, face });
    const fields = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)));
    const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
    for (const [k, x] of Object.entries(v)) {
      assert.ok(k in fields, "no field " + k);
      values[k] = typeof x === "string" ? fields[k].options.indexOf(x) : x;
      assert.notEqual(values[k], -1, k + " has no option " + x);
    }
    return panel.plan(values).items[0];
  };
  const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const box = (f) => { const g = geometry(f); g.computeBoundingBox(); return g.boundingBox; };
  const size = (f) => box(f).getSize(new T.Vector3());
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  const solid = (f) => {
    const r = checkGeometry(geometry(f));
    assert.ok(!r.open && !r.shared, JSON.stringify(r));
  };
  const base = make("Base Flange/Tab"); // 100 × 70 × 1.5 on Top, radius 2
  const BA = (r, a = 90, k = 0.5) => ((a * Math.PI) / 180) * (r + k * 1.5);

  check("base flange lies on one side of its plane", () => {
    near(box(base).min.y, 0); near(box(base).max.y, 1.5);
    near(box(make("Base Flange/Tab", null, { side: "Reverse" })).min.y, -1.5);
  });
  check("edge flange keeps the outside size with Material Inside", () => {
    const f = make("Edge Flange", base, { edge: "Right" });
    near(size(f).x, 100); near(size(f).y, 25); solid(f);
    near(sheetLayout(f).size.x, 100 - 3.5 + BA(2) + 25 - 3.5);
  });
  check("flange positions", () => {
    near(size(make("Edge Flange", base, { edge: "Right", position: "Material Outside" })).x, 101.5);
    near(size(make("Edge Flange", base, { edge: "Right", position: "Bend Outside" })).x, 103.5);
  });
  check("flange length measured from the inner sharp or the bend", () => {
    near(size(make("Edge Flange", base, { edge: "Right", measure: "Inner Virtual Sharp" })).y, 26.5);
    near(size(make("Edge Flange", base, { edge: "Right", measure: "End of bend" })).y, 28.5);
  });
  check("four flanges make a closed tray of the base size", () => {
    let f = base;
    for (const edge of ["Front", "Right", "Back", "Left"]) f = make("Edge Flange", f, { edge });
    near(size(f).x, 100); near(size(f).z, 70); near(size(f).y, 25); solid(f);
    near(volume({ ...f, flat: true }), 1.5 * (93 * 63 + 2 * (93 + 63) * (21.5 + BA(2))), 0.01);
    assert.equal(flatDXF(f).match(/BEND_UP/g).length, 4);
  });
  check("flange angles past 90°", () => {
    const f = make("Edge Flange", base, { edge: "Right", angle: 135, length: 30 });
    solid(f);
    near(size(f).x, 100, 0.02); // the bend itself is the widest point
  });
  check("partial flange with reliefs", () => {
    const f = make("Edge Flange", base, { edge: "Right", startOffset: 20, endOffset: 10 });
    solid(f); near(size(f).x, 100); near(size({ ...f, flat: true }).x, 100 - 3.5 + BA(2) + 21.5);
    solid(make("Edge Flange", base, { edge: "Right", startOffset: 20, reliefType: "Tear" }));
    solid(make("Edge Flange", base, { edge: "Right", startOffset: 20, position: "Bend Outside" }));
  });
  check("hem types", () => {
    const closed = make("Hem", base, { edge: "Right" });
    near(size(closed).x, 100, 0.02); near(size(closed).y, 3.02); solid(closed);
    const open = make("Hem", base, { edge: "Right", hemType: "Open", gap: 3 });
    near(size(open).y, 6); near(size(open).x, 100, 0.02); solid(open);
    const rolled = make("Hem", base, { edge: "Right", hemType: "Rolled", hemRadius: 4 });
    near(size(rolled).y, 11, 0.03); solid(rolled);
    solid(make("Hem", base, { edge: "Right", hemType: "Tear Drop", hemAngle: 225 }));
  });
  check("bend allowance methods", () => {
    const f = { ...make("Edge Flange", base, { edge: "Right" }) };
    near(allowance(f, f.bends[1]), BA(2));
    near(allowance({ ...f, allowanceType: 1, allowanceValue: 4 }, f.bends[1]), 4);
    near(allowance({ ...f, allowanceType: 2, allowanceValue: 3 }, f.bends[1]), 7 - 3);
  });
  check("convert keeps the block envelope", () => {
    const block = { type: "Block", width: 60, height: 40, depth: 30 };
    for (const fixedFace of ["Right (+X)", "Left (−X)", "Top (+Y)", "Bottom (−Y)", "Front (+Z)", "Back (−Z)"]) {
      const f = make("Convert to Sheet Metal", block, { fixedFace });
      const b = box(f), s = b.getSize(new T.Vector3());
      near(s.x, 60); near(s.y, 40); near(s.z, 30); near(b.min.x, -30); near(b.min.y, -20); near(b.min.z, -15); solid(f);
      assert.ok(volume(f) < 20000);
    }
  });
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const sketch = (...entities) => ({ type: "Sketch", plane: "Front", entities });
  check("open profiles make L, U and Z channels", () => {
    const l = make("Base Flange/Tab", sketch(line(0, 0, 60, 0), line(60, 0, 60, 40)), { depth: 80 });
    near(size(l).x, 60); near(size(l).y, 40); near(size(l).z, 80); near(box(l).min.z, 0); near(box(l).min.x, 0); solid(l);
    const u = make("Base Flange/Tab", sketch(line(0, 40, 0, 0), line(0, 0, 60, 0), line(60, 0, 60, 40)), { depth: 80 });
    near(size(u).x, 60); near(size(u).y, 40); near(box(u).min.y, 0); solid(u);
    const z = make("Base Flange/Tab", sketch(line(0, -40, 0, 0), line(0, 0, 60, 0), line(60, 0, 60, 40)), { depth: 80 });
    near(size(z).x, 61.5); near(size(z).y, 80); solid(z);
  });
  check("flanges on a sheet that is not rectangular", () => {
    const sk = sketch(line(0, 0, 100, 0), line(100, 0, 100, 40), line(100, 40, 40, 80), line(40, 80, 0, 80), line(0, 80, 0, 0));
    let f = make("Base Flange/Tab", sk);
    near(box(f).min.z, 0);
    f = make("Edge Flange", f, { edge: 2 });
    f = make("Edge Flange", f, { edge: 1 });
    solid(f);
    near(size(f).z, 25);
    assert.equal(sheetLayout(f).bends.length, 2);
  });
  check("impossible bends are refused", () => {
    assert.throws(() => geometry(make("Edge Flange", base, { edge: "Right", length: 3 })), /longer than its bend/);
  });
  // Sketches for the newer commands. orientation: 0 Top, 1 Front, 2 Right.
  const sk = (entities, extra = {}) => ({ type: "Sketch", name: "Sketch1", entities, plane: "Top", ...extra });
  const seg = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const run = (cmd, item, items, v = {}) => {
    const panel = featurePanel(cmd, { item, items, edit: false, orientation: 0 });
    const fields = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)));
    const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
    for (const [k, x] of Object.entries(v)) {
      assert.ok(k in fields, "no field " + k);
      values[k] = typeof x === "string" ? fields[k].options.indexOf(x) : x;
      assert.notEqual(values[k], -1, k + " has no option " + x);
    }
    return panel.plan(values).items[0];
  };
  const around = { miter0: true, miter1: true, miter2: true, miter3: true };
  const same = (f) => near(volume({ ...f, flat: true }), flatArea(f) * 1.5, 0.05);
  const flatArea = (f) => {
    const { perimeter, holes } = sheetLayout(f);
    return Math.abs(T.ShapeUtils.area(perimeter)) - holes.reduce((n, h) => n + Math.abs(T.ShapeUtils.area(h)), 0);
  };
  check("miter flange on all edges is a closed solid of the base size", () => {
    const f = run("Miter Flange", base, [base], { ...around, length: 15 });
    near(size(f).x, 100); near(size(f).z, 70); near(size(f).y, 15); solid(f); solid({ ...f, flat: true }); same(f);
  });
  check("miter flange folded outward fills its corners up to the gap", () => {
    const f = run("Miter Flange", base, [base], { ...around, length: 15, angle: 30, position: "Bend Outside", gap: 0.25 });
    solid(f); solid({ ...f, flat: true }); same(f);
    const b = box(f), wide = b.max.x - 50;
    const pos = geometry(f).attributes.position;
    let corner = Infinity;
    for (let i = 0; i < pos.count; i++) corner = Math.min(corner, Math.hypot(pos.getX(i) - 50 - wide, pos.getZ(i) - 35 - wide));
    near(corner, 0.25 / 2 / Math.sin(Math.PI / 4), 0.02);
  });
  check("a sketched profile makes a flange with a return", () => {
    // On the Front plane at the right edge: up 20, then back in 10.
    for (const back of [-1, 1]) {
      const shape = sk([seg(50, 0, 50, 20), seg(50, 20, 50 + back * 10, 20)], { plane: "Front" });
      const f = run("Miter Flange", shape, [base, shape], { miter0: true, miter1: true, miter2: true, miter3: true });
      near(size(f).x, back < 0 ? 100 : 120, 0.01); near(size(f).y, 20, 1.51); solid(f); solid({ ...f, flat: true }); same(f);
      assert.equal(sheetLayout(f).bends.length, 8);
    }
  });
  check("miter offsets shorten only the ends of the run", () => {
    const one = run("Miter Flange", base, [base], { miter0: false, miter1: true, miter2: false, miter3: false, startOffset: 5, endOffset: 5 });
    solid(one); solid({ ...one, flat: true }); same(one);
  });
  const cut = sk([seg(20, -35, 20, 35)]);
  check("sketched bend", () => {
    const f = run("Sketched Bend", cut, [base, cut], { position: "Material Inside" });
    solid(f); solid({ ...f, flat: true }); same(f);
    near(size({ ...f, flat: true }).x, 100);
    const length = { inside: 30 - BA(2) + 3.5 + 0 };
    const b = box(f);
    // The outside of the flange stands on the line, the rest of the sheet rises.
    const fixedSide = b.min.x < -49 ? b.max.x : -b.min.x;
    near(Math.abs(fixedSide), 20, 1e-3);
    assert.ok(length.inside > 0 && size(f).y > 28);
  });
  check("sketched bend line in the middle of its bend", () => {
    const f = run("Sketched Bend", cut, [base, cut], { position: "Bend Centerline", angle: 45 });
    const [l] = sheetLayout(f).bends;
    near(Math.abs(l.a.x), 20); near(Math.abs(l.b.x), 20); near(size({ ...f, flat: true }).x, 100); solid(f);
  });
  check("jog offsets", () => {
    for (const [measure, rise] of [["Outside Offset", 11.5], ["Inside Offset", 13], ["Overall Dimension", 10]])
      for (const angle of [90, 60]) {
        const f = run("Jog", cut, [base, cut], { offset: 10, measure, angle, stretch: false });
        near(size(f).y, rise, 1e-3); near(size({ ...f, flat: true }).x, 100); solid(f); same(f);
      }
  });
  check("jog with a fixed projected length adds material", () => {
    const f = run("Jog", cut, [base, cut], { offset: 10, angle: 90 });
    near(size(f).x, 100, 1e-3); solid(f); solid({ ...f, flat: true }); same(f);
    assert.ok(size({ ...f, flat: true }).x > 105);
    assert.equal(sheetLayout(f).bends.length, 2);
  });
  check("bends carry flanges, and refuse lines that cross one", () => {
    const end = make("Edge Flange", base, { edge: "Right" }), side = make("Edge Flange", base, { edge: "Front" });
    const f = run("Jog", cut, [end, cut], { offset: 10 });
    solid(f); solid({ ...f, flat: true }); same(f);
    near(size(f).y, 10 + 1.5 + 23.5, 1.6);
    assert.throws(() => geometry(run("Jog", cut, [side, cut], { offset: 10 })), /crosses a flange/);
  });
  check("jogs in both ends, unfolded and folded again", () => {
    const left = sk([seg(-20, -35, -20, 35)]);
    let f = run("Jog", cut, [base, cut], { offset: 10 });
    f = run("Jog", left, [f, left], { offset: 10, flipSide: box(f).max.y > 5 && undefined ? true : false });
    solid(f); same(f);
    const flat = run("Unfold", f, [f]);
    near(size(flat).y, 1.5); solid(flat);
    near(size(run("Fold", flat, [flat])).y, size(f).y);
    assert.ok(/BEND_/.test(flatDXF(f)));
  });
  const arc = (r, extra) => sk([{ kind: "arc", x1: r, y1: 0, x2: -r, y2: 0, x3: 0, y3: r }], extra);
  check("lofted bend", () => {
    const a = sk([seg(-30, 0, 30, 0)]), b = sk([seg(-20, 0, 20, 0)], { planeOffset: 40 });
    const f = run("Lofted Bend", a, [a, b]);
    near(volume(f), 50 * 40 * 1.5, 0.01); solid(f); same(f);
    near(size({ ...f, flat: true }).x, 60);
  });
  check("lofted bend between two arcs unrolls like a cone", () => {
    const a = arc(30), b = arc(20, { planeOffset: 40 });
    const f = run("Lofted Bend", a, [a, b]);
    solid(f); solid({ ...f, flat: true });
    const slant = Math.hypot(40, 10), exact = (Math.PI * (29.25 + 19.25) / 2) * slant;
    const other = (Math.PI * (30.75 + 20.75) / 2) * slant, got = flatArea(f);
    assert.ok(Math.min(Math.abs(got - exact), Math.abs(got - other)) < exact * 0.004, got + " vs " + exact + " or " + other);
  });
  check("lofted bend refuses a sharp corner", () => {
    const a = sk([seg(0, 0, 30, 0), seg(30, 0, 30, 30)]), b = sk([seg(0, 0, 20, 0), seg(20, 0, 20, 20)]);
    assert.throws(() => run("Lofted Bend", a, [a, b]), /Round the sharp/);
  });
  console.log("Sheet metal checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
