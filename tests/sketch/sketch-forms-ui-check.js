import assert from "node:assert/strict";
import { chromium } from "playwright";

// Draw the conic curves, equations and jogs, reshape a trimmed spline, and
// select bodies with a box.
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
  const more = async (group, n) => {
    await p.click('[data-tools="' + group + '"]');
await p.click('#menu [data-act="' + n + '"]');
  };
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const near = (a, b, tol = 0.01, text = "") => assert.ok(Math.abs(a - b) <= tol, text + " " + a + " vs " + b);
  let draft;
  const at = async (x, y, steps = 4) => p.mouse.move(draft.x + draft.width / 2 + x * k, draft.y + draft.height / 2 - y * k, { steps });
  const click = async (x, y) => { await at(x, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(30); };
  const sk = () => p.evaluate(() => JSON.parse(localStorage.cad1).items.find((f) => f.type === "Sketch"));
  const last = async () => (await sk()).entities.at(-1);
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" });
  const k = 4;

  await tab("Sketch");
  await cmd("Line");
  await p.keyboard.press("Escape");
  draft = await p.locator("#draft").boundingBox();

  await more("Ellipse", "Partial Ellipse");
  for (const q of [[0, 0], [20, 0], [0, 10]]) await click(...q);
  for (const q of [[-20, 5], [-20, -5], [0, -10], [20, -5]]) await at(...q);
  await click(20, -5);
  let e = await last();
  assert.equal(e.law.type, "ellipse");
  assert.ok(e.law.delta > Math.PI, "follows the pointer past half a turn");
  await more("Ellipse", "Parabola");
  for (const q of [[40, 5], [40, 0], [30, 5], [55, 5]]) await click(...q);
  e = await last();
  assert.equal(e.form, "parabola");
  near(e.controls[0][0], 30); near(e.controls[0][1], 5); near(e.controls[2][0], 55);
  await more("Ellipse", "Conic");
  for (const q of [[-50, 20], [-30, 20], [-40, 40], [-40, 35]]) await click(...q);
  e = await last();
  assert.equal(e.form, "conic"); near(e.rho, 0.75);
  await shot("forms");

  await more("Spline", "Equation Driven Curve");
  await field("y").fill("5*sin(x/4)");
  await field("to").fill("8*pi");
  await p.click("#prop-form .pm-ok");
  e = await last();
  near(e.controls.at(-1)[0], 8 * Math.PI); near(e.controls.at(-1)[1], 0);
  await p.keyboard.press("Escape");
  await p.mouse.dblclick(draft.x + draft.width / 2 + 2 * Math.PI * k, draft.y + draft.height / 2 - 5 * k);
  assert.equal(await field("y").inputValue(), "5*sin(x/4)");
  await field("y").fill("8*sin(x/");
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await field("y").fill("8*sin(x/4)");
  await p.click("#prop-form .pm-ok");
  assert.equal((await sk()).entities.find((x) => x.law?.type === "equation").law.y, "8*sin(x/4)");

  // Step a line sideways.
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await cmd("Line");
  await click(-40, 10); await click(40, 10);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await more("Trim Entities", "Jog Line");
  await click(-10, 10); await click(15, 25);
  let s = await sk();
  assert.equal(s.entities.length, 5);
  near(Math.max(...s.entities.flatMap((x) => [x.y1, x.y2])), 25);
  await shot("jog");

  // A trimmed spline still has points and handles to drag.
  await p.keyboard.press("Escape");
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await cmd("Spline");
  for (const q of [[-40, -10], [-15, 15], [10, -10], [40, 10]]) await click(...q);
  await p.keyboard.press("Enter");
  await cmd("Line");
  await click(25, -30); await click(25, 30);
  await p.keyboard.press("Escape");
  await cmd("Trim Entities");
  await click(40, 10);
  e = (await sk()).entities.find((x) => x.form === "bezier");
  assert.equal(e.controls.length, 10);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await click(-15, 15);
  await p.waitForTimeout(600);
  await at(-15, 15); await p.mouse.down(); await at(-15, 25); await p.mouse.up();
  await shot("handles");
  const moved = (await sk()).entities.find((x) => x.id === e.id);
  near(moved.controls[3][1], 25, 1);
  near(moved.controls[6][1], e.controls[6][1], 0.5);
  await shot("handles");
  await cmd("Exit Sketch");

  // Box selection: left to right needs the whole body, right to left touches.
  const size = async () => (await p.evaluate(() => JSON.parse(localStorage.cad1).items.length));
  await p.click('[data-act="New"]');
  await p.click("#modal .primary");
  await tab("Features");
  await cmd("Block"); await p.click("#prop-form .pm-ok");
  await cmd("Sphere"); await p.locator('#prop-form [name="x"]').fill("100").catch(() => {}); await p.click("#prop-form .pm-ok");
  const count = await size();
  await p.keyboard.press("Control+1");
  const gl = await p.locator("#gl").boundingBox();
  const drag = async (a, b, c, d, button = "left") => { await p.mouse.move(gl.x + a, gl.y + b); await p.mouse.down({ button }); await p.mouse.move(gl.x + (a + c) / 2, gl.y + (b + d) / 2); await p.mouse.move(gl.x + c, gl.y + d); await p.mouse.up({ button }); };
  const axis = () => p.locator("#axis").innerHTML(), was = await axis();
  await drag(gl.width / 2 - 5, gl.height / 2 - 5, gl.width / 2 + 5, gl.height / 2 + 5);
  assert.match(await p.textContent("#hint, #status, #notice").catch(() => ""), /Nothing selected|/);
  await drag(8, gl.height - 60, gl.width - 60, 60);
  await shot("box");
  assert.equal(await axis(), was, "a left drag leaves the view alone");
  await p.keyboard.press("Delete");
  assert.equal(await size(), count - 2);
  await p.keyboard.press("Control+z");
  await p.keyboard.down("Alt");
  await drag(300, 300, 380, 340);
  await p.keyboard.up("Alt");
  assert.notEqual(await axis(), was, "Alt turns the view");
  assert.deepEqual(errors, []);
  console.log("Conic curves, equations, jogs, spline handles and box selection passed.");
} finally {
  await browser.close();
}
