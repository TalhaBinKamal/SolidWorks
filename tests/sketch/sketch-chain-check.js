import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 850 },
    hasTouch: true,
  });
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const url = process.env.URL || "http://localhost:5173/";
  await p.goto(url);
  await p.click("#sp-ok");
  await p.click('#tabs [data-act="Sketch"]');
  const tool = (name) => p.click(`#ribbon [data-act="${name}"]`);
  await tool("Line");
  const rect = await p.locator("#draft").boundingBox();
  const xy = (a, b) => [
    rect.x + rect.width / 2 + 4 * a,
    rect.y + rect.height / 2 - 4 * b,
  ];
  const at = (a, b, options) => p.mouse.click(...xy(a, b), options);
  const saved = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const entities = async () => (await saved()).items[0]?.entities || [];
  const ended = async (count) => {
    assert.equal(await p.isVisible("#draft"), true);
    assert.equal(await p.isVisible("#end-chain"), false);
    assert.equal(await p.isVisible("#live-dim-pill"), false);
    assert.equal((await entities()).length, count);
  };
  await at(-50, 0);
  await p.mouse.dblclick(...xy(-30, 0));
  await ended(1);
  await at(10, 10);
  await at(40, 10);
  await p.keyboard.press("Enter");
  await ended(2);
  assert.equal((await entities())[1].x1, 10);
  await at(10, 30);
  await at(40, 30);
  await at(45, 40, { button: "right" });
  await p.click('#ctx-menu [data-act="End Chain"]');
  await ended(3);
  await p.touchscreen.tap(...xy(-50, 40));
  await p.touchscreen.tap(...xy(-20, 40));
  await p.tap("#end-chain");
  await ended(4);
  await at(0, -20);
  await p.keyboard.type("20");
  await p.keyboard.press("Tab");
  await p.keyboard.type("0");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Enter");
  await ended(5);
  await p.click('[data-tools="Line"]');
  await p.click('#menu [data-act="Centerline"]');
  await at(-30, -40);
  await at(30, -40);
  await p.click("#end-chain");
  await ended(6);
  assert.equal((await entities()).at(-1).kind, "centerline");
  await tool("Spline");
  await at(-60, 50);
  await at(0, 60);
  await at(50, 50);
  await p.keyboard.press("Enter");
  await ended(7);
  assert.equal((await entities()).at(-1).controls.length, 3);
  await tool("Polygon");
  await at(-65, -15);
  await at(-80, 10);
  await at(-90, -20);
  await p.click("#end-chain");
  await ended(8);
  for (const name of [
    "Circle",
    "Rectangle",
    "Straight Slot",
    "3 Point Arc",
    "Ellipse",
  ]) {
    await tool(name);
    await at(60, 10);
    await p.click("#end-chain");
    await ended(8);
    await at(65, 25);
    await p.keyboard.press("Escape");
    await ended(8);
  }
  await tool("Line");
  await at(5, 5);
  await p.click('#corner [data-act="Select"]');
  await ended(8);
  await p.keyboard.press("Escape");
  await ended(8);
  await p.keyboard.press("Control+z");
  await ended(7);
  await p.keyboard.press("Control+y");
  await ended(8);
  console.log(
    "Sketch chains, touch, typed lines, partial shapes, undo and redo passed.",
  );
  await p.reload();
  await p.click('[data-sp-type="Drawing"]');
  await p.click("#sp-ok");
  await tool("Line");
  await at(-40, 10);
  await p.mouse.dblclick(...xy(-20, 10));
  assert.equal((await saved()).drawing.entities.length, 1);
  assert.equal(await p.isVisible("#end-chain"), false);
  await at(10, 10);
  await at(50, 10);
  await p.tap("#end-chain");
  assert.equal((await saved()).drawing.entities.length, 2);
  assert.deepEqual(errors, []);
  console.log("2D line chains passed.");
} finally {
  await browser.close();
}
