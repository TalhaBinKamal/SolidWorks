import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import * as T from "three";

// Appearances of single faces: following edits, copies, and the two ways to apply them.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
try {
  const { geometry } = await server.ssrLoadModule("/src/features/model.js");
  const { propagate, numberOperations } = await server.ssrLoadModule("/src/features/featureRefs.js");
  const { independentCopy, place } = await server.ssrLoadModule("/src/features/featureLinks.js");
  const { facePatch, meshTriangles } = await server.ssrLoadModule("/src/geometry/faces.js");
  const { faceLooks, setFaceLook } = await server.ssrLoadModule("/src/features/faceLooks.js");
  const red = { color: "#ff0000" };
  const paint = (f, test, own = red) => {
    const g = geometry(f);
    const i = meshTriangles(g).findIndex((t) => t.normal.lengthSq() && test(t));
    const patch = facePatch({ object: new T.Mesh(g), faceIndex: i });
    setFaceLook(f, g, patch, own);
  };
  const edit = (doc, fn) => {
    numberOperations(doc);
    const before = JSON.stringify(doc);
    fn();
    propagate(doc, before);
  };
  const shown = (doc, k = 0) => faceLooks(doc.items[k], geometry(doc.items[k]), doc);
  const box = (x) => new T.Box3().setFromPoints(x.patch.vertices);
  const level = (x, k) => {
    const b = box(x);
    assert.ok(Math.abs(b.min[k] - b.max[k]) < 1e-3, "flat along " + k);
    return b.min[k];
  };
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-2, a + " vs " + b);
  const block = () => ({ items: [{ type: "Block", name: "B", width: 60, height: 40, depth: 30 }], material: "Brass" });

  // A flat face follows a new size, a move and a turn.
  let doc = block();
  paint(doc.items[0], (t) => t.normal.x > 0.99);
  const right = level(shown(doc)[0], "x");
  edit(doc, () => (doc.items[0].width = 100));
  assert.equal(shown(doc).length, 1);
  close(level(shown(doc)[0], "x"), new T.Box3().setFromBufferAttribute(geometry(doc.items[0]).attributes.position).max.x);
  assert.notEqual(level(shown(doc)[0], "x"), right);
  edit(doc, () => (doc.items[0].y = 25));
  assert.equal(shown(doc).length, 1);
  edit(doc, () => (doc.items[0].rz = 90));
  close(level(shown(doc)[0], "y"), new T.Box3().setFromBufferAttribute(geometry(doc.items[0]).attributes.position).max.y);
  assert.equal(shown(doc)[0].look.color, "#ff0000");

  // A moved copy keeps its own colored face.
  const copy = independentCopy(structuredClone(doc.items[0]));
  place(copy, new T.Matrix4().makeTranslation(200, 0, 0));
  edit(doc, () => doc.items.push(copy));
  close(box(shown(doc, 1)[0]).min.x - box(shown(doc, 0)[0]).min.x, 200);
  edit(doc, () => (doc.items[1].width = 50));
  assert.equal(shown(doc, 1).length, 1);
  assert.notEqual(doc.items[0].faceLooks[0].ref.rid, doc.items[1].faceLooks[0].ref.rid);

  // A mirrored copy has the color on the mirrored face.
  doc = block();
  paint(doc.items[0], (t) => t.normal.x > 0.99);
  const mirrored = { ...independentCopy(structuredClone(doc.items[0])), flip: 0 };
  doc.items.push(mirrored);
  close(level(shown(doc, 1)[0], "x"), -level(shown(doc, 0)[0], "x"));

  // Of a plate with a hole, the hole and the outer faces are told apart.
  const circle = (r) => ({ id: "e2", kind: "circle", cx: 10, cy: 0, r });
  doc = { material: "Glass", items: [{ type: "Sketch", name: "P", plane: "Front", depth: 20, closed: true, relations: [], dimensions: [], entities: [{ id: "e1", kind: "rect", x1: -40, y1: -20, x2: 40, y2: 20 }, circle(6)] }] };
  paint(doc.items[0], (t) => Math.abs(t.normal.z) < 0.01 && Math.abs(t.normal.x) > 0.1 && Math.abs(t.normal.x) < 0.9);
  paint(doc.items[0], (t) => t.normal.z > 0.99, { color: "#00ff00" });
  let [hole, front] = shown(doc);
  assert.ok(hole.patch.curved && !front.patch.curved);
  // The color is the face's own, and the rest comes from the glass body.
  assert.ok(hole.look.transparency > 0.5);
  edit(doc, () => { doc.items[0].entities[1] = { ...circle(8), cx: -5 }; doc.items[0].depth = 35; });
  [hole, front] = shown(doc);
  close(box(hole).max.x - box(hole).min.x, 16);
  close((box(hole).max.x + box(hole).min.x) / 2, -5);
  close(level(front, "z"), new T.Box3().setFromBufferAttribute(geometry(doc.items[0]).attributes.position).max.z);

  // A second color replaces the first. Null takes it off.
  paint(doc.items[0], (t) => t.normal.z > 0.99, { color: "#0000ff" });
  assert.deepEqual(shown(doc).map((x) => x.look.color), ["#ff0000", "#0000ff"]);
  paint(doc.items[0], (t) => t.normal.z > 0.99, null);
  assert.equal(doc.items[0].faceLooks.length, 1);

  // A sphere has one curved face without an axis.
  doc = { material: "Brass", items: [{ type: "Sphere", name: "S", radius: 20 }] };
  paint(doc.items[0], () => true);
  assert.equal(shown(doc).length, 1);
  edit(doc, () => (doc.items[0].radius = 30));
  assert.equal(shown(doc).length, 1);
  console.log("Colored faces follow edits, moves and copies");
} finally {
  await server.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  p.setDefaultTimeout(8000);
  const click = (s) => p.locator(s).first().click();
  const items = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  // Colored pixels around the model, clear of the toolbars: [red, green, blue].
  const counts = async () => {
    const png = await p.screenshot({ clip: { x: 500, y: 200, width: 560, height: 490 } });
    return p.evaluate(async (bytes) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
      ctx.drawImage(image, 0, 0);
      const d = ctx.getImageData(0, 0, image.width, image.height).data, n = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4)
        for (let k = 0; k < 3; k++)
          if (d[i + k] > 90 && d[i + k] > 1.5 * d[i + ((k + 1) % 3)] && d[i + k] > 1.5 * d[i + ((k + 2) % 3)]) n[k]++;
      return n;
    }, [...png]);
  };
  await p.goto(process.env.URL || "http://localhost:5173");
  await click("#sp-ok");
  await click('#ribbon [data-act="Block"]');
  await click("#prop-form .pm-ok");
  const size = await p.locator("#gl").boundingBox();
  const at = { top: [0, -110], left: [-90, 60], right: [90, 60] };
  const face = (name) => p.mouse.click(size.x + size.width / 2 + at[name][0], size.y + size.height / 2 + at[name][1]);

  // From the Task Pane: one face after another, and only that face.
  await face("top");
  await click('[data-task="Appearance"]');
  await p.fill("#appearance-search", "high gloss plastic");
  await click('[data-appearance="red high gloss plastic"]');
  let list = await items();
  assert.equal(list[0].appearance, undefined);
  assert.deepEqual(list[0].faceLooks.map((x) => x.appearance.name), ["red high gloss plastic"]);
  assert.ok((await counts())[0] > 5000);
  // The face stays selected, so another choice replaces the first.
  await click('[data-appearance="green high gloss plastic"]');
  list = await items();
  assert.deepEqual(list[0].faceLooks.map((x) => x.appearance.name), ["green high gloss plastic"]);
  const whole = await counts();
  assert.ok(whole[1] > 5000 && whole[0] < 1000);
  await click('[data-appearance=""]');
  assert.equal((await items())[0].faceLooks, undefined);
  await p.selectOption("#appearance-target", "body");
  await click('[data-appearance="blue high gloss plastic"]');
  list = await items();
  assert.equal(list[0].appearance.name, "blue high gloss plastic");
  assert.equal(list[0].faceLooks, undefined);
  await click("#td-close");
  await p.keyboard.press("Escape");

  // From the PropertyManager, with a second face picked in the view.
  await face("left");
  await click('#heads [data-act="Appearance"]');
  assert.equal(await p.locator("#appearance-faces button").count(), 1);
  await click('.color-swatches [data-color="#ff0000"]');
  const one = (await counts())[0];
  assert.ok(one > 3000, "Preview of one face");
  await face("top");
  assert.equal(await p.locator("#appearance-faces button").count(), 2);
  assert.ok((await counts())[0] > one + 3000, "Preview of two faces");
  await click("#prop-form .pm-cancel");
  assert.ok((await counts())[0] < 1000, "Cancel restores the faces");
  assert.equal((await items())[0].faceLooks, undefined);
  await face("left");
  await click('#heads [data-act="Appearance"]');
  await face("top");
  await click('.color-swatches [data-color="#ff0000"]');
  await click("#prop-form .pm-ok");
  assert.equal((await items())[0].faceLooks.length, 2);
  const kept = await counts();
  assert.ok(kept[0] > one + 3000 && kept[2] > 3000, "Two red faces on a blue body");
  // Undo takes the faces off again.
  await click('[data-act="Undo"]');
  assert.equal((await items())[0].faceLooks, undefined);
  assert.ok((await counts())[0] < 1000);
  assert.deepEqual(errors, []);
  console.log("Faces colored from the Task Pane and the PropertyManager");
} finally {
  await browser.close();
}
