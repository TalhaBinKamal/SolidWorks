import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
// More than one sheet, aligned sections, alternate positions, drawings from
// earlier versions, and exports that hold the whole drawing.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const near = (a, b, e, text) => assert.ok(Math.abs(a - b) <= e, `${text}: ${a} is not ${b}`);
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1 });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => { errors.push(e.message); console.error(e.stack); });
  await p.addInitScript(() => { window.print = () => (window.printed = document.querySelectorAll(".print-sheet").length); });
  await p.goto(process.env.URL || "http://localhost:5173");
  const press = (s) => p.locator(s).first().evaluate((el) => el.click());
  await press("#sp-ok");
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" });
  const data = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const entities = async () => (await data()).drawing.entities;
  const views = async () => (await entities()).filter((e) => e.type === "Model View");
  const field = (n) => p.locator(`#prop-form [name="${n}"]`);
  const ok = () => press("#prop-form .pm-ok");
  const tab = (n) => press(`#tabs [data-act="${n}"]`);
  const sheet = p.locator("#sheet2d");
  const at = async (...points) => {
    for (const pt of points) {
      const xy = await sheet.evaluate((s, [x, y]) => { const v = new DOMPoint(x, y).matrixTransform(s.getScreenCTM()); return [v.x, v.y]; }, pt);
      await p.mouse.move(...xy);
      await p.mouse.click(...xy);
    }
  };
  const tool = async (name, ...points) => { await press(`#ribbon [data-act="${name}"]`); await at(...points); };
  const done = async () => { for (let i = 0; i < 3; i++) await p.keyboard.press("Escape"); };
  const open = async (doc) => {
    await p.locator("#file").evaluate((e) => (e.dataset.mode = "Open"));
    const name = "D" + Math.random().toString(36).slice(2, 7);
    await p.locator("#file").setInputFiles({ name: name + ".scadweb", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name, docType: "Part", ...doc, items: doc.items.map((f) => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...f })) })) });
    await p.waitForFunction((n) => JSON.parse(localStorage.cad1).name === n, name);
  };
  const mid = (e) => [e.x + e.c[0], e.y + e.c[1]];

  // A flange with one hole above the middle and one to the lower right. The
  // aligned section turns the second leg in line, so both holes show whole.
  const R = 40, r = 27, a = -Math.PI / 6;
  const hole = (x, z) => ({ cut: true, item: { type: "Cylinder", radius: 4, height: 30, x, y: 0, z, rx: 0, ry: 0, rz: 0 } });
  await open({ items: [{ type: "Cylinder", name: "Flange", radius: R, height: 10, ops: [hole(0, -r), hole(r * Math.cos(a), -r * Math.sin(a))] }] });
  await press('#modes [data-act="2D Drawing"]');
  await tab("View Layout");
  await press('#ribbon [data-act="Model View"]');
  await field("orientation").selectOption({ label: "Top" });
  await field("own").selectOption({ label: "Use Custom Scale" });
  await field("scale").fill("1:1");
  await ok();
  await at([110, 130]);
  await done();
  const [top] = await views(), c = mid(top);
  const spot = (len, t) => [c[0] + len * Math.cos(t), c[1] - len * Math.sin(t)];
  await tool("Aligned Section", c, spot(46, Math.PI / 2), spot(46, a), [c[0] + 110, c[1]]);
  await done();
  let all = await entities();
  const cut = all.find((e) => e.caption === "SECTION A-A");
  assert.ok(cut, "aligned section was not placed: " + (await p.textContent("#hint")));
  near(cut.h, 2 * R, 0.1, "section height");
  near(cut.w, 10, 0.1, "section thickness");
  const middle = mid(cut)[1] - cut.y;
  const walls = [...new Set(cut.lines.filter((l) => Math.abs(l[1] - l[3]) < 0.01 && Math.abs(l[0] - l[2]) > 9).map((l) => +(middle - l[1]).toFixed(1)))].sort((m, n) => m - n);
  for (const y of [r - 4, r + 4, -r + 4, -r - 4]) assert.ok(walls.some((w) => Math.abs(w - y) < 0.15), `no hole edge at ${y}: ${walls}`);
  assert.ok(!walls.some((w) => Math.abs(w) < 0.1), "the bend must not show as an edge");
  const area = (loop) => Math.abs(loop.reduce((s, q, i) => { const n = loop[(i + 1) % loop.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0)) / 2;
  near(cut.hatch.reduce((s, l) => s + area(l), 0), 10 * (2 * R - 16), 2, "hatched area");
  await shot("aligned");

  // Sheets: add, draw on it, rename, copy, move, delete.
  const tabs = () => p.locator('#motion-tabs [data-act^="sheet:"]').allTextContents();
  await press('#motion-tabs [data-act="Add Sheet"]');
  assert.deepEqual(await tabs(), ["Sheet1", "Sheet2"]);
  assert.equal((await entities()).length, 0);
  await press('#ribbon [data-act="Standard 3 View"]');
  assert.ok(!(await views()).some((v) => v.name === top.name), "view names repeat between sheets");
  assert.match(await sheet.textContent(), /SHEET 2 OF 2/);
  await press('#motion-tabs [data-act="sheet:1"]');
  const menu = async (i, text) => {
    await p.locator(`#motion-tabs [data-act="sheet:${i}"]`).click({ button: "right" });
    await p.locator("#ctx-menu button", { hasText: text }).click();
  };
  await menu(1, "Rename");
  await field("name").fill("Overall");
  await ok();
  await menu(1, "Move Left");
  assert.deepEqual(await tabs(), ["Overall", "Sheet1"]);
  assert.equal((await views()).length, 3);
  await press('#motion-tabs [data-act="sheet:1"]');
  assert.equal((await views()).length, 2);
  await menu(1, "Copy");
  assert.deepEqual(await tabs(), ["Overall", "Sheet1", "Sheet1 (2)"]);
  await menu(2, "Delete");
  assert.deepEqual(await tabs(), ["Overall", "Sheet1"]);
  await p.keyboard.press("Control+z");
  assert.deepEqual(await tabs(), ["Overall", "Sheet1", "Sheet1 (2)"]);
  await p.keyboard.press("Control+y");
  await shot("sheets");
  await press('#ribbon [data-act="Print"]');
  await p.waitForFunction(() => window.printed);
  assert.equal(await p.evaluate(() => window.printed), 2);
  const save = async (id) => {
    await p.keyboard.press("Control+Shift+s");
    await p.locator('[name="formatId"]').selectOption(id);
    const wait = p.waitForEvent("download", { timeout: 20000 });
    await press("#modal .ok, dialog .ok, dialog button[type=submit]");
    return readFile(await (await wait).path());
  };
  const pdf = (await save("pdf")).toString("latin1");
  assert.match(pdf, /\/Count 2 /);
  const xref = +pdf.match(/startxref\n(\d+)/)[1];
  assert.equal(pdf.slice(xref, xref + 4), "xref");
  const dxf = (await save("dxf")).toString();
  assert.match(dxf, /SECTION A-A/);
  assert.ok(dxf.split("\r\nLINE\r\n").length > 60, "the drawing lines are missing");

  // Alternate position: a lever turned a quarter, as a new configuration.
  await open({ docType: "Assembly", items: [
    { type: "Block", name: "Base", width: 60, height: 10, depth: 20, fixed: true },
    { type: "Block", name: "Lever", width: 50, height: 6, depth: 10, y: 30 },
  ] });
  await press('#modes [data-act="2D Drawing"]');
  await tab("View Layout");
  await press('#ribbon [data-act="Standard 3 View"]');
  const front = (await views()).findIndex((v) => v.parent == null), was = (await views())[front];
  await press(`#tree [data-act="ent${front}"]`);
  await press('#ribbon [data-act="Alternate Position View"]');
  await field("part").selectOption({ label: "Lever" });
  await field("rz").fill("90");
  await ok();
  const now = (await views()).find((v) => v.sheetId === was.sheetId), k = now.scaleValue;
  assert.ok(now.alternate?.length, "no alternate position: " + (await p.textContent("#hint")));
  assert.equal(now.lines.length, was.lines.length);
  const ys = now.alternate.flatMap((l) => [l[1], l[3]]), xs = now.alternate.flatMap((l) => [l[0], l[2]]);
  near(Math.max(...ys) - Math.min(...ys), 50 * k, 0.05, "turned lever height");
  near(Math.max(...xs) - Math.min(...xs), 6 * k, 0.05, "turned lever width");
  const d = await data();
  assert.equal(d.configurations.active, "Default");
  assert.equal(d.items[1].rz, 0);
  await shot("alternate");

  // A drawing from an earlier version holds pictures.
  await open({ docType: "Drawing", items: [{ type: "Block", name: "B", width: 60, height: 40, depth: 20 }], drawing: { format: "A3 (ISO)", scale: "1:1", entities: [
    { type: "Model View", name: "FRONT VIEW", label: "FRONT VIEW", img: "data:image/png;base64,AAAA", x: 32, y: 136, w: 130, h: 88 }] } });
  await p.waitForFunction(() => JSON.parse(localStorage.cad1).drawing.entities[0]?.type);
  const old = await p.evaluate(() => document.querySelectorAll("#sheet2d image").length);
  assert.equal(old, 0, "the picture was not converted");
  assert.deepEqual(errors, []);
  console.log("Drawing sheet checks passed");
} finally {
  await browser.close();
}
