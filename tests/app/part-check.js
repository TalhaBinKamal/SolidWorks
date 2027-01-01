import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";
import { chromium } from "playwright";
import { partTabs, flyouts } from "../../src/ui/partRibbon.js";
import { readFile } from "node:fs/promises";
const near = (a, b, eps = 1e-5) =>
  assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { massProperties, geometry } = await server.ssrLoadModule("/src/features/model.js");
  const { principalMoments, sectionProperties, checkGeometry } =
    await server.ssrLoadModule("/src/evaluate/evaluationReports.js");
  const { sliceMesh } = await server.ssrLoadModule("/src/geometry/section.js");
  const { solveSketch, extractSketchShapes } =
    await server.ssrLoadModule("/src/sketch/sketcher.js");
  const { windowSelection, sketchIssues } = await server.ssrLoadModule(
    "/src/sketch/sketchInteraction.js",
  );
  const { featureId, linkInstance, updateFeatures } =
    await server.ssrLoadModule("/src/features/featureLinks.js");
  const { patternPanel } = await server.ssrLoadModule("/src/features/modifiers.js");
  const { sketchTools, construct, trace, segment } =
    await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { entityEditor } = await server.ssrLoadModule("/src/sketch/sketchInteraction.js");
  for (const tool of Object.keys(sketchTools)) {
    const controls = [
      [0, 0],
      [20, 0],
      [10, 10],
      [23, 0],
    ];
    if (tool === "3 Point Arc Slot") controls[3] = [22, 0];
    const entity = construct(tool, controls, {
      entities: [segment([0, -15], [0, 0])],
    });
    entity.id = "e5";
    const profile = {
      type: "Sketch",
      entities: [entity],
      relations: [],
      dimensions: [],
    };
    const panel = entityEditor(profile, entity.id, {
      factor: 1 / 25.4,
      len: "in",
    });
    const edited = panel.plan(
      Object.fromEntries(
        Object.entries(panel.fields).map(([k, spec]) => [k, spec.value]),
      ),
    );
    const out = trace(edited.entities[0]);
    const original = trace(entity);
    assert.equal(out.length, original.length, tool);
    out.forEach(([x, y], i) => {
      near(x, original[i][0]);
      near(y, original[i][1]);
    });
  }
  const box = new T.BoxGeometry(60, 40, 30);
  const report = massProperties([
    new T.Mesh(box.clone().rotateZ(0.71).translate(200, 30, -10)),
  ]);
  const principal = principalMoments(report.inertia);
  for (const [i, d] of [2500, 4500, 5200].entries()) {
    near(principal[i].moment / report.massGrams, d / 12, 0.001);
    const { axis, moment } = principal[i];
    report.inertia.forEach((r, k) =>
      near(
        r.reduce((n, x, i) => n + x * axis[i], 0),
        moment * axis[k],
      ),
    );
  }
  near(report.centerOfMass.x, 200);
  near(report.centerOfMass.z, -10);
  assert.equal(checkGeometry(box).open, 0);
  assert.equal(checkGeometry(new T.PlaneGeometry(50, 50)).open, 4);
  const cut = sliceMesh(new T.Mesh(box), new T.Matrix4());
  const inner = sliceMesh(
    new T.Mesh(new T.BoxGeometry(12, 10, 40)),
    new T.Matrix4(),
  );
  const section = sectionProperties([
    ...cut.loops,
    { ...inner.loops[0], depth: 1 },
  ]);
  near(section.area, 60 * 40 - 120);
  near(section.perimeter, 244);
  near(section.ix, (60 * 40 ** 3 - 12 * 10 ** 3) / 12);
  near(section.iy, (40 * 60 ** 3 - 10 * 12 ** 3) / 12);
  near(section.center.length(), 0);
  const points = [
    [0, 0],
    [30, 0],
    [30, 20],
    [0, 20],
  ];
  const entities = points.map(([x1, y1], i) => {
    const [x2, y2] = points[(i + 1) % 4];
    return { kind: "line", id: "e" + i, x1, y1, x2, y2 };
  });
  const sk = {
    type: "Sketch",
    entities,
    dimensions: [{ kind: "lineLength", entityId: "e0", value: 45 }],
    relations: entities.flatMap(({ id }, i) => [
      { type: i % 2 ? "Vertical" : "Horizontal", a: id },
      { type: "Coincident", a: id, b: "e" + ((i + 1) % 4), endA: 2, endB: 1 },
    ]),
  };
  solveSketch(sk);
  near(sk.entities[1].x2, 45);
  assert.equal(extractSketchShapes(sk).length, 1);
  assert.equal(sketchIssues(sk).size, 0);
  assert.deepEqual(windowSelection(entities, [-1, -1], [46, 1]), ["e0"]);
  assert.deepEqual(windowSelection(entities, [22, -2], [21, 21]), ["e0", "e2"]);
  assert.ok(
    sketchIssues({ entities: [...entities, entities[0]] }).has(
      "Overlapping segments",
    ),
  );
  const { offsetChain } = await server.ssrLoadModule("/src/sketch/sketchEdits.js");
  assert.deepEqual(offsetChain(points, 3), [
    [-3, -3],
    [33, -3],
    [33, 23],
    [-3, 23],
  ]);
  assert.throws(() => offsetChain(points, -12), /offset/);
  const block = { type: "Block", width: 40, height: 50, depth: 60 };
  const bore = { type: "Cylinder", radius: 5, height: 12, throughHole: true };
  const mass = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  near(
    mass({ ...block, ops: [{ cut: true, item: bore }] }),
    mass(block) - mass({ ...bore, height: 50 }),
    0.01,
  );
  const slot = {
    type: "Sketch",
    entities: [{ kind: "rect", id: "r", x1: -5, y1: -5, x2: 5, y2: 5 }],
    depth: 8,
    endCondition: "Through All - Both",
  };
  near(
    mass({ ...block, ops: [{ cut: true, item: slot }] }),
    mass(block) - 6000,
    0.01,
  );
  const seed = {
    type: "Block",
    name: "Block1",
    width: 20,
    height: 30,
    depth: 40,
  };
  const doc = { items: [seed] };
  const input = structuredClone(sk);
  doc.items.push(input);
  featureId(doc, input);
  const form = { type: "Form", sections: [structuredClone(input)] };
  doc.items.push(form);
  const panel = patternPanel("Linear Pattern", seed, new T.Vector3(20, 30, 40));
  const [child] = panel.plan({ axis: 0, spacing: 50, count: 2, rows: 1 }).items;
  linkInstance(doc, seed, child, "Linear Pattern");
  doc.items.push(child);
  const before = JSON.stringify(doc);
  seed.height = 60;
  input.entities[0].x2 = 59;
  updateFeatures(doc, before);
  near(form.sections[0].entities[0].x2, 59);
  near(child.height, 60);
  near(child.x, 50);
  near(massProperties([new T.Mesh(geometry(child))]).volumeMm3, 48000);
  const beforeDetach = JSON.stringify(doc);
  child.height = 15;
  updateFeatures(doc, beforeDetach);
  assert.equal(child.instance, undefined);
  console.log(
    "Inertia, section holes, geometry checks, line joints, directional selection and linked rebuilds passed.",
  );
} finally {
  await server.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    hasTouch: true,
  });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("THREE."))
      errors.push(m.text());
  });
  p.setDefaultTimeout(9000);
  const command = (n) =>
    p
      .locator('[data-act="' + n + '"]')
      .first()
      .click();
  const field = (k) => p.locator('#prop-form [name="' + k + '"]');
  const ok = async () => {
    assert.equal(
      await p.isDisabled("#prop-form .pm-ok"),
      false,
      await p.textContent("#prop-form"),
    );
    await p.click("#prop-form .pm-ok");
  };
  const more = async (a, b) => {
    await p.click('[data-tools="' + a + '"]');
    await p.click('#menu [data-act="' + b + '"]');
  };
  const blank = async () => {
    await command("New");
    await p.click("#modal .primary");
  };
  const items = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  const esc = () => p.keyboard.press("Escape");
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const box = await p.locator("#gl").boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const at = (a, b) => p.mouse.click(x + a * 4, y - b * 4);
  await command("Block");
  await field("width").focus();
  await p.keyboard.press("=");
  await p.fill(".pm-expression input", "(5 + 1)cm");
  await p.keyboard.press("Enter");
  assert.equal(await field("width").inputValue(), "60");
  await ok();
  await command("Evaluate");
  await command("Mass Properties");
  assert.match(await p.textContent("#report-values"), /72000.00 mm³/);
  await p.selectOption("#report-digits", "4");
  await p.selectOption("#report-units", "1");
  assert.match(await p.textContent("#report-values"), /lb·in²/);
  const download = p.waitForEvent("download");
  await p.click("#report-csv");
  assert.match(
    await readFile(await (await download).path(), "utf8"),
    /Principal moment P3/,
  );
  await esc();
  await command("Check Geometry");
  assert.match(await p.textContent("#report-values"), /Unmatched edges0/);
  await esc();
  await command("Section View");
  await ok();
  await command("Section Properties");
  assert.match(await p.textContent("#report-values"), /2400.00 mm²/);
  await esc();
  await command("Section View");
  await more("Zebra Stripes", "Zebra Settings");
  await field("direction").fill("45");
  await ok();
  await command("Zebra Stripes");
  await command("Wireframe");
  await command("Wireframe");
  await command("Features");
  await p.keyboard.press("Control+1");
  await p.mouse.click(x, y);
  await command("Face Sketch");
  await more("Convert Entities", "Convert Selected Edges");
  await field("loop").check();
  await p.mouse.click(
    x,
    y - 0.68 * Math.min(box.width / 60, box.height / 40) * 20,
  );
  assert.equal(await p.locator("#prop-form .blend-list button").count(), 4);
  await ok();
  assert.equal((await items()).at(-1).entities.length, 4);
  await command("Cancel Sketch");
  await command("Features");
  await command("Hole Wizard");
  await field("holeType").selectOption("1");
  await ok();
  assert.equal((await items())[0].ops.length, 2);
  await command("hole:0:0");
  await field("holeType").selectOption("3");
  await field("cboreDepth").fill("12");
  await ok();
  assert.equal((await items())[0].ops.length, 1);
  near((await items())[0].ops[0].item.height, 12.01);
  await command("Undo");
  assert.equal((await items())[0].ops.length, 2);
  await blank();
  await command("Block");
  await ok();
  await command("Linear Pattern");
  await field("count").fill("2");
  await ok();
  await command("id0");
  await command("Edit Feature");
  await field("width").fill("51");
  await ok();
  assert.deepEqual(
    (await items()).map((f) => f.width),
    [51, 51],
  );
  await p.reload();
  await p.click("#startup-picker [data-recent]");
  await p.waitForSelector('[data-act="id0"]');
  await command("id0");
  await command("Edit Feature");
  await field("width").fill("49");
  await ok();
  assert.equal((await items())[1].width, 49);
  await blank();
  await command("Sketch");
  await command("Rectangle");
  await at(0, 0);
  await at(-40, -20);
  const rect = (await items())[0].entities[0];
  near(rect.x1, -40);
  near(rect.y1, -20);
  await command("Line");
  await at(20, 20);
  await p.keyboard.type("30");
  await p.keyboard.press("Tab");
  await p.keyboard.type("90");
  await p.keyboard.press("Enter");
  near((await items())[0].entities[1].y2, 50);
  await esc();
  await p.mouse.dblclick(x + 80, y - 140);
  assert.equal(await field("x1").inputValue(), "20");
  await esc();
  await p.mouse.move(x - 180, y - 10);
  await p.mouse.down();
  await p.mouse.move(x + 20, y + 95, { steps: 5 });
  await p.mouse.up();
  await more("Move Entities", "Copy Entities");
  assert.equal(await p.locator(".blend-list button").count(), 1);
  assert.match(await p.textContent(".blend-list"), /Rect/);
  await esc();
  await command("Check Sketch for Feature");
  assert.match(await p.textContent("#modal"), /Open endpoints/);
  await esc();
  await command("Evaluate");
  await command("Section Properties");
  assert.match(await p.textContent("#report-values"), /800.00 mm²/);
  await esc();
  await command("Sketch");
  await command("Exit Sketch");
  await blank();
  await command("Sketch");
  await command("Circle");
  await at(0, 0);
  await at(15, 0);
  await command("Exit Sketch");
  await command("Lofted Boss/Base");
  await ok();
  await command("Edit Sketch");
  const draft = await p.locator("#draft").boundingBox();
  await p.mouse.dblclick(
    draft.x + draft.width / 2 + 60,
    draft.y + draft.height / 2,
  );
  await field("r").fill("18");
  await ok();
  await command("Exit Sketch");
  near((await items())[1].sections[0].entities[0].r, 18);
  await command("Undo");
  near((await items())[1].sections[0].entities[0].r, 15);
  const commands = new Set();
  for (const [name, buttons] of Object.entries(partTabs)) {
    await p.click('#tabs [data-act="' + name + '"]');
    for (const button of new Set(buttons.flat())) {
      if (button === "|") continue;
      assert.ok(
        await p.isVisible('#ribbon [data-act="' + button + '"]'),
        button,
      );
      commands.add(button);
      if (!flyouts[button]) continue;
      await p.click('#ribbon [data-tools="' + button + '"]');
      const entries = await p
        .locator("#menu [data-act]")
        .evaluateAll((nodes) => nodes.map((b) => b.dataset.act));
      assert.deepEqual(entries, flyouts[button], button);
      entries.forEach((cmd) => commands.add(cmd));
      await p.click('#tabs [data-act="' + name + '"]');
    }
  }
  console.log(
    commands.size +
      " distinct ribbon and flyout entries available across three tabs.",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Evaluate reports, CSV, stripes, group hole editing, reload, expressions, sketch sizing and window selection passed.",
  );
} finally {
  await browser.close();
}
