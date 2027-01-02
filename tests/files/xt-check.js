import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, devices } from "playwright";
import { parseXT, readXT } from "@margoengine/brep";
import { indexParasolid, normalizeParasolid } from "../../src/files/xtNormalize.js";
import { dropBrokenFaces, markClosed, readBody, readParasolid } from "../../src/files/xtReader.js";
import { prepareBody } from "../../src/files/xtPrepare.js";
import { missingFaces, repairFaces } from "../../src/files/xtRepair.js";
import { streamParasolid } from "../../src/files/xtStream.js";
import { writeXT } from "../../src/files/xtWriter.js";

// Independent seven-node V13 sphere, 15 mm radius. One analytic face, no
// polygon soup, no stored mesh. The app must evaluate the surface to open it.
const sphere = Buffer.from(
  "T51 : TRANSMIT FILE created by modeller version 130000017 SCH_1300000_130060 " +
    "12 1 7 0 0 0 0 0 0 1000 1e-8 0 0 0 1 0 1 1 4 7 0 0 3 0 0 " +
    "19 2 2 0 1 0 3 4 S19 3 3 0 1 2 0 5 V" +
    "13 4 4 0 1 0 6 0 0 2 0 13 5 5 0 0 0 0 0 0 3 6 " +
    "14 6 6 0 ?0 0 0 4 7 +0 0 0 0 5 " +
    "53 7 7 0 6 0 0 0 +0 0 0 0.015 0 0 1 1 0 0 1 0\n",
);
// A spline surface that was never extended has unset intervals. The format
// writes each as one "?", some writers as two; both must read the same.
for (const unset of ["??", "????"]) {
  const file = Buffer.from(
    sphere
      .toString()
      .replace(/1 0\n$/, `125 8 0 1 0 1 ${unset}1 PPBB????????0 0 0 0 1 0\n`),
  );
  const { items, warnings } = readParasolid(file);
  assert.deepEqual(warnings, []);
  assert.deepEqual(items, readParasolid(sphere).items);
}
// Large files are read one body at a time. The result must be the same, except
// that a low limit on triangles gives a coarser mesh and says so.
async function streamed(file, limit = 1e9) {
  const items = [];
  const index = indexParasolid(Uint8Array.from(file));
  const { warnings } = await streamParasolid(index, {
    limit,
    read: readBody,
    onItem: (item, _, place) => (items[place] = { ...item, name: "Parasolid" + (place + 1) }),
  });
  return { items, warnings };
}
{
  const box = (x) => ({
    vertices: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [x + (i & 1) * 9, ((i >> 1) & 1) * 9, (i >> 2) * 9]),
    triangles: [
      [0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4],
      [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5],
    ],
  });
  for (const file of [sphere, Buffer.from(writeXT([box(0), box(40), box(-70)]))])
    assert.deepEqual(await streamed(file), readParasolid(file));
  const coarse = await streamed(sphere, 10);
  assert.ok(coarse.items[0].indices.length < readParasolid(sphere).items[0].indices.length / 4);
  assert.match(coarse.warnings.join(), /coarser mesh/);
}
assert.throws(
  () =>
    writeXT([
      {
        vertices: [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
        ],
        triangles: [[0, 1, 2]],
      },
    ]),
  /closed solids/,
);

// Nested shells in a single mesh represent a void. Never export two
// overlapping solids as a substitute.
const tetra = [
  [0, 0, 0],
  [10, 0, 0],
  [0, 10, 0],
  [0, 0, 10],
];
const faces = [
  [0, 1, 2],
  [0, 1, 3],
  [0, 2, 3],
  [1, 2, 3],
];
assert.throws(
  () =>
    writeXT([
      {
        vertices: [...tetra, ...tetra.map((v) => v.map((x) => 1 + x * 0.25))],
        triangles: [...faces, ...faces.map((f) => f.map((i) => i + 4))],
      },
    ]),
  /enclosed cavity/,
);

