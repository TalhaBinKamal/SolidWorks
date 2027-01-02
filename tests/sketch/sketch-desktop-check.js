// Mouse and keyboard habits of desktop SOLIDWORKS in a sketch.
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
  const tool = (name) => p.click(`#ribbon [data-act="${name}"]`);
  await tool("Line");
  const area = await p.locator("#draft").boundingBox();
  const xy = (a, b) => [area.x + area.width / 2 + 4 * a, area.y + area.height / 2 - 4 * b];
  const at = (a, b, options) => p.mouse.click(...xy(a, b), options);
  const drag = async (from, to) => {
    await p.mouse.move(...xy(...from));
    await p.mouse.down();
    await p.mouse.move(...xy(...to), { steps: 6 });
    await p.mouse.up();
  };
  const pause = () => p.waitForTimeout(450); // longer than a double-click
  const sketch = (i = 0) => p.evaluate((i) => JSON.parse(localStorage.cad1).items[i], i);
  const kinds = async () => ((await sketch())?.entities || []).map((e) => e.kind).join();
  const ends = async (i) => {
    const e = (await sketch()).entities[i];
    return [e.x1, e.y1, e.x2, e.y2].map((v) => +v.toFixed(2));
  };
  const reset = async () => {
    await p.keyboard.press("Escape");
    await p.keyboard.press("Control+a");
    await p.keyboard.press("Delete");
    assert.equal(await kinds(), "");
  };

  // Press-and-drag draws one line at a time, without a 5 mm grid.
  await drag([-51, 3], [-22, 11]);
  await drag([10, 0], [33, 12]);
  assert.equal(await kinds(), "line,line");
  assert.deepEqual(await ends(0), [-51, 3, -22, 11]);
  assert.equal(await p.isVisible("#end-chain"), false);
  // Ctrl draws without relations.
  await p.keyboard.down("Control");
  await drag([-50, 30], [-20, 30]);
  await p.keyboard.up("Control");
  assert.equal((await sketch()).relations.filter((r) => r.type === "Horizontal").length, 0);
  await reset();
  await tool("Circle");
  await drag([20, 10], [30, 10]);
  await tool("Rectangle");
  await drag([-60, -10], [-31, 12]);
  assert.equal(await kinds(), "circle,rect");
  assert.equal(Math.round((await sketch()).entities[0].r), 10);
  await reset();

  // Dropping an end on another end joins them.
  await tool("Line");
  await drag([-51, 3], [-22, 11]);
  await drag([12, 2], [33, 17]);
  await p.keyboard.press("Escape");
  await drag([12, 2], [-21, 10]);
  assert.deepEqual((await ends(1)).slice(0, 2), [-22, 11]);
  assert.equal((await sketch()).relations.filter((r) => r.type === "Coincident").length, 1);
  await pause();
  await drag([-36.5, 7], [-36.5, 17]); // both lines stay together
  const [first, second] = [await ends(0), await ends(1)];
  assert.ok(Math.hypot(first[2] - second[0], first[3] - second[1]) < 0.02);
  // Ctrl + drag copies.
  await pause();
  const y = (first[1] + first[3]) / 2;
  await p.keyboard.down("Control");
  await drag([(first[0] + first[2]) / 2, y], [(first[0] + first[2]) / 2, y - 30]);
  await p.keyboard.up("Control");
  assert.equal(await kinds(), "line,line,line");
  assert.ok(Math.abs((await ends(2))[1] - first[1] + 30) < 0.5);
  // Ctrl + C and Ctrl + V.
  await p.keyboard.press("Control+c");
  await p.mouse.move(...xy(40, -40));
  await p.keyboard.press("Control+v");
  assert.equal(await kinds(), "line,line,line,line");
  await reset();

  // A switches the chain to a tangent arc and back, as does a return to the point.
  await tool("Line");
  await at(-50, 0);
  await at(-20, 0);
  await p.keyboard.press("a");
  await at(-20, 20);
  await at(-50, 20);
  await p.mouse.move(...xy(-60, 20), { steps: 4 });
  await p.mouse.move(...xy(-50, 20), { steps: 4 });
  await p.mouse.move(...xy(-60, 15), { steps: 4 });
  await at(-50, 0);
  assert.equal(await kinds(), "line,arc,line,arc");
  assert.equal((await sketch()).relations.filter((r) => r.type === "Tangent").length, 2);
  assert.equal(await p.isVisible("#end-chain"), false);
  // Select Chain.
  await p.keyboard.press("Escape");
  await at(-35, 0, { button: "right" });
  await p.click('#ctx-menu [data-act="Select Chain"]');
  await p.keyboard.press("Delete");
  assert.equal(await kinds(), "");

  // The right-click menu ends a chain, and Enter repeats the last tool.
  await p.keyboard.press("Enter");
  await at(0, 0);
  await at(30, 0);
  await at(40, 10, { button: "right" });
  await at(45, 20); // closes the menu, draws nothing
  assert.equal(await kinds(), "line");
  await at(40, 10, { button: "right" });
  await p.click('#ctx-menu [data-act="End Chain"]');
  assert.equal(await p.isVisible("#end-chain"), false);
  // A steps through the styles of a tool.
  await tool("Circle");
  await p.keyboard.press("a");
  for (const q of [[-50, 20], [-30, 20], [-40, 30]]) await at(...q);
  assert.equal(await kinds(), "line,circle");
  // Double-click on empty space exits the sketch.
  await p.keyboard.press("Escape");
  await p.mouse.dblclick(...xy(60, -40));
  await p.waitForFunction(() => document.querySelector("#draft").style.display === "none");
  await pause();
  assert.equal(await p.isVisible("#draft"), false);
  assert.deepEqual(errors, []);
  console.log("Desktop sketching habits passed.");
} finally {
  await browser.close();
}
