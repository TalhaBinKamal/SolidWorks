import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

const controls = [
  [10, -40],
  [35, -40],
  [50, -25],
  [40, 5],
  [35, 20],
  [40, 40],
  [45, 50],
];
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { offsetSpline, trace } =
    await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { editPanel } = await server.ssrLoadModule("/src/sketch/sketchEdits.js");
  const source = { id: "e3", kind: "spline", controls, closed: false };
  const sketch = {
    type: "Sketch",
    entities: [source],
    relations: [],
    dimensions: [],
  };
  const panel = editPanel("Offset Entities", sketch, ["e3"], {
    factor: 1,
    len: "mm",
  });
  const result = panel.plan({ distance: 8, bi: true, build: true });
  assert.equal(sketch.entities.length, 1);
  assert.equal(result.entities.length, 3);
  const curve = new T.CatmullRomCurve3(
    controls.map(([x, y]) => new T.Vector3(x, y, 0)),
  );
  for (const [i, d] of [8, -8].entries()) {
    const offset = result.entities[i + 1];
    assert.equal(offset.construction, true);
    assert.equal(offset.kind, "spline");
    const pts = trace(offset).map(([x, y]) => new T.Vector3(x, y, 0));
    const segments = pts.slice(1).map((p, j) => new T.Line3(pts[j], p));
    let max = 0;
    for (let j = 0; j <= 600; j++) {
      const p = curve.getPoint(j / 600),
        v = curve.getTangent(j / 600);
      p.addScaledVector(new T.Vector3(-v.y, v.x, 0), d);
      const error = Math.min(
        ...segments.map((l) =>
          l.closestPointToPoint(p, true, new T.Vector3()).distanceTo(p),
        ),
      );
      max = Math.max(max, error);
    }
    console.log("Offset", d, "mm, maximum sampled error", max, "mm");
    assert.ok(max < 0.03);
  }
  const ring = {
    kind: "spline",
    closed: true,
    controls: [
      [25, 0],
      [0, 25],
      [-25, 0],
      [0, -25],
    ],
  };
  for (const order of [ring.controls, ring.controls.slice().reverse()]) {
    const copy = offsetSpline({ ...ring, controls: order }, 3);
    assert.equal(copy.closed, true);
    assert.deepEqual(trace(copy)[0], trace(copy).at(-1));
    assert.ok(Math.abs(Math.hypot(...copy.controls[0]) - 28) < 1e-5);
  }
  assert.throws(() => offsetSpline(ring, -50), /Reduce/);
  assert.throws(() => panel.plan({ distance: 50 }), /Reduce/);
  assert.equal(sketch.entities.length, 1);
} finally {
  await server.close();
}

import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 850 },
    hasTouch: true,
  });
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const url = process.env.URL || "http://localhost:5173/";
  await p.goto(url);
  await p.click("#sp-ok");
  await p.click('#tabs [data-act="Sketch"]');
  const tool = (name) => p.click(`#ribbon [data-act="${name}"]`);
  await tool("Line");
  const rect = await p.locator("#draft").boundingBox();
  const xy = (a, b) => [
    rect.x + rect.width / 2 + 4 * a,
    rect.y + rect.height / 2 - 4 * b,
  ];
  const at = (a, b, options) => p.mouse.click(...xy(a, b), options);
  const saved = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const entities = async () => (await saved()).items[0]?.entities || [];
  await at(0, 50);
  await at(0, -40);
  await p.keyboard.press("Enter");
  await tool("Spline");
  for (const point of controls) await at(...point);
  await p.keyboard.press("Enter");
  await p.keyboard.press("Escape");
  await at(35, 20);
  await tool("Offset Entities");
  const form = p.locator("#prop-form");
  const ok = form.locator(".pm-ok");
  assert.equal(await ok.isEnabled(), true, await form.innerText());
  assert.equal(await form.locator('[name="distance"]').inputValue(), "8");
  await form.locator('[name="distance"]').fill("50");
  assert.equal(await ok.isEnabled(), false);
  await form.locator('[name="distance"]').fill("8");
  await form.locator('[name="reverse"]').check();
  assert.equal(await ok.isEnabled(), true);
  await form.locator('[name="bi"]').check();
  // Preview also renders the original sketch as a reference layer.
  const ids = await p
    .locator("#draft polyline[data-sk-ent]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.skEnt));
  assert.equal(new Set(ids).size, 3);
  await ok.click();
  assert.deepEqual(
    (await entities()).map((e) => e.kind),
    ["line", "spline", "spline", "spline"],
  );
  await p.keyboard.press("Control+z");
  assert.equal((await entities()).length, 2);
  await p.keyboard.press("Control+y");
  assert.equal((await entities()).length, 4);
  await tool("Ellipse");
  await at(-60, 0);
  await at(-30, 0);
  await at(-60, 15);
  await p.keyboard.press("Escape");
  const before = await entities();
  assert.equal(before.at(-1).kind, "ellipse");
  await tool("Offset Entities");
  await form.locator('[name="distance"]').fill("2");
  await form.locator('[name="bi"]').check();
  assert.equal(await ok.isEnabled(), true, await form.innerText());
  await form.locator(".pm-cancel").click();
  assert.deepEqual(await entities(), before);
  await tool("Offset Entities");
  await form.locator('[name="distance"]').fill("2");
  await ok.click();
  const ellipseOffset = (await entities()).at(-1);
  assert.equal(ellipseOffset.kind, "spline");
  assert.equal(ellipseOffset.closed, true);
  assert.ok(Math.abs(ellipseOffset.controls[0][0] + 28) < 1e-6);
  assert.deepEqual(errors, []);
  console.log(
    "Spline preview, reverse, both sides, validation, apply and undo/redo passed.",
  );
} finally {
  await browser.close();
}