// The edge of a hole may start anywhere on a curve round a closed surface. Its
// curve is then periodic, but not when the surface is open.
for (const u_closed of [true, false]) {
  const nodes = new Map(
    [
      [133, { basis_curve: 2, parm_1: 0.5, parm_2: 1.5 }],
      [137, { surface: 6, b_curve: 3 }],
      [134, { nurbs: 4 }],
      [136, { degree: 1, n_vertices: 2, vertex_dim: 2, periodic: false, bspline_vertices: 5, knots: 9 }],
      [45, { vertices: [0, 1, 1, 1] }],
      [124, { nurbs: 7 }],
      [126, { u_closed, u_degree: 1, n_u_vertices: 3, u_knots: 8, u_knot_mult: 10 }],
      [128, { knots: [-0.5, 0, 0.5, 1, 1.5] }],
      [128, { knots: [0, 1] }],
      [127, { mult: [1, 1, 1, 1, 1] }],
    ].map(([type, fields], i) => [i + 1, { type, index: i + 1, fields }]),
  );
  prepareBody(nodes);
  assert.equal(nodes.get(4).fields.periodic, u_closed);
}
// A fillet ring between a plane and a cylinder of radius 10, and a smaller one
// that rolls inside it. Every point must be one ball radius from the spine. The
// small one is given a path with few points, as in files, or an exact one.
for (const [type, radius, ring, height] of [[38, 2, 12, 2], [31, 2, 12, 2], [38, 0.5, 12 - Math.SQRT2, 1.5], [31, 0.5, 12 - Math.SQRT2, 1.5]]) {
  const circle = (r, z) => ({ sense: "+", centre: [0, 0, z], normal: [0, 0, 1], x_axis: [1, 0, 0], radius: r });
  const turn = (i) => [ring * Math.cos((i * Math.PI) / 12), ring * Math.sin((i * Math.PI) / 12), height];
  const small = radius < 1;
  const list = [
    [14, { surface: 2, loop: 0 }],
    [56, { sense: "-", surface: [3, 4], spine: 5, range: [radius, -radius] }],
    [50, { sense: "+", pvec: [0, 0, small ? 1 : 0], normal: [0, 0, 1], x_axis: [1, 0, 0] }],
    small
      ? [56, { sense: "+", surface: [8, 9], spine: 7, range: [2, 2] }]
      : [51, { sense: "+", pvec: [0, 0, 0], axis: [0, 0, 1], radius: 10, x_axis: [1, 0, 0] }],
    [type, type === 31 ? circle(ring, height) : { sense: "+", chart: 6 }],
    [40, { base_parameter: 0, base_scale: 1, hvec: Array.from({ length: 25 }, (_, i) => turn(i % 24)) }],
    [31, circle(12, 2)],
  ];
  const nodes = new Map(list.map(([type, fields], i) => [i + 1, { type, index: i + 1, fields }]));
  prepareBody(nodes, { fillets: [2] });
  const made = nodes.get(2);
  assert.equal(made.type, 124);
  const { vertices } = nodes.get(nodes.get(made.fields.nurbs).fields.bspline_vertices).fields;
  assert.deepEqual(vertices.slice(0, 12), vertices.slice(-12));
  for (let i = 0; i < vertices.length; i += 12) {
    const row = [0, 4, 8].map((k) => vertices.slice(i + k, i + k + 4));
    // The middle of the arc, from its three weighted points.
    const middle = [0, 1, 2, 3].map((k) => row[0][k] + 2 * row[1][k] + row[2][k]);
    for (const [x, y, z, w] of [row[0], middle, row[2]])
      assert.ok(Math.abs(Math.hypot(Math.hypot(x / w, y / w) - ring, z / w - height) - radius) < 2e-3 * radius);
    // v counts from the second surface.
    assert.ok(Math.abs(row[2][2] - (small ? 1 : 0)) < 1e-3);
  }
}
// A path with the same point twice still makes a fillet. Without a path there is
// none, and a note says so.
{
  const at = (x) => [x, 1, 1];
  const plane = (normal, x_axis) => ({ sense: "+", pvec: [0, 0, 0], normal, x_axis });
  const list = (spine) => [
    [14, { surface: 2, loop: 0 }],
    [56, { sense: "-", surface: [3, 4], spine, range: [1, 1] }],
    [50, plane([0, 1, 0], [1, 0, 0])],
    [50, plane([0, 0, 1], [1, 0, 0])],
    [38, { sense: "+", chart: 6 }],
    [40, { base_parameter: 0, base_scale: 1, hvec: [at(0), at(1), at(1), at(2)] }],
  ];
  const build = (spine) => {
    const nodes = new Map(list(spine).map(([type, fields], i) => [i + 1, { type, index: i + 1, fields }]));
    return [prepareBody(nodes, { fillets: [2] }), nodes];
  };
  const [notes, nodes] = build(5);
  assert.deepEqual(notes, []);
  const surface = nodes.get(nodes.get(2).fields.nurbs).fields;
  assert.ok(nodes.get(surface.bspline_vertices).fields.vertices.every(Number.isFinite));
  assert.deepEqual(nodes.get(surface.u_knots).fields.knots.at(-1), 2);
  assert.match(build(9)[0][0], /^fillet not built: no path/);
}

