import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { geometry, massProperties, presets } =
    await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { cutList } = await server.ssrLoadModule("/src/weldments/members.js");
  const { flatDXF, sheetLayout } = await server.ssrLoadModule("/src/sheetMetal/sheetMetal.js");
  const { inspection } = await server.ssrLoadModule("/src/molds/molds.js");
  const block = { type: "Block", width: 60, height: 40, depth: 30 };
  const create = (cmd, item, v = {}, items = item ? [item] : []) => {
    const panel = featurePanel(cmd, {
      item,
      items,
      edit: false,
      orientation: 0,
    });
    const defaults = Object.fromEntries(
      panel.groups.flatMap((g) =>
        Object.entries(g.fields).map(([k, f]) => [k, f.value]),
      ),
    );
    return panel.plan({ ...defaults, ...v }).items;
  };
  const props = (f) =>
    massProperties([new T.Mesh(geometry(f))], "Plain Carbon Steel");
  const volume = (f) => props(f).volumeMm3;
  const near = (a, b, tolerance = 0.001) =>
    assert.ok(Math.abs(a - b) < tolerance, a + " != " + b);
  const [perforated] = presets["Sheet Metal Tray"]().items;
  const developed = sheetLayout(perforated);
  assert.equal(developed.holes.length, 4);
  assert.equal(developed.bends.length, 4);
  const dxf = flatDXF(perforated);
  assert.equal(dxf.match(/CIRCLE\r\n8\r\nCUT/g).length, 4);
  assert.equal(dxf.match(/\r\n40\r\n4\r\n/g).length, 4);
  assert.equal(dxf.match(/\r\nLINE\r\n8\r\nCUT/g).length, 12);
  near(
    volume(perforated) - volume({ ...perforated, flat: true }),
    2 *
      (130 + 80) *
      1.5 *
      (2.75 * Math.sin(Math.PI / 36) * 18 - ((2 + 0.42 * 1.5) * Math.PI) / 2),
    0.05,
  );
  const [base] = create("Base Flange/Tab", undefined, { kFactor: 0.42 });
  near(volume(base), 10500);
  let tray = base;
  for (let edge = 0; edge < 4; edge++)
    [tray] = create("Edge Flange", tray, { edge, measure: 2, position: 2 });
  const ba = (Math.PI / 2) * (2 + 0.42 * 1.5);
  near(sheetLayout(tray).size.x, 100 + 2 * (25 + ba));
  near(volume({ ...tray, flat: true }), 10500 + 340 * 1.5 * (25 + ba), 0.01);
  near(volume(tray), 10500 + 340 * 1.5 * (25 + (Math.PI / 2) * 2.75), 3);
  assert.equal(flatDXF(tray).match(/BEND_UP/g).length, 4);
  const [partial] = create("Unfold", tray, { bend: 2 });
  assert.equal(partial.bends[1].unfolded, true);
  near(volume(create("Fold", partial)[0]), volume(tray));
  const [hem] = create("Hem", base, { hemType: 1, gap: 4, length: 15.5, position: 1 });
  near(sheetLayout(hem).size.y, 70 + 12 + 2 * ba);
  const sk = {
    type: "Sketch",
    plane: "Front",
    entities: [{ kind: "rect", x1: 10, y1: 5, x2: 110, y2: 45 }],
  };
  const [plate] = create("Base Flange/Tab", sk);
  near(volume(plate), 6000);
  near(new T.Box3().setFromObject(new T.Mesh(geometry(plate))).min.x, 10);
  const [plane] = create("Planar Surface", sk);
  near(props(plane).surfaceAreaMm2, 4000);
  near(volume(plane), 0);
  const [offset] = create("Offset Surface", plane, { distance: 5 });
  near(geometry(offset).attributes.position.getZ(0), 5);
  const [trim] = create("Trim Surface", offset, { offset: 60 });
  near(props(trim).surfaceAreaMm2, 2000);
  near(volume(create("Thicken", trim)[0]), 4000);
  const [wall] = create("Extruded Surface", sk);
  near(props(wall).surfaceAreaMm2, 280 * 40);
  const [knit] = create("Knit Surface", wall, {}, [wall, plane]);
  near(props(knit).surfaceAreaMm2, 280 * 40 + 4000);
  for (const command of [
    "Revolved Surface",
    "Swept Surface",
    "Lofted Surface",
  ]) {
    const [surface] = create(command);
    assert.equal(volume(surface), 0);
    assert.ok(volume(create("Thicken", surface)[0]) > 0);
  }
  const [shut] = featurePanel("Shut-off Surfaces", {
    items: [block],
    item: block,
    face: {
      support: {
        matrix: new T.Matrix4().toArray(),
        loops: [
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
          ],
          [
            [2, 2],
            [4, 2],
            [4, 4],
            [2, 4],
          ],
        ],
      },
    },
  }).plan({}).items;
  near(props(shut).surfaceAreaMm2, 4);
  const draft = inspection(geometry(block), {
    command: "Draft Analysis",
    axis: 1,
    angle: 3,
  });
  assert.match(draft.summary, /Needs draft 66.7%/);
  near(
    props(create("Parting Surfaces", block)[0]).surfaceAreaMm2,
    84 * 54 - 60 * 30,
  );
  const mold = create("Tooling Split", block);
  const expected = 84 * 64 * 54 - 60 * 40 * 30;
  near(volume(mold[0]) + volume(mold[1]), expected);
  near(volume(create("Cavity", block)[0]), expected);
  near(volume(create("Scale", block, { kx: 1.1 })[0]), 72000 * 1.1 ** 3);
  const frame = create("Frame");
  assert.equal(frame.length, 12);
  assert.equal(cutList(frame).length, 3);
  near(
    cutList(frame).reduce((n, r) => n + r.length * r.count, 0),
    2400,
  );
  const [beam] = create("Secondary Member", frame[0], {}, frame);
  near(volume(beam), 160 * (400 - 256));
  near(
    volume(create("Trim/Extend", beam, { trimStart: 10 })[0]),
    150 * (400 - 256),
  );
  near(
    volume(create("Corner Management", beam, { endMiter: 45 })[0]),
    volume(beam),
  );
  near(volume(create("Gusset", beam)[0]), 1350);
  near(volume(create("End Cap", beam)[0]), 1200);
  for (let section = 0; section < 7; section++)
    assert.ok(volume(create("Primary Member", null, { section })[0]) > 0);
  assert.throws(
    () => geometry(create("Primary Member", null, { wall: 15 })[0]),
    /thickness/,
  );
  console.log(
    "Verified bend allowances, flat patterns, surface areas, mold volumes, structural profiles and cut lengths.",
  );
} finally {
  await server.close();
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1220, height: 780 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(process.env.URL || "http://localhost:5173/");
  const state = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  const click = (n) =>
    p
      .locator('[data-act="' + n + '"]')
      .first()
      .click();
  const pm = async (n) => {
    await click(n);
    await p.click(".pm-ok");
  };
  const blank = async () => {
    await click("New");
    await p.click("#modal .primary");
  };
  const download = async (fn) => {
    const event = p.waitForEvent("download");
    await fn();
    const file = await event;
    return readFileSync(await file.path());
  };
  await p.click("#sp-ok");
  await click("Sheet Metal");
  await pm("Base Flange/Tab");
  await click("Edge Flange");
  await p.fill('#prop-form [name="length"]', "31");
  await p.click(".pm-ok");
  assert.equal((await state())[0].bends[0].length, 31);
  await click("Hem");
  await p.click(".pm-cancel");
  assert.equal((await state())[0].bends.filter(Boolean).length, 1);
  await click("Flatten");
  assert.ok((await state())[0].flat);
  const dxf = await download(() => click("Export Flat DXF"));
  assert.match(dxf.toString(), /BEND_UP/);
  await p.keyboard.press("Control+z");
  assert.ok(!(await state())[0].flat);
  const project = await download(() => click("Save"));
  await blank();
  const chooser = p.waitForEvent("filechooser");
  await click("Open");
  await (
    await chooser
  ).setFiles({
    name: "Tray.scadweb",
    mimeType: "application/json",
    buffer: project,
  });
  await p.waitForFunction(
    () => JSON.parse(localStorage.cad1).items[0]?.type === "SheetMetal",
  );
  await click("id0");
  await click("Edit Feature");
  await p.fill('#prop-form [name="thickness"]', "2");
  await p.click(".pm-ok");
  assert.equal((await state())[0].thickness, 2);
  await blank();
  await click("Surfaces");
  await pm("Planar Surface");
  await pm("Thicken");
  assert.ok((await state())[0].hidden);
  assert.equal((await state())[1].type, "Thicken");
  await blank();
  await pm("Block");
  await click("Mold Tools");
  await pm("Draft Analysis");
  assert.equal((await state())[0].analysis.command, "Draft Analysis");
  await click("Clear Analysis");
  await pm("Tooling Split");
  assert.deepEqual(
    (await state()).slice(1).map((x) => x.upper),
    [false, true],
  );
  await blank();
  await click("Structure System");
  await click("Frame");
  await p.selectOption('#prop-form [name="size"]', "0");
  await p.fill('#prop-form [name="wall"]', "12");
  assert.ok(await p.isDisabled(".pm-ok"));
  await p.fill('#prop-form [name="wall"]', "2");
  await p.click(".pm-ok");
  assert.equal((await state()).length, 12);
  await click("Weldments");
  await click("Cut List");
  const csv = await download(() => p.click("#modal .primary"));
  assert.match(csv.toString(), /260\.00,4,1040\.00/);
  for (const [name, tab, count] of [
    ["Sheet Metal Tray", "Sheet Metal", 1],
    ["Lofted Surface", "Surfaces", 1],
    ["Split Mold", "Mold Tools", 3],
    ["Welded Frame", "Structure System", 12],
  ]) {
    const selector = '[data-preset="' + name + '"]';
    if (!(await p.isVisible(selector)))
      await p.click('[data-task="Resources"]');
    await p.click(selector);
    assert.equal(await p.textContent("#tabs .active"), tab);
    assert.equal((await state()).length, count);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Verified specialty tabs, previews, validation, undo, project reload, editing and DXF/CSV downloads.",
  );
} finally {
  await browser.close();
}
