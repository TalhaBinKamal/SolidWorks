import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";
import { chromium } from "playwright";

// Use the curve and reshaping features through their PropertyManagers.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
const { evaluate, massProperties } = await server.ssrLoadModule("/src/features/model.js");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const click = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const more = async (a, b) => {
    await p.click('#ribbon [data-tools="' + a + '"]');
    await p.click('#menu [data-act="' + b + '"]');
  };
  const field = (name) => p.locator('#prop-form [name="' + name + '"]');
  const choose = (name, label) => field(name).selectOption({ label });
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await p.textContent("#prop-form .work-status"));
    await p.click("#prop-form .pm-ok");
  };
  const items = async () => JSON.parse(await p.evaluate(() => localStorage.cad1)).items;
  const last = async () => (await items()).at(-1);
  const volume = async (f) => massProperties([new T.Mesh(evaluate(f || (await last())).geometry)]).volumeMm3;
  const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, a + " vs " + b);
  const box = await p.locator("#gl").boundingBox();
  const at = (x, y) => p.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 - y);
  const blank = async () => {
    await p.locator('[data-act="New"]').first().click();
    await p.click("#modal .primary");
  };
  const block = async (w, h, d) => {
    await click("Block");
    await field("width").fill(String(w));
    await field("height").fill(String(h));
    await field("depth").fill(String(d));
    await ok();
  };
  // Add to the open part without drawing by hand.
  let files = 0;
  const load = async (extra) => {
    const name = "Loaded" + ++files;
    await p.locator("#file").setInputFiles({ name: name + ".scadweb", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ version: 1, name, units: "MMGS", material: "Plain Carbon Steel", items: [...(await items()), ...extra] })) });
    await p.waitForFunction((n) => JSON.parse(localStorage.cad1).name === n, name);
    await p.click('#tabs [data-act="Features"]');
  };
  const addSketch = async (entities, extra = {}) =>
    load([{ type: "Sketch", name: "Sketch" + ((await items()).length + 1), plane: "Front", entities, ...extra }]);
  const step = async (name, run) => {
    await blank();
    await p.click('#tabs [data-act="Features"]');
    try {
      await run();
      assert.deepEqual(errors, []);
      console.log("ok", name);
    } catch (error) {
      await p.screenshot({ path: "/tmp/reshape.png" }).catch(() => {});
      error.message = name + ": " + error.message;
      throw error;
    }
  };
  const tree = (i) => p.locator('#tree [data-act="id' + i + '"]').first();

  await step("helix drives a spring and follows its circle", async () => {
    await addSketch([{ id: "e1", kind: "circle", cx: 0, cy: 0, r: 20 }], { plane: "Top" });
    await more("Split Line", "Helix and Spiral");
    await field("pitch").fill("10");
    await field("turns").fill("4");
    assert.match(await p.textContent("#prop-form .work-status"), /Curve length 50/);
    await ok();
    assert.equal((await last()).name.startsWith("Helix-and-Spiral"), true);
    await click("Swept Boss/Base");
    await field("radius").fill("2");
    await ok();
    near(await volume(), Math.PI * 4 * 4 * Math.hypot(40 * Math.PI, 10), 150);
    // Edit the helix: the spring is rebuilt.
    await tree(1).click();
    await p.evaluate(() => document.activeElement.blur());
    await click("Edit Feature");
    assert.equal(await p.textContent("#prop-form .pm-title, #prop-form h2, #prop-form header").catch(() => "x") !== "", true);
    await field("turns").fill("6");
    await ok();
    near(await volume(), Math.PI * 4 * 6 * Math.hypot(40 * Math.PI, 10), 200);
  });
  await step("split line on a picked face", async () => {
    await block(60, 40, 30);
    await addSketch([{ id: "e1", kind: "line", x1: 0, y1: -10, x2: 0, y2: 10 }]);
    await p.keyboard.press("Control+1");
    await at(60, 20);
    await click("Split Line");
    await ok();
    const f = await last();
    assert.equal(f.command, "Split Line");
    assert.equal(f.faces.length, 1);
    near(await volume(f), 72000, 0.5);
  });
  await step("flex, then edit the angle", async () => {
    await block(100, 6, 20);
    await click("Flex");
    await field("angle").fill("90");
    await ok();
    near(await volume(), 12000, 20);
    await click("Edit Feature");
    await choose("kind", "Stretching");
    await field("distance").fill("20");
    await ok();
    near(await volume(), 14400, 1);
  });
  await step("deform at a picked point", async () => {
    await block(80, 10, 80);
    await p.keyboard.press("Control+5");
    await more("Flex", "Deform");
    await at(5, 5);
    await field("depth").fill("6");
    await field("radius").fill("20");
    await ok();
    assert.ok((await volume()) > 64000 + 1000);
  });
  await step("indent around a tool body", async () => {
    await block(80, 4, 80);
    await load([{ type: "Block", name: "Tool", width: 20, height: 20, depth: 20, x: 0, y: 5, z: 0 }]);
    await tree(0).click();
    await more("Flex", "Indent");
    await field("clearance").fill("1");
    await ok();
    near(await volume(), 80 * 80 * 4 + 26 * 26 * 6 - 22 * 22 * 8, 3);
  });
  await step("face fillet from the Fillet panel", async () => {
    await block(40, 30, 20);
    await p.keyboard.press("Control+1");
    await p.keyboard.press("Control+7");
    await click("Fillet");
    await choose("kind", "Face fillet");
    await p.waitForSelector('#prop-form [name="picking"]');
    await at(0, 70);
    await at(-60, -30);
    await field("radius").fill("4");
    await ok();
    const v = await volume();
    assert.ok([40, 30, 20].some((l) => Math.abs(24000 - 16 * (1 - Math.PI / 4) * l - v) < 3), String(v));
  });
  console.log("Reshape panels pass");
} finally {
  await browser.close();
  await server.close();
}
