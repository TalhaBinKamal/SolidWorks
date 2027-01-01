import assert from "node:assert/strict";
import { chromium } from "playwright";

// Use the newer Sheet Metal and Weldments commands the way a person does.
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
  const status = () => p.textContent("#prop-form .work-status");
  const shot = async (n) => process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + "/" + n + ".png" });
  const ok = async () => {
    assert.ok(!(await p.isDisabled("#prop-form .pm-ok")), await status());
    await p.click("#prop-form .pm-ok");
  };
  const open = async (items, name = "Sheet Metal") => {
    await p.locator("#file").evaluate((e) => (e.dataset.mode = "Open"));
    await p.locator("#file").setInputFiles({
      name: "Part.scadweb", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ app: "SolidWorks", name: "Part", docType: "Part", items: items.map((f) => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, ...f })) })),
    });
    await p.waitForFunction((n) => JSON.parse(localStorage.cad1).items.length === n, items.length);
    await tab(name);
  };
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const sketch = (name, plane, entities, more) => ({ type: "Sketch", name, plane, planeOffset: 0, entities, ...more });
  const base = { type: "SheetMetal", command: "Base Flange/Tab", name: "Base-Flange1", width: 100, depth: 70, orientation: 0, side: 1, flat: false, thickness: 1.5, radius: 2, kFactor: 0.5, bends: [null, null, null, null] };
  const row = (text) => p.locator("#tree .tree-btn", { hasText: text }).first();

  // A miter flange along a sketched profile, with its edges ticked one by one.
  await open([base, sketch("Sketch1", "Front", [line(50, 0, 50, 20), line(50, 20, 40, 20)])]);
  await row("Base-Flange1").click();
  await cmd("Miter Flange");
  for (const i of [0, 1, 2, 3]) if (!(await field("miter" + i).isChecked())) await field("miter" + i).check();
  assert.match(await status(), /8 bend/);
  await ok();
  let d = await doc();
  assert.equal(d.items[0].bends.filter((b) => b?.miter && b.chain.length === 1).length, 4);
  assert.ok(d.items[1].hidden);
  await shot("miter");
  // Its row in the tree opens it again with the same profile.
  await row("Miter-Flange1").click();
  await field("miter3").uncheck();
  await ok();
  assert.equal((await doc()).items[0].bends.filter(Boolean).length, 3);
  await cmd("Flatten");
  await shot("miter-flat");

  // A jog from a sketched line, then edited from the tree.
  await open([base, sketch("Sketch1", "Top", [line(20, -35, 20, 35)])]);
  await row("Sketch1").click();
  await cmd("Jog");
  await ok();
  d = await doc();
  assert.equal(d.items[0].folds[0].kind, "jog");
  await shot("jog");
  await row("Jog1").click();
  assert.equal(await field("which").inputValue(), "1");
  await field("offset").fill("15");
  await ok();
  assert.equal((await doc()).items[0].folds[0].offset, 15);
  await cmd("Sketched Bend");
  await field("distance").fill("25");
  await field("angle").fill("45");
  await ok();
  assert.match(await p.textContent("#tree"), /Jog1[\s\S]*Sketched Bend1/);
  await shot("bend");
  await cmd("Unfold");
  await ok();
  assert.match(await p.textContent("#tree"), /Jog1 \(90°\) · Unfolded/);

  // A lofted bend between two arcs.
  const arc = (r) => ({ kind: "arc", x1: r, y1: 0, x2: -r, y2: 0, x3: 0, y3: r });
  await open([sketch("Sketch1", "Top", [arc(30)]), sketch("Sketch2", "Top", [arc(18)], { planeOffset: 40 })]);
  await cmd("Lofted Bend");
  await ok();
  assert.equal((await doc()).items[2].command, "Lofted Bend");
  await shot("lofted");
  await cmd("Flatten");
  await shot("lofted-flat");

  // A weld bead between a rib and a plate follows the rib when it grows.
  await open([
    { type: "Block", name: "Plate", width: 120, height: 10, depth: 80 },
    { type: "Block", name: "Rib", width: 60, height: 40, depth: 6, y: 25 },
  ], "Weldments");
  await cmd("Weld Bead");
  assert.ok(await p.isDisabled("#prop-form .pm-ok"));
  await field("from").selectOption({ label: "Rib" });
  await field("to").selectOption({ label: "Plate" });
  await field("mode").selectOption({ label: "All around" });
  assert.match(await status(), /Fillet weld · Length 132/);
  await ok();
  assert.match(await p.textContent("#tree"), /Weld Folder\(1\)[\s\S]*Weld Bead1/);
  await shot("weld");
  await row("Weld Bead1").click();
  await field("remove").check();
  await ok();
  assert.equal((await doc()).welds.length, 0);

  assert.deepEqual(errors, []);
  console.log("Sheet metal and weld UI checks passed");
} finally {
  await browser.close();
}
