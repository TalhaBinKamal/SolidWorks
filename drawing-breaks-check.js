import { chromium } from "playwright";
import assert from "node:assert/strict";
// Broken-out sections and break lines on real model views.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const near = (a, b, e = 0.05, text) => assert.ok(Math.abs(a - b) <= e, `${text || "value"}: ${a} is not ${b}`);
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: +process.env.DPR || 0.5 });
  p.setDefaultTimeout(4000);
  const errors = [];
  p.on("pageerror", (e) => { errors.push(e.message); console.error(e.stack); });
  await p.goto(process.env.URL || "http://localhost:5173");
  const click = (s) => p.locator(s).first().evaluate((el) => el.click());
  await click("#sp-ok");
  const data = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const entities = async () => (await data()).drawing.entities;
  const ok = () => click("#prop-form .pm-ok");
  // A 200 x 40 x 20 block with a 12 mm hole from above, 15 mm right of the middle.
  await p.locator("#file").evaluate((e) => (e.dataset.mode = "Open"));
  await p.locator("#file").setInputFiles({ name: "Bar.scadweb", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
    app: "SolidWorks", name: "Bar", docType: "Part",
    items: [{ type: "Block", name: "Bar", width: 200, height: 40, depth: 20, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ops: [{ cut: true, item: { type: "Cylinder", name: "Hole", radius: 6, height: 60, x: 15, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }] }],
  })) });
  await p.waitForFunction(() => JSON.parse(localStorage.cad1).items.length === 1);
  await click('#modes [data-act="2D Drawing"]');
  const tab = (name) => click('#tabs [data-act="' + name + '"]');
  const sheet = p.locator("#sheet2d");
  async function at(...points) {
    for (const pt of points) {
      const xy = await sheet.evaluate((s, [x, y]) => { const v = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [v.x, v.y]; }, pt);
      await p.mouse.move(...xy);
      await p.mouse.click(...xy);
    }
  }
  const tool = async (name, ...points) => { await click('#ribbon [data-act="' + name + '"]'); await at(...points); };
  const done = async () => { for (let i = 0; i < 3; i++) await p.keyboard.press("Escape"); };
  await tab("View Layout");
  await tool("Standard 3 View");
  const shot = async (n) => process.env.SHOT && p.screenshot({ path: process.env.SHOT + n + ".png" });
  const view = async (label) => (await entities()).find((e) => e.label === label);
  const mid = (e) => [e.x + e.c[0], e.y + e.c[1]];
  let front = await view("FRONT VIEW");
  const k = front.scaleValue;
  near(front.w, 200 * k);
  // Nothing of the hole shows from the front until the outline opens it.
  assert.equal(front.lines.length, 4);
  const [cx, cy] = mid(front), on = (u, v) => [cx + u * k, cy - v * k];
  const outline = [[3, 12], [15, 15], [27, 12], [27, -12], [15, -15], [3, -12]].map(([u, v]) => on(u, v));
  await tool("Broken-out Section", ...outline, outline[0]);
  near(+(await p.inputValue('#prop-form [name="depth"]')), 10);
  await ok();
  front = await view("FRONT VIEW");
  assert.ok(front.thin.length > 4, "no break line");
  assert.ok(front.hatch.length >= 2, "no hatch on both sides of the hole");
  const walls = front.lines.filter((l) => Math.abs(l[0] - l[2]) < 0.01).map((l) => (l[0] - front.c[0]) / k);
  for (const x of [9, 21]) assert.ok(walls.some((w) => Math.abs(w - x) < 0.05), "no hole wall at " + x + ": " + walls);
  await shot(1);
  // A shallow cut stays in front of the hole.
  const edit = async (label) => { const e = await view(label); const xy = [e.x + 4, e.y + 4]; await done(); const q = await sheet.evaluate((s, [x, y]) => { const v = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [v.x, v.y]; }, xy); await p.mouse.dblclick(...q); };
  await edit("FRONT VIEW");
  await p.fill('#prop-form [name="depth0"]', "2");
  await ok();
  front = await view("FRONT VIEW");
  assert.equal(front.lines.filter((l) => Math.abs(l[0] - l[2]) < 0.01).length, 2);
  assert.equal(front.hatch.length, 1);

  // Break the top view and dimension across the break.
  let top = await view("TOP VIEW");
  const [tx, ty] = mid(top), tk = top.scaleValue;
  await click('#ribbon [data-act="Break"]');
  await ok();
  await at([tx - 70 * tk, ty], [tx - 20 * tk, ty]);
  top = await view("TOP VIEW");
  near(top.w, 150 * tk + 10, 0.2);
  near(mid(top)[0], tx);
  assert.equal(top.breakLines.length, 2);
  assert.equal(top.circles.length, 1);
  await shot(2);
  await tab("Annotation");
  await click('#ribbon [data-act="Smart Dimension"]');
  const left = [top.x, top.y + 8 * tk], right = [top.x + top.w, top.y + 8 * tk];
  await at(left, right, [tx, top.y - 12]);
  const text = await sheet.textContent();
  assert.match(text, /200(\.0+)?/);
  await done();
  await shot(3);
  await tab("View Layout");
  await edit("TOP VIEW");
  await p.check('#prop-form [name="unbreak"]');
  await ok();
  top = await view("TOP VIEW");
  near(top.w, 200 * tk);
  near(mid(top)[0], tx);
  assert.deepEqual(errors, []);
  console.log("Broken-out section and break checks passed");
} finally {
  await browser.close();
}
