// Native SOLIDWORKS files without a display mesh, templates, drawings, and the
// prompt for missing parts. Every file is generated here.
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync, deflateSync } from "node:zlib";
import { chromium } from "playwright";
import { explode, streamsOf } from "../../src/files/solidworksContainer.js";
import { readDrawing } from "../../src/files/solidworksDrawing.js";
import { solidWorksDocument } from "../../src/files/solidworksImport.js";
import { readSolidWorks } from "../../src/files/solidworksReader.js";

function chunk(name, data) {
  const zipped = deflateRawSync(data), label = Buffer.from(name), h = Buffer.alloc(30);
  h.set([20, 0, 6, 0, 8, 0], 4);
  h.writeUInt32LE(65536, 14);
  h.writeUInt32LE(zipped.length, 18);
  h.writeUInt32LE(data.length, 22);
  h.writeUInt32LE(label.length, 26);
  return Buffer.concat([h, label, zipped]);
}
const header = Buffer.alloc(16);
header[0] = 0x87;
const file = (streams) => new Uint8Array(Buffer.concat([header, ...Object.entries(streams).map(([name, data]) => chunk(name, data))]));
const u32 = (...v) => Buffer.from(new Uint32Array(v).buffer);
const f64 = (...v) => Buffer.from(new Float64Array(v).buffer);
const wide = (s) => Buffer.concat([Buffer.from([255, 254, 255, s.length]), Buffer.from(s, "utf16le")]);
const open = (name, bytes, more = []) => readSolidWorks([{ name, bytes }, ...more], { top: true });

// The published PKWARE example, as in releases before about 2005.
assert.equal(Buffer.from(explode(Uint8Array.from([0, 4, 0x82, 0x24, 0x25, 0x8f, 0x80, 0x7f]))).toString(), "AIAIAIAIAIAIA");
assert.equal(explode(Uint8Array.from([0, 4, 0x82])), null);

// A part with no display mesh opens from its exact body: a 15 mm sphere.
const sphere = Buffer.from(
  "T51 : TRANSMIT FILE created by modeller version 130000017 SCH_1300000_130060 " +
    "12 1 7 0 0 0 0 0 0 1000 1e-8 0 0 0 1 0 1 1 4 7 0 0 3 0 0 " +
    "19 2 2 0 1 0 3 4 S19 3 3 0 1 2 0 5 V" +
    "13 4 4 0 1 0 6 0 0 2 0 13 5 5 0 0 0 0 0 0 3 6 " +
    "14 6 6 0 ?0 0 0 4 7 +0 0 0 0 5 " +
    "53 7 7 0 6 0 0 0 +0 0 0 0.015 0 0 1 1 0 0 1 0\n",
);
const packed = deflateSync(sphere);
const frame = Buffer.from("231dd571da8148a2a85898b21b89ef99", "hex");
const body = Buffer.concat([Buffer.alloc(20), frame, u32(sphere.length, packed.length), packed, u32(0, 0)]);
const ball = file({ "Contents/Config-0-Partition": body });
for (const name of ["Ball.SLDPRT", "Ball.sldlfp", "Ball.PRTDOT"]) {
  const { doc, summary } = solidWorksDocument(open(name, ball));
  assert.equal(doc.name, "Ball");
  assert.equal(doc.docType, "Part");
  assert.ok(Math.abs(Math.max(...doc.items[0].positions) - 15) < 0.01);
  assert.match(summary, /exact bodies/);
}
// Nothing wrong is shown for damaged or missing data.
const broken = Buffer.from(body);
broken.fill(0, 60, 90);
assert.throws(() => open("Broken.SLDPRT", file({ "Contents/Config-0-Partition": broken })), /no readable shape/);
assert.throws(() => open("Empty.SLDPRT", new Uint8Array()), /0 bytes/);
assert.throws(() => open("Pointer.SLDPRT", new Uint8Array(Buffer.from("version https://git-lfs.github.com/spec/v1\n"))), /download pointer/);
assert.throws(() => open("Blank.SLDDRW", file({ "Contents/Other": u32(1) })), /no readable sheets/);

