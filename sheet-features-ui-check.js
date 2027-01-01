import assert from "node:assert/strict";
import { chromium } from "playwright";

// Use the newer Sheet Metal and Weldments commands the way a person does.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const cmd = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const status = () => p.textContent("#prop-form .work-status");
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" });
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await status());
    await p.click("#prop-form .pm-ok");
  };
  const open = async (items, name = "Sheet Metal") => {
    await p.locator("#file").evaluate((e) => (e.dataset.mode = "Open"));
    await p.locator("#file").setInputFiles({
      name: "Part.scadweb", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name: "Part", docType: "Part", items: items.map((f) => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...f })) })),
    });
    await p.waitForFunction((n) => JSON.parse(localStorage.cad1).items.length === n, items.length);
    await tab(name);
  };
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const sketch = (name, plane, entities, more) => ({ type: "Sketch", name, plane, planeOffset: 0, entities, ...more });
  const base = { type: "SheetMetal", command: "Base Flange/Tab", name: "Base-Flange1", width: 100, depth: 70, orientation: 0, side: 1, flat: false, thickness: 1.5, radius: 2, kFactor: 0.5, bends: [null, null, null, null] };
  const row = (text) => p.locator("#tree .tree-btn", { hasText: text }).first();

  const bend = () => ({ length: 25, angle: 90, reverse: false, measure: "outer", position: "inside" });
  const tray = { ...base, bends: [bend(), bend(), bend(), bend()] };
  const circle = (r, cx = 0) => ({ kind: "circle", cx, cy: 0, r });
  await open([tray, sketch("Sketch1", "Top", [circle(15), line(-15, 0, 15, 0)])]);
  await row("Base-Flange1").click();
  await cmd("Closed Corner");
  await field("type").selectOption({ label: "Overlap" });
  await ok();
  let d = await doc();
  assert.equal(Object.keys(d.items[0].corners).length, 4);
  await shot("corners");
  // Each corner row opens the command with the saved values.
  await row("Closed Corner (Front / Right)").click();
  assert.equal(await field("type").inputValue(), "1");
  await field("corner0").uncheck();
  await ok();
  assert.equal(Object.keys((await doc()).items[0].corners).length, 3);

  await cmd("Cross-Break");
  await ok();
  await row("Cross Break1").click();
  assert.equal(await field("which").inputValue(), "1");
  await field("angle").fill("2");
  await ok();
  assert.equal((await doc()).items[0].breaks[0].angle, 2);

  await row("Sketch1").click();
  await cmd("Vent");
  await ok();
  d = await doc();
  assert.equal(d.items[0].ops[0].item.type, "VentFeature");
  assert.ok(d.items[1].hidden);
  await row("Vent1").click();
  await field("ribWidth").fill("4");
  await ok();
  assert.equal((await doc()).items[0].ops[0].item.ribWidth, 4);

  // The forming tool lands where the face is clicked.
  await row("Base-Flange1").click();
  await p.click('#tabs [data-act="Sheet Metal"]');
  await p.evaluate(() => document.querySelector('[data-act="Top"]')?.click());
  await cmd("Forming Tool");
  const view = await p.locator("#c, canvas").first().boundingBox();
  await p.mouse.click(view.x + view.width / 2 + 200, view.y + view.height / 2);
  await field("kind").selectOption({ label: "Louver" });
  assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await status());
  await field("x").fill("32");
  await field("y").fill("0");
  await ok();
  assert.equal((await doc()).items[0].ops[1].item.kind, 3);
  await shot("vent-form");

  await row("Base-Flange1").click();
  await cmd("Flatten");
  d = await doc();
  assert.ok(d.items[0].flat);
  assert.ok(!(await p.textContent("#tree")).includes("⚠"));
  await shot("flat");
  const saved = p.waitForEvent("download");
  await cmd("Export Flat DXF");
  const dxf = (await import("node:fs")).readFileSync(await (await saved).path(), "utf8");
  assert.match(dxf, /CROSS_BREAK/);
  assert.match(dxf, /FORM/);

  // A jog follows its line after the sketch is edited.
  await open([base, sketch("Sketch1", "Top", [{ ...line(20, -35, 20, 35), id: 1 }])]);
  await row("Sketch1").click();
  await cmd("Jog");
  await ok();
  d = await doc();
  assert.equal(d.items[0].folds[0].drive.sketch.cadId, d.items[1].cadId);

  // Rip the corner of a shelled block.
  await open([{ type: "Block", name: "Box", width: 60, height: 40, depth: 50, shell: 2, opening: 2 }]);
  await row("Box").click();
  await p.evaluate(() => document.querySelector('[data-act="Isometric"]')?.click());
  await cmd("Rip");
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await shot("rip");
  assert.deepEqual(errors, []);
  console.log("Sheet feature UI checks passed");
} finally {
  await browser.close();
}
