import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const left = new T.Mesh(new T.BoxGeometry(10, 10, 10)),
    right = new T.Mesh(new T.BoxGeometry(10, 10, 10).translate(20, 0, 0));
  right.userData.physicalMaterial = "6061 Alloy";
  const mp = massProperties([left, right], "Plain Carbon Steel");
  assert.ok(Math.abs(mp.massGrams - 10.5) < 1e-8);
  assert.ok(Math.abs(mp.centerOfMass.x - (20 * 2.7) / 10.5) < 1e-8);
  assert.ok(
    Math.abs(mp.inertia[1][1] - ((10.5 * 100) / 6 + (400 * 7.8 * 2.7) / 10.5)) <
      1e-8,
  );
  const { APPEARANCES, lookOf, PATTERNS } = await server.ssrLoadModule("/src/features/appearances.js");
  const { MATERIALS } = await server.ssrLoadModule("/src/features/materials.js");
  const names = new Set(APPEARANCES.map((a) => a.name));
  assert.equal(names.size, APPEARANCES.length);
  assert.ok(APPEARANCES.every((a) => PATTERNS.includes(a.pattern) && /^#[0-9a-f]{6}$/.test(a.color)));
  assert.deepEqual(MATERIALS.filter((m) => !names.has(m.appearance)), []);
  const glass = { material: "Glass" };
  assert.ok(lookOf({}, glass).transparency > 0.5);
  assert.equal(lookOf({ transparent: false }, glass).transparency, 0);
  assert.equal(lookOf({ color: "#123456" }, glass).color, "#123456");
  const imported = { color: "#ff0000", transparent: false, sourceAppearance: { specular: 1, shininess: 0.3, transparency: 0 } };
  assert.equal(lookOf(imported, glass).transparency, 0);
} finally {
  await server.close();
}
{
  const { MATERIALS, getMaterial } = await import("../../src/features/materials.js");
  const categories = new Set(MATERIALS.map((m) => m.category));
  for (const name of ["Glass", "AISI 1020", "Oak", "Water", "Pure Gold"])
    assert.equal(getMaterial(name).name, name);
  assert.equal(new Set(MATERIALS.map((m) => m.name)).size, MATERIALS.length);
  assert.equal(categories.size, 14);
  assert.ok(MATERIALS.every((m) => m.density > 0));
  // Saved projects and unknown names keep working.
  assert.equal(getMaterial("Matte Rubber").density, 1.15);
  assert.equal(getMaterial("Unspecified").name, "Plain Carbon Steel");
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e);
  });
  p.setDefaultTimeout(20000);
  const click = (s) => p.locator(s).first().click();
  const state = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const paint = async (value) =>
    p.locator("#property-color").evaluate((el, value) => {
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  const redPixels = async () => {
    const png = await p.locator("#gl").screenshot();
    return p.evaluate(async (bytes) => {
      const image = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const ctx = new OffscreenCanvas(image.width, image.height).getContext(
        "2d",
      );
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, image.width, image.height).data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4)
        if (
          data[i] > 100 &&
          data[i] > 2 * data[i + 1] &&
          data[i] > 2 * data[i + 2]
        )
          n++;
      return n;
    }, new Uint8Array(png));
  };
  const material = async (name, scope, keep = false) => {
    assert.equal(await p.inputValue("#mat-target"), scope);
    await p.fill("#mat-search", name);
    await p.check(`#mat-tree input[value="${name}"]`);
    if (keep) await p.uncheck('[name="applyColor"]');
    await click("#modal .primary");
  };
  await p.goto(process.env.URL || "http://localhost:5173");
  await click("#sp-ok");
  await click('#ribbon [data-act="Block"]');
  await click("#prop-form .pm-ok");
  await click('#tree [data-act="Edit Material"]');
  await material("Brass", "0");
  assert.equal((await state()).material, "Brass");
  console.log("Assigned part material");
  await click('#tabs [data-act="Assembly"]');
  await click('#ribbon [data-act="Duplicate"]');
  await p.locator('#tree [data-act="id0"]').first().click({ button: "right" });
  await click('#ctx-menu [data-act="Edit Material"]');
  await material("6061 Alloy", "1");
  const a = await state();
  assert.equal(a.items[0].physicalMaterial, "6061 Alloy");
  assert.equal(a.items[1].physicalMaterial, undefined);
  assert.equal(a.material, "Brass");
  console.log("Assigned individual body");
  await click('#heads [data-act="Appearance"]');
  assert.equal(await p.inputValue("#property-color"), "#d6dde5");
  const original = await redPixels();
  await paint("#f51e23");
  assert.ok((await redPixels()) > original + 500, "Visible color preview");
  await click("#prop-form .pm-cancel");
  assert.ok(
    (await redPixels()) < original + 500,
    "Cancel restores original color",
  );
  assert.equal((await state()).items[0].color, undefined);
  await click('#heads [data-act="Appearance"]');
  await paint("#f51e23");
  await p.fill("#property-transparency", "0.5");
  await click("#prop-form .pm-ok");
  const b = await state();
  assert.equal(b.items[0].color, "#f51e23");
  assert.equal(b.items[0].transparent, true);
  assert.equal(b.items[1].color, undefined);
  await click('#tree [data-act="Edit Material"]');
  await material("Plain Carbon Steel", "1", true);
  assert.equal((await state()).items[0].color, "#f51e23");
  await click('[data-task="Appearance"]');
  await p.fill("#appearance-search", "satin finish brass");
  await click('[data-appearance="satin finish brass"]');
  const c = await state();
  assert.equal(c.items[0].physicalMaterial, "Plain Carbon Steel");
  assert.deepEqual(c.items[0].appearance, { name: "satin finish brass" });
  assert.equal(c.items[0].color, undefined);
  await click('[data-act="Undo"]');
  assert.equal((await state()).items[0].color, "#f51e23");
  console.log("Preview, cancel, transparency and library passed");

  // OK without an edit changes nothing.
  await click('#heads [data-act="Appearance"]');
  const before = (await state()).items;
  await click("#prop-form .pm-ok");
  assert.deepEqual((await state()).items, before);
  // Swatches, HSV values and a surface finish.
  await click('#heads [data-act="Appearance"]');
  await click('.color-swatches [data-color="#0000ff"]');
  assert.equal(await p.inputValue("#property-color"), "#0000ff");
  await p.fill('[data-c="H"]', "120");
  assert.equal(await p.inputValue("#property-color"), "#00ff00");
  assert.equal(await p.inputValue('[data-c="G"]'), "255");
  await p.selectOption("#property-pattern", { label: "Knurled" });
  await click("#prop-form .pm-ok");
  const knurled = (await state()).items[0];
  assert.equal(knurled.color, "#00ff00");
  assert.equal(knurled.appearance.pattern, "Knurled");
  await click('[data-act="Undo"]');
  await click('#tabs [data-act="Evaluate"]');
  await click('#ribbon [data-act="Mass Properties"]');
  await p.selectOption("#report-scope", "0");
  assert.match(await p.textContent("#report-values"), /Mixed materials/);
  await p.keyboard.press("Escape");
  const [file] = await Promise.all([
    p.waitForEvent("download"),
    click('[data-act="Save"]'),
  ]);
  const buffer = await readFile(await file.path());
  await click('#tree [data-act="Edit Material"]');
  await p.selectOption("#mat-target", "0");
  await material("Brass", "0");
  assert.equal((await state()).items[0].color, undefined);
  await p
    .locator("#file")
    .setInputFiles({
      name: file.suggestedFilename(),
      mimeType: "application/octet-stream",
      buffer,
    });
  await p.waitForFunction(
    () => JSON.parse(localStorage.cad1).items[0].color === "#f51e23",
  );
  assert.equal((await state()).items[0].physicalMaterial, "Plain Carbon Steel");
  assert.deepEqual(errors, []);
  console.log("Verified mixed mass, material assignments and colors");
} finally {
  await browser.close();
}
