import assert from "node:assert/strict";
import { chromium } from "playwright";

// Use the Assembly tab the way a person does: insert, mate, drag, explode, animate.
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
  const near = (a, b, d = 0.01, label = "") => assert.ok(Math.abs(a - b) <= d, label + " " + a + " vs " + b);
  const cmd = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const choose = (n, label) => field(n).selectOption({ label });
  const items = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await p.textContent("#prop-form .work-status"));
    await p.click("#prop-form .pm-ok");
  };
  const cancel = () => p.click("#prop-form .pm-cancel");
  const part = (name, body) => ({
    name: name + ".scadweb", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name, docType: "Part", items: [{ name: "Boss-Extrude1", x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...body }] })),
  });
  const insert = async (name, body) => {
    const n = (await items()).length;
    await p.locator("#file").evaluate((e) => (e.dataset.mode = "Insert Part"));
    await p.locator("#file").setInputFiles(part(name, body));
    await p.waitForFunction((k) => JSON.parse(localStorage.cad1).items.length > k, n);
  };
  const gl = await p.locator("#gl").boundingBox();
  // Standard views center the model, so picks are offsets from the middle.
  const view = (n) => p.keyboard.press("Control+" + n);
  const at = (x, y) => [gl.x + gl.width / 2 + x, gl.y + gl.height / 2 - y];
  const pick = (x, y) => p.mouse.click(...at(x, y));
  const status = () => p.textContent("#prop-form .work-status");
  const drag = async (x, y, dx, dy, button = "left") => {
    await p.mouse.move(...at(x, y));
    await p.mouse.down({ button });
    await p.mouse.move(...at(x + dx / 2, y + dy / 2), { steps: 3 });
    await p.mouse.move(...at(x + dx, y + dy), { steps: 3 });
    await p.mouse.up({ button });
  };
  const newAssembly = async () => {
    await p.click('[data-act="New"]');
    await p.click('#modal [data-dtype="Assembly"]');
    await p.click("#modal .primary");
  };

  await newAssembly();
  assert.equal((await doc()).docType, "Assembly");
  await insert("Base", { type: "Block", width: 60, height: 40, depth: 30 });
  await insert("Lid", { type: "Block", width: 60, height: 40, depth: 10, x: 100, z: 50 });
  let list = await items();
  assert.ok(list[0].fixed && !list[1].fixed);
  assert.match(await p.textContent("#tree"), /\(f\) Base<1>[\s\S]*\(-\) Lid<1>/);

  // Front faces: z = 15 on the fixed base and z = 55 on the lid.
  await tab("Assembly");
  await cmd("Mate");
  await view(1);
  await pick(-200, 0);
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await pick(200, 0);
  assert.match(await status(), /Coincident · aligned/);
  await ok();
  await cancel();
  near((await items())[1].z, 10, 0.01, "front faces level");
  near((await items())[1].x, 100, 0.01, "x unchanged");
  assert.match(await p.textContent("#tree"), /Coincident1 \(Base<1>, Lid<1>\)/);

  // Dragging moves the free component only inside the plane of its mate.
  await view(1);
  await drag(200, 0, -60, 40);
  list = await items();
  assert.ok(list[1].x < 90 && list[1].y > 3, JSON.stringify(list[1]));
  near(list[1].z, 10, 0.01, "mate kept while dragging");
  near(list[0].x, 0, 1e-9, "the fixed base stays");
  await p.click('[data-act="Undo"]');
  near((await items())[1].x, 100, 1e-6, "undo drag");
  // A right drag turns it about the free axis.
  await drag(200, 0, 40, 60, "right");
  near((await items())[1].z, 10, 0.01);

  // Editing the base moves the mated lid.
  await p.click('[data-act="Undo"]').catch(() => {});
  await p.locator("#tree .tree-btn", { hasText: "Coincident1" }).dblclick();
  await choose("type", "Distance");
  await field("distance").fill("12");
  await ok();
  near(Math.abs((await items())[1].z - 10), 12, 0.01, "distance mate");

  // Fix and Float from the shortcut menu.
  await p.locator("#tree [data-item-idx='1']").click({ button: "right" });
  await p.locator("#ctx-menu button", { hasText: "Fix" }).click();
  assert.ok((await items())[1].fixed);
  await p.locator("#tree [data-item-idx='1']").click({ button: "right" });
  await p.locator("#ctx-menu button", { hasText: "Float" }).click();
  assert.ok(!(await items())[1].fixed);

  // Explode steps, then collapse.
  await cmd("Exploded View");
  await choose("component", "Lid<1>");
  await choose("axis", "X");
  await field("distance").fill("70");
  await ok();
  assert.equal((await doc()).explode.steps[0].distance, 70);
  assert.match(await p.textContent("#viewname"), /Exploded/);
  await cmd("Exploded View");
  assert.doesNotMatch(await p.textContent("#viewname"), /Exploded/);

  // Equal parts share one line in the bill of materials.
  await insert("Lid", { type: "Block", width: 60, height: 40, depth: 10, x: -100 });
  await tab("Assembly");
  await cmd("Bill of Materials");
  assert.match((await p.textContent("#modal .mp-table")).replace(/\s+/g, " "), /1Base12Lid2/);
  await p.click("#modal .primary");

  // A pin in a slot, through the panel.
  await newAssembly();
  await insert("Plate", { type: "Sketch", plane: "Front", depth: 10, entities: [
    { id: "e1", kind: "rect", x1: -60, y1: -30, x2: 60, y2: 30 }, { id: "e2", kind: "slot", x1: -25, y1: 0, x2: 25, y2: 0, r: 10 }] });
  await insert("Pin", { type: "Cylinder", radius: 10, height: 30, rx: 90, x: 110, z: 5 });
  await tab("Assembly");
  await cmd("Mate");
  await choose("type", "Slot");
  // Look down into the slot until its lower wall shows.
  await p.keyboard.press("Control+7");
  await p.waitForTimeout(400);
  await p.mouse.click(640, 410);
  await p.mouse.click(1020, 570);
  await choose("slotMode", "Center in slot");
  assert.match(await status(), /^Slot/);
  await ok();
  await cancel();
  near((await items())[1].x, 0, 0.01, "pin centered in its slot");
  // A carriage whose corner follows a sketch.
  await newAssembly();
  await insert("Rail", { type: "Block", width: 10, height: 10, depth: 10, y: -80 });
  await insert("Car", { type: "Block", width: 30, height: 20, depth: 10, x: 0, y: 60 });
  const d0 = await doc();
  d0.items.push({ type: "Sketch", name: "Track", plane: "Front", entities: [{ id: "e1", kind: "line", x1: -80, y1: 0, x2: 80, y2: 0 }] });
  await p.locator("#file").setInputFiles({ name: "Track.scadweb", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...d0, name: "Track" })) });
  await p.waitForFunction(() => JSON.parse(localStorage.cad1).name === "Track");
  await tab("Assembly");
  await cmd("Mate");
  await choose("type", "Path");
  await view(1);
  await p.keyboard.press("f");
  await p.waitForTimeout(300);
  await p.mouse.click(729, 288);
  await p.mouse.click(600, 435);
  await choose("pathMode", "Percent along path");
  await field("percent").fill("25");
  assert.match(await status(), /^Path/);
  await ok();
  await cancel();
  const car = (await items())[1];
  near(Math.abs(car.x - 15), 40, 0.01, "corner a quarter along the track");
  near(car.y, 10, 0.01, "corner on the track");
  // A rotary motor turns a shaft inside its concentric mate.
  await newAssembly();
  await insert("Hub", { type: "Cylinder", radius: 20, height: 20 });
  await insert("Shaft", { type: "Cylinder", radius: 8, height: 60, x: 80, rz: 90 });
  await tab("Assembly");
  await cmd("Mate");
  await view(1);
  await pick(-250, 0);
  await pick(250, 0);
  assert.match(await status(), /Concentric/);
  await ok();
  await cancel();
  near((await items())[1].x, 0, 0.01, "shaft centered");
  await p.click('[data-mtab="Motion Study 1"]');
  await p.click("#motion-pane form button");
  assert.match(await p.textContent(".motion-list"), /Rotary motor · Shaft<1> · 12 RPM/);
  await p.locator("#motion-pane [name=time]").fill("2.5");
  await p.click("#motion-pane [data-play]");
  await p.waitForTimeout(300);
  await p.click('[data-mtab="Model"]');
  assert.ok(!(await p.isVisible("#motion-pane")));
  assert.deepEqual(errors, []);
  console.log("Assembly checks passed");
} finally {
  await browser.close();
}
