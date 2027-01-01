import assert from "node:assert/strict";
import { chromium } from "playwright";
// TolAnalyst, Copy Scheme, Deviation Analysis and Hole Alignment.
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--no-sandbox", "--enable-unsafe-swiftshader"] });
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  p.on("pageerror", (e) => { errors.push(e.message); console.error(e.stack); });
  p.setDefaultTimeout(5000);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" });
  const cmd = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const state = () => p.textContent("#prop-form .work-status");
  const ok = async () => { assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await p.textContent("#prop-form")); await p.click("#prop-form .pm-ok"); };
  const view = (n) => p.evaluate((n) => document.querySelector('[data-act="' + n + '"]')?.click(), n);
  const key = (k) => p.keyboard.press(k);
  const gl = await p.locator("#gl").boundingBox();
  const click = (x, y) => p.mouse.click(gl.x + gl.width / 2 + x, gl.y + gl.height / 2 - y);
  const open = async (items, docType = "Assembly", rest = {}) => {
    const name = "T" + Math.random().toString(36).slice(2, 7);
    await p.locator("#file").evaluate((e) => (e.dataset.mode = "Open"));
    await p.locator("#file").setInputFiles({ name: name + ".scadweb", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name, docType, ...rest, items: items.map((f) => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...f })) })) });
    await p.waitForFunction((n) => JSON.parse(localStorage.cad1).name === n, name);
  };
  const near = (a, b, e = 0.002) => assert.ok(Math.abs(a - b) <= e, a + " vs " + b);
  const table = () => p.locator("#prop-form .tol-table tr").evaluateAll((rows) => Object.fromEntries(rows.map((r) => [...r.cells].map((c) => c.textContent))));
  const value = (t, k) => parseFloat(t[k]);

  // A stand on a base: 10 and 30 mm, each ±0.25.
  await open([
    { type: "Block", name: "Base", width: 60, height: 10, depth: 60, fixed: true },
    { type: "Block", name: "Stand", width: 30, height: 30, depth: 30, y: 20 },
  ]);
  await tab("DimXpert");
  await cmd("Auto Dimension Scheme");
  await ok();
  await cmd("TolAnalyst");
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await key("Control+6");
  await click(0, 0);
  await key("Control+5");
  await click(0, 0);
  let t = await table();
  assert.ok(t.Nominal, await state());
  near(value(t, "Nominal"), 40);
  near(value(t, "Worst case minimum"), 39.5);
  near(value(t, "Worst case maximum"), 40.5);
  near(value(t, "RSS maximum"), 40 + 0.25 * Math.SQRT2);
  assert.equal(Object.values(t).filter((v) => v === "50.0%").length, 2);
  await shot("tolanalyst");
  await ok();
  assert.equal((await doc()).dimxpert.study.picks.length, 2);

  // A pin with 0.1 mm play on each side of its hole.
  await open([
    { type: "Block", name: "Plate", width: 60, height: 10, depth: 60, fixed: true, ops: [{ cut: true, item: { type: "Cylinder", radius: 5, height: 30, x: 10, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }] },
    { type: "Cylinder", name: "Pin", radius: 4.9, height: 50, x: 10, y: 20 },
  ]);
  await tab("DimXpert");
  await cmd("Auto Dimension Scheme");
  await ok();
  await cmd("TolAnalyst");
  await key("Control+3");
  await click(0, -140);
  const first = await p.locator("#prop-form .blend-list button").allTextContents();
  await key("Control+1");
  await click(60, 90);
  t = await table();
  assert.ok(t.Nominal, first + " / " + (await p.locator("#prop-form .blend-list button").allTextContents()) + ": " + (await state()));
  near(value(t, "Nominal"), 40);
  const spread = value(t, "Worst case maximum") - 40;
  await field("float").check();
  t = await table();
  near(value(t, "Worst case maximum") - 40 - spread, 0.1 + 0.125 + 0.125);
  await p.click("#prop-form .pm-cancel");

  // Two plates with one pair of holes in line and one 0.4 mm apart.
  const plate = (name, y, x) => ({ type: "Block", name, width: 60, height: 10, depth: 40, y, ops: [-15, x].map((x) => ({ cut: true, item: { type: "Cylinder", radius: 4, height: 30, x, y, z: 0, rx: 0, ry: 0, rz: 0 } })) });
  await open([plate("Lower", 0, 15), plate("Upper", 10, 15.4)]);
  await tab("Evaluate");
  await p.click('#ribbon [data-tools="Interference Detection"], #ribbon [data-act="Hole Alignment"]');
  if (!(await p.locator("#prop-form .work-status").count())) await p.click('#menu [data-act="Hole Alignment"]');
  assert.match(await state(), /1 misalignment found/);
  const hit = p.locator("#prop-form .align-list button");
  assert.match(await hit.textContent(), /0\.4 mm/);
  await hit.click();
  assert.equal(await p.locator("#prop-form .align-list div").count(), 2);
  await shot("holes");
  await field("limit").fill("0.3");
  assert.match(await state(), /No misaligned/);
  await ok();

  // Square edges deviate by 90 degrees, and tangent edges by none.
  await open([{ type: "Block", name: "Body", width: 60, height: 40, depth: 40 }], "Part");
  const check = async (x, y) => {
    await tab("Evaluate");
    await cmd("Deviation Analysis");
    await key("Control+5");
    await click(x, y);
    const text = await state();
    await shot("deviation");
    await p.click("#prop-form .pm-ok");
    return parseFloat(text.match(/deviation ([\d.]+)/)?.[1]);
  };
  near(await check(100, 0), 90, 0.01);

  // Each configuration has its own scheme, which Copy Scheme carries over.
  await open([{ type: "Block", name: "Body", width: 60, height: 40, depth: 40 }], "Part");
  await tab("DimXpert");
  await cmd("Auto Dimension Scheme");
  await ok();
  const dims = (await doc()).dimxpert.dims.length;
  await p.click('[data-mgr="ConfigurationManager"]');
  await p.click("#add-cfg");
  await ok();
  assert.equal((await doc()).dimxpert, undefined);
  await cmd("Copy Scheme");
  await ok();
  assert.equal((await doc()).dimxpert.dims.length, dims);
  await cmd("Copy Scheme");
  assert.match(await p.textContent("#hint"), /already has/);
  assert.deepEqual(errors, []);
  console.log("Tolerance and alignment checks passed");
} finally {
  await browser.close();
}
