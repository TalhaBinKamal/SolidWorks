import { chromium, devices } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ ...devices["iPad Pro 11"] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => {
    console.log(d.message());
    d.accept();
  });
  await page.goto(process.env.URL || "http://localhost:5173/");
  page.setDefaultTimeout(30000);
  const buffer = readFileSync(
    "node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.igs",
  );
  for (const name of ["Cube.IGS", "Block.iges"]) {
    const picker = page.waitForEvent("filechooser");
    await page.locator('[data-act="Open"]').first().tap();
    await (
      await picker
    ).setFiles({ name, mimeType: "application/octet-stream", buffer });
    await page.waitForFunction(
      (n) => JSON.parse(localStorage.cad1 || "{}").name === n,
      name.split(".")[0],
    );
    const item = await page.evaluate(
      () => JSON.parse(localStorage.cad1).items[0],
    );
    assert.equal(item.type, "Imported");
    assert.equal(item.indices.length, 36);
    assert.deepEqual(item.faceEnds, [2, 4, 6, 8, 10, 12]);
    for (let i = 0; i < 3; i++) {
      const coords = item.positions.filter((_, j) => j % 3 === i);
      assert.equal(Math.max(...coords) - Math.min(...coords), 10);
    }
    console.log(name, "passed");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
