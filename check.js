import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error") console.log(m.text());
});
await p.goto(process.env.URL || "http://localhost:5173");
await p.waitForTimeout(1600);
await p.screenshot({ path: "/tmp/test.png" });
p.setDefaultTimeout(20000);
const click = (n) =>
  p
    .locator('[data-act="' + n + '"]')
    .first()
    .click();
const ok = () => p.getByText("OK", { exact: true }).click();
const state = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
const verify = async (count) => {
  if ((await state()).length !== count) throw Error("Unexpected item count");
};
try {
  await p.click("#sp-sample");
  await p.click('[data-twisty="feat-0"]');
  await click("preset:0");
  await p.click("#prop-form .pm-cancel");
  await click("Make Drawing");
  const png = p.waitForEvent("download");
  await p.getByText("Save PNG").click();
  await (await png).saveAs("/tmp/drawing.png");
  await p.getByText("Close", { exact: true }).click();
  await click("New");
  await ok();
  await verify(0);
  await click("Sketch");
  await click("Rectangle");
  for (const [x, y] of [
    [410, 265],
    [690, 465],
  ])
    await p.locator("#draft").click({ position: { x, y } });
  await verify(1);
  await click("Extruded Boss/Base");
  await ok();
  if ((await state())[0].depth !== 25) throw Error("Extrusion failed");
  await click("Hole Wizard");
  await ok();
  if (!(await state())[0].ops[0].cut) throw Error("Hole missing");
  await click("Undo");
  await click("Undo");
  await click("id0");
  await click("Revolved Boss/Base");
  await ok();
  if (!(await state())[0].revolve) throw Error("Revolve failed");
  await click("Undo");
  await click("id0");
  await click("Extruded Boss/Base");
  await ok();
  await click("Assembly");
  await click("Duplicate");
  await verify(2);
  await click("Mate");
  await ok();
  await click("Undo");
  await click("Redo");
  await verify(2);
  const save = p.waitForEvent("download");
  await click("Save");
  const file = await (await save).path();
  await click("Evaluate");
  const stl = p.waitForEvent("download");
  await click("Export STL");
  const { statSync } = await import("node:fs");
  if (statSync(await (await stl).path()).size < 684) throw Error("Empty mesh");
  await click("Assembly");
  await p.locator("#file").evaluate((e) => (e.dataset.mode = "Insert Part"));
  await p.locator("#file").setInputFiles(file);
  await p.waitForTimeout(300);
  await verify(4);
  // Pick the front of a solid, create a face sketch and make a through cut.
  await click("New");
  await ok();
  await click("Block");
  await ok();
  const gl = await p.locator("#gl").boundingBox();
  const x = gl.x + gl.width / 2,
    y = gl.y + gl.height / 2;
  const planar = async (dx, dy) => {
    await p.mouse.click(x + dx, y + dy);
    await p.locator("#face-bar").waitFor();
  };
  await planar(-50, 60);
  await p.locator('#face-bar [data-act="Extruded Cut"]').click();
  await click("Circle");
  await p.mouse.click(x, y);
  await p.mouse.click(x + 110, y);
  await p.keyboard.press("Control+z");
  await verify(1);
  await p.keyboard.press("Control+y");
  await verify(2);
  await click("Exit Sketch");
  await p.screenshot({ path: "/tmp/handle.png" });
  const handle = p.locator("#depth-handle rect");
  await handle.waitFor();
  if (!(await p.isChecked('[name="reverse"]')))
    throw Error("Cut not directed into solid");
  const rect = await handle.boundingBox();
  await p.mouse.move(rect.x + 10, rect.y + 10);
  await p.mouse.down();
  await p.mouse.move(rect.x + 65, rect.y - 25, { steps: 3 });
  await p.mouse.up();
  if (+(await p.inputValue('[name="depth"]')) <= 25)
    throw Error("Depth drag failed");
  await p.selectOption('[name="endCondition"]', { label: "Through All" });
  await ok();
  const part = (await state())[0];
  if (!part.ops?.[0]?.cut || part.ops[0].item.depth < 30)
    throw Error("Through cut missing");
  await p.screenshot({ path: "/tmp/cut-result.png" });
  await click("profile:0:0");
  await click("Rectangle");
  await p.mouse.click(x - 65, y - 55);
  await p.mouse.click(x + 65, y + 55);
  await click("Cancel Sketch");
  if ((await state())[0].ops[0].item.entities.length !== 1)
    throw Error("Sketch cancel retained edits");
  await click("operation:0:0");
  await p.selectOption('[name="endCondition"]', { label: "Blind" });
  await p.fill('[name="depth"]', "7");
  await ok();
  if ((await state())[0].ops[0].item.depth !== 7)
    throw Error("Edit cut failed");
  await p.keyboard.press("Control+5");
  await planar(0, 0);
  await click("Face Sketch");
  await click("Convert Entities");
  if ((await state())[1].entities.length !== 1)
    throw Error("Face conversion failed");
  await click("Undo");
  await click("Circle");
  await p.mouse.click(x, y);
  await p.keyboard.type("14");
  await p.keyboard.press("Enter");
  if ((await state())[1]?.entities[0]?.r !== 7)
    throw Error("Typed diameter missing");
  await click("Extruded Boss/Base");
  if (!(await p.isChecked('[name="merge"]')))
    throw Error("Merge result not set");
  await p.fill('[name="depth"]', "12");
  await ok();
  await verify(1);
  const merged = (await state())[0];
  if (
    merged.ops.length !== 2 ||
    merged.ops[1].cut ||
    merged.ops[1].item.support.matrix[9] < 0.99
  )
    throw Error("Top boss failed");
  await p.screenshot({ path: "/tmp/boss-result.png" });
  console.log(
    "Face sketch, depth drag, cut, edit, cancel, conversion, merge passed",
  );

  await p.keyboard.press("Control+4");
  await p.mouse.click(x, y + 50, { button: "right" });
  await p.locator('#ctx-menu [data-act="Face Sketch"]').first().click();
  await click("Center Rectangle");
  await p.mouse.click(x, y);
  await p.keyboard.type("12");
  await p.keyboard.press("Tab");
  await p.keyboard.type("16");
  await p.keyboard.press("Enter");
  const rectangle = (await state())[1];
  if (rectangle?.entities[0]?.x2 !== 6 || rectangle?.entities[0]?.y2 !== 8)
    throw Error("Numeric rectangle dimensions failed");
  await click("Cancel Sketch");
  await planar(0, 0);
  await p.locator('#face-bar [data-act="Hole Wizard"]').click();
  await p.mouse.click(x + 25, y + 10);
  await ok();
  const hole = (await state())[0].ops.at(-1).item;
  if (
    hole.type !== "Cylinder" ||
    hole.support.matrix[4] < 0.999 ||
    hole.support.matrix[14] >= 0
  )
    throw Error("Hole position or axis incorrect");
  console.log(
    "Right-click sketch, typed dimensions and Hole Wizard placement passed",
  );
  const faceDownload = p.waitForEvent("download");
  await click("Save");
  const path = await (await faceDownload).path();
  const saved = await state();
  await click("New");
  await ok();
  await verify(0);
  const chooser = p.waitForEvent("filechooser");
  await click("Open");
  await (await chooser).setFiles(path);
  await p.waitForFunction(
    () => JSON.parse(localStorage.cad1).items[0]?.ops?.length === 3,
  );
  if (JSON.stringify(saved) !== JSON.stringify(await state()))
    throw Error("Project did not round-trip");
  console.log("Saved face features reopened successfully");
  if (errors.length) throw Error(errors.join(" / "));
  console.log("Drawing, through hole and revolve passed");
  console.log(
    "Sketch, extrusion, duplicate, mate, undo/redo, save, STL and insert passed",
  );
} finally {
  await browser.close();
}