// Two surfaces that the ball does not touch: the fillet follows its edges alone.
// Its normal points away from the path.
{
  const arc = (x, sense) => [31, { sense, centre: [x, 0, 0], normal: [1, 0, 0], x_axis: [0, 1, 0], radius: 1 }];
  const plane = { sense: "+", pvec: [0, 0, 50], normal: [0, 0, 1], x_axis: [1, 0, 0] };
  const list = [
    [14, { surface: 2, loop: 7 }],
    [56, { sense: "+", surface: [3, 4], spine: 5, range: [1, 1] }],
    [50, plane],
    [50, plane],
    [30, { sense: "+", pvec: [0, 0, 0], direction: [1, 0, 0] }],
    arc(0, "+"),
    [15, { fin: 8, face: 1, next: 0 }],
    [17, { loop: 7, forward: 9, edge: 10, vertex: 13, other: 15 }],
    [17, { loop: 7, forward: 8, edge: 11, vertex: 17, other: 16 }],
    [16, { fin: 8, curve: 6 }],
    [16, { fin: 9, curve: 12 }],
    arc(4, "+"),
    [18, { point: 14 }],
    [29, { pvec: [0, 0, 1] }],
    [17, { vertex: 19 }],
    [17, { vertex: 21 }],
    [18, { point: 18 }],
    [29, { pvec: [4, 0, 1] }],
    [18, { point: 20 }],
    [29, { pvec: [0, 1, 0] }],
    [18, { point: 22 }],
    [29, { pvec: [4, 1, 0] }],
  ];
  const nodes = new Map(list.map(([type, fields], i) => [i + 1, { type, index: i + 1, fields }]));
  assert.deepEqual(prepareBody(nodes, { fillets: [2] }), []);
  const surface = nodes.get(nodes.get(2).fields.nurbs).fields;
  const { vertices } = nodes.get(surface.bspline_vertices).fields;
  const at = (i) => vertices.slice(i * 4, i * 4 + 3).map((x) => x / vertices[i * 4 + 3]);
  const row = surface.n_v_vertices,
    [first, next, last, along] = [at(0), at(1), at(row - 1), at(row)];
  for (const [, y, z] of [first, last]) assert.ok(Math.abs(Math.hypot(y, z) - 1) < 1e-9);
  // A quarter of the tube, and a little more at both ends.
  assert.ok(Math.abs(first[1] * last[1] + first[2] * last[2]) < 0.15);
  assert.ok(Math.min(first[1], first[2], last[1], last[2]) > -0.1);
  assert.ok(along[0] > first[0]);
  // With u along x, du x dv is (0, -dz, dy).
  assert.ok(-(next[2] - first[2]) * first[1] + (next[1] - first[1]) * first[2] > 0);
}

// An edge that cannot be followed is drawn where its faces meet, here a plane and
// a cylinder. A half circle could go either way, so it is left alone.
for (const [end, drawn] of [[[0, 1, 0], true], [[-1, 0, 0], false]]) {
  const list = [
    [16, { fin: 2, curve: 0 }],
    [17, { loop: 4, vertex: 10, other: 3 }],
    [17, { loop: 5, vertex: 8, other: 2 }],
    [15, { face: 6 }],
    [15, { face: 7 }],
    [14, { surface: 12 }],
    [14, { surface: 13 }],
    [18, { point: 9 }],
    [29, { pvec: [1, 0, 0] }],
    [18, { point: 11 }],
    [29, { pvec: end }],
    [50, { sense: "+", pvec: [0, 0, 0], normal: [0, 0, 1], x_axis: [1, 0, 0] }],
    [51, { sense: "+", pvec: [0, 0, 0], axis: [0, 0, 1], radius: 1, x_axis: [1, 0, 0] }],
  ];
  const nodes = new Map(list.map(([type, fields], i) => [i + 1, { type, index: i + 1, fields }]));
  prepareBody(nodes, { gaps: [[1, 0.5]] });
  const curve = nodes.get(nodes.get(1).fields.curve);
  assert.equal(!!curve, drawn);
  if (!drawn) continue;
  const { vertices } = nodes.get(nodes.get(curve.fields.nurbs).fields.bspline_vertices).fields;
  assert.deepEqual([vertices.slice(0, 3), vertices.slice(-3)], [[1, 0, 0], end]);
  assert.ok(vertices.length > 20);
  for (let i = 0; i < vertices.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(vertices[i], vertices[i + 1]) - 1) < 1e-3);
    assert.ok(Math.abs(vertices[i + 2]) < 1e-3);
  }
}

