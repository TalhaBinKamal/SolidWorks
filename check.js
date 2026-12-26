import { chromium } from "playwright";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
p.on("pageerror", console.error);
p.on("console", (m) => {
  if (m.type() === "error") console.log(m.text());
});
await p.goto(process.env.URL || "http://localhost:5173");
await p.waitForTimeout(1600);
await p.screenshot({ path: "/tmp/test.png" });
p.setDefaultTimeout(8000);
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
  console.log(
    "Sketch, extrusion, duplicate, mate, undo/redo, save, STL and insert passed",
  );
} finally {
  await browser.close();
}
