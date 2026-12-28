import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, devices } from "playwright";
import { parseXT, readXT } from "@margoengine/brep";
import { readParasolid } from "./xtReader.js";
import { writeXT } from "./xtWriter.js";

// Independent seven-node V13 sphere, 15 mm radius. One analytic face, no
// polygon soup, no stored mesh. The app must evaluate the surface to open it.
const sphere = Buffer.from(
  "T51 : TRANSMIT FILE created by modeller version 130000017 SCH_1300000_130060 " +
    "12 1 7 0 0 0 0 0 0 1000 1e-8 0 0 0 1 0 1 1 4 7 0 0 3 0 0 " +
    "19 2 2 0 1 0 3 4 S19 3 3 0 1 2 0 5 V" +
    "13 4 4 0 1 0 6 0 0 2 0 13 5 5 0 0 0 0 0 0 3 6 " +
    "14 6 6 0 ?0 0 0 4 7 +0 0 0 0 5 " +
    "53 7 7 0 6 0 0 0 +0 0 0 0.015 0 0 1 1 0 0 1 0\n",
);
assert.throws(
  () =>
    writeXT([
      {
        vertices: [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
        ],
        triangles: [[0, 1, 2]],
      },
    ]),
  /closed solids/,
);

// Nested shells in a single mesh represent a void. Never export two
// overlapping solids as a substitute.
const tetra = [
  [0, 0, 0],
  [10, 0, 0],
  [0, 10, 0],
  [0, 0, 10],
];
const faces = [
  [0, 1, 2],
  [0, 1, 3],
  [0, 2, 3],
  [1, 2, 3],
];
assert.throws(
  () =>
    writeXT([
      {
        vertices: [...tetra, ...tetra.map((v) => v.map((x) => 1 + x * 0.25))],
        triangles: [...faces, ...faces.map((f) => f.map((i) => i + 4))],
      },
    ]),
  /enclosed cavity/,
);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ ...devices["iPad Pro 11"] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.URL || "http://localhost:5173/");
  const open = async (name, buffer) => {
    const picker = page.waitForEvent("filechooser");
    await page.locator('[data-act="Open"]').first().tap();
    await (
      await picker
    ).setFiles({ name, buffer, mimeType: "application/octet-stream" });
    await page.waitForFunction(() => !document.querySelector("#file").value);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.cad1));
  const save = async (name) => {
    await page.locator('[data-act="Save As"]').first().tap();
    await page.tap('[data-sa-fmt="x_t"]');
    await page.fill("#sa-name", name);
    assert.equal(await page.inputValue("#sa-type"), "x_t");
    const download = page.waitForEvent("download");
    await page.tap("#modal .primary");
    const file = await download;
    assert.equal(file.suggestedFilename(), name + ".x_t");
    return readFileSync(await file.path());
  };
  await open("Ball.X_T", sphere);
  const ball = await saved();
  assert.equal(ball.name, "Ball");
  assert.ok(ball.items[0].indices.length > 50);
  assert.ok(Math.abs(Math.max(...ball.items[0].positions) - 15) < 0.01);
  assert.deepEqual(await save("copy"), sphere);
  await open("bad.x_t", Buffer.from("Not a Parasolid stream"));
  await page.waitForSelector("#modal[open]");
  assert.match(await page.innerText("#modal"), /Parasolid/);
  await page.tap("#modal .primary");
  assert.equal((await saved()).name, "Ball");

  // Input dimensions are always model mm, including when displaying inches.
  const block = {
    type: "Block",
    width: 28,
    height: 47,
    depth: 12,
    name: "Block1",
  };
  await open(
    "Pair.scadweb",
    Buffer.from(
      JSON.stringify({
        name: "Pair",
        docType: "Assembly",
        units: "IPS",
        items: [block, { ...block, name: "Block2", x: 50 }],
      }),
    ),
  );
  const data = await save("pair");
  assert.equal(readXT(data).schema, "SCH_1300000_13006");
  assert.deepEqual(
    parseXT(data).bodies.map((b) => b.faces.length),
    [6, 6],
  );
  const { items, warnings } = readParasolid(data);
  assert.deepEqual(warnings, []);
  assert.equal(items.length, 2);
  await open("Pair.xmt_txt", data);
  const pair = await saved();
  assert.equal(pair.items[1].format, "Parasolid");
  for (const [i, item] of pair.items.entries()) {
    const x = item.positions.filter((_, j) => j % 3 === 0);
    assert.ok(Math.abs(Math.min(...x) - (i * 50 - 14)) < 1e-4);
    assert.ok(Math.abs(Math.max(...x) - (i * 50 + 14)) < 1e-4);
  }
  await page.tap("#dp-toggle");
  await page.tap('[data-dp-hide="1"]');
  assert.equal((await saved()).items[1].hidden, true);
  const one = await save("visible");
  assert.equal(
    parseXT(one).bodies.length,
    1,
    "a hidden body must invalidate the original-file shortcut",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Parasolid touch Open and Save As, analytic sphere, original bytes, invalid input, units and multiple bodies passed.",
  );
} finally {
  await browser.close();
}
