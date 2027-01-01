import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(15000);
const click = (n) =>
  p
    .locator('[data-act="' + n + '"]')
    .first()
    .click();
const saved = () => p.evaluate(() => JSON.parse(localStorage.cad1));
const option = (key, value) =>
  p.selectOption('[data-pref="' + key + '"]', value);
const panel = (key) => p.click('#measure-window [data-tool="' + key + '"]');
const row = async (label, value) =>
  assert.equal(
    await p.textContent('#measure-results [data-label="' + label + '"] strong'),
    value,
    label,
  );
try {
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.click("#sp-ok");
  await click("Block");
  await p.click(".pm-ok");
  await p.keyboard.press("Control+1");
  const original = await saved();
  const b = await p.locator("#gl").boundingBox();
  const x = b.x + b.width / 2,
    y = b.y + b.height / 2;
  const k = 0.68 * Math.min(b.width / 60, b.height / 40);
  const at = (a, c) => p.mouse.click(x + a * k, y - c * k);
  // Preselection, then rotate the model without dropping selections.
  await at(0, 0);
  await click("Evaluate");
  await click("Measure");
  await row("Area", "2400.00 mm²");
  await row("Perimeter", "200.00 mm");
  await p.keyboard.press("Control+2");
  await at(0, 0);
  await row("Minimum distance", "30.00 mm");
  await row("ΔZ", "-30.00 mm");
  await panel("project");
  await option("project", "front");
  await row("Projected distance", "0.00 mm");
  await row("Along normal", "30.00 mm");
  await panel("unit");
  await option("unit", "in");
  await option("precision", "3");
  await row("Minimum distance", "1.181 in");
  await option("unit", "doc");
  await option("precision", "2");
  await panel("unit");
  await panel("xyz");
  assert.equal(await p.locator('[data-label="ΔZ"]').count(), 0);
  await panel("xyz");
  await p.click("#ms-collapse");
  assert.ok(await p.isVisible("#measure-overlay [data-callout]"));
  await p.click("#ms-collapse");
  await p.keyboard.press("Control+1");
  await p.click("#ms-clear");
  await at(0, 20);
  await row("Length", "60.00 mm");
  await at(30, 0);
  await row("Angle", "90.00°");
  await row("Total length", "100.00 mm");
  await p.keyboard.press("Delete");
  await row("Length", "60.00 mm");
  await p.click("#ms-clear");
  await at(-30, 20);
  await at(30, -20);
  await row("Distance", "72.11 mm");
  await panel("history");
  assert.match(await p.textContent("#ms-log"), /72.11 mm/);
  await panel("history");
  await panel("point");
  await at(-5, 2);
  await at(5, 2);
  const measured = parseFloat(
    await p.textContent('[data-label="Distance"] strong'),
  );
  assert.ok(Math.abs(measured - 10) < 0.1);
  await panel("point");
  await at(0, 0);
  await p.selectOption("#ms-filter", "ref1");
  await row("Minimum distance", "15.00 mm");
  await at(0, 26);
  assert.equal(await p.locator("#ms-list button").count(), 0);
  assert.deepEqual(await saved(), original);
  await at(0, 20);
  await p.click("#ms-sensor");
  await p.selectOption('[name="alert"]', "above");
  await p.fill('[name="limit"]', "65");
  await p.click(".dlg-foot .primary");
  const sensor = p.locator('[data-act="sensor:0"]');
  assert.match(await sensor.textContent(), /60.00 mm/);
  await click("Features");
  await click("Edit Feature");
  await p.fill('[name="width"]', "73.2");
  await p.click(".pm-ok");
  assert.match(await sensor.textContent(), /⚠.*73.20 mm/);
  await p.keyboard.press("Control+z");
  assert.match(await sensor.textContent(), /60.00 mm/);
  await sensor.click();
  await p.click("#sensor-delete");
  assert.equal(await sensor.count(), 0);
  await click("Evaluate");
  await click("Mass Properties");
  assert.match(await p.textContent("#modal"), /Volume/);
  await p.keyboard.press("Escape");
  await p.keyboard.press("m");
  await p.waitForSelector("#measure-window");
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("#measure-window").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Measure preselection, finite faces, edges, vertices, points, units, projection, history, sensors, rebuild, undo and cleanup passed.",
  );
} catch (e) {
  console.error(errors);
  await p.screenshot({ path: "/tmp/measure-failure.png" });
  throw e;
} finally {
  await browser.close();
}
