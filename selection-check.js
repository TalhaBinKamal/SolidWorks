import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "playwright";
import * as T from "three";

const near = (a, b, tol = 0.001) =>
  assert.ok(Math.abs(a - b) < tol, a + " vs " + b);
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
});
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/model.js");
  const { bodyPanel } = await server.ssrLoadModule("/bodyCommands.js");
  const { patternPanel } = await server.ssrLoadModule("/modifiers.js");
  const { editPanel } = await server.ssrLoadModule("/sketchEdits.js");
  const { contourControls } = await server.ssrLoadModule("/extrusion.js");
  const { extractSketchShapes } = await server.ssrLoadModule("/sketcher.js");
  const box = { type: "Block", name: "Base", width: 60, height: 40, depth: 30 };
  const other = { ...box, name: "Tool", x: 40 };
  const bounds = (f) =>
    new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  const vector = (x, y, z) => new T.Vector3(x, y, z);
  const axis = (a, b) => ({ edge: { straight: true, a, b } });
  const face = (pos, angle = 0) => ({
    matrix: new T.Matrix4().makeRotationY(angle).setPosition(pos).toArray(),
  });
  for (const [cmd, expected] of [
    ["Combine", 120000],
    ["Subtract", 48000],
  ]) {
    const panel = bodyPanel(cmd, [box, other], box, bounds);
    assert.equal(panel.pickReference({ item: other }, { choosing: 1 }).tool, 1);
    const result = panel.plan({ body: 0, tool: 1 });
    assert.equal(result.consume, other);
    near(volume(result.items[0]), expected);
    assert.ok(!box.ops);
  }
  const child = {
    ...box,
    ops: [
      { cut: true, item: { type: "Cylinder", radius: 4, height: 50, x: 10 } },
    ],
  };
  const move = bodyPanel("Move/Copy", [child], child, bounds);
  const moved = move.plan({
    body: 0,
    mode: 1,
    x: 50,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 90,
  }).items[0];
  near(moved.ops[0].item.x, 50);
  near(moved.ops[0].item.y, 10);
  near(volume(child), volume(moved), 0.01);
  const mate = bodyPanel("Mate", [box, other], box, bounds);
  mate.pickReference(
    { item: box, support: face(vector(0, 0, 15)) },
    { choosing: 0 },
  );
  mate.pickReference(
    { item: other, support: face(vector(70, 0, 0), Math.PI / 2) },
    { choosing: 1 },
  );
  const placed = mate.plan({ body: 0, tool: 1, align: 3, offset: 5 }).items[0];
  near(bounds(placed).min.x, 75);
  const pattern = (cmd) => patternPanel(cmd, box, vector(60, 40, 30));
  const linear = pattern("Linear Pattern");
  const dir = linear.pickReference(axis(vector(0, 0, 0), vector(4, 3, 0)), {
    picking: 0,
  });
  const [copy] = linear.plan({ ...dir, spacing: 100, count: 2, rows: 1 }).items;
  near(copy.x, 80);
  near(copy.y, 60);
  const circular = pattern("Circular Pattern");
  const ref = circular.pickReference({
    edge: { ring: { normal: vector(0, 0, 1), center: vector(50, 0, 0) } },
  });
  near(circular.plan({ ...ref, count: 2, angle: 360 }).items[0].x, 100);
  const mirror = pattern("Mirror");
  const plane = mirror.pickReference({
    support: face(vector(30, 0, 0), Math.PI / 2),
  });
  near(bounds(mirror.plan(plane).items[0]).min.x, 30);
  const sketch = {
    type: "Sketch",
    entities: [-16, 16].map((cx, i) => ({
      id: "e" + i,
      kind: "circle",
      cx,
      cy: 0,
      r: 5 + i,
    })),
    relations: [],
    dimensions: [],
  };
  const controls = contourControls(
    sketch,
    extractSketchShapes(sketch),
    new T.Matrix4(),
  );
  const fields = {
    region0: { checked: true },
    region1: { checked: true },
    pickContours: { checked: true },
  };
  assert.ok(
    controls.pick(new T.Ray(vector(-16, 0, 20), vector(0, 0, -1)), {
      elements: fields,
      oninput() {},
    }),
  );
  const indices = controls.indices({
    region0: fields.region0.checked,
    region1: fields.region1.checked,
  });
  near(
    volume({ ...sketch, depth: 20, contours: indices }),
    Math.PI * 25 * 20,
    2,
  );
  assert.throws(
    () => geometry({ ...sketch, depth: 20, contours: [] }),
    /contour/,
  );
  const panel = editPanel("Add Relation", sketch, ["e0", "e1"], { factor: 1 });
  const equal = panel.plan({ rel: panel.fields.rel.options.indexOf("Equal") });
  assert.equal(equal.entities[1].r, 5);
  assert.equal(sketch.entities[1].r, 6);
  console.log(
    "Body transforms, booleans, planar mates, picked pattern directions, contour volume and relations passed.",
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
  p.setDefaultTimeout(10000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const click = (n) =>
    p
      .locator('[data-act="' + n + '"]')
      .first()
      .click();
  const more = async (a, b) => {
    await p.click('[data-tools="' + a + '"]');
    await p.click('#menu [data-act="' + b + '"]');
  };
  const ok = async () => {
    assert.ok(
      !(await p.isDisabled("#prop-form .pm-ok")),
      await p.textContent("#prop-form"),
    );
    await p.click("#prop-form .pm-ok");
  };
  const cancel = () => p.click("#prop-form .pm-cancel");
  const state = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const field = (name) => p.locator('#prop-form [name="' + name + '"]');
  const box = await p.locator("#gl").boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const center = () => p.mouse.click(x, y);
  const sketch = (a, b) => p.mouse.click(x + a * 4, y - b * 4);
  await click("Block");
  await ok();
  await p.keyboard.press("Control+1");
  await click("Hole Wizard");
  await center();
  assert.ok((await p.textContent("#prop-form")).includes("Face X"));
  await field("multi").check();
  await p.touchscreen.tap(x + 80, y);
  await ok();
  const holes = (await state()).items[0].ops;
  assert.equal(holes.length, 2);
  near(holes[0].item.support.matrix[6], 1);
  await click("Undo");
  await click("id0");
  await p.keyboard.press("Control+1");
  await click("Reference Plane");
  await center();
  assert.equal(await field("base").inputValue(), "3");
  await field("offset").fill("10");
  await ok();
  near((await state()).planes[0].support.matrix[14], 25);
  await click("plane:Plane1");
  await click("Sketch");
  await click("Circle");
  await center();
  await p.mouse.click(x + 45, y);
  await click("Extruded Boss/Base");
  await field("endCondition").selectOption({ label: "Up to Surface" });
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await center();
  await ok();
  const end = (await state()).items[1];
  near(end.depth, 10);
  assert.equal(end.reverse, true);
  await click("New");
  await p.click("#modal .primary");
  await click("Sketch");
  await click("Circle");
  await sketch(-20, 0);
  await sketch(-10, 0);
  await sketch(20, 0);
  await sketch(25, 0);
  await click("Add Relation");
  await p.click(".blend-clear");
  await sketch(-10, 0);
  await sketch(25, 0);
  await field("rel").selectOption({ label: "Equal" });
  await ok();
  assert.equal((await state()).items[0].entities[1].r, 10);
  await click("Extruded Boss/Base");
  await field("region1").uncheck();
  await ok();
  assert.deepEqual((await state()).items[0].contours, [0]);
  await click("Move/Copy");
  await field("mode").selectOption("1");
  await field("x").fill("10");
  await ok();
  assert.equal((await state()).items.length, 2);
  await click("Combine");
  await cancel();
  assert.equal((await state()).items.length, 2);
  await click("Combine");
  await ok();
  assert.equal((await state()).items[0].ops.length, 1);
  await click("Undo");
  await click("id0");
  await more("Linear Pattern", "Mirror");
  await p.click("#fly-toggle");
  await p.click('#flyout-tree [data-act="pick-plane:0"]');
  assert.equal(await field("plane").inputValue(), "3");
  await cancel();
  await p.mouse.click(box.x + box.width - 80, box.y + box.height - 40);
  await click("Shell");
  assert.equal(await field("body").inputValue(), "0");
  await p.click('#flyout-tree [data-act="id0"]');
  assert.equal(await field("opening").inputValue(), "1");
  await cancel();
  await click("New");
  await p.click("#modal .primary");
  await click("Sketch");
  await click("Rectangle");
  await sketch(-15, -15);
  await sketch(15, 15);
  await click("Exit Sketch");
  await p.mouse.click(box.x + box.width - 80, box.y + box.height - 40);
  await click("Extruded Boss/Base");
  await click("id0");
  await ok();
  near((await state()).items[0].depth, 25);
  assert.deepEqual(errors, []);
  console.log(
    "Command-first Hole Wizard, touch positions, offset plane, end face, sketch relations, body selection and undo passed.",
  );
} finally {
  await browser.close();
}
