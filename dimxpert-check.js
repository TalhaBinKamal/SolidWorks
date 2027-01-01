import assert from "node:assert/strict";
import { chromium } from "playwright";

// DimXpert, configurations and the newer Evaluate tools, used from the ribbon.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(4000);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const cmd = (n) => p.locator('#ribbon [data-act="' + n + '"]').first().click();
  const tab = (n) => p.click('#tabs [data-act="' + n + '"]');
  const field = (n) => p.locator('#prop-form [name="' + n + '"]');
  const doc = () => p.evaluate(() => JSON.parse(localStorage.cad1));
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await p.textContent("#prop-form"));
    await p.click("#prop-form .pm-ok");
  };
  const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, a + " vs " + b);
  const gl = await p.locator("#gl").boundingBox();
  const pick = (x, y) => p.mouse.click(gl.x + gl.width / 2 + x, gl.y + gl.height / 2 - y);

  await cmd("Block");
  await field("width").fill("80");
  await ok();
  await p.keyboard.press("Control+5");
  await cmd("Hole Wizard");
  await pick(0, 0);
  await field("diameter").fill("12");
  await field("x").fill("15");
  await ok();

  // One datum per direction, a size and two locations for the hole.
  await tab("DimXpert");
  await cmd("Auto Dimension Scheme");
  await ok();
  let dx = (await doc()).dimxpert;
  const count = (t) => dx.dims.filter((d) => d.type === t).length;
  assert.deepEqual([count("datum"), count("size"), count("location")], [3, 1, 5], JSON.stringify(dx.dims));
  await p.click('[data-mgr="DimXpertManager"]');
  const text = await p.textContent(".mgr-section-body");
  assert.match(text, /Simple Hole1Ø12 ±0\.25/);
  assert.match(text, /80 ±0\.25/);
  assert.match(text, /40 ±0\.25/);
  assert.equal(await p.locator(".dx-feature.full").count(), 7);
  assert.equal(await p.locator(".dx-feature.under").count(), 0);
  // Removing a location leaves the hole under constrained.
  const hole = p.locator(".dx-feature", { hasText: "Simple Hole1" });
  await hole.locator("button").nth(1).click();
  assert.equal(await p.locator(".dx-feature.under").count(), 1);
  await p.click('[data-act="Undo"]');
  // Dimensions read the model, so they follow an edit.
  await p.click('[data-mgr="FeatureManager"]');
  await p.click('#tree [data-act="id0"]');
  await tab("Features");
  await cmd("Edit Feature");
  await field("width").fill("100");
  await ok();
  await p.click('[data-mgr="DimXpertManager"]');
  assert.match(await p.textContent(".mgr-section-body"), /100 ±0\.25/);
  await tab("DimXpert");
  await cmd("Show Tolerance Status");
  assert.equal((await doc()).dimxpert.showStatus, true);
  await cmd("Delete All Tolerances");
  assert.equal((await doc()).dimxpert, undefined);

  // Configurations hold their own dimensions and suppression.
  const width = async () => (await doc()).items[0].width;
  await p.click('[data-mgr="ConfigurationManager"]');
  await p.click("#add-cfg");
  await field("name").fill("Long");
  await ok();
  await p.click('[data-mgr="FeatureManager"]');
  await p.click('#tree [data-act="id0"]');
  await tab("Features");
  await cmd("Edit Feature");
  await field("width").fill("150");
  await ok();
  await cmd("Cylinder");
  await ok();
  assert.match(await p.textContent("#tree"), /\(Long\)/);
  await p.click('[data-mgr="ConfigurationManager"]');
  await p.click('[data-cfg="Default"]');
  near(await width(), 100);
  assert.equal((await doc()).items[1].suppressed, true);
  await p.click('[data-cfg="Long"]');
  near(await width(), 150);
  assert.ok(!(await doc()).items[1].suppressed);
  await p.click('[data-act="Undo"]');
  near(await width(), 100);

  // Evaluate tools report what the block really measures.
  await p.click('[data-mgr="FeatureManager"]');
  await p.click('#tree [data-act="id0"]');
  await tab("Evaluate");
  const status = () => p.textContent("#prop-form .work-status");
  await cmd("Symmetry Check");
  assert.match(await status(), /Not symmetric/); // the hole is off center in X
  await field("axis").selectOption({ label: "Z" });
  assert.match(await status(), /Symmetric about/);
  await p.click("#prop-form .pm-cancel");
  await cmd("Thickness Analysis");
  await field("limit").fill("32");
  const [, minimum] = (await status()).match(/Minimum ([\d.]+)/);
  near(+minimum, 9, 9);
  await p.click("#prop-form .pm-cancel");
  await cmd("Undercut Analysis");
  assert.match(await status(), /· Undercut 0\.0%/);
  await p.click("#prop-form .pm-cancel");
  // A second block 5 mm away from the first.
  await tab("Features");
  await cmd("Block");
  await field("width").fill("20");
  await ok();
  await cmd("Move/Copy");
  await field("body").selectOption({ index: 1 });
  await field("x").fill("65");
  await ok();
  await tab("Evaluate");
  await cmd("Clearance Verification");
  assert.match(await p.textContent("#clear-table"), /5\.00 mm✓ OK/);
  await p.fill("#clear-min", "6");
  assert.match(await p.textContent("#clear-table"), /Below minimum/);
  assert.deepEqual(errors, []);
  console.log("DimXpert, configuration and evaluation checks passed");
} finally {
  await browser.close();
}
