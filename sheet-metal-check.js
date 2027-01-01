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
  const { geometry, massProperties } = await server.ssrLoadModule("/model.js");
  const { featurePanel } = await server.ssrLoadModule("/workshop.js");
  const { sheetLayout, allowance, flatDXF } = await server.ssrLoadModule("/sheetMetal.js");
  const { checkGeometry } = await server.ssrLoadModule("/evaluationReports.js");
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
  console.log("Sheet metal checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
