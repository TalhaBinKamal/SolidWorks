import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";

const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { sheetSketch, sheetPick, sheetDimensionEdit } =
    await server.ssrLoadModule("/src/drawing/sheetDimensions.js");
  const { solveSketch } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const { measureDimension } = await server.ssrLoadModule("/src/sketch/dimensions.js");
  function drive(items, points, kind, value) {
    const sketch = sheetSketch(items);
    let pick = { refs: [] };
    for (const point of points)
      pick = sheetPick(sketch, pick.refs, point, 0.5, false);
    assert.equal(pick.entity?.dimension.kind, kind);
    const edit = sheetDimensionEdit(items, items.length, pick.entity);
    const d = edit.sk.dimensions[edit.index];
    assert.ok(!d.driven);
    d.value = value;
    solveSketch(edit.sk);
    const output = edit.result(edit.sk);
    const measured = measureDimension(
      sheetSketch(output),
      output[edit.target].dimension,
    );
    assert.ok(
      Math.abs(measured - value) < 1e-6,
      kind + " measured " + measured,
    );
    return output;
  }
  let items = drive(
    [{ type: "Rectangle", x1: 110, y1: 80, x2: 30, y2: 140 }],
    [
      [50, 80],
      [50, 50],
    ],
    "rectWidth",
    60,
  );
  items = drive(
    items,
    [
      [50, 110],
      [25, 110],
    ],
    "rectHeight",
    95,
  );
  assert.equal(items[0].x2, 50);
  assert.equal(items[0].y2, 175);
  const centered = drive(
    [{ type: "Center Rectangle", x1: 60, x2: 140, y1: 60, y2: 140 }],
    [
      [60, 85],
      [40, 85],
    ],
    "rectHeight",
    20,
  );
  assert.equal(centered[0].y1, 90);
  assert.equal(centered[0].y2, 110);
  const arc = drive(
    [{ type: "3 Point Arc", p1: [30, 50], p2: [70, 50], p3: [50, 30] }],
    [
      [62, 34],
      [90, 10],
    ],
    "radius",
    30,
  );
  assert.deepEqual(arc[0].p3, [50, 20]);
  let slot = drive(
    [{ type: "Straight Slot", p1: [40, 70], p2: [90, 70], r: 8 }],
    [
      [65, 62],
      [110, 50],
    ],
    "slotWidth",
    24,
  );
  slot = drive(
    slot,
    [
      [65, 70],
      [65, 40],
    ],
    "slotLength",
    80,
  );
  assert.equal(slot[0].r, 12);
  const chain = drive(
    [
      {
        type: "Line",
        points: [
          [40, 50],
          [90, 50],
          [90, 150],
        ],
      },
    ],
    [
      [65, 50],
      [65, 25],
    ],
    "lineLength",
    60,
  );
  assert.deepEqual(chain[0].points[1], [100, 50]);
  const angle = drive(
    [
      {
        type: "Line",
        points: [
          [40, 50],
          [90, 50],
        ],
      },
      {
        type: "Line",
        points: [
          [40, 50],
          [40, 90],
        ],
      },
    ],
    [
      [65, 50],
      [40, 65],
      [55, 65],
    ],
    "angle",
    60,
  );
  assert.equal(angle[1].points[0][0], 40);
  const circles = [
    { type: "Circle", cx: 60, cy: 60, r: 10 },
    { type: "Circle", cx: 110, cy: 60, r: 15 },
  ];
  const spacing = drive(
    circles,
    [
      [60, 60],
      [110, 60],
      [85, 35],
    ],
    "spacing",
    75,
  );
  assert.equal(spacing[1].cx, 135);
  assert.equal(circles[1].cx, 110);
  assert.equal(circles[0].sheetId, undefined);

  // Windows SOLIDWORKS behavior: changing spacing between two parallel rectangle
  // edges moves ONLY the dimensioned edge while leaving the other edges stationary.
  let nested = [
    { type: "Rectangle", x1: 100, y1: 80, x2: 220, y2: 170 },
    { type: "Rectangle", x1: 110, y1: 95, x2: 200, y2: 160 },
  ];
  nested = drive(
    nested,
    [
      [150, 80],
      [150, 95],
      [180, 60],
    ],
    "spacing",
    25,
  );
  assert.equal(nested[0].y1, 80);
  assert.equal(nested[0].y2, 170);
  assert.equal(nested[1].y1, 105); // ONLY top edge moved from 95 -> 105
  assert.equal(nested[1].y2, 160); // bottom edge did NOT move
  assert.equal(nested[1].x1, 110); // left edge did NOT move
  assert.equal(nested[1].x2, 200); // right edge did NOT move

  // Dimension bottom, left, and right wall thicknesses independently
  nested = drive(
    nested,
    [
      [150, 170],
      [150, 160],
      [180, 185],
    ],
    "spacing",
    12,
  );
  assert.equal(nested[1].y1, 105);
  assert.equal(nested[1].y2, 158);
  nested = drive(
    nested,
    [
      [100, 130],
      [110, 130],
      [105, 60],
    ],
    "spacing",
    18,
  );
  assert.equal(nested[1].x1, 118);
  assert.equal(nested[1].x2, 200);
  nested = drive(
    nested,
    [
      [220, 130],
      [200, 130],
      [210, 60],
    ],
    "spacing",
    15,
  );
  assert.equal(nested[1].x1, 118);
  assert.equal(nested[1].x2, 205);

  // When a rectangle HAS a driving rectHeight dimension, changing top-edge
  // spacing preserves the locked height (shifting both top & bottom together).
  let lockedRect = [
    { type: "Rectangle", x1: 100, y1: 80, x2: 220, y2: 170 },
    { type: "Rectangle", x1: 110, y1: 95, x2: 200, y2: 135 },
  ];
  lockedRect = drive(
    lockedRect,
    [
      [200, 115],
      [212, 115],
    ],
    "rectHeight",
    40,
  );
  lockedRect = drive(
    lockedRect,
    [
      [150, 80],
      [150, 95],
      [180, 60],
    ],
    "spacing",
    25,
  );
  assert.equal(lockedRect[1].y1, 105);
  assert.equal(lockedRect[1].y2, 145);

  console.log(
    "Verified sheet coordinates, angles, arcs, lines, slots, centers, independent rectangle edges and spacing",
  );
} finally {
  await server.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 850 },
    hasTouch: true,
  });
  const errors = [];
  p.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  p.setDefaultTimeout(15000);
  await p.goto(process.env.URL || "http://localhost:5173");
  await p.click('[data-sp-type="Drawing"]');
  await p.click("#sp-ok");
  const tool = (n) => p.click('#ribbon [data-act="' + n + '"]');
  const entities = () =>
    p.evaluate(() => JSON.parse(localStorage.cad1).drawing.entities);
  const at = async (x, y) => {
    const xy = await p.locator("#sheet2d").evaluate(
      (s, pt) => {
        const a = new DOMPoint(...pt).matrixTransform(s.getScreenCTM());
        return [a.x, a.y];
      },
      [x, y],
    );
    await p.mouse.click(...xy);
  };
  const input = p.locator("#md-input");
  const label = p.locator("#sheet2d .sw-dim[data-dim-idx] text").first();
  await tool("Rectangle");
  await at(90, 80);
  await at(185, 145);
  await p.keyboard.press("d");
  await at(130, 80);
  await at(130, 55);
  assert.equal(await input.inputValue(), "95mm");
  assert.ok(await input.evaluate((el) => el === document.activeElement));
  await input.fill("0");
  assert.ok(await p.isDisabled("#md-ok"));
  await input.fill("2in");
  assert.equal(await label.textContent(), "50.80");
  assert.equal((await entities()).length, 1);
  await p.keyboard.press("Escape");
  assert.equal((await entities())[0].x2, 185);
  assert.equal(await label.count(), 0);
  await at(130, 80);
  await at(130, 55);
  await p.keyboard.type("45+15");
  await p.keyboard.press("Enter");
  assert.equal((await entities())[0].x2, 150);
  assert.equal((await entities()).length, 2);
  await label.click();
  await input.fill("70");
  await p.keyboard.press("Enter");
  assert.equal((await entities())[0].x2, 160);
  assert.equal((await entities()).length, 2);
  await p.keyboard.press("Control+z");
  assert.equal((await entities())[0].x2, 150);
  await p.keyboard.press("Control+y");
  assert.equal((await entities())[0].x2, 160);
  await p.keyboard.press("Escape");
  const oldY = (await entities())[1].oy;
  const box = await label.boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20, {
    steps: 4,
  });
  await p.mouse.up();
  assert.ok((await entities())[1].oy < oldY);
  await p.keyboard.press("Control+z");
  assert.equal((await entities())[1].oy, oldY);
  await label.tap();
  await p.check("#md-driven");
  assert.ok(await input.evaluate((el) => el.readOnly));
  await p.click("#md-ok");
  assert.equal(await label.textContent(), "(70.00)");
  await label.click();
  await p.click("#md-delete");
  assert.equal((await entities()).length, 1);
  await tool("Circle");
  await at(245, 125);
  await at(260, 125);
  await tool("Smart Dimension");
  await at(260, 125);
  await at(280, 95);
  await p.selectOption("#md-kind", "radius");
  await input.fill("22mm");
  await p.click("#md-ok");
  assert.equal((await entities())[1].r, 22);
  assert.equal(await label.textContent(), "R22.00");
  await at(30, 175);
  await at(80, 175);
  await at(55, 200);
  assert.ok(await p.isDisabled("#md-driven"));
  assert.ok(await input.evaluate((el) => el.readOnly));
  await p.click("#md-ok");
  await p.keyboard.press("Escape");
  await p.click("[data-close-design]");
  await p.click("#startup-picker [data-recent]");
  await label.click();
  await input.fill("16");
  await p.keyboard.press("Enter");
  assert.equal((await entities())[1].r, 16);
  assert.deepEqual(errors, []);
  console.log(
    "Verified Modify, preview, cancel, unit expressions, undo/redo, touch, driven, delete, radius and fixed points",
  );
} finally {
  await browser.close();
}