// When a second try at a body does worse, the first is kept.
{
  const entry = (lost, notes, fixes) => ({ lost, notes, fixes, warnings: [], level: 0, triangles: 1, parts: [{ place: 0, item: {} }] });
  let tries = 0;
  const { causes, warnings } = await streamParasolid(
    { faces: 9, placements: [{ body: 1, transforms: [] }], bodyFile: async () => ({ text: "", faces: 9 }) },
    {
      limit: 1e6,
      onItem() {},
      read: async () =>
        tries++ ? entry({ bad: 9 }, { "body not read": 9 }) : entry({ edges: 2 }, { first: 2 }, { gaps: [], fillets: [7], edges: [] }),
    },
  );
  assert.equal(tries, 2);
  assert.deepEqual(causes, { edges: 2 });
  assert.match(warnings[0], /9 × body not read; 2 × first/);

  // With nothing new to try, every fillet of the body is made another way.
  const ways = [];
  const other = await streamParasolid(
    {
      faces: 9,
      placements: [{ body: 1, transforms: [] }],
      bodyFile: async (_, fixes) => (ways.push(fixes?.all), { text: "", faces: 9, fillets: 2 }),
    },
    {
      limit: 1e6,
      onItem() {},
      read: async () => entry(ways.length < 3 ? { edges: 1 } : {}, { one: 1 }, { gaps: [], fillets: [], edges: [] }),
    },
  );
  assert.deepEqual(ways, [undefined, "ball", "tube"]);
  assert.deepEqual([other.causes, other.warnings], [{}, []]);
}

// The converter calls a periodic spline open.
{
  const points = [0, 1, 2, 0].map((x, i) => `#${i + 1}=CARTESIAN_POINT('',(${x}.,0.,0.));\n`).join("");
  const curve = (ends) => `#9=B_SPLINE_CURVE_WITH_KNOTS('',1,(${ends}),.UNSPECIFIED.,.F.,.F.,(1,1,1,1,1,1),(0.,1.),.UNSPECIFIED.);\n`;
  assert.match(markClosed(points + curve("#1,#2,#3,#4")), /UNSPECIFIED\.,\.T\.,\.F\./);
  assert.match(markClosed(points + curve("#1,#2,#3,#2")), /UNSPECIFIED\.,\.F\.,\.F\./);
}
// A face whose edge has no curve is left out, and the rest of the shell stays.
{
  const step =
    "#1=PLANE('');\n#2=EDGE_CURVE('',#90,.T.);\n#3=EDGE_LOOP('',(#2));\n#4=ADVANCED_FACE('',(#3),#1,.T.);\n" +
    "#5=ADVANCED_FACE('',(),#1,.T.);\n#6=ADVANCED_FACE('',(),#91,.T.);\n#7=OPEN_SHELL('',(#4,#5,#6));\n";
  const kept = dropBrokenFaces(step);
  assert.deepEqual(kept.broken.sort(), ["edge", "surface"]);
  assert.equal(kept.step, "#1=PLANE('');\n#5=ADVANCED_FACE('',(),#1,.T.);\n#7=OPEN_SHELL('',(#5));\n");
}

// An edge on a curve of a surface hands the curve to the face that runs its way.
{
  const file = Buffer.from(
    sphere.toString().replace(
      /1 0\n$/,
      "16 8 0 0 ?9 0 0 11 0 0 0 17 9 0 0 0 0 0 10 8 0 0 -17 10 0 0 0 0 0 9 8 0 0 +" +
        "137 11 0 0 0 0 0 0 +7 0 0 ?1 0\n",
    ),
  );
  const { nodes } = readXT(normalizeParasolid(file));
  assert.equal(nodes.get(8).fields.curve, 0);
  assert.equal(nodes.get(9).fields.curve, 0);
  assert.equal(nodes.get(10).fields.curve, 11);
}