// A drawing of two sheets, 400 x 300 mm. Each has a frame, a note and a view
// of a 100 x 50 mm plate at 1:2 with a hidden line.
const W = 0.4, H = 0.3;
const line = (x1, y1, x2, y2) => Buffer.concat([u32(80, 4), f64(x1, y1, 0, x2, y2, 0)]);
const font = Buffer.concat([u32(98 + 2 * 5, 10), f64(0.004), u32(0), f64(0), u32(0, 0, 0), wide("Arial"), Buffer.alloc(40)]);
// The font's name sits 40 bytes into its record.
assert.equal(font.indexOf(wide("Arial")), 40);
const note = (s, x, y) => {
  const head = Buffer.alloc(48);
  head.writeUInt32LE(146 + 10 * s.length, 0);
  head.writeUInt32LE(18, 4);
  head.writeDoubleLE(x, 8);
  head.writeDoubleLE(y, 16);
  return Buffer.concat([head, wide(s), Buffer.alloc(60)]);
};
const border = [[0.01, 0.01, 0.39, 0.01], [0.39, 0.01, 0.39, 0.29], [0.39, 0.29, 0.01, 0.29], [0.01, 0.29, 0.01, 0.01], [0.2, 0.01, 0.2, 0.05], [0.2, 0.05, 0.39, 0.05], [0.25, 0.01, 0.25, 0.05], [0.3, 0.01, 0.3, 0.05]];
const marks = [[0.05, 0.25, 0.15, 0.25], [0.25, 0.1, 0.35, 0.1]];
const notes = [["FIRST", 0.05, 0.255], ["SECOND", 0.25, 0.105]];
const shared = "Made by the test";
const display = Buffer.concat([0, 1].flatMap((n) => [
  ...border.map((l) => line(...l)), font, note(shared, 0.21, 0.02), line(...marks[n]), font, note(...notes[n]),
]));
const at = [[0.05, 0.12], [0.25, 0.18]];
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const size = (scale) => Buffer.concat([Buffer.alloc(7), f64(scale, 2), Buffer.alloc(2), f64(H, W), Buffer.from([1])]);
const definition = Buffer.concat(at.flatMap(([x, y]) => [
  size(1), Buffer.alloc(40), f64(...identity, x, y, 0, 0.5), Buffer.alloc(8),
  f64(x - 0.005, y - 0.005, x + 0.055, y + 0.03, x, y, x + 0.05, y + 0.025, x, y, 0),
  Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 255, 255, 255, 255]), Buffer.alloc(20), size(2),
]));
const edge = (type, ...p) => Buffer.concat([u32(7, 1), Buffer.from([type, 3, 0, 0]), u32(p.length / 3), f64(...p), Buffer.alloc(24, 255)]);
const list = (...edges) => Buffer.concat([u32(edges.length), ...edges]);
const plate = (k) => Buffer.concat([
  f64(0, 0, 1), f64(0), f64(2), Buffer.from([25, 0]), Buffer.alloc(6),
  list(), list(),
  list(edge(0x21, 0, 0, 0, 0.1, 0, 0), edge(0x21, 0.1, 0, 0, 0.1, 0.05, 0), edge(0x21, 0.1, 0.05, 0, 0, 0.05, 0), edge(0x21, 0, 0.05, 0, 0, 0, 0)),
  list(edge(0x21, k, 0, -0.01, k, 0.05, -0.01)),
]);
const edges = Buffer.concat([
  Buffer.from([2, 0, 0, 0, 255, 255, 1, 0, 14, 0]), Buffer.from("uiViewBucket_c"), plate(0.03), Buffer.from([1, 0x80]), plate(0.07), Buffer.alloc(64),
]);
// The picture of a sheet as SOLIDWORKS saves it: 640 x 480, paper coloured.
function picture(lines) {
  const w = 640, h = 480, raw = Buffer.alloc((w * 3 + 1) * h, 225);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const k = w / W;
  for (const [x1, y1, x2, y2] of lines)
    for (let s = 0; s <= 2000; s++) {
      const x = Math.min(w - 1, Math.round((x1 + ((x2 - x1) * s) / 2000) * k)), y = Math.min(h - 1, Math.round((H - y1 - ((y2 - y1) * s) / 2000) * k));
      raw.fill(0, y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3);
    }
  const part = (name, data) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(name), data, Buffer.alloc(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", head), part("IDAT", deflateSync(raw)), part("IEND", Buffer.alloc(0))]);
}
const outline = ([x, y], k) => [[x, y, x + 0.05, y], [x + 0.05, y, x + 0.05, y + 0.025], [x, y + 0.025, x + 0.05, y + 0.025], [x, y, x, y + 0.025], [x + k / 2, y, x + k / 2, y + 0.025]];
const words = ([s, x, y]) => [[x, y + 0.002, x + s.length * 0.0032, y + 0.002]];
const sheet = (n) => picture([...border, marks[n], ...words(notes[n]), ...words([shared, 0.21, 0.02]), ...outline(at[n], [0.03, 0.07][n])]);
const streams = {
  "SheetPreviews/SheetNames": Buffer.concat([u32(2), wide("Front"), wide("Back")]),
  "Images/Sheet_0": sheet(0),
  "Images/Sheet_1": sheet(1),
  "Contents/Definition": definition,
  "Contents/DisplayLists": display,
  "Contents/VBLists": edges,
};
{
  const read = readDrawing(streamsOf(file(streams)));
  assert.deepEqual(read.sheets.map((s) => [s.name, s.w, s.h]), [["Front", W, H], ["Back", W, H]]);
  assert.deepEqual(read.views.map((v) => [v.sheet, v.edges.length, v.mode]), [[0, 5, 1], [1, 5, 1]]);
  const result = open("Plate.SLDDRW", file(streams));
  assert.deepEqual(result.warnings, []);
  const { doc } = solidWorksDocument(result);
  assert.equal(doc.docType, "Drawing");
  const sheets = [doc.drawing, doc.drawing.sheets[1]];
  sheets.forEach((s, n) => {
    assert.deepEqual(s.entities.filter((e) => e.type === "Note").map((e) => e.text), [shared, notes[n][0]]);
    const [view, ...others] = s.entities.filter((e) => e.type === "Model View");
    assert.equal(others.length, 0);
    assert.deepEqual([view.x, +view.y.toFixed(3), +view.w.toFixed(3), +view.h.toFixed(3)], [at[n][0] * 1000, +((H - at[n][1]) * 1000 - 25).toFixed(3), 50, 25]);
    assert.deepEqual([view.lines.length, view.hidden.length], [4, 1]);
    assert.equal(view.scaleValue, 0.5);
  });
}
// A view whose lines are not in the file is shown as its picture, and said so.
{
  const { "Contents/VBLists": _, ...rest } = streams;
  const result = open("Plate.SLDDRW", file(rest));
  assert.match(result.warnings.join(" "), /2 of 2 views are not saved.*low-resolution/);
  assert.ok(result.drawing.entities.some((e) => e.crop && e.img.startsWith("data:image/png")));
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.URL || "http://localhost:5173/");
  const input = (name, bytes) => ({ name, buffer: Buffer.from(bytes), mimeType: "application/octet-stream" });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.cad1));
  await page.setInputFiles("#file", input("Plate.SLDDRW", file(streams)));
  await page.waitForFunction(() => /Opened Plate · 2 sheets · 2 views/.test(document.querySelector("#hint").textContent));
  assert.equal((await saved()).drawing.sheets.length, 2);
  // The file's own title block is used, and both sheets draw.
  assert.equal(await page.locator(".sw-titleblock").count(), 0);
  assert.ok((await page.locator(".drw-ent").count()) >= 4);
  assert.equal(await page.getByText("SECOND").count(), 0);
  await page.getByText("Back", { exact: true }).last().click();
  await page.locator("text=SECOND").first().waitFor();
  // Parts that an assembly needs are asked for, and complete it in place.
  const xml = '<s><swFile id="1" swPath="Rig.SLDASM"/><swFile id="2" swPath="C:\\CAD\\Ball.SLDPRT"/><swModel id="3" swFileRef="2" swName="Ball"/>' +
    '<swModel id="4" swFileRef="1" swName="Rig"><swReference swModelRef="3" swName="Ball" swReferenceNumber="1" swTransform="1 0 0 0 0 1 0 0 0 0 1 0 .02 0 0 1"/></swModel>' +
    '<swConfiguration swModelRef="4" swMostRecentConfiguration="YES"/></s>';
  await page.setInputFiles("#file", input("Rig.SLDASM", file({ "swXmlContents/COMPINSTANCETREE": Buffer.from(xml) })));
  await page.locator('[data-find="files"]').waitFor();
  assert.match(await page.innerText("#modal"), /Ball\.SLDPRT/);
  const folder = await mkdtemp(join(tmpdir(), "parts-"));
  await writeFile(join(folder, "Ball.SLDPRT"), ball);
  await writeFile(join(folder, "notes.txt"), "not a part");
  const chooser = page.waitForEvent("filechooser");
  await page.click('[data-find="folder"]');
  await (await chooser).setFiles(folder);
  await page.waitForFunction(() => /Opened Rig · 1 component/.test(document.querySelector("#hint").textContent));
  const rig = await saved();
  assert.equal(rig.docType, "Assembly");
  assert.equal(rig.items[0].x, 20);
  assert.equal(await page.locator("#modal[open]").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Exact bodies, templates, drawings, damaged files and the missing parts prompt passed.");
} finally {
  await browser.close();
}
