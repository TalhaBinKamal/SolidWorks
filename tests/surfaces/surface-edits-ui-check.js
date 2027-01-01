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
  const row = (text) => p.locator("#tree .tree-btn", { hasText: text }).first();
  const view = (n) => p.evaluate((n) => document.querySelector('[data-act="' + n + '"]')?.click(), n);
  const block = { type: "Block", name: "Body", width: 60, height: 40, depth: 50 };
  const canvas = await p.locator("canvas").first().boundingBox();
  const click = (dx, dy) => p.mouse.click(canvas.x + canvas.width / 2 + dx, canvas.y + canvas.height / 2 + dy);

  // Freeform: pick the face, then choose a point by clicking near it.
  await open([block], "Surfaces");
  await row("Body").click();
  await view("Top");
  await cmd("Freeform");
  await click(40, 30);
  await field("curves").fill("2");
  await field("points").fill("2");
  await field("height").fill("6");
  assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await status());
  await click(-60, 50);
  await field("height").fill("3");
  await ok();
  let d = await doc();
  assert.equal(d.items[1].command, "Freeform");
  assert.deepEqual(d.items[1].heights.flat().filter(Boolean).sort(), [3, 6]);
  await view("Isometric");
  await shot("freeform");

  // A surface replaces the top, and the tool sheet is put away.
  await open([block, { type: "Surface", command: "Planar Surface", name: "Roof", width: 200, depth: 200, orientation: 0, y: 10 }], "Surfaces");
  await row("Body").click();
  await view("Top");
  await p.click('#ribbon [data-tools="Delete Face"]');
  await p.click('#menu [data-act="Replace Face"]');
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await click(40, 30);
  await ok();
  d = await doc();
  assert.equal(d.items.at(-1).command, "Replace Face");
  await view("Isometric");
  await shot("replace");

  // Tooling halves, then a core cut out of one of them.
  await open([block, { type: "Sketch", name: "Slide", plane: "Top", planeOffset: -32, entities: [{ kind: "rect", x1: 32, y1: -5, x2: 38, y2: 5 }] }], "Mold Tools");
  await row("Body").click();
  await cmd("Parting Lines");
  assert.match(await status(), /Parting line 220\.00 mm/);
  await ok();
  await cmd("Tooling Split");
  await ok();
  d = await doc();
  assert.deepEqual(d.items.slice(2).map((f) => f.upper), [false, true]);
  await shot("tooling");
  await row("Slide").click();
  await cmd("Core");
  await ok();
  assert.deepEqual((await doc()).items.slice(4).map((f) => f.piece), ["core", "rest"]);
  await shot("core");

  // An inward cap shortens its member, and an IPE size fills in its flange.
  await open([{ type: "Member", name: "Beam", command: "Primary Member", section: 0, width: 20, height: 20, wall: 2, roll: 0, trimStart: 0, trimEnd: 0, x1: 0, y1: 0, z1: 0, x2: 150, y2: 0, z2: 0 }], "Weldments");
  await row("Beam").click();
  await cmd("End Cap");
  await field("direction").selectOption({ label: "Inward" });
  await ok();
  d = await doc();
  assert.equal(d.items[0].trimEnd, 3);
  await p.click('#ribbon [data-act="Edit Feature"]');
  await field("thickness").fill("5");
  await ok();
  assert.equal((await doc()).items[0].trimEnd, 5);
  await tab("Structure System");
  await cmd("Primary Member");
  await field("section").selectOption({ label: "I beam" });
  await field("size").selectOption({ label: "IPE 100" });
  await ok();
  assert.equal((await doc()).items[2].flange, 5.7);
  assert.deepEqual(errors, []);
  console.log("Surface edit UI checks passed");
} finally {
  await browser.close();
}
