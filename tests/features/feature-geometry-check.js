import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

// Compare each feature with a volume that can be worked out by hand.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
const load = (name) => server.ssrLoadModule(name);
const near = (a, b, eps = 1e-3, label = "") =>
  assert.ok(Math.abs(a - b) <= eps, label + " " + a + " vs " + b);
let passed = 0;
const failures = [];
const check = (name, fn) => {
  try {
    fn();
    passed++;
  } catch (error) {
    failures.push(name + ": " + error.message);
    if (process.env.TRACE) console.log(error.stack);
  }
};
try {
  const { geometry, massProperties, evaluate } = await load("/src/features/model.js");
  const { blendTargets } = await load("/src/features/edgeBlends.js");
  const { meshTriangles, facePatch } = await load("/src/geometry/faces.js");
  const { holeOps } = await load("/src/features/holeWizard.js");
  const { faceRef } = await load("/src/geometry/solidOps.js");
  const { rotate, translate } = await load("/src/features/modifiers.js");
  const { segment, construct } = await load("/src/sketch/sketchCurves.js");
  const mass = (g) => massProperties([new T.Mesh(g)]);
  const volume = (f) => mass(geometry(f)).volumeMm3;
  const open = (g) => {
    const ends = new Map();
    for (const t of meshTriangles(g))
      for (const e of t.edges)
        if (e.faces.length !== 2) ends.set(e, e.faces.length);
    return ends.size;
  };
  const sketch = (entities, rest = {}) => ({
    type: "Sketch",
    name: "Sketch1",
    plane: "Front",
    entities: entities.map((e, i) => ({ id: "e" + (i + 1), ...e })),
    dimensions: [],
    relations: [],
    ...rest,
  });
  const rect = (x1, y1, x2, y2) => ({ kind: "rect", x1, y1, x2, y2 });
  const circle = (cx, cy, r) => ({ kind: "circle", cx, cy, r });
  const block = (width, height, depth, rest = {}) => ({
    type: "Block",
    name: "Block1",
    width,
    height,
    depth,
    ...rest,
  });
  const disc = (r, n = 96) => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);
  const tan = (a) => Math.tan((a * Math.PI) / 180);
  const faceAt = (g, test) => {
    const i = meshTriangles(g).findIndex(
      (t) => t.normal.lengthSq() && test(t.normal, t.verts[0]),
    );
    assert.ok(i >= 0, "face");
    return faceRef(g, i);
  };

  // --- Extrude ---
  const plate = [rect(0, 0, 60, 20)];
  check("draft keeps every wall at the same angle", () => {
    const d = 10 * tan(10);
    const at = (z) => (60 - 2 * z * tan(10)) * (20 - 2 * z * tan(10));
    near(
      volume(sketch(plate, { depth: 10, draft: 10 })),
      (10 / 6) * (at(0) + 4 * at(5) + at(10)),
      0.01,
    );
    assert.ok(d > 0);
  });
  check("draft outward grows the end", () => {
    const at = (z) => (60 + 2 * z * tan(5)) * (20 + 2 * z * tan(5));
    near(
      volume(sketch(plate, { depth: 10, draft: 5, draftOut: true })),
      (10 / 6) * (at(0) + 4 * at(5) + at(10)),
      0.01,
    );
  });
  check("draft widens holes in a boss", () => {
    const f = sketch([rect(-30, -30, 30, 30), rect(-10, -10, 10, 10)], {
      depth: 10,
      draft: 10,
    });
    const at = (z) => (60 - 2 * z * tan(10)) ** 2 - (20 + 2 * z * tan(10)) ** 2;
    near(volume(f), (10 / 6) * (at(0) + 4 * at(5) + at(10)), 0.02);
  });
  check("two directions have separate depth and draft", () => {
    const f = sketch(plate, { depth: 10, depth2: 5, draft: 10, draft2: 0 });
    const at = (z) => (60 - 2 * z * tan(10)) * (20 - 2 * z * tan(10));
    near(volume(f), (10 / 6) * (at(0) + 4 * at(5) + at(10)) + 6000, 0.02);
    near(volume({ ...f, reverse: true }), volume(f), 0.02);
    const box = new T.Box3().setFromBufferAttribute(
      geometry(f).attributes.position,
    );
    near(box.max.z, 10);
    near(box.min.z, -5);
  });
  check("circles that touch are separate contours", () => {
    const ring = Array.from({ length: 6 }, (_, i) => circle(10 * Math.cos((i * Math.PI) / 3), 10 * Math.sin((i * Math.PI) / 3), 5));
    near(volume(sketch(ring, { depth: 10 })), 6 * 250 * Math.PI, 5);
    // A circle that touches its outline from inside is still a hole.
    near(volume(sketch([circle(0, 0, 20), circle(10, 0, 9)], { depth: 10 })), (400 - 81) * 10 * Math.PI, 15);
  });
  check("excess draft is refused", () =>
    assert.throws(
      () => geometry(sketch(plate, { depth: 40, draft: 20 })),
      /draft/,
    ));
  check("thin feature sides", () => {
    const f = { depth: 10, thin: true, thinWall: 2 };
    near(volume(sketch(plate, { ...f, thinType: 0 })), (64 * 24 - 1200) * 10);
    near(
      volume(sketch(plate, { ...f, thinType: 0, thinReverse: true })),
      (1200 - 56 * 16) * 10,
    );
    near(
      volume(sketch(plate, { ...f, thinType: 2, thinWall2: 3 })),
      (64 * 24 - 54 * 14) * 10,
    );
    const ell = [segment([0, 0], [30, 0]), segment([30, 0], [30, 40])];
    near(volume(sketch(ell, { ...f, thinType: 1 })), (30 + 40) * 20, 0.01);
    near(volume(sketch(ell, f)), (30 + 40) * 20, 0.01);
  });
  check("angled end face", () => {
    // End plane z = 10 + x / 3 above a 60 x 20 profile.
    const n = new T.Vector3(-1 / 3, 0, 1).normalize();
    const f = sketch(plate, {
      depth: 31,
      endPlane: { normal: n.toArray(), origin: [0, 0, 10] },
    });
    near(volume(f), 1200 * 20, 0.05);
  });
  const channel = {
    ...block(60, 10, 40),
    ops: [
      { item: block(10, 50, 40, { x: -25, y: 30 }), cut: false },
      { item: block(10, 50, 40, { x: 25, y: 30 }), cut: false },
    ],
  };
  check("up to next stops at the facing wall", () => {
    near(volume(channel), 24000 + 40000);
    const pin = sketch([circle(0, 30, 5)], {
      plane: "Right",
      faceOffset: -20,
      depth: 1,
      endCondition: "Up to Next",
    });
    near(
      volume({ ...channel, ops: [...channel.ops, { item: pin, cut: false }] }),
      64000 + disc(5) * 40,
      0.05,
    );
  });
  check("up to next cut leaves the far wall", () => {
    const hole = sketch([circle(0, 30, 5)], {
      plane: "Right",
      faceOffset: -30,
      depth: 1,
      endCondition: "Up to Next",
    });
    near(
      volume({ ...channel, ops: [...channel.ops, { item: hole, cut: true }] }),
      64000 - disc(5) * 10,
      0.05,
    );
  });
  check("up to body ends on a curved body", () => {
    const ball = { type: "Sphere", name: "Ball", radius: 20, z: 40 };
    const pin = sketch([circle(0, 0, 4)], {
      depth: 1,
      endCondition: "Up to Body",
      until: ball,
    });
    const v = volume(pin);
    assert.ok(v > disc(4) * 20 && v < disc(4) * 20.6, v);
  });
  check("open target is refused", () => {
    const wide = sketch([rect(-50, 20, 50, 40)], {
      plane: "Right",
      faceOffset: -20,
      depth: 1,
      endCondition: "Up to Next",
    });
    assert.throws(
      () => geometry({ ...channel, ops: [...channel.ops, { item: wide }] }),
      /past the end|No surface/,
    );
  });
  check("flip side to cut keeps the profile", () => {
    const f = block(60, 60, 20);
    const keep = sketch([circle(0, 0, 10)], {
      depth: 1,
      endCondition: "Through All - Both",
      flipSide: true,
    });
    near(volume({ ...f, ops: [{ cut: true, item: keep }] }), disc(10) * 20, 0.1);
  });
  check("through all boss follows the body", () => {
    const base = block(40, 40, 40);
    const pin = sketch([circle(30, 0, 5)], {
      faceOffset: -20,
      depth: 1,
      endCondition: "Through All",
    });
    near(volume({ ...base, ops: [{ item: pin }] }), 64000 + disc(5) * 40, 1);
  });

  // --- Revolve ---
  check("revolve in two directions", () => {
    const f = sketch([rect(10, 0, 20, 10)], {
      revolve: true,
      axisKind: 0,
      axisX: 0,
      angle: 90,
    });
    const quarter = volume(f);
    near(volume({ ...f, angle2: 30 }), (quarter * 4) / 3, 0.5);
    assert.throws(() => geometry({ ...f, angle: 200, angle2: 170 }), /full/);
    const hollow = volume({
      ...f,
      angle: 360,
      thin: true,
      thinType: 0,
      thinReverse: true,
      thinWall: 1,
    });
    near(hollow / volume({ ...f, angle: 360 }), 0.36, 0.01);
  });

  // --- Sweep ---
  const sweep = (rest) => ({
    type: "Form",
    command: "Swept Boss/Base",
    orient: 0,
    radius: 5,
    ...rest,
  });
  check("sweep corner keeps the section", () => {
    const path = sketch([segment([0, 0], [50, 0]), segment([50, 0], [50, 50])]);
    const profile = sketch([rect(-3, -4, 3, 4)], { plane: "Right" });
    near(volume(sweep({ path, profile })), 48 * 100, 0.01);
    near(volume(sweep({ path, profile, twist: 90 })), 48 * 100, 80);
  });
  check("sweep starts from the sketched profile", () => {
    const path = sketch([segment([0, 0], [40, 0])]);
    const profile = sketch([rect(10, 0, 20, 10)], { plane: "Right" });
    const box = new T.Box3().setFromBufferAttribute(
      geometry(sweep({ path, profile })).attributes.position,
    );
    near(box.max.z, -10);
    near(box.min.x, 0);
    const far = { ...profile, planeOffset: 40 };
    near(volume(sweep({ path, profile: far })), 4000);
  });
  check("closed sweep has no seam", () => {
    const path = sketch([rect(0, 0, 60, 40)]);
    const g = geometry(sweep({ path, radius: 2 }));
    assert.equal(open(g), 0);
    near(mass(g).volumeMm3, disc(2, 96) * 200, 0.5);
  });
  check("constant normal shears the section", () => {
    const path = sketch([segment([0, 0], [30, 40])]);
    const profile = sketch([rect(-5, -5, 5, 5)], { plane: "Right" });
    near(volume(sweep({ path, profile, orient: 1 })), 3000, 0.01);
    near(volume(sweep({ path, profile, orient: 0 })), 3000 , 800);
  });
  check("guide curve scales the section", () => {
    const path = sketch([segment([0, 0], [60, 0])]);
    const guide = sketch([segment([0, 5], [60, 10])]);
    const a = disc(5),
      b = disc(10);
    near(
      volume(sweep({ path, guide })),
      (60 / 3) * (a + b + Math.sqrt(a * b)),
      1,
    );
  });
  check("tight bend is refused", () => {
    const path = sketch([segment([0, 0], [4, 0]), segment([4, 0], [4, 50])]);
    assert.throws(() => geometry(sweep({ path, radius: 9 })), /folds/);
  });

  // --- Loft ---
  const square = (a, z) =>
    sketch([rect(-a, -a, a, a)], { planeOffset: z });
  const loft = (sections, rest = {}) => ({
    type: "Form",
    command: "Lofted Boss/Base",
    sections,
    ...rest,
  });
  check("loft between two and three profiles", () => {
    near(volume(loft([square(10, 0), square(5, 30)])), (30 / 3) * (400 + 100 + 200));
    const v = volume(loft([square(10, 0), square(10, 20), square(10, 50)]));
    near(v, 400 * 50, 0.01);
    const waist = volume(loft([square(10, 0), square(5, 20), square(10, 40)]));
    assert.ok(waist > 4000 && waist < 11000, waist);
  });
  check("loft to a point", () => {
    const tip = sketch([{ kind: "point", cx: 0, cy: 0 }], { planeOffset: 30 });
    near(volume(loft([square(10, 0), tip])), 4000, 0.01);
  });
  check("loft across tilted planes", () => {
    const side = sketch([rect(20, -10, 40, 10)], { plane: "Right" });
    const base = sketch([rect(20, -10, 40, 10)]);
    const g = geometry(loft([base, side], { startNormal: true, endNormal: true }));
    assert.equal(open(g), 0);
    assert.ok(mass(g).volumeMm3 > 400 * 30);
  });
  check("loft guide curves are followed", () => {
    const guide = sketch(
      [
        construct("3 Point Arc", [
          [10, 0],
          [10, 40],
          [20, 20],
        ]),
      ],
      // Sketch the guide in the XZ plane through the middle of one side.
      { support: { matrix: new T.Matrix4().makeBasis(new T.Vector3(1, 0, 0), new T.Vector3(0, 0, 1), new T.Vector3(0, -1, 0)).toArray() } },
    );
    const f = loft([square(10, 0), square(10, 40)], { guides: [guide] });
    const box = new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
    near(box.max.x, 20, 0.15);
    near(box.min.x, -10, 0.15);
  });

  // --- Rib ---
  const corner = {
    ...block(60, 10, 30),
    ops: [{ item: block(10, 50, 30, { x: -25, y: 30 }) }],
  };
  check("rib grows to the walls", () => {
    const path = sketch([segment([-15, 30], [0, 10])]);
    const rib = {
      type: "Form",
      command: "Rib",
      source: corner,
      path,
      upToBody: true,
      thickness: 4,
      height: 1,
    };
    // The line meets the wall at y = 36.667 and the floor at x = 3.75.
    const legs = [23.75, 31.6667];
    const made = [false, true].map((reverse) => {
      try {
        return volume({ ...rib, reverse });
      } catch (e) {
        return e.message;
      }
    });
    const v = made.find((x) => typeof x === "number");
    near(v, volume(corner) + (legs[0] * legs[1] * 4) / 2, 0.05);
    assert.match(
      String(made.find((x) => typeof x === "string")),
      /bound/,
    );
  });

  // --- Draft, dome, split, intersect ---
  const form = (command, rest) => ({ type: "Form", command, ...rest });
  check("draft from a neutral plane", () => {
    const base = block(40, 30, 20);
    const g = geometry(base);
    const neutral = faceAt(g, (n) => n.y < -0.9);
    const at = (h) => (40 - 2 * h * tan(5)) * (20 - 2 * h * tan(5));
    const all = volume(form("Draft", { source: base, neutral, angle: 5 }));
    near(all, (30 / 6) * (at(0) + 4 * at(15) + at(30)), 0.02);
    const face = faceAt(g, (n) => n.x > 0.9);
    near(
      volume(form("Draft", { source: base, neutral, angle: 5, faces: [face] })),
      24000 - (30 * 30 * tan(5) * 20) / 2,
      0.02,
    );
  });
  check("draft a drilled body", () => {
    const base = {
      ...block(40, 30, 40),
      ops: [
        {
          cut: true,
          item: { type: "Cylinder", radius: 5, height: 50, throughHole: true },
        },
      ],
    };
    const g = geometry(
      form("Draft", { source: base, axis: 1, reverse: false, angle: 2 }),
    );
    const grow = 30 * tan(2);
    const outer = (h) => (40 - 2 * h * tan(2)) ** 2;
    const bore = (h) => disc(5 + (h * grow) / 30, 72);
    const area = (h) => outer(h) - bore(h);
    near(mass(g).volumeMm3, 5 * (area(0) + 4 * area(15) + area(30)), 1);
  });
  check("dome height and shape", () => {
    const base = { type: "Cylinder", radius: 20, height: 10 };
    const face = faceAt(geometry(base), (n) => n.y > 0.9);
    const f = form("Dome", { source: base, faceRef: face, height: 5 });
    const box = new T.Box3().setFromBufferAttribute(
      geometry(f).attributes.position,
    );
    near(box.max.y, 10);
    const cap = volume({ ...f, elliptical: false }) - volume(base);
    near(cap, (Math.PI * 5 * (3 * 400 + 25)) / 6, 20);
    assert.ok(volume(f) - volume(base) > cap);
  });
  check("split by a picked plane", () => {
    const base = block(40, 30, 20);
    const trimPlane = {
      matrix: new T.Matrix4()
        .makeRotationY(Math.PI / 4)
        .toArray(),
    };
    const parts = [false, true].map((upper) =>
      volume(form("Split", { source: base, trimPlane, upper })),
    );
    near(parts[0] + parts[1], 24000, 0.05);
    near(parts[0], 12000, 0.05);
  });
  check("intersect regions", () => {
    const source = block(40, 30, 20),
      other = block(40, 30, 20, { x: 20 });
    const regions = (...r) =>
      volume(form("Intersect", { source, other, regions: r }));
    near(regions(0), 12000, 0.01);
    near(regions(1), 12000, 0.01);
    near(regions(0, 1, 2), 36000, 0.01);
  });

  // --- Shell ---
  const shell = (source, rest) => ({
    ...source,
    ops: [
      ...(source.ops || []),
      { item: { type: "ShellFeature", name: "Shell1", ...rest } },
    ],
  });
  check("shell several faces of a cut body", () => {
    const base = block(60, 40, 30);
    const g = geometry(base);
    const up = faceAt(g, (n) => n.y > 0.9),
      side = faceAt(g, (n) => n.x > 0.9);
    near(volume(shell(base, { thickness: 2, faces: [up] })), 72000 - 56 * 38 * 26, 0.05);
    near(
      volume(shell(base, { thickness: 2, faces: [up, side] })),
      72000 - 58 * 38 * 26,
      0.05,
    );
    near(volume(shell(base, { thickness: 2 })), 72000 - 56 * 36 * 26, 0.05);
    near(
      volume(
        shell(base, {
          thickness: 2,
          faces: [up],
          walls: [{ ref: side, thickness: 5 }],
        }),
      ),
      72000 - 53 * 38 * 26,
      0.05,
    );
    near(
      volume(shell(base, { thickness: 2, faces: [up], outward: true })),
      64 * 42 * 34 - 72000,
      0.05,
    );
    assert.throws(
      () => geometry(shell(base, { thickness: 16, faces: [up] })),
      /too thick/,
    );
  });
  check("shell an L-shaped extrusion with a hole", () => {
    const ell = sketch(
      [
        {
          kind: "polygon",
          points: [
            [0, 0],
            [60, 0],
            [60, 20],
            [20, 20],
            [20, 50],
            [0, 50],
          ],
        },
      ],
      { depth: 30 },
    );
    const open1 = faceAt(geometry(ell), (n) => n.z > 0.9);
    const inner = 56 * 16 + 16 * 30;
    near(volume(shell(ell, { thickness: 2, faces: [open1] })), 54000 - inner * 28, 0.05);
    const drilled = {
      ...ell,
      ops: [
        {
          cut: true,
          item: sketch([circle(40, 10, 3)], {
            depth: 1,
            endCondition: "Through All",
          }),
        },
      ],
    };
    const top = faceAt(geometry(drilled), (n) => n.z > 0.9);
    const v = volume(shell(drilled, { thickness: 2, faces: [top] }));
    near(v, 54000 - disc(3) * 30 - (inner - disc(5)) * 28, 2);
  });

  // --- Patterns ---
  const drill = {
    cut: true,
    item: {
      type: "Cylinder",
      name: "Hole1",
      fid: 7,
      radius: 3,
      height: 40,
      x: -30,
      throughHole: true,
    },
  };
  const strip = { ...block(100, 20, 30), ops: [drill] };
  // Moving a body also moves its operations, so every check gets its own.
  const pattern = (rest) => structuredClone({
    ...strip,
    ops: [
      drill,
      {
        item: {
          type: "PatternFeature",
          name: "LPattern1",
          seeds: [7],
          command: "Linear Pattern",
          dir1: [1, 0, 0],
          spacing: 15,
          count: 4,
          ...rest,
        },
      },
    ],
  });
  const bore = disc(3, 72) * 20;
  check("feature pattern", () => {
    near(volume(pattern({})), 60000 - 4 * bore, 0.1);
    near(volume(pattern({ skip: ["2,0"] })), 60000 - 3 * bore, 0.1);
    near(
      volume(
        pattern({ count: 2, dir2: [0, 0, 1], pitch: 10, rows: 2, seedOnly: true }),
      ),
      60000 - 3 * bore,
      0.1,
    );
    const moved = pattern({});
    rotate(moved, 2, 0.5, new T.Vector3(5, 0, 0));
    translate(moved, 0, 40);
    near(volume(moved), 60000 - 4 * bore, 0.3);
    const wide = pattern({});
    wide.height = 60;
    near(volume(wide), 180000 - 12 * bore, 1);
  });
  check("circular, mirror, curve and fill patterns", () => {
    near(
      volume(
        pattern({
          command: "Circular Pattern",
          axis: [0, 1, 0],
          center: [-30, 0, 5],
          count: 2,
          angle: 360,
        }),
      ),
      60000 - 2 * bore,
      0.1,
    );
    const across = new T.Matrix4().makeRotationY(Math.PI / 2).toArray();
    near(
      volume(pattern({ command: "Mirror", plane: across })),
      60000 - 2 * bore,
      0.1,
    );
    const path = sketch([segment([-30, 0], [30, 0])], { plane: "Top" });
    near(
      volume(pattern({ command: "Curve Driven Pattern", path, count: 5 })),
      60000 - 5 * bore,
      0.1,
    );
    const area = sketch([rect(-50, -15, 50, 15)], { plane: "Top" });
    const filled = pattern({
      command: "Fill Pattern",
      path: area,
      from: [-30, 10, 0],
      spacing: 10,
      margin: 4,
      layout: 1,
    });
    // Nine columns at -40...40 and three rows at -10, 0, 10.
    near(volume(filled), 60000 - 27 * bore, 1);
  });
  check("deleted seed is reported, the body survives", () => {
    const broken = pattern({});
    broken.ops.shift();
    assert.throws(() => geometry(broken), /deleted/);
    const result = evaluate(broken);
    assert.equal(result.issues.length, 1);
    near(mass(result.geometry).volumeMm3, 60000, 0.01);
  });
  check("suppressed operations are skipped", () =>
    near(
      volume({ ...strip, ops: [{ ...drill, suppressed: true }] }),
      60000,
      0.01,
    ));

  // --- Fillet and chamfer ---
  const edgesOf = (f, test) =>
    blendTargets(geometry(f)).targets.filter(test).map((e) => e.id);
  const blend = (f, op) => ({
    ...f,
    edgeBlends: [{ round: true, size: 2, after: f.ops?.length || 0, ...op }],
  });
  const cube = block(40, 40, 40);
  const quarter = (r) => r * r * (1 - 8 * Math.sin(Math.PI / 32));
  check("multiple radius fillet", () => {
    const [a, b] = edgesOf(cube, (e) => e.a.x === 20 && e.b.x === 20 && e.a.y === e.b.y);
    near(
      volume(blend(cube, { edges: [a, b], sizes: { [a]: 2, [b]: 5 } })),
      64000 - 40 * (quarter(2) + quarter(5)),
      0.1,
    );
  });
  check("variable radius fillet", () => {
    const [a] = edgesOf(cube, (e) => e.a.x === 20 && e.b.x === 20);
    const v = volume(blend(cube, { edges: [a], size: 2, size2: 8, variable: true }));
    near(64000 - v, (40 / 3) * (quarter(2) + quarter(8) + quarter(4)), 0.2);
  });
  check("two distance chamfer", () => {
    const [a] = edgesOf(cube, () => true);
    near(
      volume(blend(cube, { edges: [a], round: false, size: 3, size2: 6 })),
      64000 - (3 * 6 * 40) / 2,
      0.1,
    );
  });
  check("vertex chamfer", () => {
    const edges = edgesOf(cube, (e) =>
      [e.a, e.b].some((p) => p.x === 20 && p.y === 20 && p.z === 20),
    );
    near(
      volume(blend(cube, { edges, round: false, corner: [6, 9, 12] })),
      64000 - (6 * 9 * 12) / 6,
      0.1,
    );
  });
  check("full round fillet", () => {
    const bar = block(60, 10, 30);
    const edges = edgesOf(bar, (e) => e.a.z === 15 && e.b.z === 15 && e.a.y === e.b.y);
    near(
      volume(blend(bar, { edges, full: true })),
      18000 - 2 * 60 * quarter(5),
      0.2,
    );
  });
  check("fillet a whole outline of lines and arcs", () => {
    const pill = sketch([{ kind: "slot", x1: -20, y1: 0, x2: 20, y2: 0, r: 10 }], {
      depth: 15,
    });
    const edges = edgesOf(pill, (e) => e.a.z > 14 && e.b.z > 14);
    const g = geometry(blend(pill, { edges, size: 3 }));
    assert.equal(open(g), 0);
    const straight = 80 * quarter(3);
    // Pappus: the removed section turns about the slot ends.
    const arc = 2 * Math.PI * (10 - 3 * 0.223) * quarter(3);
    near(volume(pill) - mass(g).volumeMm3, straight + arc, 1.5);
  });
  check("fillet a tangent chain that ends at sharp corners", () => {
    const k = 10 * Math.SQRT1_2;
    const door = sketch(
      [
        { kind: "line", x1: -40, y1: -25, x2: 40, y2: -25 },
        { kind: "line", x1: 40, y1: -25, x2: 40, y2: 15 },
        { kind: "arc", x1: 40, y1: 15, x2: 30, y2: 25, x3: 30 + k, y3: 15 + k },
        { kind: "line", x1: 30, y1: 25, x2: -30, y2: 25 },
        { kind: "arc", x1: -30, y1: 25, x2: -40, y2: 15, x3: -30 - k, y3: 15 + k },
        { kind: "line", x1: -40, y1: 15, x2: -40, y2: -25 },
      ],
      { extruded: true, depth: 30 },
    );
    const edges = edgesOf(door, (e) => e.a.z > 29 && e.b.z > 29 && Math.max(e.a.y, e.b.y) > -24);
    assert.equal(edges.length, 5);
    const g = geometry(blend(door, { edges, size: 3 }));
    assert.equal(open(g), 0);
    near(
      volume(door) - mass(g).volumeMm3,
      (140 + Math.PI * (10 - 3 * 0.223)) * quarter(3),
      1.5,
    );
  });

  // --- Hole tools ---
  check("faces stay whole after counterbores and patterns", () => {
    const ops = holeOps(
      { holeType: 1, isoSize: 7, fit: 1, sinkAngle: 90, end: 0, cboreDia: 16, cboreDepth: 6 },
      30.02,
      (o, y) => ({ ...o, x: -20, y: 15 + y, z: -13.3, fid: 1 }),
    );
    const g = evaluate(
      block(80, 30, 60, {
        ops: [
          ...ops,
          {
            item: {
              type: "PatternFeature",
              command: "Linear Pattern",
              dir1: [1, 0, 0],
              spacing: 20,
              count: 3,
              rows: 1,
              seeds: [1],
            },
          },
        ],
      }),
    ).geometry;
    assert.equal(open(g), 0);
    const mesh = new T.Mesh(g);
    const tops = new Set();
    meshTriangles(g).forEach((t, faceIndex) => {
      if (t.normal.y > 0.999 && t.verts.every((p) => p.y > 14.999))
        tops.add(facePatch({ object: mesh, faceIndex }));
    });
    assert.equal(tops.size, 1);
    near([...tops][0].area, 4800 - 3 * disc(5.625, 72), 0.1);
  });
  check("drill point", () =>
    near(
      volume({ type: "Cylinder", radius: 5, height: 20, tip: 118 }),
      disc(5, 72) * (20 + 5 / tan(59) / 3),
      0.1,
    ));
} finally {
  await server.close();
}
for (const line of failures) console.log("✗ " + line);
console.log(passed + " feature geometry checks passed.");
if (failures.length) process.exitCode = 1;
