import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { deflateRawSync, deflateSync } from "node:zlib";
import { chromium, devices } from "playwright";
import CFB from "cfb";
import { zipSync } from "three/addons/libs/fflate.module.js";
import { readSolidWorks } from "../../src/files/solidworksReader.js";
import { solidWorksDocument } from "../../src/files/solidworksImport.js";

// A small reproducible display cache. No customer drawings are distributed.
function chunk(name, data) {
  const zipped = deflateRawSync(data);
  const h = Buffer.alloc(30);
  h.set([20, 0, 6, 0, 8, 0], 4);
  h.writeUInt32LE(65536, 14);
  h.writeUInt32LE(zipped.length, 18);
  h.writeUInt32LE(data.length, 22);
  h.writeUInt32LE(name.length, 26);
  return Buffer.concat([h, Buffer.from(name), zipped]);
}
const header = Buffer.alloc(16);
header[0] = 0x87;
const square = Buffer.concat([
  Buffer.from("TessData"),
  Buffer.from(new Uint32Array([4, 8, 2, 1, 4, 0, 0, 2, 4]).buffer),
  Buffer.from(
    new Float32Array([
      0, 0, 0, 0.01, 0, 0, 0, 0.01, 0, 0.01, 0.01, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1,
    ]).buffer,
  ),
]);
const displayName = "Contents/DisplayLists";
const treeName = "swXmlContents/COMPINSTANCETREE";
const label = "Plate-1@Rig";
const display = Buffer.concat([
  Buffer.from([255, 254, 255, label.length]),
  Buffer.from(label, "utf16le"),
  square,
]);
const xml = Buffer.from(
  '<swSolidWorks><swFile id="1" swPath="Rig.SLDASM"/><swFile id="2" swPath="C:\\CAD\\Plate.SLDPRT"/>' +
    '<swModel id="3" swFileRef="2" swName="Plate" swBoundingBox="0 0 0 .01 .01 0"/>' +
    '<swModel id="4" swFileRef="1" swName="Rig">' +
    '<swReference swModelRef="3" swName="Plate" swReferenceNumber="1" swTransform="1 0 0 0 0 1 0 0 0 0 1 0 .025 0 0 1"/>' +
    '<swReference swModelRef="3" swName="Plate" swReferenceNumber="2" swTransform="0 1 0 0 -1 0 0 0 0 0 1 0 0 .05 0 1"/>' +
    '<swReference swModelRef="3" swReferenceNumber="3" swSuppressed="YES"/>' +
    '</swModel><swConfiguration swModelRef="4" swMostRecentConfiguration="YES"/></swSolidWorks>',
);
const part = Buffer.concat([header, chunk(displayName, square)]);
const references = Buffer.concat([header, chunk(treeName, xml)]);
// Explicit array descriptors and a local color override on reused geometry.
const descriptor = Buffer.from(new Uint32Array([12, 100, 2, 4]).buffer);
const face = Buffer.concat([
  square.subarray(8, 28),
  descriptor,
  square.subarray(44, 92),
  descriptor,
  square.subarray(92),
]);
function finish(r, g, b) {
  const record = Buffer.alloc(18);
  record.set([255, 255, 255, 255, 52, 128, r, g, b, 0]);
  return Buffer.concat([
    record,
    Buffer.from([255, 254, 255, 0, 255, 254, 255, 0]),
    Buffer.from(new Float64Array([0.2, 0.8, 0.5, 0.3, 0, 0]).buffer),
  ]);
}
const colored = Buffer.concat([
  references,
  chunk(
    displayName,
    Buffer.concat([
      display.subarray(0, display.length - square.length),
      finish(255, 0, 0),
      finish(0, 80, 255),
      face,
      face,
    ]),
  ),
]);
const restored = solidWorksDocument(
  readSolidWorks([{ name: "Rig.SLDASM", bytes: new Uint8Array(colored) }]),
).doc;
assert.equal(restored.material, "Unspecified");
assert.deepEqual(
  restored.items.map((i) => i.color),
  ["#ff0000", "#0050ff"],
);
assert.deepEqual(restored.items[0].faceEnds, [2, 4]);
assert.deepEqual(Array.from(restored.items[0].normals).slice(0, 3), [0, 0, 1]);
const embedded = Buffer.concat([references, chunk(displayName, display)]);
const archive = Buffer.from(
  zipSync({
    "Rig.SLDASM": references,
    "Parts/plate.sldprt": part,
    "other.txt": square,
  }),
);
const compound = CFB.utils.cfb_new();
for (const [name, value] of [
  [displayName, display],
  [treeName, xml],
]) {
  const compressed = deflateSync(value);
  const header = Buffer.alloc(24);
  header.writeUInt32LE(value.length, 16);
  header.writeUInt32LE(compressed.length, 20);
  CFB.utils.cfb_add(
    compound,
    name + "__ZLB",
    Buffer.concat([header, compressed]),
  );
}
const ole = CFB.write(compound, { type: "buffer" });
function verify(doc) {
  assert.equal(doc.docType, "Assembly");
  assert.equal(doc.items.length, 2);
  const [a, b] = doc.items;
  assert.equal(a.name, "Plate-1");
  assert.equal(a.x, 25);
  assert.ok(Math.abs(a.positions[3] - 10) < 1e-5);
  assert.deepEqual(a.indices, [0, 1, 2, 2, 1, 3]);
  assert.equal(b.name, "Plate-2");
  assert.equal(b.y, 50);
  assert.ok(Math.abs(b.rz - 90) < 1e-5);
}
for (const [name, bytes] of [
  ["rig.SLDASM", embedded],
  ["old.SldAsm", ole],
  ["rig.zip", archive],
]) {
  verify(
    solidWorksDocument(readSolidWorks([{ name, bytes: new Uint8Array(bytes) }]))
      .doc,
  );
}
{
  const { items, missing } = readSolidWorks([{ name: "Rig.SLDASM", bytes: references }]);
  assert.deepEqual([items.length, missing], [0, ["Plate.SLDPRT"]]);
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ ...devices["iPad Pro 11"] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.URL || "http://localhost:5173/");
  const input = (name, buffer) => ({
    name,
    buffer,
    mimeType: "application/octet-stream",
  });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.cad1));
  async function open(files) {
    const picker = page.waitForEvent("filechooser");
    await page.locator('[data-act="Open"]').first().tap();
    await (await picker).setFiles(files);
    await page.waitForFunction(() => !document.querySelector("#file").value);
    const modal = page.locator("#modal[open]");
    if (!(await modal.isVisible())) return "";
    const message = await modal.innerText();
    await modal.locator(".primary").tap();
    return message;
  }
  for (const files of [
    input("Rig.SLDASM", embedded),
    input("Rig.zip", archive),
    input("Rig.sldasm", ole),
    [input("Plate.SLDPRT", part), input("Rig.sldasm", references)],
  ]) {
    const message = await open(files);
    assert.equal(message, "");
    assert.match(await page.innerText("#hint"), /Approximate measurements/);
    await page.tap("#import-info");
    assert.match(await page.innerText("#modal"), /Physical material is unspecified/);
    await page.tap("#modal .primary");
    verify(await saved());
    assert.equal(await page.innerText("#tabs .active"), "Assembly");
  }
  const download = page.waitForEvent("download");
  await page.locator('[data-act="Save"]').first().tap();
  const project = await download;
  assert.match(project.suggestedFilename(), /\.scadweb$/);
  const payload = await readFile(await project.path());
  verify(JSON.parse(payload));
  await open(input("Reopened.scadweb", payload));
  verify(await saved());
  const unchanged = await saved();
  for (const bytes of [
    references,
    Buffer.from([0xff, 0xe2, 0x45, 0]),
    Buffer.alloc(0),
  ]) {
    const message = await open(input("Incomplete.SLDASM", bytes));
    assert.match(message, /STEP/);
    assert.doesNotMatch(message, /JSON|Unexpected token|Unrecognized token/i);
    assert.deepEqual(await saved(), unchanged);
  }
  await open(input("Painted.SLDASM", colored));
  await page.locator('#tree [data-act="id0"]').first().tap();
  await page.tap('#tree [data-act="Edit Material"]');
  assert.equal(await page.inputValue("#mat-target"), "1");
  await page.fill("#mat-search", "brass");
  await page.locator('#mat-tree input[value="Brass"]').tap();
  await page.tap("#modal .primary");
  const painted = await saved();
  assert.equal(painted.items[0].physicalMaterial, "Brass");
  assert.equal(painted.items[0].color, undefined);
  assert.equal(painted.items[1].color, "#0050ff");
  assert.equal(painted.material, "Unspecified");
  await page.tap('[data-task="Appearance"]');
  await page.fill("#appearance-search", "satin finish aluminum");
  await page.tap('[data-appearance="satin finish aluminum"]');
  assert.equal((await saved()).items[0].appearance.name, "satin finish aluminum");
  assert.equal((await saved()).items[0].physicalMaterial, "Brass");
  await page.tap("#td-close");
  const legacy = Buffer.from('\ufeff  {"items":[],"name":"Recovered"}');
  assert.equal(await open(input("Legacy.SLDASM", legacy)), "");
  assert.equal((await saved()).name, "Recovered");
  assert.equal((await saved()).docType, "Assembly");
  assert.equal(await page.isVisible("#import-info"), false);
  assert.equal(await open(input("Plate.sldprt", part)), "");
  assert.equal(await page.isVisible("#import-info"), true);
  assert.equal((await saved()).docType, "Part");
  const stale = Buffer.concat([header, chunk(treeName, Buffer.from(
    xml.toString().replace("<swConfiguration ", '<swConfiguration swConfigurationNeedsUpdate="YES" '),
  )), chunk(displayName, display)]);
  assert.match(await open(input("Rig.SLDASM", stale)), /needs a rebuild/);
  assert.deepEqual(errors, []);
  console.log(
    "Assembly caches, legacy OLE, ZIP, part resolution, instance transforms, failure recovery and web projects passed.",
  );
} finally {
  await browser.close();
}
