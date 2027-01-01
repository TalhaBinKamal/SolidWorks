import assert from "node:assert/strict";
import { chromium } from "playwright";

// Draw, relate, drag and dimension in the real sketch screen.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  await p.click('#tabs [data-act="Sketch"]');
  const tool = (name) => p.click(`#ribbon [data-act="${name}"]`);
  const more = async (group, name) => {
    await p.click(`[data-tools="${group}"]`);
    await p.click(`#menu [data-act="${name}"]`);
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, a + " vs " + b);
  let box;
  const xy = (a, b) => [
    box.x + box.width / 2 + 4 * a,
    box.y + box.height / 2 - 4 * b,
  ];
  const at = (a, b, options) => p.mouse.click(...xy(a, b), options);
  const drag = async (from, to) => {
    await p.mouse.move(...xy(...from));
    await p.mouse.down();
    await p.mouse.move(...xy((from[0] + to[0]) / 2, (from[1] + to[1]) / 2));
    await p.mouse.move(...xy(...to));
    await p.mouse.up();
  };
  const sk = () =>
    p.evaluate(() => JSON.parse(localStorage.cad1).items.at(-1));
  const status = () => p.textContent("#status");
  await tool("Line");
  box = await p.locator("#draft").boundingBox();
  for (const q of [[0, 0], [40, 0], [40, 25], [0, 25], [0, 0]]) await at(...q);
  await tool("Circle");
  await at(40, 25);
  await at(50, 25);
  let s = await sk();
  const c = s.entities.at(-1);
  assert.ok(
    s.relations.some(
      (r) => r.type === "Coincident" && r.ra?.type === "center" && r.a === c.id,
    ),
    "Circle center stays on the corner",
  );
  await p.keyboard.press("Escape");

  // Drag a corner. The box stays square and the circle follows.
  await drag([0, 25], [0, 40]);
  s = await sk();
  near(s.entities[2].y1, 40);
  near(s.entities[2].y2, 40);
  near(s.entities.at(-1).cy, 40);
  near(s.entities[0].y1, 0);

  // Drag the rim. Only the radius changes.
  await drag([50, 40], [55, 40]);
  s = await sk();
  near(s.entities.at(-1).r, 15);
  near(s.entities.at(-1).cx, 40);

  // Relate a circle center to a line.
  await tool("Circle");
  await at(-60, -30);
  await at(-55, -30);
  await p.keyboard.press("Escape");
  await at(-80, 60);
  await tool("Add Relation");
  await at(-60, -30);
  await at(20, 0);
  const names = await p
    .locator('#prop-form [name="rel"] option')
    .allTextContents();
  assert.deepEqual(names, ["Coincident", "Midpoint"]);
  await p.locator('#prop-form [name="rel"]').selectOption({ label: "Midpoint" });
  await p.click("#prop-form .pm-ok");
  s = await sk();
  near(s.entities.at(-1).cx, 20);
  near(s.entities.at(-1).cy, 0);

  // Two widths of one rectangle: the second can only be a reference.
  const width = async (x, y, ty, value) => {
    await at(x, y);
    await at(x, ty);
    if (value) {
      await p.fill("#md-input", value);
      await p.click("#md-ok");
    }
  };
  await tool("Smart Dimension");
  await width(10, 0, -12, "60");
  s = await sk();
  near(s.entities[1].x1, 60);
  near(s.entities[2].x1 || s.entities[2].x2, 60);
  await width(10, 40, 70);
  assert.ok(await p.isChecked("#md-driven"), "Redundant dimension is driven");
  await p.click("#md-ok");
  s = await sk();
  assert.equal(s.dimensions.length, 2);
  assert.equal(s.dimensions[1].driven, true);
  assert.match(await status(), /Under Defined/);
  await width(60, 20, 20);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  // Fillet a dimensioned corner, edit its radius, mirror, then over define.
  await tool("Sketch Fillet");
  await at(0, 40);
  await p.fill("#prop-form [name=radius]", "6");
  await p.click("#prop-form .pm-ok");
  s = await sk();
  assert.equal(s.entities.filter((e) => e.kind === "arc").length, 1);
  assert.equal(s.relations.filter((r) => r.type === "Tangent").length, 2);
  assert.equal(s.dimensions.at(-1).kind, "radius");
  assert.equal(s._status, "Under Defined");
  await p.keyboard.press("Escape");
  const count = s.entities.length;
  await tool("Mirror Entities");
  await p.click("#prop-form .pm-ok");
  s = await sk();
  assert.equal(
    s.entities.length,
    2 * count - 1,
    "The side on the mirror axis is not duplicated",
  );
  assert.equal(s._status, "Under Defined", "The mirrored half adds no conflict");
  await at(60, -60);
  const original = s.entities.find((e) => e.kind === "circle" && Math.round(e.r) === 15);
  await drag([original.cx + 15, original.cy], [original.cx + 10, original.cy]);
  s = await sk();
  assert.deepEqual(
    s.entities.filter((e) => e.kind === "circle").map((e) => Math.round(e.r)).sort(),
    [10, 10, 5, 5],
    "The mirrored circle follows",
  );
  await p.keyboard.press("Control+z");
  s = await sk();
  near(s.entities.find((e) => e.id === original.id).r, 15);
  // Start a clean sketch: trim an ellipse, then pattern and re-space a circle.
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await tool("Ellipse");
  await at(-40, 0);
  await at(-10, 0);
  await at(-40, 15);
  await tool("Line");
  await at(-40, 30);
  await at(-40, -30);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await tool("Trim Entities");
  await at(-10, 0);
  s = await sk();
  const piece = s.entities.find((e) => e.fitted);
  assert.ok(piece && !s.entities.some((e) => e.kind === "ellipse"));
  near(piece.controls[0][0], -40);
  await p.keyboard.press("Escape");
  await tool("Circle");
  await at(10, -40);
  await at(15, -40);
  await p.keyboard.press("Escape");
  await at(90, 60);
  await at(15, -40);
  await tool("Linear Sketch Pattern");
  await p.fill("#prop-form [name=spacing]", "20");
  await p.click("#prop-form .pm-ok");
  s = await sk();
  const step = s.dimensions.find((d) => d.kind === "spacing");
  near(step.value, 20);
  const text = p.locator(`[data-dim-idx="${s.dimensions.indexOf(step)}"] text`);
  await text.click({ force: true });
  await p.fill("#md-input", "25");
  await p.click("#md-ok");
  s = await sk();
  assert.deepEqual(
    s.entities.filter((e) => e.kind === "circle").map((e) => Math.round(e.cx)),
    [10, 35, 60],
    "One spacing dimension moves every copy",
  );
  // Offset a spline, change the distance, then extend the original.
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Delete");
  await tool("Spline");
  for (const q of [[-60, 0], [-40, 15], [-10, 5], [10, 15]]) await at(...q);
  await p.keyboard.press("Enter");
  await tool("Line");
  await at(40, -30);
  await at(40, 60);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await at(90, -60);
  await at(-40, 15);
  await tool("Offset Entities");
  await p.fill("#prop-form [name=distance]", "4");
  await p.click("#prop-form .pm-ok");
  s = await sk();
  const end = () => s.entities.find((e) => e.fitted).controls[0];
  near(Math.hypot(end()[0] + 60, end()[1]), 4);
  await p.locator('[data-dim-idx="0"] text').click({ force: true });
  await p.fill("#md-input", "7");
  await p.click("#md-ok");
  s = await sk();
  near(Math.hypot(end()[0] + 60, end()[1]), 7);
  await p.keyboard.press("Escape");
  await more("Trim Entities", "Extend Entities");
  await at(9, 14.4);
  s = await sk();
  assert.ok(
    s.entities.some((e) => e.form === "bezier" && Math.abs(e.controls.at(-1)[0] - 40) < 1e-6),
    "The spline reaches the line",
  );
  assert.equal(s.relations.filter((r) => r.type === "Offset").length, 1);
  assert.equal(
    s.entities.filter((e) => (e.fitted || e.form) && e.controls.at(-1)[0] > 35).length,
    2,
    "The offset follows the extended spline",
  );
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  console.log(
    "Automatic relations, corner and rim dragging, point relations, redundant dimensions, curve trimming, linked patterns, curve offsets and spline extension passed.",
  );
} finally {
  await browser.close();
}
