import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Closed corners, cross breaks, rips, vents, forming tools, flat patterns of
// cut sheets and sheets that follow their sketches.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const load = (m) => server.ssrLoadModule(m);
  const { geometry, massProperties } = await load("/src/features/model.js");
  const { sheetLayout, allowance, flatDXF } = await load("/src/sheetMetal/sheetMetal.js");
  const { flatPattern, markSheets } = await load("/src/sheetMetal/sheetUnroll.js");
  const { checkGeometry } = await load("/src/evaluate/evaluationReports.js");
  const { featurePanel } = await load("/src/features/workshop.js");
  const { sheetFeaturePanel } = await load("/src/sheetMetal/sheetFeaturePanels.js");
  const { blendTargets } = await load("/src/features/edgeBlends.js");
  const { updateFeatures, featureId } = await load("/src/features/featureLinks.js");
  const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const size = (f) => { const g = geometry(f); g.computeBoundingBox(); return g.boundingBox.getSize(new T.Vector3()); };
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  const solid = (f) => { const r = checkGeometry(geometry(f)); assert.ok(!r.open && !r.shared, JSON.stringify(r)); };
  const bend = (more) => ({ length: 25, angle: 90, reverse: false, measure: "outer", position: "inside", ...more });
  const sheet = (bends, more) => ({ type: "SheetMetal", command: "Base Flange/Tab", name: "Base", width: 100, depth: 70, orientation: 0, side: 1, flat: false, thickness: 1.5, radius: 2, kFactor: 0.5, bends, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...more });
  const tray = sheet([bend(), bend(), bend(), bend()]);
  const run = (panel, v = {}) => {
    const values = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)).map(([k, f]) => [k, f.value]));
    for (const k in v) assert.ok(k in values, "no field " + k);
    return panel.plan({ ...values, ...v });
  };
  const make = (cmd, item, items, v) => run(featurePanel(cmd, { item, items, edit: false, orientation: 0 }), v);
  const line = (x1, y1, x2, y2, id) => ({ kind: "line", x1, y1, x2, y2, id });
  const sketch = (name, plane, entities, more) => ({ type: "Sketch", name, plane, planeOffset: 0, entities, ...more });
  const holed = (f, r = 4, x = 20, y = 10) => ({ ...f, ops: [{ cut: true, item: { type: "Cylinder", radius: r, height: 20, x, y: 0, z: y, rx: 0, ry: 0, rz: 0 } }] });

  for (const type of [0, 1, 2])
    check("closed corner type " + type, () => {
      const f = make("Closed Corner", tray, [tray], { type }).items[0];
      solid(f);
      const s = size(f);
      near(s.x, 100); near(s.z, 70); near(s.y, 25);
      assert.ok(volume(f) > volume(tray) + 4 * 21.5 * 1.5);
      solid({ ...f, flat: true });
      near(size({ ...f, flat: true }).x, size({ ...tray, flat: true }).x);
    });
  check("a corner gap leaves the flanges apart", () => {
    const at = (gap) => volume(make("Closed Corner", tray, [tray], { type: 1, gap }).items[0]);
    near(at(0.1) - at(0.6), 4 * 0.5 * 1.5 * 21.5, 0.05);
  });
  check("cross break marks the base and a flange without changing the solid", () => {
    let f = make("Cross-Break", tray, [tray]).items[0];
    f = make("Cross-Break", f, [f], { face: 1 }).items[0];
    assert.equal(f.breaks.length, 2);
    near(volume(f), volume(tray));
    assert.equal(sheetLayout(f).breaks.length, 4);
    assert.match(flatDXF(f), /CROSS_BREAK/);
  });

  const flatOf = (f) => { const d = { items: [structuredClone(f)] }; markSheets(d); return { ...d.items[0], flat: true }; };
  check("a hole in the web survives flattening", () => {
    const f = holed(tray), flat = flatOf(f);
    solid(flat);
    near(volume({ ...tray, flat: true }) - volume(flat), volume(tray) - volume(f), 0.05);
    const p = flatPattern(flat, geometry);
    assert.equal(p.holes.length, 1);
    assert.match(flatDXF(flat, p), /CIRCLE/);
    near(size(flat).x, size({ ...tray, flat: true }).x);
  });
  for (const type of [0, 1, 2])
    check("closed corners " + type + " flatten after a cut", () => {
      const f = make("Closed Corner", tray, [tray], { type }).items[0], flat = flatOf(holed(f));
      solid(flat);
      near(volume({ ...f, flat: true }) - volume(flat), volume(tray) - volume(holed(tray)), 0.05);
      assert.equal(flatPattern(flat, geometry).holes.length, 1);
    });
  check("miter flanges flatten after a cut", () => {
    const sk = sketch("Sketch1", "Front", [line(50, 0, 50, 20), line(50, 20, 40, 20)]), base = sheet([null, null, null, null]);
    for (const gap of [0.25, 2]) {
      const f = make("Miter Flange", sk, [base, sk], { miter0: true, miter1: true, miter2: true, miter3: true, gap }).items[0];
      const flat = flatOf(holed(f));
      solid(flat);
      near(volume({ ...f, flat: true }) - volume(flat), volume(tray) - volume(holed(tray)), 3);
      near(size(flat).x, size({ ...f, flat: true }).x, 0.01);
    }
  });
  check("a cut across a bend develops with the allowance", () => {
    const slot = { cut: true, item: { type: "Block", width: 40, height: 20, depth: 10, x: 50, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
    const one = sheet([null, bend(), null, null]), flat = flatOf({ ...one, ops: [slot] });
    solid(flat);
    // From x = 30 to the bend, all of the bend, and up to height 10.
    const length = 100 - 3.5 - 80 + allowance(one, one.bends[1]) + 10 - 3.5;
    near(volume({ ...one, flat: true }) - volume(flat), 1.5 * 10 * length, 0.2);
    assert.ok(flatPattern(flat, geometry).holes.length + 0 === 1);
  });
  check("a cut made on the flat pattern stays there", () => {
    const f = { ...sheet([null, bend(), null, null]), flat: true };
    const cut = holed(f), d = { items: [cut] };
    markSheets(d);
    assert.ok(volume(cut) < volume(f));
    near(volume({ ...cut, flat: false }), volume({ ...f, flat: false }));
  });
  check("a jogged sheet with a hole flattens", () => {
    const f = { ...sheet([null, null, null, null]), folds: [{ kind: "jog", line: [0, -35, 0, 35], angle: 90, offset: 10, measure: 0, stretch: true, position: 0 }] };
    const flat = flatOf(holed(f, 4, -30, 0));
    solid(flat);
    near(size(flat).x, size({ ...f, flat: true }).x, 0.01);
    near(volume({ ...f, flat: true }) - volume(flat), volume(f) - volume(holed(f, 4, -30, 0)), 0.1);
  });

  const feature = (cmd, f, opts, v, pick) => {
    const panel = sheetFeaturePanel(cmd, f, { name: cmd + "1", items: [], thickness: f.thickness, ...opts });
    pick?.(panel);
    return run(panel, v).items[0];
  };
  check("rip opens the corner of a shelled box", () => {
    const box = { type: "Block", width: 60, height: 40, depth: 50, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, shell: 2, opening: 2 };
    const g = geometry(box), edge = blendTargets(g).targets.find((e) => e.straight && Math.abs(e.a.x - 30) < 1e-3 && Math.abs(e.b.x - 30) < 1e-3 && Math.abs(e.a.z - 25) < 1e-3 && Math.abs(e.b.z - 25) < 1e-3);
    assert.ok(edge, "no corner edge");
    for (const direction of [0, 1, 2]) {
      const f = feature("Rip", box, {}, { direction, gap: 0.5 }, (p) => p.pickReference({ item: box, edge }));
      solid(f);
      const lost = volume(box) - volume(f);
      if (direction) assert.ok(lost > 30 && lost < 60, String(lost));
      else assert.ok(lost > 2 * 2 * 36, String(lost));
    }
  });
  const ring = sketch("Sketch1", "Top", [{ kind: "circle", cx: 0, cy: 0, r: 20 }, { kind: "circle", cx: 0, cy: 0, r: 10 }, line(-20, 0, 20, 0), line(0, -20, 0, 20)]);
  check("vent leaves ribs and spars", () => {
    const f = feature("Vent", tray, { items: [ring], selected: ring });
    solid(f);
    const open = (volume(tray) - volume(f)) / 1.5;
    // Ribs 2 wide along two diameters and a spar 2 wide at radius 10.
    const expected = Math.PI * (400 - (121 - 81)) - 2 * 2 * 40 + 4 + 4 * 2 * 2;
    near(open, expected, 8);
    assert.equal(flatPattern(flatOf(f), geometry).holes.length, 8);
    assert.ok(volume(feature("Vent", tray, { items: [ring], selected: ring }, { fill: true })) > volume(f));
  });
  const top = { matrix: new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 1.5, 0).toArray() };
  for (const kind of [0, 1, 2, 3, 4, 5])
    for (const flip of [false, true])
      check("forming tool " + kind + (flip ? " flipped" : ""), () => {
        const f = feature("Forming Tool", tray, { face: { support: top, point: new T.Vector3(10, 1.5, 5) } }, { kind, flip });
        solid(f);
        const g = geometry(f); g.computeBoundingBox();
        if (!flip) near(g.boundingBox.min.y, -3, 0.01);
        else near(g.boundingBox.max.y, 25, 0.01);
        assert.equal(flatPattern(flatOf(f), geometry).forms.length, 1);
        near(volume(flatOf(f)), volume({ ...tray, flat: true }), 0.01);
      });

  // --- Following sketches ---
  const edited = (items, fn) => {
    const doc = { items };
    for (const f of items) featureId(doc, f);
    // Snapshots carry the id of their sketch, as a commit does.
    for (const f of items) for (const d of [f.drive, f.miterDrive, ...(f.folds || []).map((b) => b.drive)]) if (d) d.sketch.cadId = items.find((s) => s.name === d.sketch.name).cadId;
    const before = JSON.stringify(doc);
    fn(doc);
    updateFeatures(doc, before);
    return doc.items.find((f) => f.type === "SheetMetal");
  };
  check("a jog follows its line", () => {
    const sk = sketch("Sketch1", "Top", [line(20, -35, 20, 35, 1)]), base = sheet([null, null, null, null]);
    const f = make("Jog", sk, [base, sk]).items[0];
    const g = edited([f, sk], () => { sk.entities[0].x1 = sk.entities[0].x2 = 5; });
    near(Math.abs(g.folds[0].line[0]), 5);
    const lost = edited([sk, structuredClone(f)], () => { sk.entities = []; });
    assert.match(lost.driveError, /no longer on the sheet/);
  });
  check("a miter profile follows its sketch", () => {
    const sk = sketch("Sketch1", "Front", [line(50, 0, 50, 20), line(50, 20, 40, 20)]), base = sheet([null, null, null, null]);
    const f = make("Miter Flange", sk, [base, sk], { miter0: true }).items[0];
    const g = edited([sk, f], () => { sk.entities[0].y2 = sk.entities[1].y1 = sk.entities[1].y2 = 30; });
    near(g.bends[0].length, 30); near(g.bends[1].length, 30);
  });
  check("a base flange follows its rectangle and keeps added flanges", () => {
    const sk = sketch("Sketch1", "Top", [{ kind: "rect", x1: 0, y1: 0, x2: 80, y2: 50 }]);
    const f = { ...make("Base Flange/Tab", sk, [sk]).items[0], name: "Base-Flange1" };
    f.bends = [null, bend(), null, null];
    const g = edited([sk, f], () => { sk.entities[0].x2 = 120; });
    near(g.width, 120); assert.ok(g.bends[1]);
  });
  check("a bent base flange follows its open profile", () => {
    const sk = sketch("Sketch1", "Front", [line(0, 30, 0, 0), line(0, 0, 60, 0)]);
    const f = { ...make("Base Flange/Tab", sk, [sk]).items[0], name: "Base-Flange1" };
    const g = edited([sk, f], () => { sk.entities[1].x2 = 90; });
    near(size(g).x, 90); near(size(g).y, 30);
  });
  check("a converted block follows the block", () => {
    const block = { type: "Block", name: "Block1", width: 60, height: 20, depth: 40, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
    const f = { ...make("Convert to Sheet Metal", block, [block]).items[0], name: "Base-Flange1" };
    const g = edited([block, f], () => { block.width = 80; block.height = 30; });
    near(size(g).x, 80); near(size(g).y, 30);
  });
  console.log("Sheet feature checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
