import assert from "node:assert/strict";
import { chromium } from "playwright";

// Draw and edit a 3D sketch with the pointer and with typed points.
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
  const row = (text) => p.locator("#tree .tree-btn", { hasText: text }).first();
  const press = (text) => p.locator("#prop-form .pm-tools button", { hasText: text }).click();
  const space = async (i = 0) => (await doc()).items[i].space;
  const gl = await p.locator("#gl").boundingBox();

  // Draw with the pointer, looking at the front.
  await tab("Sketch");
  await p.keyboard.press("Control+1");
  await cmd("3D Sketch");
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  const [cx, cy] = [gl.x + gl.width / 2, gl.y + gl.height / 2];
  await p.mouse.click(cx, cy);
  await p.mouse.move(cx + 80, cy + 2);
  await p.mouse.click(cx + 100, cy + 2);
  await p.mouse.click(cx + 100, cy - 90);
  await shot("3d-pointer");
  let names = await p.locator(".entity-list button").allTextContents();
  assert.match(names[0], /Line1.*along X/); assert.match(names[1], /Line2.*along Y/);
  // Tab turns to the next plane instead of leaving the view.
  await p.keyboard.press("Tab");
  assert.equal(await field("plane").inputValue(), "1");
  await press("Undo");
  assert.equal(await p.locator(".entity-list button").count(), 1);
  await p.click("#prop-form .pm-cancel");
  assert.equal((await doc()).items.length, 0);

  // Draw by typing the points, then add a length and a fillet.
  await cmd("3D Sketch");
  for (const at of [[0, 0, 0], [60, 0, 0], [60, 40, 0], [60, 40, 50]]) {
    for (const [i, k] of ["nx", "ny", "nz"].entries()) await field(k).fill(String(at[i]));
    await field("nz").press("Enter");
  }
  await press("End chain");
  assert.equal(await p.locator(".entity-list button").count(), 3);
  await p.locator(".entity-list button").nth(1).click();
  await field("radius").fill("8");
  await field("radius").press("Tab");
  await field("length").fill("55");
  await field("length").press("Tab");
  await field("fixLength").check();
  await shot("3d-edit");
  await ok();
  let s = await space();
  assert.deepEqual(s.nodes, [[0, 0, 0], [60, 0, 0], [60, 55, 0], [60, 55, 50]]);
  assert.equal(s.curves[1].length, 55); assert.equal(s.corners[2], 8);

  // Sweep a pipe along it, then change the sketch and see the pipe follow.
  await tab("Features");
  await cmd("Swept Boss/Base");
  await field("radius").fill("4");
  await ok();
  await shot("3d-pipe");
  const before = (await doc()).items[1].path.space.nodes[1][0];
  await row("3DSketch1").click();
  await p.locator("#ribbon [data-act='Edit Sketch']").first().click();
  await p.locator(".entity-list button").first().click();
  await field("ex").fill("90");
  await field("ex").press("Tab");
  await ok();
  assert.equal(before, 60);
  assert.equal((await doc()).items[1].path.space.nodes[1][0], 90);
  assert.equal((await doc()).items[1].path.space.nodes[2][0], 90);

  assert.deepEqual(errors, []);
  console.log("3D sketch UI checks passed");
} finally {
  await browser.close();
}
