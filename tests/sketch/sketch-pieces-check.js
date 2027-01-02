// Selecting, deleting and changing a sketch drawn in several pieces.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  await p.click('#tabs [data-act="Sketch"]');
  const line = async (...points) => {
    await p.click('#ribbon [data-act="Line"]');
    for (const q of points) await at(...q);
    await p.keyboard.press("Escape");
  };
  const area = await p.locator("#area, canvas").first().boundingBox();
  const xy = (a, b) => [area.x + area.width / 2 + 4 * a, area.y + area.height / 2 - 4 * b];
  const at = (a, b, options) => p.mouse.click(...xy(a, b), options);
  const drag = async (from, to) => {
    await p.mouse.move(...xy(...from));
    await p.mouse.down();
    await p.mouse.move(...xy(...to), { steps: 5 });
    await p.mouse.up();
  };
  const pause = () => p.waitForTimeout(450); // longer than a double-click
  const finish = () => p.click('#corner [data-act="Finish"]');
  const sketches = () => p.evaluate(() =>
    JSON.parse(localStorage.cad1).items.map((f) => [f.name, f.entities.length]));
  const entities = (i) => p.evaluate((i) => JSON.parse(localStorage.cad1).items[i].entities, i);
  const editing = (name) => p.waitForFunction((name) =>
    document.querySelector("footer").textContent.includes("Editing " + name), name);

  await line([-50, 0], [-20, 0], [-20, 25], [10, 40]);
  // A drag that starts right after a click moves the segment.
  await at(-20, 12);
  await drag([-20, 12], [-10, 12]);
  assert.equal(Math.round((await entities(0))[1].x1), -10);
  await pause();
  // Backspace, the Edit menu and the right-click menu delete segments.
  await at(-30, 0);
  await p.keyboard.press("Backspace");
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);
  await p.keyboard.press("Control+z");
  await at(-30, 0);
  await p.click('[data-menu="Edit"]');
  await p.click('#menu [data-act="Delete"]');
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);
  assert.equal(await p.isVisible("#draft"), true);
  await p.keyboard.press("Control+z");
  await at(-30, 0, { button: "right" });
  await p.click('#ctx-menu [data-act="Delete"]');
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);
  await p.keyboard.press("Control+z");
  // A double-click still opens the exact values, and Delete works from there.
  await p.mouse.dblclick(...xy(-30, 0));
  assert.match(await p.locator("#prop-form, form").first().textContent(), /Edit line/);
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press("Delete");
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);
  await p.keyboard.press("Control+z");
  assert.deepEqual(await sketches(), [["Sketch1", 3]]);
  await finish();

  // The next piece goes into a sketch of its own.
  await p.keyboard.press("Escape");
  await p.click('#tabs [data-act="Sketch"]');
  await line([40, 0], [60, 0], [60, 30]);
  assert.deepEqual(await sketches(), [["Sketch1", 3], ["Sketch2", 2]]);
  await at(-10, 12);
  await editing("Sketch1");
  await p.keyboard.press("Delete");
  assert.deepEqual(await sketches(), [["Sketch1", 2], ["Sketch2", 2]]);
  await at(60, 15);
  await editing("Sketch2");
  await pause();
  await drag([60, 15], [70, 15]);
  assert.equal(Math.round((await entities(1))[1].x1), 70);

  // From the tree, while a sketch is open.
  await p.click('[data-mgr="FeatureManager"]');
  await p.locator('#tree [data-item-idx="0"]').dblclick();
  await editing("Sketch1");
  await p.click('[data-mgr="FeatureManager"]');
  await p.click('#tree [data-item-idx="1"]', { button: "right" });
  await p.click('#ctx-menu [data-act="delete-item:1"]');
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);

  // Deleting every piece of an existing sketch deletes the sketch.
  await p.locator('#tree [data-item-idx="0"]').dblclick();
  await editing("Sketch1");
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await finish();
  assert.deepEqual(await sketches(), []);
  await p.keyboard.press("Control+z");
  assert.deepEqual(await sketches(), [["Sketch1", 2]]);
  assert.deepEqual(errors, []);
  console.log("Sketches drawn in pieces passed.");
} finally {
  await browser.close();
}
