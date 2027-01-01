import { chromium } from "playwright";
import assert from "node:assert/strict";
// Drawing views must be true to scale, aligned and linked to the model.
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
  await click('#ribbon [data-act="Block"]');
  for (const [k, v] of [["width", 60], ["height", 40], ["depth", 20]]) await p.fill(`#prop-form [name="${k}"]`, String(v));
  await ok();
  // A 12 mm hole, 15 mm right of the middle.
  await p.keyboard.press("Control+5");
  await click('#ribbon [data-act="Hole Wizard"]');
  const gl = await p.locator("#gl").boundingBox();
  await p.mouse.click(gl.x + gl.width / 2, gl.y + gl.height / 2);
  await p.fill('#prop-form [name="diameter"]', "12");
  await p.fill('#prop-form [name="x"]', "15");
  await ok();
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
  const pickView = (v, label) => v.find((e) => e.label === label);
  const mid = (e) => [e.x + e.c[0], e.y + e.c[1]];
  let all = await entities();
  let [front, top, right] = ["FRONT VIEW", "TOP VIEW", "RIGHT VIEW"].map((l) => pickView(all, l));
  const count = async () => (await entities()).length;
  // True scale: 60 x 40 x 20 mm at 2:1.
  assert.equal((await data()).drawing.scale, "2:1");
  const shot = async (n) => process.env.SHOT && p.screenshot({ path: process.env.SHOT + n + ".png" });
  await shot(1);
  const plan = [front, top, right].find((e) => e.circles.length);
  assert.equal(plan.circles.length, 1);
  near(plan.circles[0].r, 12);
  assert.equal(plan.circles[0].through, true);
  near(mid(front)[0], mid(top)[0]);
  near(mid(front)[1], mid(right)[1]);

  // Hidden lines appear only when asked for.
  const side = plan === front ? right : front;
  assert.equal(side.hidden.length, 0);
  await sheet.press("Escape");
  const c = [plan.x + plan.circles[0].x, plan.y + plan.circles[0].y];

  // A section through the hole shows it open and hatches the cut.
  await tool("Section View", [c[0] + 1, plan.y - 10], [c[0] + 1, plan.y + plan.h + 10], [300, mid(plan)[1]]);
  all = await entities();
  let section = all.find((e) => e.caption === "SECTION A-A");
  const line = all.find((e) => e.type === "Section Line");
  assert.ok(section, await p.textContent("#hint"));
  near(line.p1[0], c[0], 0.01, "line snaps to the hole center");
  near(mid(section)[1], mid(plan)[1]);
  assert.equal(section.hatch.length, 2);
  await shot(2);
  await tool("Detail View", c, [c[0] + 20, c[1]], [330, 60]);
  await done();
  all = await entities();
  let detail = all.find((e) => e.caption === "DETAIL B");
  assert.ok(detail, await p.textContent("#hint"));
  near(detail.scaleValue, 4);
  near(detail.w, 80);
  near(detail.circles[0].r, 24);

  // Projected, pictorial and auxiliary views.
  await tool("Projected View", mid(plan), [mid(plan)[0] - 1, plan.y + plan.h + 45]);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  all = await entities();
  near(mid(all.at(-1))[0], mid(plan)[0], 0.01, "projected view stays in line");
  assert.equal(all.at(-1).w, plan.w);
  await click('[data-act="Undo"]');

  // Dimensions on a view measure the model and follow it.
  await tab("Annotation");
  await tool("Smart Dimension", [plan.x + 20, plan.y], [plan.x + 30, plan.y - 12]);
  await done();
  const labels = () => sheet.locator(".sw-dim text").allTextContents();
  assert.ok((await labels()).includes("60.00"), (await labels()).join());
  await tool("Smart Dimension", [c[0] - 12, c[1]], [c[0] - 30, c[1] + 12]);
  await done();
  assert.ok((await labels()).includes("Ø12.00"), (await labels()).join());

  // Annotations.
  await tool("Hole Callout", [c[0], c[1] - 12], [c[0] + 20, plan.y - 20]);
  assert.match((await entities()).at(-1).text, /^⌀12 THRU$/);
  await tool("Center Mark", [c[0] + 12, c[1]]);
  all = await entities();
  near(all.at(-1).x, c[0], 0.01);
  near(all.at(-1).size, 15);
  await tool("Centerline", [plan.x + 30, plan.y], [plan.x + 30, plan.y + plan.h]);
  all = await entities();
  assert.equal(all.at(-1).name, "Centerline");
  near(all.at(-1).points[0][1], mid(plan)[1]);
  for (const [name, pts, field, value] of [
    ["Surface Finish", [[plan.x + 100, plan.y]], "roughness", "1.6"],
    ["Weld Symbol", [[plan.x + 90, plan.y], [plan.x + 100, plan.y - 20]], "sizeText", "5"],
    ["Geometric Tolerance", [[plan.x, plan.y + 10], [18, plan.y - 14]], "tolerance", "0.05"],
    ["Datum Target", [[plan.x + 8, plan.y + 60], [30, plan.y + 70]], "area", "⌀5"],
    ["Revision Symbol", [[390, 40]], "letter", "C"],
    ["Revision Cloud", [[300, 30], [360, 90]], "arc", "4"],
  ]) {
    const n = await count();
    await tool(name, ...pts);
    await p.fill(`#prop-form [name="${field}"]`, value);
    await ok();
    await done();
    all = await entities();
    assert.equal(all.length, n + 1, name);
    assert.equal(String(all.at(-1)[field]), value, name);
  }
  await tool("Auto Balloon");
  await ok();
  assert.equal((await entities()).at(-1).num, 1);
  await tool("BOM Table");
  await tool("Hole Table");
  all = await entities();
  assert.deepEqual(all.at(-1).rows[0].slice(0, 1), ["A1"]);
  assert.equal(all.at(-1).rows[0][3], "⌀12 THRU");
  near(+all.at(-1).rows[0][1], plan.circles[0].x / 2);
  await tool("Revision Table");
  await ok();
  await tool("Revision Table");
  await ok();
  assert.deepEqual((await entities()).at(-1).rows.map((r) => r[0]), ["A", "B"]);
  await tool("General Table");
  await ok();
  await shot(3);

  // Moving the parent carries its aligned views and annotations.
  await done();
  const grab = [plan.x + 15, plan.y + 32];
  const from = await sheet.evaluate((s, pts) => pts.map(([x, y]) => { const v = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [v.x, v.y]; }), [grab, [grab[0] + 10, grab[1] + 5]]);
  await p.mouse.move(...from[0]);
  await p.mouse.down();
  await p.mouse.move(...from[1], { steps: 3 });
  await p.mouse.up();
  all = await entities();
  const now = all.find((e) => e.sheetId === plan.sheetId);
  near(now.x, plan.x, 0.01, "a folded view only moves in line");
  near(now.y - plan.y, 5, 0.1);
  section = all.find((e) => e.caption === "SECTION A-A");
  near(mid(section)[1], mid(now)[1], 0.01, "section stays in line");
  near(all.find((e) => e.type === "Center Mark").y, c[1] + 5, 0.1);

  // Change the model: every view follows.
  await click('#modes [data-act="Model"]');
  await p.click('#tree [data-act="id0"]');
  await click('#tabs [data-act="Features"]');
  await click('#ribbon [data-act="Edit Feature"]');
  await p.fill('#prop-form [name="width"]', "80");
  await ok();
  await click('#modes [data-act="2D Drawing"]');
  await p.waitForTimeout(300);
  assert.ok((await labels()).includes("80.00"), (await labels()).join());
  await shot(4);

  // Deleting the section line removes its view.
  await tab("Annotation");
  await click('#tree [data-act^="ent"]:has-text("Section A-A")');
  await tool("Delete");
  assert.ok(!(await entities()).some((e) => e.caption === "SECTION A-A"));

  // Trim cuts a line back to what crosses it.
  await tab("Sketch");
  await tool("Line", [20, 250], [120, 250]);
  await done();
  await tool("Line", [60, 240], [60, 260]);
  await done();
  await tool("Trim Entities", [100, 250]);
  const cut = (await entities()).filter((e) => e.type === "Line");
  assert.deepEqual(cut[0].points, [[20, 250], [60, 250]]);
  assert.deepEqual(errors, []);
  console.log("Drawing views passed");
} finally {
  await browser.close();
}
