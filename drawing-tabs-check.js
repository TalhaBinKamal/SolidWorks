import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    deviceScaleFactor: 0.5,
    viewport: { width: 1360, height: 850 },
  });
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await p.addInitScript(() => {
    window.print = () =>
      (window.printed = document.querySelector("#print-sheet")?.naturalWidth);
  });
  await p.goto(process.env.URL || "http://localhost:5173");
  const click = (s) =>
    p
      .locator(s)
      .first()
      .evaluate((el) => el.click());
  await click("#sp-ok");
  await click('#ribbon [data-act="Block"]');
  await click("#prop-form .pm-ok");
  await click('#modes [data-act="2D Drawing"]');
  const pending = new Set();
  let current;
  async function tab(name) {
    current = name;
    await click('#tabs [data-act="' + name + '"]');
  }
  for (const name of await p
    .locator("#tabs [data-act]")
    .evaluateAll((bs) => bs.map((b) => b.dataset.act))) {
    await tab(name);
    for (const action of await p
      .locator("#ribbon [data-act]")
      .evaluateAll((bs) => bs.map((b) => b.dataset.act)))
      pending.add(name + "/" + action);
  }
  console.log("Drawing commands", pending.size);
  const sheet = p.locator("#sheet2d");
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const entities = async () => (await doc()).drawing.entities;
  async function tool(name, ...points) {
    console.log(current, name);
    await click('#ribbon [data-act="' + name + '"]');
    pending.delete(current + "/" + name);
    for (const pt of points) {
      const xy = await sheet.evaluate((s, [x, y]) => {
        let v = new DOMPoint(x, y).matrixTransform(s.getScreenCTM());
        return [v.x, v.y];
      }, pt);
      await p.mouse.move(...xy);
      await p.mouse.click(...xy);
    }
  }
  async function draw(name, ...points) {
    const count = (await entities()).length;
    await tool(name, ...points);
    if (name === "Note") await click("dialog[open] .primary");
    const all = await entities();
    assert.equal(all.length, count + 1, name);
    assert.equal(all.at(-1).type, name);
  }
  await tab("Annotation");
  await tool("Delete");
  assert.equal((await doc()).items.length, 1);
  await tab("Sketch");
  await draw("Rectangle", [90, 80], [185, 145]);
  for (const t of ["Sketch", "Annotation", "Evaluate"]) {
    await tab(t);
    await tool("Smart Dimension", [130, 80], [130, 55]);
    await click("#md-ok");
    assert.equal(
      await sheet.locator(".sw-dim text").last().textContent(),
      "95.00",
    );
    await p.keyboard.press("Escape");
  }
  await tool("Measure", [130, 80]);
  assert.equal(await p.textContent('[data-label="Length"] strong'), "95.00 mm");
  await p.keyboard.press("Escape");
  const width = () => sheet.evaluate((s) => s.viewBox.baseVal.width);
  const w = await width();
  await tool("Zoom In");
  assert.ok((await width()) < w);
  await tool("Zoom Out");
  assert.ok(Math.abs((await width()) - w) < 0.01);
  await tool("Zoom In");
  await tool("Zoom to Fit");
  assert.equal(await width(), w);
  await tool("Save As");
  await p.waitForSelector("dialog[open]");
  await p.keyboard.press("Escape");
  await tab("Sketch");
  await tool("Area Hatch", [120, 110]);
  assert.equal((await entities())[0].hatched, true);
  await tool("Select");
  await tab("Annotation");
  await tool("Area Hatch", [120, 110]);
  assert.equal((await entities())[0].hatched, false);
  await tool("Select");
  await tab("Sketch");
  const snap = '#ribbon [data-act="Grid Snap"]';
  const active = await p.getAttribute(snap, "class");
  await tool("Grid Snap");
  assert.notEqual(await p.getAttribute(snap, "class"), active);
  await tool("Grid Snap");
  await draw("Line", [30, 25], [80, 25]);
  await tool("Trim Entities", [55, 25]);
  assert.ok(!(await entities()).some((e) => e.type === "Line"));
  await draw("Hidden Line", [30, 35], [70, 35]);
  await draw("Centerline", [30, 45], [70, 45]);
  await draw("Center Rectangle", [225, 130], [255, 155]);
  await draw("Circle", [240, 70], [255, 70]);
  await draw("3 Point Arc", [30, 190], [60, 170], [80, 190]);
  await draw("Straight Slot", [105, 190], [135, 190]);
  await draw("Polygon", [160, 190], [180, 170], [200, 190], [160, 190]);
  await tool("Select");
  await tab("Annotation");
  await draw("Note", [270, 90]);
  await draw("Balloon", [265, 110], [280, 125]);
  await draw("Centerline", [30, 50], [70, 50]);
  await draw("Center Mark", [240, 70]);
  await draw("Datum Feature", [90, 120]);
  await tool("Select");
  await draw("BOM Table");
  const data = await doc();
  assert.deepEqual(data.drawing.entities.at(-1).rows, [
    ["1", data.customProps.PartNo, data.items[0].name, "1"],
  ]);
  await tool("Delete");
  assert.ok(!(await entities()).some((e) => e.type === "BOM Table"));
  await tab("View Layout");
  // View tools need a model view.
  for (const t of ["Section View", "Detail View"]) {
    const n = (await entities()).length;
    await tool(t, [30, 260], [60, 260]);
    assert.equal((await entities()).length, n, t);
    await p.keyboard.press("Escape");
  }
  await tool("FileProperties");
  await click("#td-close");
  await tool("Standard 3 View");
  const views = async () =>
    (await entities()).filter((e) => e.type === "Model View");
  assert.deepEqual(
    (await views()).map((e) => e.label),
    ["FRONT VIEW", "TOP VIEW", "RIGHT VIEW"],
  );
  await tool("Model View");
  await click("#prop-form .pm-ok");
  const spot = await sheet.evaluate((s) => {
    const v = new DOMPoint(300, 60).matrixTransform(s.getScreenCTM());
    return [v.x, v.y];
  });
  await p.mouse.click(...spot);
  assert.equal((await views()).length, 4);
  for (const v of await views()) assert.ok(v.lines.length >= 4);
  await tool("Print");
  await p.waitForFunction(() => window.printed > 0);
  for (const t of ["View Layout", "Evaluate"]) {
    await tab(t);
    await tool("Sheet Format");
    await click("#prop-form .pm-cancel");
    for (const ext of ["SVG", "PNG"]) {
      const [d] = await Promise.all([
        p.waitForEvent("download"),
        tool("Export " + ext),
      ]);
      const bytes = await readFile(await d.path());
      if (ext === "SVG") assert.match(bytes.toString(), /<svg[\s\S]*<path d="M/);
      else assert.equal(bytes.toString("hex", 0, 8), "89504e470d0a1a0a");
    }
  }
  // drawing-views-check.js, drawing-breaks-check.js and drawing-sheets-check.js
  // use these on real model views.
  const elsewhere = ["Projected View", "Aligned Section", "Alternate Position View", "Add Sheet", "Auxiliary View", "Crop View", "Broken-out Section", "Break", "Model Items", "Auto Balloon", "Surface Finish", "Weld Symbol", "Hole Callout", "Geometric Tolerance", "Datum Target", "Revision Symbol", "Revision Cloud", "Hole Table", "Revision Table", "General Table"];
  assert.deepEqual([...pending].filter((n) => !elsewhere.includes(n.split("/")[1])), []);
  await click('#modes [data-act="Model"]');
  await tab("Drawing");
  await tool("New 2D Drawing");
  await tab("Annotation");
  await tool("BOM Table");
  assert.match(await p.textContent("#hint"), /requires a model/);
  assert.equal(
    (await p.locator("#sheet2d").textContent()).includes("Fastener M8"),
    false,
  );
  assert.deepEqual(errors, []);
  console.log("All drawing tabs passed");
} finally {
  await browser.close();
}
