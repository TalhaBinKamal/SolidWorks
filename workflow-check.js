import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error" && m.text().includes("THREE."))
    errors.push(m.text());
});
p.setDefaultTimeout(15000);
const load = async () => {
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.waitForSelector("#sp-ok");
};
const saved = () => p.evaluate(() => JSON.parse(localStorage.cad1));
const tool = (name) => p.click('#ribbon [data-act="' + name + '"]');
const section = () => p.click('#heads [data-act="Section View"]');
const accept = async (value) => {
  await p.fill("#md-input", value);
  await p.keyboard.press("Enter");
  await p.waitForSelector("#md-input", { state: "hidden" });
};
const drag = async (locator, dx, dy, button = "left") => {
  const box = await p.locator(locator).boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down({ button });
  await p.mouse.move(x + dx, y + dy, { steps: 3 });
  await p.mouse.up({ button });
};
try {
  await load();
  await p.click("#sp-sample");
  const before = await saved();
  const axis = () => p.locator("#axis").innerHTML();
  const initialAxis = await axis();
  // The left button draws a selection box, as on the desktop.
  await drag("#gl", 85, -55);
  assert.equal(await axis(), initialAxis);
  await drag("#gl", 85, -55, "middle");
  assert.notEqual(await axis(), initialAxis);
  assert.match(await p.innerText("#viewname"), /Custom/);
  assert.deepEqual(await saved(), before);
  await p.click('[data-act="Previous View"]');
  console.log("Left-drag selects and middle-drag rotates the 3D view without changing the part.");

  await section();
  await drag('#section-gizmo [data-key="offset"] path', -32, 14);
  assert.notEqual(+(await p.inputValue("#sec-offset")), 0);
  await p.fill("#sec-offset", "6");
  await p.click("[data-op=add]");
  await p.click("[data-mode=zonal]");
  await p.fill("#sec-tilt", "15");
  await p.click("[name=keepColor]");
  await p.click("[name=exclude1]");
  await p.click("#prop-form .pm-ok");
  const cut = await saved();
  assert.deepEqual(before.items, cut.items);
  assert.equal(cut.sectionView.planes.length, 2);
  assert.equal(cut.sectionView.planes[0].offset, 6);
  assert.equal(cut.sectionView.planes[1].tilt, 15);
  assert.equal(cut.sectionView.zonal, true);
  assert.deepEqual(cut.sectionView.excluded, [1]);
  await p.click("#section-edit");
  await p.fill("#sec-offset", "10");
  await p.click(".pm-cancel");
  assert.deepEqual((await saved()).sectionView, cut.sectionView);
  await section();
  assert.equal((await saved()).sectionView.active, false);
  await p.keyboard.press("Control+z");
  assert.deepEqual((await saved()).sectionView, cut.sectionView);
  console.log(
    "Section drag, zonal planes, body exclusion, edit, cancel, toggle and undo passed.",
  );

  await p.click('[data-act="New"]');
  await p.getByText("OK", { exact: true }).click();
  await p.click('#tabs [data-act="Sketch"]');
  await tool("Rectangle");
  const b = await p.locator("#draft").boundingBox();
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  const at = (a, c) => p.mouse.click(x + a, y + c),
    move = (a, c) => p.mouse.move(x + a, y + c);
  await at(-240, 80);
  await at(40, -60);
  await tool("Circle");
  await at(180, -100);
  await at(240, -100);
  await tool("Smart Dimension");
  const sketch = async () => (await saved()).items[0];
  const original = await sketch();
  await at(-100, -60);
  await move(-100, -140);
  assert.equal(await p.textContent("[data-dim-preview] text"), "70.00");
  await at(-100, -140);
  await p.fill("#md-input", "17+");
  assert.ok(await p.isDisabled("#md-ok"));
  await p.fill("#md-input", "2in");
  assert.equal(await p.textContent('[data-dim-idx="0"] text'), "50.80");
  await p.keyboard.press("Escape");
  assert.deepEqual(await sketch(), original);
  await at(-100, -60);
  await at(-100, -140);
  await accept("2in");
  assert.equal((await sketch()).dimensions[0].value, 50.8);
  await at(180, -100);
  await at(0, 0);
  await at(100, 145);
  await accept("25+25");
  assert.equal((await sketch()).entities[1].cx, 50);
  await at(260, -100);
  await at(305, -185);
  await accept("20");
  assert.equal((await sketch()).entities[1].r, 10);
  await drag('[data-dim-idx="0"] text', 0, -32);
  assert.ok(Math.abs((await sketch()).dimensions[0].ty - 43) < 0.05);
  await p.locator('[data-dim-idx="0"] text').click();
  await p.fill("#md-input", "105");
  await p.click("#md-cancel");
  assert.equal((await sketch()).dimensions[0].value, 50.8);
  await p.keyboard.press("Control+z");
  assert.equal((await sketch()).dimensions[0].ty, 35);
  await p.keyboard.press("Control+z");
  assert.equal((await sketch()).dimensions.length, 2);
  assert.equal((await sketch()).entities[1].r, 15);
  console.log(
    "Smart Dimension preview, invalid input, cancel, conversion, circle center, diameter, label dragging and undo passed.",
  );

  const sketchBeforeMeasure = await sketch();
  await p.click('#tabs [data-act="Evaluate"]');
  await tool("Measure");
  await at(260, -100);
  assert.equal(
    await p.textContent('[data-label="Diameter"] strong'),
    "30.00 mm",
  );
  await p.click("#ms-done");
  assert.deepEqual(await sketch(), sketchBeforeMeasure);
  assert.ok(await p.isVisible("#draft"));
  console.log(
    "Measuring an active sketch without exiting or driving its dimensions passed.",
  );

  const sheet = await browser.newPage({
    viewport: { width: 1360, height: 850 },
  });
  sheet.setDefaultTimeout(12000);
  sheet.on("pageerror", (e) => errors.push(e.message));
  await sheet.goto(process.env.URL || "http://localhost:5173");
  await sheet.click('[data-sp-type="Drawing"]');
  await sheet.click("#sp-ok");
  await sheet.click('#ribbon [data-act="Rectangle"]');
  const sheetPoint = async (a, b) => {
    const pt = await sheet.locator("#sheet2d").evaluate(
      (node, [x, y]) => {
        const v = new DOMPoint(x, y).matrixTransform(node.getScreenCTM());
        return [v.x, v.y];
      },
      [a, b],
    );
    await sheet.mouse.click(...pt);
  };
  await sheetPoint(90, 80);
  await sheetPoint(185, 145);
  await sheet.click('#ribbon [data-act="Smart Dimension"]');
  await sheetPoint(130, 80);
  await sheetPoint(130, 55);
  await sheet.click("#md-ok");
  assert.equal(await sheet.textContent("#sheet2d .sw-dim text"), "95.00");
  await sheet.click('#tabs [data-act="Evaluate"]');
  await sheet.click('#ribbon [data-act="Measure"]');
  await sheetPoint(130, 80);
  assert.equal(
    await sheet.textContent('[data-label="Length"] strong'),
    "95.00 mm",
  );
  await sheetPoint(130, 145);
  assert.equal(
    await sheet.textContent('[data-label="Minimum distance"] strong'),
    "65.00 mm",
  );
  await sheet.click("#ms-done");
  assert.deepEqual(errors, []);
  console.log("Sheet dimension placement passed.");
} catch (e) {
  await p.screenshot({ path: "/tmp/workflow-failure.png" });
  console.error(errors);
  throw e;
} finally {
  await browser.close();
}