// Faces read by OpenCascade join their body, for each of its copies. Faces that
// run far away are refused, and all that stay missing are counted by cause.
{
  const body = () => ({
    positions: [0, 0, 0, 10, 0, 0, 0, 10, 0],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
    indices: [0, 1, 2],
    faceEnds: [1],
  });
  const face = (size) => ({
    items: [{ positions: [0, 0, 0, size, 0, 0, 0, 0, size], normals: [0, 1, 0, 0, 1, 0, 0, 1, 0], indices: [0, 2, 1], faceEnds: [1] }],
    coveredFaces: 1,
  });
  const moved = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.005, 0, 0, 1];
  const first = body(),
    copy = body(),
    far = body();
  const left = await repairFaces(
    [
      { item: first, key: "a", step: "near", causes: ["crossing edges"], matrix: moved },
      { item: copy, key: "a", causes: ["crossing edges"], matrix: moved },
      { item: far, key: "b", step: "far", causes: ["unreadable edges"], matrix: moved },
    ],
    async (step) => face(step === "near" ? 8 : 9000),
  );
  for (const item of [first, copy]) {
    assert.deepEqual(item.positions.slice(9), [5, 0, 0, 13, 0, 0, 5, 0, 8]);
    assert.deepEqual(item.indices, [0, 1, 2, 3, 5, 4]);
    assert.deepEqual(item.faceEnds, [1, 2]);
  }
  assert.deepEqual(far, body());
  assert.match(missingFaces(left, 9), /^1 of 9 faces .*unreadable edges: 1/);
  assert.equal(missingFaces({}, 9), "");

  // One face that OpenCascade refuses does not take the others along.
  const three = body();
  const rest = await repairFaces(
    [{ item: three, key: "c", step: "OPEN_SHELL('',(#1,#2,#3))", causes: Array(3).fill("crossing edges"), matrix: moved }],
    async (step) => {
      if (step.includes("#2")) throw Error("refused");
      return face(8);
    },
  );
  assert.deepEqual(rest, { "crossing edges": 1 });
  assert.equal(three.faceEnds.length, 3);
}

function records(data, type) {
  return [...readXT(data).nodes.values()].filter((node) => node.name === type);
}

