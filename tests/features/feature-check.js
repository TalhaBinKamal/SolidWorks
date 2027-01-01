import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";
import { chromium } from "playwright";
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { construct, editEdge, segment } =
    await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { editPanel } = await server.ssrLoadModule("/src/sketch/sketchEdits.js");
  const { extractSketchShapes } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const { pickReference, proposeDimension, measureDimension } =
    await server.ssrLoadModule("/src/sketch/dimensions.js");
  const { solveSketch } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const defaults = (fields) =>
    Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
  const make = (
    cmd,
    item,
    v = {},
    items = item ? [item] : [],
    face = null,
    edit = false,
  ) => {
    const panel = featurePanel(cmd, { item, items, edit, face });
    return panel.plan({
      ...Object.assign({}, ...panel.groups.map((g) => defaults(g.fields))),
      ...v,
    }).items;
  };
  const volume = (f) =>
    massProperties([new T.Mesh(geometry(f))], "Plain Carbon Steel").volumeMm3;
  const near = (a, b, delta = 0.01) =>
    assert.ok(Math.abs(a - b) < delta, a + " vs " + b);
  const box = {
    type: "Block",
    name: "Block",
    width: 80,
    height: 60,
    depth: 40,
  };
  const sketch = (...entities) => ({
    type: "Sketch",
    name: "Sketch",
    plane: "Front",
    entities: entities.map((e, i) => ({ ...e, id: "e" + (i + 1) })),
    _nextId: entities.length,
    dimensions: [],
    relations: [],
  });
  const path = sketch(segment([-50, 0], [50, 0]));
  const profile = sketch({ kind: "rect", x1: -10, y1: -5, x2: 10, y2: 5 });
  const { blendTargets, applyBlend } =
    await server.ssrLoadModule("/src/features/edgeBlends.js");
  const { meshTriangles, facePatch } = await server.ssrLoadModule("/src/geometry/faces.js");
  const { sketchCorners, applyCorners } =
    await server.ssrLoadModule("/src/sketch/sketchCorners.js");
  const closedMesh = (g) => {
    const tris = meshTriangles(g);
    assert.ok(tris.length);
    assert.ok(tris.every((t) => t.edges.every((e) => e.faces.length === 2)));
    return massProperties([new T.Mesh(g)]).volumeMm3;
  };
  const blockEdges = blendTargets(geometry(box)).targets;
  assert.equal(blockEdges.length, 12);
  const side = blockEdges.filter((e) => e.a.x === 40 && e.b.x === 40);
  assert.equal(side.length, 4);
  const blend = {
    edges: side.map((e) => e.id),
    round: true,
    size: 5,
    after: 0,
  };
  const treated = { ...box, edgeBlends: [blend] };
  const originalVolume = volume(box);
  const after = closedMesh(geometry(treated));
  assert.ok(after < originalVolume && after > originalVolume * 0.99);
  near(volume({ ...treated, rx: 37, rz: 7, x: 81 }), after, 0.05);
  assert.throws(
    () => geometry({ ...box, edgeBlends: [{ ...blend, size: 21 }] }),
    /Reduce/,
  );
  const single = { ...blend, edges: [side[0].id] };
  const singleMesh = geometry({ ...box, edgeBlends: [single] });
  const tris = meshTriangles(singleMesh);
  const flat = tris.findIndex((t) => t.normal.x === 1);
  const patch = facePatch({ object: new T.Mesh(singleMesh), faceIndex: flat });
  assert.equal(patch.curved, false);
  assert.ok(patch.area < box.depth * box.height);
  {
    // A fillet is tangent to the face beside it. Other edges are square.
    const { edgeAt, deviation } = await server.ssrLoadModule("/src/evaluate/alignmentTools.js");
    const mesh = new T.Mesh(singleMesh), turns = new Set();
    for (const e of patch.boundary) {
      const mid = e.a.clone().lerp(e.b, 0.5);
      for (const q of deviation(edgeAt(mesh, patch, mid), 5)) turns.add(Math.round(q.angle * 50) / 50);
    }
    assert.deepEqual([...turns].sort((m, n) => m - n), [0, 90]);
  }
  near(
    closedMesh(singleMesh),
    originalVolume -
      side[0].a.distanceTo(side[0].b) * 25 * (1 - 8 * Math.sin(Math.PI / 32)),
    0.01,
  );

  const prism = { ...profile, depth: 15 };
  const sides = blendTargets(geometry(prism)).targets;
  const vertical = sides.filter((e) => Math.abs(e.a.z - e.b.z) === 15);
  assert.equal(vertical.length, 4);
  const chamfered = applyBlend(geometry(prism), {
    edges: vertical.slice(0, 2).map((e) => e.id),
    round: false,
    size: 2,
  });
  near(closedMesh(chamfered), volume(prism) - 2 * 2 * 15);
  const cylinder = { type: "Cylinder", radius: 12, height: 20 };
  const tube = {
    ...sketch(
      { kind: "circle", cx: 0, cy: 0, r: 12 },
      { kind: "circle", cx: 0, cy: 0, r: 6 },
    ),
    depth: 20,
  };
  for (const item of [cylinder, tube]) {
    const g = geometry(item);
    const rims = blendTargets(g).targets;
    assert.equal(rims.length, item === tube ? 4 : 2);
    assert.ok(rims.every((e) => e.ring));
    const rim = rims.find((e) => e.ring.radius < (item === tube ? 7 : 13));
    const output = applyBlend(g, { edges: [rim.id], round: true, size: 2 });
    assert.ok(closedMesh(output) < volume(item));
    assert.equal(blendTargets(output).targets.length, rims.length - 1);
  }
  const corners = sketchCorners(profile);
  assert.equal(corners.corners.length, 4);
  const rounded = applyCorners(
    profile,
    corners.edges,
    corners.corners,
    2,
    true,
  ).copy;
  assert.equal(rounded.entities.filter((e) => e.kind === "arc").length, 4);
  assert.equal(extractSketchShapes(rounded).length, 1);
  assert.throws(
    () => applyCorners(profile, corners.edges, corners.corners, 6, true),
    /overlap/,
  );
  assert.equal(profile.entities.length, 1);
  const polygon = sketch({
    kind: "polygon",
    points: [
      [0, 0],
      [30, 0],
      [30, 50],
      [0, 50],
    ],
  });
  const polyCorners = sketchCorners(polygon);
  const poly = applyCorners(
    polygon,
    polyCorners.edges,
    polyCorners.corners.slice(0, 2),
    2,
    false,
  ).copy;
  near(volume({ ...poly, depth: 1 }), 1496);
  const pair = sketch(segment([0, 0], [0, 30]), segment([0, 0], [20, 0]));
  const pairCorners = sketchCorners(pair);
  assert.equal(
    applyCorners(
      pair,
      pairCorners.edges,
      pairCorners.corners,
      3,
      true,
    ).copy.entities.at(-1).kind,
    "arc",
  );
  const end = { ...profile, planeOffset: 50 };
  const { patternPanel, modifierPanel, placementPanel } =
    await server.ssrLoadModule("/src/features/modifiers.js");
  const makeMod = (panel, v) =>
    panel.plan({
      ...Object.assign({}, ...panel.groups.map((g) => defaults(g.fields))),
      ...v,
    }).items;
  const along = makeMod(
    placementPanel(
      "Curve Driven Pattern",
      box,
      [path],
      new T.Box3().setFromObject(new T.Mesh(geometry(box))),
    ),
    { count: 5 },
  );
  assert.equal(along.length, 4);
  near(along[0].x, -50);
  near(along[3].x, 50);
  const copies = makeMod(patternPanel("Circular Pattern", { ...box, x: 30 }), {
    axis: 1,
    angle: 180,
    count: 3,
  });
  near(copies[0].y, 30);
  near(copies[1].x, -30);
  const rows = makeMod(
    patternPanel("Linear Pattern", box, new T.Vector3(80, 60, 40)),
    { rows: 3 },
  );
  assert.equal(rows.length, 8);
  near(
    volume(makeMod(modifierPanel("Shell", box), { thickness: 2 })[0]),
    192000 - 76 * 58 * 36,
    1,
  );
  near(
    volume(
      makeMod(modifierPanel("Shell", { ...profile, depth: 15 }), {
        thickness: 2,
      })[0],
    ),
    3000 - 16 * 6 * 13,
    1,
  );
  for (const cmd of ["Fillet", "Chamfer"]) {
    for (const edgeIndex of [0, 1, 4, 7, 12]) {
      const [mod] = makeMod(modifierPanel(cmd, box), { edgeIndex, radius: 5 });
      const vol = volume(mod);
      if (edgeIndex)
        near(
          vol,
          192000 -
            (cmd === "Fillet" ? 1 - (24 * Math.sin(Math.PI / 48)) / 2 : 0.5) *
              25 *
              [80, 60, 40][Math.floor((edgeIndex - 1) / 4)],
          1,
        );
      else assert.ok(vol < 192000);
    }
  }
  const cyl = { type: "Cylinder", name: "Post", radius: 20, height: 40 };
  const emb = make("Wrap", profile, {}, [profile, cyl])[0];
  assert.ok(volume(emb) > volume(cyl) + 350);
  assert.ok(volume({ ...emb, cut: true }) < volume(cyl) - 350);
  const turn = {
    ...profile,
    revolve: true,
    axisKind: 0,
    axisX: -10,
    angle: 90,
  };
  near(volume(turn), Math.PI * 1000, 3);
  near(volume({ ...turn, axisKind: 1, axisX: 5 }), Math.PI * 500, 2);
  assert.throws(() => geometry({ ...turn, axisX: 0 }), /crosses/);
  for (const cmd of [
    "Swept Boss/Base",
    "Lofted Boss/Base",
    "Boundary Boss/Base",
    "Rib",
  ]) {
    const [f] = make(cmd);
    assert.ok(volume(f) > 0, cmd);
  }
  near(
    volume(
      make("Swept Boss/Base", path, { profileIndex: 1 }, [path, profile])[0],
    ),
    20000,
    0.1,
  );
  near(
    volume(
      make("Swept Cut", path, { profileIndex: 1 }, [box, path, profile])[0],
    ),
    176000,
    1,
  );
  for (const cmd of ["Lofted Boss/Base", "Boundary Boss/Base"]) {
    const [f] = make(cmd, profile, {}, [profile, end]);
    near(volume(f), 10000);
    near(volume(make(cmd, f, {}, [f], null, true)[0]), 10000);
  }
  near(
    volume(make("Lofted Cut", profile, {}, [box, profile, end])[0]),
    188000,
    0.2,
  );
  near(
    volume(make("Boundary Cut", profile, {}, [box, profile, end])[0]),
    188000,
    0.2,
  );
  assert.ok(volume(make("Swept Boss/Base", null, { helix: true })[0]) > 1);
  near(volume(make("Rib", path)[0]), 12000);
  assert.ok(volume(make("Draft", box)[0]) < 192000);
  near(volume(make("Intersect", box, {}, [box, { ...box, x: 40 }])[0]), 96000);
  const split = make("Split", box);
  near(volume(split[0]) + volume(split[1]), 192000);
  const face = {
    support: {
      loops: [
        [
          [-40, -30],
          [40, -30],
          [40, 30],
          [-40, 30],
        ],
      ],
      matrix: new T.Matrix4().makeTranslation(0, 0, 20).toArray(),
    },
  };
  assert.ok(volume(make("Dome", box, {}, [box], face)[0]) > 192000);
  const arc = construct("3 Point Arc", [
    [10, 0],
    [-10, 0],
    [0, 10],
  ]);
  near(
    volume({ ...sketch(arc, segment([-10, 0], [10, 0])), depth: 2 }),
    100 * Math.PI,
    0.3,
  );
  const circle = construct("Perimeter Circle", [
    [10, 0],
    [-10, 0],
    [0, 10],
  ]);
  near(circle.r, 10);
  const slot = sketch(
    construct("Straight Slot", [
      [-20, 0],
      [20, 0],
      [0, 5],
    ]),
  );
  const width = proposeDimension(
    slot,
    [pickReference(slot, [0, 5], 1)],
    [20, 10],
  );
  assert.equal(width.kind, "slotWidth");
  width.value = 16;
  slot.dimensions.push(width);
  solveSketch(slot);
  near(measureDimension(slot, width), 16);
  const { exportDocument } = await server.ssrLoadModule("/src/files/exportDocument.js");
  const { blob } = await exportDocument({
    formatId: "dxf",
    doc: { items: [sketch(circle, arc, ...slot.entities)] },
    meshes: [],
  });
  const dxf = await blob.text();
  assert.equal(dxf.match(/\bARC\b/g).length, 3);
  assert.match(dxf, /CIRCLE/);
  const trimmed = editEdge(
    circle,
    [0, 10],
    [circle, ...path.entities],
    "Trim Entities",
  );
  assert.equal(trimmed[0].kind, "arc");
  assert.ok(trimmed[0].y3 < 0);
  const pieces = editEdge(
    path.entities[0],
    [0, 0],
    [circle, ...path.entities],
    "Trim Entities",
  );
  assert.equal(pieces.length, 2);
  near(pieces[0].x2, -10);
  near(pieces[1].x1, 10);
  const ellipse = construct("Ellipse", [
    [0, 0],
    [20, 0],
    [0, 10],
  ]);
  near(volume({ ...sketch(ellipse), depth: 2 }), 400 * Math.PI, 1);
  for (const cmd of [
    "Sketch Text",
    "Linear Sketch Pattern",
    "Circular Sketch Pattern",
    "Move Entities",
    "Copy Entities",
    "Rotate Entities",
    "Scale Entities",
  ]) {
    const panel = editPanel(cmd, profile, [], { factor: 1, len: "mm" });
    const s = panel.plan(defaults(panel.fields));
    assert.ok(extractSketchShapes(s).length);
  }
  console.log("Solid features, sketch profiles, edits and trimming passed.");
} finally {
  await server.close();
}
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.log(e.message);
  });
  p.setDefaultTimeout(6500);
  await p.goto(process.env.URL || "http://localhost:5173/");
  await p.click("#sp-ok");
  const click = (n) =>
    p
      .locator('[data-act="' + n + '"]')
      .first()
      .click();
  const more = async (a, b) => {
    await p.click('[data-tools="' + a + '"]');
    await p.click('#menu [data-act="' + b + '"]');
  };
  const state = () => p.evaluate(() => JSON.parse(localStorage.cad1).items);
  const blank = async () => {
    await click("New");
    await p.click("#modal .primary");
  };
  const ok = async () => {
    if (await p.isDisabled("#prop-form .pm-ok"))
      throw Error(await p.textContent("#prop-form"));
    await p.click("#prop-form .pm-ok");
  };
  const draw = async (...pts) => {
    const box = await p.locator("#draft").boundingBox();
    for (const [x, y] of pts)
      await p.mouse.click(
        box.x + box.width / 2 + 4 * x,
        box.y + box.height / 2 - 4 * y,
      );
  };
  const rows = () => p.locator("#prop-form .blend-list button").count();
  const cancel = () => p.click("#prop-form .pm-cancel");
  const disabled = () => p.isDisabled("#prop-form .pm-ok");
  const front = async (width, height) => {
    await p.keyboard.press("Control+1");
    const box = await p.locator("#gl").boundingBox();
    const factor = 0.68 * Math.min(box.width / width, box.height / height);
    return (x, y) =>
      p.mouse.click(
        box.x + box.width / 2 + factor * x,
        box.y + box.height / 2 - factor * y,
      );
  };
  await click("Sketch");
  await click("Rectangle");
  await draw([-40, -25], [40, 25]);
  const before = await state();
  await click("Sketch Fillet");
  assert.ok(await disabled());
  await draw([-40, 25], [40, 0]);
  assert.ok(await disabled());
  await draw([0, 25]);
  assert.equal(await rows(), 2);
  await p.fill("#prop-form [name=radius]", "42");
  assert.ok(await disabled());
  await p.fill("#prop-form [name=radius]", "10");
  assert.equal(await p.locator(".corner-preview polyline").count(), 2);
  await p.keyboard.press("Escape");
  assert.deepEqual(await state(), before);
  await more("Sketch Fillet", "Sketch Chamfer");
  await draw([-40, -25], [-40, 25]);
  assert.equal(await rows(), 2);
  await p.click(".blend-list button:first-child");
  await ok();
  assert.equal((await state())[0].entities.length, 5);
  await click("Undo");
  await click("Sketch Fillet");
  await p.click(".blend-all");
  assert.equal(await rows(), 4);
  await p.click(".blend-clear");
  await draw([-40, 25], [40, 25]);
  await ok();
  assert.equal(
    (await state())[0].entities.filter((e) => e.kind === "arc").length,
    2,
  );
  await click("Move Entities");
  await p.click(".blend-clear");
  await draw([0, -25], [40, 0]);
  assert.equal(await rows(), 2);
  await p.keyboard.press("Delete");
  assert.equal(await rows(), 1);
  await cancel();
  await click("Extruded Boss/Base");
  await ok();
  const prismPick = await front(80, 50);
  await click("Fillet");
  await prismPick(0, -25);
  assert.equal(await rows(), 1);
  await ok();
  assert.equal((await state())[0].edgeBlends[0].edges.length, 1);
  await click("blend:0:0");
  assert.equal(await rows(), 1);
  // The right side is tangent to both rounded corners, so the pick runs on
  // around them to the left side.
  await prismPick(40, 0);
  assert.equal(await rows(), 6);
  await p.fill("#prop-form [name=radius]", "2");
  await ok();
  const editedBlend = (await state())[0].edgeBlends;
  assert.equal(editedBlend.length, 1);
  assert.equal(editedBlend[0].edges.length, 6);
  assert.equal(editedBlend[0].size, 2);
  await click("blend:0:0");
  await p.click(".blend-clear");
  await cancel();
  assert.deepEqual((await state())[0].edgeBlends, editedBlend);
  await click("Edit Feature");
  await p.fill("#prop-form [name=depth]", "1");
  assert.ok(await disabled());
  await p.fill("#prop-form [name=depth]", "35");
  await ok();
  assert.equal((await state())[0].depth, 35);
  assert.deepEqual((await state())[0].edgeBlends, editedBlend);
  await blank();
  await click("Block");
  await ok();
  const pick = await front(60, 40);
  const plain = await state();
  await click("Fillet");
  const view = await p.locator("#gl").boundingBox();
  const x = view.x + view.width / 2,
    y = view.y + view.height / 2;
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 70, y + 20, { steps: 5 });
  await p.mouse.up();
  assert.equal(await rows(), 0);
  await front(60, 40);
  assert.ok(await disabled());
  await pick(0, 20);
  await pick(30, 0);
  assert.equal(await rows(), 2);
  await pick(30, 0);
  assert.equal(await rows(), 1);
  await p.click(".blend-clear");
  await pick(0, 0);
  assert.equal(await rows(), 4);
  await p.fill("#prop-form [name=radius]", "25");
  assert.ok(await disabled());
  await cancel();
  assert.deepEqual(await state(), plain);
  await pick(0, 19.8);
  await more("Fillet", "Chamfer");
  assert.equal(await rows(), 1);
  await p.fill("#prop-form [name=radius]", "4");
  await ok();
  const operation = (await state())[0].edgeBlends[0];
  assert.equal(operation.size, 4);
  assert.equal(operation.round, false);
  await click("Undo");
  assert.deepEqual(await state(), plain);
  await front(60, 40);
  await click("Shell");
  await pick(0, 0);
  assert.equal(await p.inputValue("#prop-form [name=opening]"), "5");
  await cancel();
  await click("Draft");
  await pick(0, 0);
  // The picked face is the neutral plane and the next picks are its walls.
  assert.equal(await p.inputValue("#prop-form [name=axis]"), "3");
  assert.equal(await p.inputValue("#prop-form [name=picking]"), "1");
  assert.equal(await disabled(), false);
  await cancel();
  await click("Dome");
  await pick(0, 0);
  assert.equal(await disabled(), false);
  await cancel();
  await blank();
  await click("Cylinder");
  await ok();
  const cylPick = await front(40, 45);
  await click("Fillet");
  await cylPick(0, 22.5);
  assert.equal(await rows(), 1);
  await ok();
  assert.equal((await state())[0].edgeBlends[0].edges.length, 1);
  await blank();
  console.log(
    "Direct sketch, edge, rim and face picking, previews, invalid selections, cancel and undo passed.",
  );
  await click("Sketch");
  await click("Ellipse");
  await draw([0, 0], [25, 0], [0, 15]);
  assert.equal((await state())[0].entities[0].kind, "ellipse");
  await click("Extruded Boss/Base");
  await ok();
  assert.equal((await state())[0].depth, 25);
  await click("Draft");
  await ok();
  assert.equal((await state()).at(-1).command, "Draft");
  await click("Split");
  await ok();
  assert.equal((await state()).filter((f) => !f.hidden).length, 2);
  await blank();
  await click("Sketch");
  await more("Circle", "Perimeter Circle");
  await draw([15, 0], [5, 0], [10, 5]);
  await more("Linear Sketch Pattern", "Circular Sketch Pattern");
  await p.fill('#prop-form [name="count"]', "4");
  await ok();
  assert.equal((await state())[0].entities.length, 4);
  await click("Undo");
  assert.equal((await state())[0].entities.length, 1);
  await click("Move Entities");
  await p.click("#prop-form .pm-cancel");
  assert.equal((await state())[0].entities[0].cx, 10);
  await click("Exit Sketch");
  await click("Revolved Boss/Base");
  await p.fill('#prop-form [name="angle"]', "220");
  await ok();
  await click("Edit Feature");
  assert.equal(await p.inputValue('#prop-form [name="angle"]'), "220");
  await p.click("#prop-form .pm-cancel");
  await blank();
  await click("Sketch");
  await click("Line");
  await draw([-30, 0], [30, 0]);
  await click("Exit Sketch");
  await click("Swept Boss/Base");
  await ok();
  assert.equal((await state()).at(-1).path.entities.length, 1);
  await blank();
  await click("Sketch");
  await click("Sketch Text");
  await p.fill('#prop-form [name="text"]', "B8");
  await ok();
  assert.equal((await state())[0].entities.length, 6);
  await click("Extruded Boss/Base");
  await ok();
  await blank();
  await click("Sketch");
  await click("Straight Slot");
  await draw([-20, 0], [20, 0], [10, 5]);
  assert.equal((await state())[0].entities[0].r, 5);
  await click("Exit Sketch");
  await click("Lofted Boss/Base");
  await ok();
  assert.equal((await state()).at(-1).sections.length, 1);
  await blank();
  await click("Block");
  await ok();
  await more("Reference Plane", "Reference Axis");
  await p.selectOption('#prop-form [name="type"]', { label: "Coordinates" });
  await p.fill('[name="p0"]', "15");
  await ok();
  assert.ok(await p.isVisible('[data-act="datum:0"]'));
  await click("Fillet");
  await p.selectOption('[name="edgeIndex"]', "2");
  await ok();
  assert.equal((await state())[0].edgeIndex, 2);
  await more("Fillet", "Chamfer");
  await ok();
  assert.ok((await state())[0].chamfer > 0);
  await click("Shell");
  await ok();
  assert.ok((await state())[0].shell > 0);
  await click("Linear Pattern");
  await p.fill('[name="rows"]', "2");
  await ok();
  assert.equal((await state()).length, 6);
  await click("Undo");
  await click("id0");
  await more("Linear Pattern", "Circular Pattern");
  await p.selectOption('[name="datum"]', "1");
  assert.ok(await p.isHidden('[name="cx"]'));
  await p.selectOption('[name="datum"]', "0");
  await p.fill('[name="cx"]', "75");
  await ok();
  assert.equal((await state()).length, 4);
  assert.ok(Math.abs((await state())[2].x - 150) < 0.01);
  await blank();
  await click("Sketch");
  await click("Center Rectangle");
  await draw([0, 0], [30, 20]);
  await click("Extruded Boss/Base");
  await ok();
  await click("Hole Wizard");
  await p.selectOption('[name="holeType"]', "2");
  await p.fill('[name="sinkAngle"]', "90");
  await ok();
  nearCheck((await state())[0].ops.at(-1).item.height, 3.01);
  function nearCheck(a, b) {
    assert.ok(Math.abs(a - b) < 1e-5);
  }
  await blank();
  await click("Sketch");
  await click("Spline");
  await draw([-25, 0], [-5, 15], [25, 0]);
  await p.keyboard.press("Enter");
  assert.equal((await state())[0].entities[0].kind, "spline");
  await click("Exit Sketch");
  await click("Swept Boss/Base");
  await ok();
  const saved = await state();
  await p.reload();
  await p.click("#startup-picker [data-recent]");
  await p.waitForFunction(() =>
    document.querySelector("#tree")?.textContent.includes("Swept-Boss"),
  );
  assert.deepEqual(await state(), saved);
  assert.deepEqual(errors, []);
  console.log(
    "CommandManager, sketching, previews, cancellation, undo, bosses, splitting and editing passed.",
  );
} finally {
  await browser.close();
}
