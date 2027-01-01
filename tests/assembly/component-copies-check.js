import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import * as T from "three";

// Copies of a component are components too, and a copied body keeps its holes.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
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
  const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, a + " vs " + b);
  const items = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const cmd = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const more = async (group, n) => {
    await p.click('#ribbon [data-tools="' + group + '"]');
    await p.click('#menu [data-act="' + n + '"]');
  };
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const select = (i) => p.locator('#tree [data-act="id' + i + '"]').first().click();
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await p.textContent("#prop-form .work-status"));
    await p.click("#prop-form .pm-ok");
  };
  const open = async (name, bodies, mode = "Open") => {
    const n = mode === "Open" ? 0 : (await items()).length;
    await p.locator("#file").evaluate((e, mode) => (e.dataset.mode = mode), mode);
    await p.locator("#file").setInputFiles({ name: name + ".scadweb", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name, docType: "Part", items: bodies.map((f) => ({ name: "Boss-Extrude1", x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...f })) })) });
    await p.waitForFunction((k) => JSON.parse(localStorage.cad1).items.length === k, n + bodies.length);
  };
  const block = (width, height, depth, x = 0, y = 0) => ({ type: "Block", width, height, depth, x, y });
  const assembly = async () => {
    await p.locator('[data-act="New"]').first().click();
    await p.click('#modal [data-dtype="Assembly"]');
    await p.click("#modal .primary");
    await open("Base", [block(60, 40, 30)], "Insert Part");
    await open("Stud", [block(20, 20, 20, 80), block(6, 6, 6, 80, 13)], "Insert Part");
    await tab("Assembly");
    await select(1);
  };
  const parts = async () => (await items()).map((f) => f.part.name + f.part.n).join(" ");
  const bom = async () => {
    await cmd("Bill of Materials");
    const text = (await p.textContent("#modal .mp-table")).replace(/\s+/g, " ");
    await p.click("#modal .primary");
    return text;
  };

  // A component with two bodies.
  await assembly();
  await cmd("Linear Pattern");
  await field("spacing").fill("15");
  await ok();
  assert.equal(await parts(), "Base1 Stud1 Stud1 Stud2 Stud2 Stud3 Stud3");
  assert.match(await bom(), /1Base12Stud3/);
  await cmd("Interference Detection");
  assert.match(await p.textContent("#modal"), /Stud<1> ∩ Stud<2>/);
  await p.keyboard.press("Escape");

  await assembly();
  await more("Linear Pattern", "Mirror");
  await ok();
  await select(1);
  await cmd("Move Component");
  assert.match(await field("body").textContent(), /Stud<1> · Boss-Extrude1/);
  await field("y").fill("50");
  await ok();
  let list = await items();
  const middle = (f) => new T.Box3().setFromBufferAttribute(geometry(f).attributes.position).getCenter(new T.Vector3());
  assert.deepEqual(list.slice(1).map((f) => middle(f).toArray().map(Math.round)), [[80, 50, 0], [80, 63, 0], [-80, 50, 0], [-80, 63, 0]]);
  assert.match(await bom(), /2Stud2/);

  await assembly();
  await cmd("Duplicate");
  list = await items();
  assert.equal(await parts(), "Base1 Stud1 Stud1 Stud2 Stud2");
  near(list[4].x, list[3].x);

  // Every kind of whole-body pattern repeats the hole.
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  for (const name of ["Linear Pattern", "Circular Pattern", "Mirror"]) {
    await open(name.replace(" ", ""), [{ ...block(40, 10, 40, 50), ops: [{ cut: true, item: { type: "Cylinder", name: "Hole", radius: 5, height: 40, x: 55, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } }] }]);
    await tab("Features");
    await select(0);
    if (name === "Linear Pattern") await cmd(name);
    else await more("Linear Pattern", name);
    await field("seed").selectOption({ label: "Entire body" });
    await ok();
    list = await items();
    assert.ok(list.length > 1);
    for (const f of list) near(volume(f), 16000 - 250 * Math.PI, 5);
  }
  assert.deepEqual(errors, []);
  console.log("Component copy checks passed");
} finally {
  await browser.close();
  await server.close();
}