// A 72-sided prism intentionally has no round feature information. Only an
// older web header with the recovery option enabled should turn it round.
function oldWebPrism() {
  const vertices = [],
    triangles = [];
  for (let i = 0; i < 72; i++) {
    const t = (i * Math.PI) / 36;
    for (const y of [0, 12])
      vertices.push([5 * Math.cos(t), y, 5 * Math.sin(t)]);
    const a = i * 2,
      b = (a + 2) % 144;
    triangles.push([a, b, a + 1], [b, b + 1, a + 1]);
    if (i > 0 && i < 71) triangles.push([0, b, a], [1, a + 1, b + 1]);
  }
  return Buffer.from(
    writeXT([{ vertices, triangles }]).replace(
      "APPL=SolidWorks Web 2;",
      "APPL=SolidWorks Web;",
    ),
  );
}

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ ...devices["iPad Pro 11"] });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.URL || "http://localhost:5173/");
  const open = async (name, buffer) => {
    const picker = page.waitForEvent("filechooser");
    await page.locator('[data-act="Open"]').first().tap();
    await (
      await picker
    ).setFiles({ name, buffer, mimeType: "application/octet-stream" });
    await page.waitForFunction(() => !document.querySelector("#file").value);
  };
  const saved = () => page.evaluate(() => JSON.parse(localStorage.cad1));
  const save = async (name, format = "x_t", restore) => {
    await page.locator('[data-act="Save As"]').first().tap();
    await page.tap(`[data-sa-fmt="${format}"]`);
    assert.equal(await page.isVisible("#sa-opt-round"), restore !== undefined);
    if (restore !== undefined) {
      assert.ok(await page.isChecked('input[name="restore"]'));
      if (!restore) await page.uncheck('input[name="restore"]');
    }
    await page.fill("#sa-name", name);
    assert.equal(await page.inputValue("#sa-type"), format);
    const download = page.waitForEvent("download");
    await page.tap("#modal .primary");
    const file = await download;
    assert.equal(
      file.suggestedFilename(),
      name + (format === "step" ? ".STEP" : ".x_t"),
    );
    return readFileSync(await file.path());
  };
  await open("Ball.X_T", sphere);
  const ball = await saved();
  assert.equal(ball.name, "Ball");
  assert.ok(ball.items[0].indices.length > 50);
  assert.ok(Math.abs(Math.max(...ball.items[0].positions) - 15) < 0.01);
  assert.deepEqual(await save("copy"), sphere);
  await open("bad.x_t", Buffer.from("Not a Parasolid stream"));
  await page.waitForSelector("#modal[open]");
  assert.match(await page.innerText("#modal"), /Parasolid/);
  await page.tap("#modal .primary");
  assert.equal((await saved()).name, "Ball");

  // Input dimensions are always model mm, including when displaying inches.
  const block = {
    type: "Block",
    width: 28,
    height: 47,
    depth: 12,
    name: "Block1",
  };
  await open(
    "Pair.scadweb",
    Buffer.from(
      JSON.stringify({
        name: "Pair",
        docType: "Assembly",
        units: "IPS",
        items: [block, { ...block, name: "Block2", x: 50 }],
      }),
    ),
  );
  const data = await save("pair");
  assert.equal(readXT(data).schema, "SCH_1300000_13006");
  assert.deepEqual(
    parseXT(data).bodies.map((b) => b.faces.length),
    [6, 6],
  );
  const { items, warnings } = readParasolid(data);
  assert.deepEqual(warnings, []);
  assert.equal(items.length, 2);
  await open("Pair.xmt_txt", data);
  const pair = await saved();
  assert.equal(pair.items[1].format, "Parasolid");
  assert.deepEqual(pair.items[1].faceEnds, [2, 4, 6, 8, 10, 12]);
  for (const [i, item] of pair.items.entries()) {
    const x = item.positions.filter((_, j) => j % 3 === 0);
    assert.ok(Math.abs(Math.min(...x) - (i * 50 - 14)) < 1e-4);
    assert.ok(Math.abs(Math.max(...x) - (i * 50 + 14)) < 1e-4);
  }
  await page.tap("#dp-toggle");
  await page.tap('[data-dp-hide="1"]');
  assert.equal((await saved()).items[1].hidden, true);
  const one = await save("visible");
  assert.equal(
    parseXT(one).bodies.length,
    1,
    "a hidden body must invalidate the original-file shortcut",
  );
  // Exercise the actual sketch, CSG operation, worker and download. A
  // circular cut must have one inward-facing wall and two closed rims.
  const plate = {
    ...block,
    width: 80,
    depth: 44,
    height: 18,
    ops: [
      {
        cut: true,
        item: {
          type: "Sketch",
          plane: "Top",
          depth: 25,
          y: -12,
          entities: [{ kind: "circle", id: "c", cx: 7, cy: 0, r: 8 }],
        },
      },
    ],
  };
  await open(
    "Hole.scadweb",
    Buffer.from(
      JSON.stringify({
        name: "Hole",
        docType: "Part",
        units: "MMGS",
        items: [plate],
      }),
    ),
  );
  const hole = await save("hole");
  assert.equal(records(hole, "PLANE").length, 6);
  assert.equal(records(hole, "CIRCLE").length, 2);
  const walls = records(hole, "CYLINDER");
  assert.equal(walls.length, 1);
  assert.equal(walls[0].fields.radius, 0.008);
  assert.ok(Math.abs(walls[0].fields.pvec[0] - 0.007) < 1e-8);
  const faces = records(hole, "FACE");
  assert.equal(faces.length, 7);
  assert.equal(
    faces.find((f) => f.index === walls[0].fields.owner).fields.sense,
    "-",
  );
  assert.deepEqual(readParasolid(hole).warnings, []);
  const step = (await save("hole", "step")).toString();
  assert.equal(step.match(/=CYLINDRICAL_SURFACE\(/g)?.length, 1);
  assert.equal(step.match(/=ADVANCED_FACE\(/g)?.length, 7);
  const old = oldWebPrism();
  assert.equal(records(old, "CYLINDER").length, 0);
  await open("Old.x_t", old);
  const repaired = await save("restored", "x_t", true);
  assert.equal(records(repaired, "FACE").length, 3);
  assert.equal(records(repaired, "CYLINDER")[0].fields.radius, 0.005);
  assert.deepEqual(await save("unchanged", "x_t", false), old);
  await open("Repaired.x_t", repaired);
  assert.deepEqual(await save("again"), repaired);
  assert.deepEqual(errors, []);
  console.log(
    "Parasolid touch Open and Save As, analytic sphere, circular cut, STEP, legacy recovery, original bytes, invalid input, units and multiple bodies passed.",
  );
} finally {
  await browser.close();
}
