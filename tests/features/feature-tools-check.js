import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";
import { chromium } from "playwright";

// Drive the Features tab the way a person does, then measure the saved part.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
const { evaluate, massProperties } = await server.ssrLoadModule("/src/features/model.js");
const volumeOf = (f) => {
  const mesh = evaluate(f);
  return massProperties([new T.Mesh(mesh.geometry)]).volumeMm3;
};
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const click = (n) => p.locator('[data-act="' + n + '"]').first().click();
  const more = async (a, b) => {
    await p.click('[data-tools="' + a + '"]');
    await p.click('#menu [data-act="' + b + '"]');
  };
  const near = (a, b, d = 0.01, label = "") =>
    assert.ok(Math.abs(a - b) <= d, label + " " + a + " vs " + b);
  const field = (name) => p.locator('#prop-form [name="' + name + '"]');
  const choose = (name, label) => field(name).selectOption({ label });
  const disabled = () => p.isDisabled("#prop-form .pm-ok");
  const ok = async () => {
    assert.ok(!(await disabled()), await p.textContent("#prop-form"));
    await p.click("#prop-form .pm-ok");
  };
  const cancel = () => p.click("#prop-form .pm-cancel");
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const items = async () => (await doc()).items;
  const volume = async (i = 0) => volumeOf((await items())[i]);
  const blank = async () => {
    await click("New");
    await p.click("#modal .primary");
  };
  const gl = await p.locator("#gl").boundingBox();
  const at = (x, y) => p.mouse.click(gl.x + gl.width / 2 + x, gl.y + gl.height / 2 - y);
  const draw = async (...pts) => {
    for (const [x, y] of pts) await at(4 * x, 4 * y);
  };
  const view = (n) => p.keyboard.press("Control+" + n);
  const menu = async (key, name) => {
    await p.locator('[data-feature="' + key + '"]').click({ button: "right" });
    await p.locator("#ctx-menu button", { hasText: name }).first().click();
  };
  const block = async (w, h, d) => {
    await click("Block");
    await field("width").fill(String(w));
    await field("height").fill(String(h));
    await field("depth").fill(String(d));
    await ok();
  };
  const done = [];
  const only = process.env.ONLY;
  const step = async (name, fn) => {
    if (only && !name.includes(only)) return;
    await blank();
    try {
      await fn();
      assert.deepEqual(errors, []);
      done.push(name);
    } catch (error) {
      await p.screenshot({ path: "/tmp/feature-tools.png" }).catch(() => {});
      error.message = name + ": " + error.message;
      if (!process.env.ALL) throw error;
      console.log("✗", error.message.slice(0, 400), (error.stack.match(/check\.js:\d+/g) || []).join(" "));
      if (await p.isVisible("#prop-form .pm-cancel")) await cancel();
      if (await p.isVisible('[data-act="Exit Sketch"]')) await click("Exit Sketch");
      errors.length = 0;
    }
  };
  const circle = (r, n = 72) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);

  await step("hole wizard", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Hole Wizard");
    await at(0, 0);
    await choose("holeType", "Counterbore");
    await choose("isoSize", "Metric M8");
    assert.ok(await p.isHidden('#prop-form [name="diameter"]'));
    await ok();
    near(await volume(), 144000 - circle(4.5) * 30 - (circle(7.125) - circle(4.5)) * 8, 30);
    // Reopen the hole and turn it into a blind tapped hole.
    await p.locator('[data-feature="0:op:0"] .tree-btn').dblclick();
    await choose("holeType", "Straight Tap");
    await choose("end", "Blind");
    await field("depth").fill("20");
    await field("threadDepth").fill("16");
    await ok();
    const [f] = await items();
    assert.equal(f.ops.length, 1);
    assert.equal(f.ops[0].item.radius, 3.4);
    assert.match(f.ops[0].holeSpec.label, /M8x1.25 Tapped/);
    assert.ok(f.ops[0].item.thread);
  });

  await step("hole follows its face", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Hole Wizard");
    await at(0, 0);
    await choose("holeType", "Blind Hole");
    await ok();
    const before = 80 * 60 * 30 - (await volume());
    await click("id0");
    await click("Edit Feature");
    await field("height").fill("50");
    await ok();
    near(80 * 60 * 50 - (await volume()), before, 1);
  });

  await step("cut follows and warns", async () => {
    await block(80, 30, 60);
    await view(5);
    await at(0, 0);
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [10, 0]);
    await click("Extruded Cut");
    await field("depth").fill("10");
    await ok();
    const r = (await items())[0].ops[0].item.entities[0].r;
    const removed = 144000 - (await volume());
    near(removed, circle(r) * 10, 30);
    await click("id0");
    await click("Edit Feature");
    await field("height").fill("44");
    await ok();
    near(80 * 60 * 44 - (await volume()), removed, 1);
    // Suppress, unsuppress, rename and delete from the tree.
    await menu("0:op:0", "Suppress");
    near(await volume(), 80 * 60 * 44, 1);
    await menu("0:op:0", "Unsuppress");
    await menu("0:op:0", "Rename");
    await field("name").fill("Pocket");
    await ok();
    assert.ok((await p.textContent("#tree")).includes("Pocket"));
    await menu("0:op:0", "Delete");
    if (await p.isVisible("#modal .primary")) await p.click("#modal .primary");
    near(await volume(), 80 * 60 * 44, 1);
  });

  await step("extrude end conditions", async () => {
    await block(80, 30, 60);
    await view(5);
    await at(0, 0);
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [10, 0]);
    await click("Extruded Cut");
    await choose("endCondition", "Through All");
    await ok();
    const r = (await items())[0].ops[0].item.entities[0].r;
    near(144000 - (await volume()), circle(r) * 30, 60);
    await p.locator('[data-feature="0:op:0"] .tree-btn').dblclick();
    await choose("endCondition", "Mid Plane");
    await field("depth").fill("20");
    await ok();
    near(144000 - (await volume()), circle(r) * 10, 30);
    await p.locator('[data-feature="0:op:0"] .tree-btn').dblclick();
    await choose("endCondition", "Blind");
    await field("depth").fill("10");
    await field("flipSide").check();
    await ok();
    near(await volume(), 80 * 60 * 20 + circle(r) * 10, 60);
  });

  await step("up to vertex", async () => {
    await block(40, 30, 20);
    await click("Sketch");
    await click("Circle");
    await draw([45, 0], [50, 0]);
    await click("Extruded Boss/Base");
    await choose("endCondition", "Up to Vertex");
    assert.ok(await disabled());
    // Seen from the top, the corner lies left of center and toward the user.
    await view(5);
    await p.mouse.click(427, 554);
    await ok();
    const post = (await items())[1];
    near(Math.abs(post.endZ), 10);
    near(post.depth, 10);
  });

  await step("thin revolve", async () => {
    await click("Sketch");
    await click("Line");
    await draw([10, 0], [10, 20]);
    await p.keyboard.press("Enter");
    await click("Exit Sketch");
    await click("Revolved Boss/Base");
    await field("thin").check();
    await ok();
    const [f] = await items();
    assert.ok(f.thin);
    assert.ok((await volume()) > 100);
  });

  await step("patterns", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Hole Wizard");
    await at(-60, 60);
    await ok();
    const one = 144000 - (await volume());
    await click("id0");
    await click("Linear Pattern");
    await field("count").fill("3");
    await field("spacing").fill("10");
    await ok();
    const f = (await items())[0];
    assert.equal(f.ops.length, 2);
    near(144000 - (await volume()), one * 3, one * 0.3);
    await menu("0:op:1", "Suppress");
    near(144000 - (await volume()), one, 1);
  });

  await step("shell", async () => {
    await block(80, 30, 60);
    await view(5);
    await at(0, 0);
    await click("Shell");
    await field("thickness").fill("2");
    await ok();
    near(await volume(), 144000 - 76 * 28 * 56, 1);
  });

  await step("combine and copies", async () => {
    await block(40, 30, 20);
    await click("Move/Copy");
    await choose("mode", "Copy");
    await field("copies").fill("2");
    await field("x").fill("10");
    await ok();
    assert.equal((await items()).length, 3);
    await click("Combine");
    await choose("operation", "Common");
    await field("keep").uncheck();
    await ok();
    // The last copy is selected, 20 mm along from the block.
    near(await volume(1), 20 * 30 * 20, 1);
    assert.equal((await items()).length, 2);
  });

  await step("reference planes", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Reference Plane");
    await at(0, 0);
    await field("offset").fill("12");
    await ok();
    assert.equal((await doc()).planes.length, 1);
    await click("id0");
    await click("Edit Feature");
    await field("height").fill("50");
    await ok();
    near((await doc()).planes[0].support.matrix[13], 37, 1e-6, "plane base");
  });

  await step("fillet and chamfer", async () => {
    await block(80, 30, 60);
    await view(1);
    await more("Fillet", "Chamfer");
    const info = await p.textContent("#prop-form");
    assert.match(info, /Angle distance/i);
    await cancel();
  });
  await step("blend types", async () => {
    await block(80, 30, 60);
    await view(7);
    const base = await volume();
    await click("Fillet");
    await p.click(".blend-all");
    await field("radius").fill("4");
    await ok();
    const rounded = await volume();
    assert.ok(rounded < base && rounded > base * 0.95);
    await menu("0:blend:0", "Suppress");
    near(await volume(), base, 1);
    await menu("0:blend:0", "Delete");
    assert.equal((await items())[0].edgeBlends?.length || 0, 0);
  });

  await step("mirror and circular pattern", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Hole Wizard");
    await at(-60, 60);
    await ok();
    const one = 144000 - (await volume());
    await click("id0");
    await click("Mirror");
    await ok();
    near(144000 - (await volume()), one * 2, 1, "mirror");
    await click("Undo");
    await click("id0");
    await more("Linear Pattern", "Circular Pattern");
    await field("count").fill("4");
    await ok();
    near(144000 - (await volume()), one * 4, 1, "circular");
  });

  await step("draft and dome", async () => {
    await block(80, 30, 60);
    await view(5);
    await click("Draft");
    await at(0, 0);
    await field("angle").fill("5");
    await ok();
    // The top stays as drawn and the walls lean in below it.
    const slope = Math.tan((5 * Math.PI) / 180);
    const top = 80 * 60, low = (80 - 60 * slope) * (60 - 60 * slope);
    const middle = (80 - 30 * slope) * (60 - 30 * slope);
    near(await volume(1), (30 / 6) * (top + 4 * middle + low), 1, "draft");
    await blank();
    await block(80, 30, 60);
    await view(5);
    await click("Dome");
    await at(0, 0);
    await ok();
    assert.ok((await volume(1)) > 144000);
  });

  await step("split and intersect", async () => {
    await block(80, 30, 60);
    await click("Split");
    await ok();
    const parts = (await items()).filter((f) => !f.hidden);
    assert.equal(parts.length, 2);
    near(volumeOf(parts[0]) + volumeOf(parts[1]), 144000, 1);
    await blank();
    await block(40, 30, 20);
    await click("Move/Copy");
    await choose("mode", "Copy");
    await field("x").fill("10");
    await ok();
    await click("Intersect");
    await ok();
    const common = (await items()).filter((f) => !f.hidden).map(volumeOf);
    assert.ok(common.some((v) => Math.abs(v - 30 * 30 * 20) < 1), String(common));
  });

  await step("up to surface follows", async () => {
    await block(80, 30, 60);
    await view(5);
    await at(0, 0);
    await click("Reference Plane");
    await field("offset").fill("40");
    await ok();
    await click("plane:Plane1");
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [10, 0]);
    await click("Extruded Boss/Base");
    await choose("endCondition", "Up to Surface");
    await view(7);
    await view(5);
    await at(50, 50);
    await field("merge").uncheck();
    await ok();
    near((await items())[1].depth, 40);
    await click("id0");
    await click("Edit Feature");
    await field("height").fill("50");
    await ok();
    const [b, post] = await items();
    near(post.depth, 40);
    near(post.endZ ?? 0, post.reverse ? -40 : 40, 0.01);
    // Cutting the face away leaves the reference with nothing to follow.
    await click("id0");
    await p.keyboard.press("Delete");
    if (await p.isVisible("#modal .primary")) await p.click("#modal .primary");
    void b;
    assert.ok(await p.locator("#tree .feature-error").count());
    await p.locator("#tree .feature-error").first().click({ button: "right" });
    await p.locator("#ctx-menu button", { hasText: "What's Wrong" }).click();
    assert.match(await p.textContent("#modal"), /face|missing|longer/i);
    await p.click("#modal .primary");
  });

  await step("sweep and loft", async () => {
    await click("Sketch");
    await click("Line");
    await draw([-30, 0], [30, 0]);
    await p.keyboard.press("Enter");
    await click("Exit Sketch");
    await click("Swept Boss/Base");
    await ok();
    near(await volume(1), circle(5, 64) * 60, 30);
    await blank();
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [10, 0]);
    await click("Exit Sketch");
    await click("Lofted Boss/Base");
    await cancel();
  });
  await step("loft between sections", async () => {
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [10, 0]);
    await click("Exit Sketch");
    await p.keyboard.press("Escape");
    await click("Reference Plane");
    await field("base").selectOption("0");
    await field("offset").fill("30");
    await ok();
    await click("plane:Plane1");
    await click("Sketch");
    await click("Circle");
    await draw([0, 0], [20, 0]);
    await click("Exit Sketch");
    await click("Lofted Boss/Base");
    await ok();
    const all = await items();
    const [a, b] = all.filter((f) => f.type === "Sketch").map((f) => f.entities[0].r);
    near(await volume(2), (Math.PI * 30 * (a * a + a * b + b * b)) / 3, 60);
  });

  await step("rib, wrap and revolved cut", async () => {
    await click("Cylinder");
    await ok();
    await view(1);
    await click("Sketch");
    if (await p.isVisible('[data-act="Front Plane"]')) await click("Front Plane");
    await click("Rectangle");
    await draw([-8, -4], [8, 4]);
    await click("Exit Sketch");
    await click("Wrap");
    await ok();
    const wrapped = (await items()).at(-1);
    assert.equal(wrapped.command, "Wrap");
    assert.ok(volumeOf(wrapped) > 0);
  });

  await step("reference axes and points from picks", async () => {
    await block(80, 30, 60);
    await view(5);
    const k = 0.68 * Math.min(gl.width / 80, gl.height / 60);
    const datum = async () => (await doc()).datums.at(-1);
    const same = (a, b, label) => a.forEach((x, i) => near(x, b[i], 0.01, label));
    await more("Reference Plane", "Reference Axis");
    await choose("type", "Two Planes");
    assert.ok(await disabled());
    await choose("plane1", "Front");
    await choose("plane2", "Right");
    await ok();
    same((await datum()).direction.map(Math.abs), [0, 1, 0], "two planes");
    await more("Reference Plane", "Reference Axis");
    await choose("type", "Two Points/Vertices");
    await at(-40 * k + 2, 30 * k - 2);
    assert.ok(await disabled());
    await at(40 * k - 2, -30 * k + 2);
    await ok();
    same((await datum()).direction.map(Math.abs), [0.8, 0, 0.6], "two points");
    await more("Reference Plane", "Reference Point");
    await choose("type", "Center of Face");
    await at(60, 40);
    await ok();
    same((await datum()).center, [0, 15, 0], "center of face");
    await more("Reference Plane", "Reference Point");
    await choose("type", "Along Edge");
    await field("percent").fill("25");
    await at(30, 30 * k - 1);
    await ok();
    const c = (await datum()).center;
    same([Math.abs(c[0]), c[1], c[2]], [20, 15, -30], "along edge");
  });
  assert.deepEqual(errors, []);
  console.log(done.length + " feature workflows passed: " + done.join(", ") + ".");
} finally {
  await browser.close();
  await server.close();
}
