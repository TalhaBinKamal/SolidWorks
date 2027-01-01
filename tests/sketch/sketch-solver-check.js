import assert from "node:assert/strict";
import { createServer } from "vite";

// Check solved coordinates and freedom counts against known geometry.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { solveSketch } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const { overdefines, analyseSketch } =
    await server.ssrLoadModule("/src/sketch/sketchSolver.js");
  const { arcGeometry } = await server.ssrLoadModule("/src/sketch/dimensions.js");
  const near = (a, b, why) =>
    assert.ok(Math.abs(a - b) < 1e-6, (why || "value") + ": " + a + " vs " + b);
  const line = (id, x1, y1, x2, y2) => ({ id, kind: "line", x1, y1, x2, y2 });
  const len = (e) => Math.hypot(e.x2 - e.x1, e.y2 - e.y1);
  const sketch = (entities, relations = [], dimensions = []) => ({
    type: "Sketch",
    name: "Sketch1",
    entities,
    relations,
    dimensions,
  });
  const join = (a, endA, b, endB) => ({ type: "Coincident", a, b, endA, endB });
  const length = (entityId, value) => ({
    entityId,
    kind: "lineLength",
    orient: "A",
    value,
  });
  const vertex = (id, i = 0) => ({ type: "vertex", id, i });
  const edge = (id, i = 0) => ({ type: "edge", id, i });
  const round = (id) => ({ type: "round", id });

  // A closed triangle needs every side adjusted together.
  const triangle = sketch(
    [line("e1", 0, 0, 30, 0), line("e2", 30, 0, 12, 20), line("e3", 12, 20, 0, 0)],
    [
      join("e1", 2, "e2", 1),
      join("e2", 2, "e3", 1),
      join("e3", 2, "e1", 1),
      { type: "Horizontal", a: "e1" },
      { type: "Coincident", a: "e1", toOrigin: true },
    ],
    [length("e1", 50), length("e2", 40), length("e3", 30)],
  );
  assert.equal(solveSketch(triangle), "Fully Defined");
  const [t1, t2, t3] = triangle.entities;
  near(len(t1), 50);
  near(len(t2), 40);
  near(len(t3), 30);
  near(t2.x2, 18, "3-4-5 apex X");
  near(t2.y2, 24, "3-4-5 apex Y");
  near(Math.hypot(t1.x1, t1.y1), 0);

  triangle.dimensions.pop();
  assert.equal(solveSketch(triangle), "Under Defined");
  assert.equal(analyseSketch(triangle).freedom, 1);
  assert.ok(triangle.entities[0]._defined, "The base is still located");
  assert.ok(!triangle.entities[1]._defined);

  // An impossible triangle keeps its geometry and names the conflict.
  const before = structuredClone(triangle.entities.map(len));
  triangle.dimensions.push(length("e3", 500));
  assert.equal(solveSketch(triangle), "Over Defined");
  assert.ok(triangle._conflicts.dimensions.length);
  triangle.entities.forEach((e, i) => near(len(e), before[i], "unchanged"));

  // A rectangle from four lines. A third width is redundant, a height is not.
  const box = sketch(
    [
      line("e1", 0, 0, 30, 0),
      line("e2", 30, 0, 30, 10),
      line("e3", 30, 10, 0, 10),
      line("e4", 0, 10, 0, 0),
    ],
    [
      join("e1", 2, "e2", 1),
      join("e2", 2, "e3", 1),
      join("e3", 2, "e4", 1),
      join("e4", 2, "e1", 1),
      { type: "Horizontal", a: "e1" },
      { type: "Vertical", a: "e2" },
      { type: "Horizontal", a: "e3" },
      { type: "Vertical", a: "e4" },
      { type: "Coincident", a: "e1", toOrigin: true },
    ],
    [length("e1", 42)],
  );
  assert.equal(solveSketch(box), "Under Defined");
  assert.equal(overdefines(box, length("e3", 42)), true);
  assert.equal(overdefines(box, length("e2", 10)), false);
  box.dimensions.push(length("e2", 17));
  assert.equal(solveSketch(box), "Fully Defined");
  near(box.entities[2].x1, 42);
  near(box.entities[2].y1, 17);

  // Free geometry near the origin is no longer reported as located.
  const loose = sketch(
    [{ id: "e1", kind: "circle", cx: 0, cy: 0, r: 5 }],
    [],
    [{ entityId: "e1", kind: "diameter", value: 10 }],
  );
  assert.equal(solveSketch(loose), "Under Defined");
  loose.relations.push({ type: "Coincident", a: "e1", toOrigin: true });
  assert.equal(solveSketch(loose), "Fully Defined");

  // Tangent arc between two lines, joined at its ends, as a fillet makes.
  const fillet = sketch(
    [
      line("e1", 0, 0, 25, 0),
      line("e2", 30, 5, 30, 30),
      {
        id: "e3",
        kind: "arc",
        x1: 25,
        y1: 0,
        x2: 30,
        y2: 5,
        x3: 25 + 5 * Math.SQRT1_2,
        y3: 5 - 5 * Math.SQRT1_2,
      },
    ],
    [
      { type: "Coincident", a: "e1", b: "e3", ra: vertex("e1", 1), rb: vertex("e3", 0) },
      { type: "Coincident", a: "e2", b: "e3", ra: vertex("e2", 0), rb: vertex("e3", 1) },
      { type: "Tangent", a: "e1", b: "e3" },
      { type: "Tangent", a: "e2", b: "e3" },
      { type: "Horizontal", a: "e1" },
      { type: "Vertical", a: "e2" },
      { type: "Coincident", a: "e1", toOrigin: true },
    ],
    [
      { entityId: "e3", kind: "radius", value: 9 },
      { entityId: "e1", entityB: "e2", kind: "spacing", orient: "H", value: 30, refs: [vertex("e1", 0), edge("e2")] },
      { entityId: "e1", entityB: "e2", kind: "spacing", orient: "V", value: 30, refs: [vertex("e1", 0), vertex("e2", 1)] },
    ],
  );
  assert.equal(solveSketch(fillet), "Fully Defined", JSON.stringify(fillet));
  const g = arcGeometry(fillet.entities[2]);
  near(g.r, 9);
  near(g.a[0], 21);
  near(g.a[1], 9);
  near(fillet.entities[0].x2, 21);

  // General relations between parts of entities.
  const run = (entities, relation, test, dims) => {
    const sk = sketch(structuredClone(entities), [].concat(relation), dims);
    const status = solveSketch(sk);
    assert.notEqual(status, "Over Defined", JSON.stringify(relation));
    test(...sk.entities);
  };
  const circle = (id, cx, cy, r) => ({ id, kind: "circle", cx, cy, r });
  const arc = { id: "e2", kind: "arc", x1: 20, y1: 0, x2: 0, y2: 20, x3: 14, y3: 14.5 };
  const A = line("e1", 1, 2, 31, 9),
    B = line("e2", 5, 20, 28, 31);
  run([A, B], { type: "Collinear", a: "e1", b: "e2" }, (a, b) => {
    const s = (p, q) =>
      ((a.x2 - a.x1) * (q - a.y1) - (a.y2 - a.y1) * (p - a.x1)) / len(a);
    near(s(b.x1, b.y1), 0);
    near(s(b.x2, b.y2), 0);
  });
  run([A, circle("e2", 20, 20, 6)], { type: "Coincident", a: "e1", b: "e2", ra: vertex("e1", 1), rb: round("e2") }, (a, c) =>
    near(Math.hypot(a.x2 - c.cx, a.y2 - c.cy), c.r),
  );
  run([A, circle("e2", 20, 20, 6)], { type: "Coincident", a: "e1", b: "e2", rb: { type: "center", id: "e2" } }, (a, c) =>
    near(((a.x2 - a.x1) * (c.cy - a.y1) - (a.y2 - a.y1) * (c.cx - a.x1)) / len(a), 0),
  );
  run([circle("e1", 3, 4, 9), arc], { type: "Concentric", a: "e1", b: "e2" }, (c, b) => {
    const h = arcGeometry(b);
    near(h.a[0], c.cx);
    near(h.a[1], c.cy);
  });
  run([circle("e1", 3, 4, 9), arc], { type: "Coradial", a: "e1", b: "e2" }, (c, b) =>
    near(arcGeometry(b).r, c.r),
  );
  run([circle("e1", 0, 0, 20), circle("e2", 14, 0, 5)], { type: "Tangent", a: "e1", b: "e2" }, (a, b) =>
    near(Math.hypot(a.cx - b.cx, a.cy - b.cy), a.r - b.r, "internal tangency"),
  );
  run([circle("e1", 0, 0, 10), circle("e2", 17, 0, 5)], { type: "Tangent", a: "e1", b: "e2" }, (a, b) =>
    near(Math.hypot(a.cx - b.cx, a.cy - b.cy), a.r + b.r, "external tangency"),
  );
  run([A, arc], { type: "Tangent", a: "e1", b: "e2" }, (a, b) => {
    const h = arcGeometry(b);
    near(
      Math.abs((a.x2 - a.x1) * (h.a[1] - a.y1) - (a.y2 - a.y1) * (h.a[0] - a.x1)) / len(a),
      h.r,
    );
  });
  run([A, B], { type: "Horizontal", a: "e1", b: "e2", ra: vertex("e1", 1), rb: vertex("e2", 0) }, (a, b) =>
    near(a.y2, b.y1),
  );
  const axis = { id: "e3", kind: "centerline", x1: 0, y1: -5, x2: 0, y2: 50 };
  run(
    [circle("e1", -10, 8, 3), circle("e2", 14, 11, 5), axis],
    [{ type: "Symmetric", a: "e1", b: "e2", c: "e3" }, { type: "Fix", a: "e3" }],
    (a, b) => {
      near(a.cx, -b.cx);
      near(a.cy, b.cy);
      near(a.r, b.r);
    },
  );
  run([A, B, circle("e3", 0, 0, 1)], [
    { type: "Equal", a: "e1", b: "e2" },
    { type: "Perpendicular", a: "e1", b: "e2" },
  ], (a, b) => {
    near(len(a), len(b));
    near((a.x2 - a.x1) * (b.x2 - b.x1) + (a.y2 - a.y1) * (b.y2 - b.y1), 0);
  });

  // A regular polygon keeps its shape when one side is driven.
  const hex = {
    id: "e1",
    kind: "polygon",
    form: "regular",
    points: [0, 1, 2, 3, 4, 5].map((i) => [
      20 * Math.cos((i * Math.PI) / 3),
      20 * Math.sin((i * Math.PI) / 3),
    ]),
  };
  run([hex], [], (p) => {
    p.points.forEach((q, i) => {
      const n = p.points[(i + 1) % 6];
      near(Math.hypot(q[0] - n[0], q[1] - n[1]), 33);
    });
  }, [{ entityId: "e1", kind: "lineLength", orient: "A", value: 33, refs: [edge("e1", 2)] }]);

  // Dragging moves the picked endpoint and keeps the relations true.
  const drag = sketch(structuredClone(box.entities), box.relations, []);
  solveSketch(drag);
  Object.assign(drag.entities[1], { x2: 55, y2: 26 });
  solveSketch(drag, { drag: { ids: ["e2"], ref: vertex("e2", 1) } });
  assert.ok(Math.abs(drag.entities[1].x2 - 55) < 0.01);
  assert.ok(Math.abs(drag.entities[1].y2 - 26) < 0.01);
  near(drag.entities[0].x1, 0);
  near(drag.entities[3].x1, 0);

  // A long dimensioned chain stays quick enough for live previews.
  const chain = sketch(
    Array.from({ length: 60 }, (_, i) =>
      line("e" + (i + 1), i * 10, (i % 2) * 8, i * 10 + 10, ((i + 1) % 2) * 8),
    ),
  );
  for (let i = 1; i < 60; i++) {
    chain.relations.push(join("e" + i, 2, "e" + (i + 1), 1));
    if (i > 1) chain.relations.push({ type: "Equal", a: "e1", b: "e" + i });
  }
  chain.dimensions.push(length("e1", 17));
  const start = performance.now();
  assert.equal(solveSketch(chain), "Under Defined");
  const ms = performance.now() - start;
  for (const e of chain.entities.slice(0, 59)) near(len(e), 17);
  assert.ok(ms < 3000, "Chain took " + ms);
  // Edits keep rectangles parametric through fillets, offsets and mirrors.
  const { applyCorners, sketchCorners } =
    await server.ssrLoadModule("/src/sketch/sketchCorners.js");
  const { editPanel, replaceEdges } =
    await server.ssrLoadModule("/src/sketch/sketchEdits.js");
  const { editEdge } = await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { extractSketchShapes } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const mm = { factor: 1, len: "mm" };
  const area = (sk) => {
    const [shape, ...rest] = extractSketchShapes(sk);
    assert.equal(rest.length, 0, "one closed contour");
    const pts = shape.getPoints(64);
    return Math.abs(
      pts.reduce((n, a, i) => {
        const b = pts[(i + 1) % pts.length];
        return n + (a.x * b.y - b.x * a.y) / 2;
      }, 0),
    );
  };
  for (const centered of [false, true]) {
    const plate = sketch(
      [
        centered
          ? { id: "e1", kind: "rect", centered, x1: -20, y1: -10, x2: 20, y2: 10 }
          : { id: "e1", kind: "rect", x1: 0, y1: 0, x2: 40, y2: 20 },
      ],
      [{ type: "Coincident", a: "e1", toOrigin: true }],
      [
        { entityId: "e1", kind: "rectWidth", value: 40, name: "W" },
        { entityId: "e1", kind: "rectHeight", value: 20, name: "H" },
      ],
    );
    assert.equal(solveSketch(plate), "Fully Defined");
    const { edges, corners } = sketchCorners(plate);
    const { copy } = applyCorners(plate, edges, corners, 4, true);
    assert.equal(solveSketch(copy), "Fully Defined");
    for (const [reverse, w, h, r] of [
      [false, 44, 24, 6],
      [true, 36, 16, 2],
    ]) {
      const out = editPanel("Offset Entities", copy, [], mm).plan({
        distance: 2,
        reverse,
        bi: false,
        join: true,
        build: false,
      });
      const ring = { ...out, entities: out.entities.slice(copy.entities.length) };
      const want = w * h - (4 - Math.PI) * r * r;
      assert.ok(Math.abs(area(ring) - want) < 0.2, "offset area");
    }
    copy.dimensions.find((d) => d.name === "W").value = 60;
    copy.dimensions.find((d) => d.kind === "radius").value = 5;
    assert.equal(solveSketch(copy), "Fully Defined");
    const xs = copy.entities.flatMap((e) => [e.x1, e.x2]);
    near(Math.max(...xs), centered ? 30 : 60);
    near(Math.min(...xs), centered ? -30 : 0);
    const arcs = copy.entities.filter((e) => e.kind === "arc");
    assert.equal(arcs.length, 4);
    for (const e of arcs) near(arcGeometry(e).r, 5);
  }
  for (const e of [
    { id: "e1", kind: "circle", cx: 9, cy: 4, r: 3 },
    { id: "e1", kind: "rect", x1: 5, y1: 2, x2: 20, y2: 9 },
    { id: "e1", kind: "slot", x1: 5, y1: 2, x2: 20, y2: 9, r: 3 },
    { id: "e1", kind: "ellipse", controls: [[30, 5], [40, 5], [30, 11]] },
    { id: "e1", kind: "spline", controls: [[5, 5], [20, 8], [19, 12]] },
    { ...arc, id: "e1" },
    hex,
  ]) {
    const source = sketch([structuredClone(e)]);
    solveSketch(source);
    const out = editPanel("Mirror Entities", source, ["e1"], mm).plan({ axis: 0 });
    assert.ok(!out._conflicts);
    assert.equal(
      analyseSketch(out).freedom,
      analyseSketch(source).freedom,
      e.kind + " mirror adds no freedom",
    );
  }
  const cut = sketch([
    { id: "e1", kind: "slot", x1: 0, y1: 0, x2: 40, y2: 0, r: 6 },
    line("e2", 20, -15, 20, 30),
  ]);
  replaceEdges(
    cut,
    ["e1"],
    editEdge(cut.entities[0], [30, 6], cut.entities, "Trim Entities"),
    { join: true },
  );
  assert.equal(solveSketch(cut), "Under Defined");
  assert.equal(cut.entities.filter((e) => e.kind === "arc").length, 2);
  const [extended] = editEdge(
    arc,
    [0.2, 20],
    [arc, line("e1", -40, 0, -5, 0)],
    "Extend Entities",
  );
  near(extended.y2, 0, "arc extends to the line");
  assert.ok(extended.x2 < -19);

  // Ellipses and splines are cut exactly where the boundary crosses them.
  const { trace } = await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { relationChoices } = await server.ssrLoadModule("/src/sketch/sketchRelations.js");
  const onEllipse = ([x, y]) => Math.abs(Math.hypot(x / 30, y / 15) - 1);
  const oval = {
    id: "e1",
    kind: "ellipse",
    controls: [[0, 0], [30, 0], [0, 15]],
  };
  const sliced = sketch([structuredClone(oval), line("e2", -40, 3, 40, 3)]);
  const trim = (sk, id, at, op = "Trim Entities") => {
    const e = sk.entities.find((x) => x.id === id);
    const made = replaceEdges(sk, [id], editEdge(e, at, sk.entities, op), {
      join: true,
    });
    assert.notEqual(solveSketch(sk), "Over Defined");
    return made;
  };
  const [cap] = trim(sliced, "e1", [0, -15]);
  near(cap.controls[0][1], 3);
  near(cap.controls.at(-1)[1], 3);
  assert.ok(trace(cap).every((q) => onEllipse(q) < 1e-3 && q[1] > 3 - 1e-3));
  trim(sliced, "e2", [-35, 3]);
  const [chord] = trim(
    sliced,
    sliced.entities.find((e) => e.kind === "line").id,
    [35, 3],
  );
  const half = 30 * Math.sqrt(1 - 0.04);
  near(len(chord), 2 * half);
  // Area above the chord of an ellipse, in closed form.
  const capArea = 450 * (Math.acos(0.2) - 0.2 * Math.sqrt(0.96));
  assert.ok(Math.abs(area(sliced) - capArea) < 0.5, "ellipse cap area");
  const wave = { id: "e1", kind: "spline", controls: [[0, 0], [10, 12], [25, -6], [40, 8]] };
  const snip = sketch([structuredClone(wave), line("e2", 20, -30, 20, 30)]);
  const [left] = trim(snip, "e1", [33, 2]);
  near(left.controls[0][0], 0);
  near(left.controls.at(-1)[0], 20);
  const halves = sketch([structuredClone(wave)]);
  assert.equal(trim(halves, "e1", trace(wave)[20], "Split Entities").length, 2);
  const pair = [
    structuredClone(oval),
    { id: "e2", kind: "ellipse", controls: [[20, 0], [20, 30], [5, 0]] },
  ];
  const [moon] = trim(sketch(pair), "e1", [30, 0]);
  for (const q of [moon.controls[0], moon.controls.at(-1)]) {
    near(onEllipse(q), 0);
    near(Math.hypot((q[0] - 20) / 15, q[1] / 30), 1);
  }

  // Tangent splines and ellipses.
  const bend = sketch(
    [line("e1", 0, 0, 20, 5), { id: "e2", kind: "spline", controls: [[20, 5], [30, 20], [50, 10]] }],
    [{ type: "Coincident", a: "e1", b: "e2", ra: vertex("e1", 1), rb: vertex("e2", 0) }],
  );
  assert.deepEqual([...relationChoices(bend, ["e1", "e2"]).keys()], ["Tangent"]);
  bend.relations.push(...relationChoices(bend, ["e1", "e2"]).get("Tangent"));
  assert.equal(solveSketch(bend), "Under Defined");
  const [straight, curve] = bend.entities;
  const [p0, p1] = trace(curve);
  const slope = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
  assert.ok(
    Math.abs(slope - Math.atan2(straight.y2 - straight.y1, straight.x2 - straight.x1)) < 0.06,
    "The spline leaves along the line",
  );
  const kiss = sketch([line("e2", -50, 22, 50, 30), structuredClone(oval)], [
    { type: "Tangent", a: "e2", b: "e1" },
    { type: "Fix", a: "e1" },
  ]);
  assert.notEqual(solveSketch(kiss), "Over Defined");
  const l = kiss.entities[0];
  const heights = trace(oval).map(([x, y]) =>
    ((l.x2 - l.x1) * (y - l.y1) - (l.y2 - l.y1) * (x - l.x1)) / len(l),
  );
  assert.ok(Math.abs(Math.max(...heights)) < 0.02, "The line touches the ellipse");

  // Linked copies and offsets: one dimension drives all of them.
  const plan = (cmd, sk, values) => {
    const panel = editPanel(cmd, sk, [], mm);
    const defaults = Object.fromEntries(
      Object.entries(panel.fields).map(([k, f]) => [k, f.value]),
    );
    return panel.plan({ ...defaults, ...values });
  };
  const kinds = {
    circle: { kind: "circle", cx: 4, cy: 2, r: 5 },
    rect: { kind: "rect", x1: 1, y1: 2, x2: 9, y2: 6 },
    slot: { kind: "slot", x1: 1, y1: 2, x2: 9, y2: 6, r: 2 },
    line: line("e1", 1, 2, 9, 6),
    arc: { ...arc },
    ellipse: { kind: "ellipse", controls: [[30, 5], [40, 5], [30, 11]] },
    spline: { kind: "spline", controls: [[5, 5], [20, 8], [19, 12]] },
    hex: structuredClone(hex),
  };
  for (const [name, e] of Object.entries(kinds)) {
    const source = sketch([{ ...structuredClone(e), id: "e1" }]);
    solveSketch(source);
    const free = analyseSketch(source).freedom;
    const grid = plan("Linear Sketch Pattern", source, { rows: 2 });
    assert.equal(grid.entities.length, 6, name);
    assert.equal(analyseSketch(grid).freedom, free, name + " grid freedom");
    const ring = plan("Circular Sketch Pattern", source, { cx: 70 });
    assert.equal(analyseSketch(ring).freedom, free, name + " ring freedom");
    if (["ellipse", "spline"].includes(name)) continue;
    const offset = plan("Offset Entities", source, { distance: 1, bi: true });
    assert.equal(analyseSketch(offset).freedom, free, name + " offset freedom");
    offset.dimensions.find((d) => d.kind === "offset").value = 1.5;
    assert.notEqual(solveSketch(offset), "Over Defined", name);
    const { offsetMeasure } = await server.ssrLoadModule("/src/sketch/sketchSolver.js");
    for (const o of offset.entities.slice(1))
      near(offsetMeasure(offset.entities[0], o).gap, 1.5, name);
    trace(offset.entities[0]).forEach((q, i) =>
      assert.ok(
        Math.hypot(...q.map((v, k) => v - trace(source.entities[0])[i][k])) < 1e-4,
        name + " source stays in place",
      ),
    );
  }
  const row = plan("Linear Sketch Pattern", sketch([{ ...kinds.rect, id: "e1" }]), {
    count: 4,
    spacing: 30,
  });
  row.dimensions[0].value = 12;
  solveSketch(row);
  row.entities.forEach((e, i) => {
    assert.ok(Math.abs(e.x1 - (1 + 12 * i)) < 1e-4, "spacing " + e.x1);
    near(e.x2 - e.x1, 8);
    near(e.y1, 2);
  });
  row.dimensions.push({ entityId: "e1", kind: "rectHeight", value: 9 });
  assert.notEqual(solveSketch(row), "Over Defined");
  for (const e of row.entities) near(e.y2 - e.y1, 9);

  // Curved and lettered offsets are rebuilt when the source or distance moves.
  const clear = (sk, a, b, want, tol) => {
    const [p, q] = [a, b].map((id) => trace(sk.entities.find((e) => e.id === id)));
    for (const x of q) {
      let best = Infinity;
      for (let i = 1; i < p.length; i++) {
        const v = [p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]],
          w = [x[0] - p[i - 1][0], x[1] - p[i - 1][1]];
        const t = Math.max(0, Math.min(1, (v[0] * w[0] + v[1] * w[1]) / (v[0] ** 2 + v[1] ** 2 || 1)));
        best = Math.min(best, Math.hypot(w[0] - t * v[0], w[1] - t * v[1]));
      }
      assert.ok(Math.abs(best - want) < tol, "offset gap " + best + " vs " + want);
    }
  };
  const gentle = {
    id: "e1",
    kind: "spline",
    controls: [[0, 0], [15, 8], [35, 4], [55, 12]],
  };
  const letter = {
    kind: "polygon",
    points: Array.from({ length: 24 }, (_, i) => {
      const t = (i * Math.PI) / 12;
      return [20 * Math.cos(t), (12 + 4 * Math.cos(t)) * Math.sin(t)];
    }),
  };
  const plate = { kind: "rect", x1: 0, y1: 0, x2: 40, y2: 20, fillets: [5, 5, 5, 5] };
  for (const [name, e] of Object.entries({ oval, gentle, letter, plate })) {
    const source = sketch([{ ...structuredClone(e), id: "e1" }]);
    solveSketch(source);
    const out = plan("Offset Entities", source, { distance: 1 });
    const id = out.entities[1].id;
    assert.equal(out.dimensions.length, 1, name);
    assert.equal(analyseSketch(out).freedom, analyseSketch(source).freedom, name);
    const exact = name === "oval" || name === "gentle";
    if (exact) clear(out, "e1", id, 1, 0.03);
    out.dimensions[0].value = 2;
    assert.notEqual(solveSketch(out), "Over Defined", name);
    if (exact) clear(out, "e1", id, 2, 0.03);
    const kept = structuredClone(out.entities);
    // Reshape the source and compare with a fresh offset of the new shape.
    const s = out.entities[0];
    if (s.controls) s.controls[1] = [s.controls[1][0] + 3, s.controls[1][1]];
    else if (s.points) s.points = s.points.map(([x, y]) => [x * 1.2, y * 1.2]);
    else s.x2 = 55;
    assert.notEqual(solveSketch(out), "Over Defined", name);
    const fresh = plan("Offset Entities", sketch([structuredClone(s)]), {
      distance: 2,
      link: false,
    }).entities[1];
    trace(fresh).forEach((q, i) =>
      assert.ok(Math.hypot(...q.map((v, k) => v - trace(out.entities[1])[i][k])) < 1e-6, name + " follows"),
    );
    if (name === "plate") assert.equal(out.entities[1].fillets[0], 7);
    // A distance that cannot be built reports a conflict and keeps the shape.
    if (name !== "oval") continue;
    out.entities = kept;
    const shrink = plan("Offset Entities", source, { distance: 1, reverse: true });
    const was = structuredClone(shrink.entities[1].controls);
    shrink.dimensions[0].value = 14;
    assert.equal(solveSketch(shrink), "Over Defined");
    assert.deepEqual(shrink.entities[1].controls, was);
  }
  // Mixed selections share one distance, and attached geometry follows.
  const mixed = plan(
    "Offset Entities",
    sketch([{ ...structuredClone(oval), id: "e1" }, { id: "e2", kind: "circle", cx: 80, cy: 0, r: 5 }]),
    { distance: 1, bi: true },
  );
  assert.equal(mixed.dimensions.length, 1);
  const outer = mixed.relations.find((r) => r.side === 1).b;
  mixed.dimensions[0].value = 2.5;
  solveSketch(mixed);
  clear(mixed, "e1", outer, 2.5, 0.03);
  const tail = plan("Offset Entities", sketch([{ ...structuredClone(gentle), id: "e1" }]), { distance: 1 });
  const copy = tail.entities[1];
  const tip = copy.controls.at(-1);
  tail.entities.push(line("e9", ...tip, 60, 30));
  tail.relations.push({ type: "Coincident", a: "e9", b: copy.id, ra: vertex("e9", 0), rb: vertex(copy.id, copy.controls.length - 1) });
  solveSketch(tail);
  tail.dimensions[0].value = 3;
  assert.notEqual(solveSketch(tail), "Over Defined");
  near(tail.entities[2].x1, tail.entities[1].controls.at(-1)[0]);
  near(tail.entities[2].y1, tail.entities[1].controls.at(-1)[1]);

  // Extending a spline keeps its shape and continues along its end direction.
  const reach = sketch([structuredClone(wave), line("e2", 60, -40, 60, 60), circle("e3", -20, -24, 6)]);
  const [longer] = trim(reach, "e1", [39, 7], "Extend Entities");
  near(longer.controls.at(-1)[0], 60);
  near(longer.controls.at(-1)[1], 8 + (20 * 14) / 15, "straight continuation");
  clear({ entities: [longer, { ...wave, id: "w" }] }, longer.id, "w", 0, 0.01);
  const [both] = trim(reach, longer.id, [1, 1], "Extend Entities");
  near(Math.hypot(both.controls[0][0] + 20, both.controls[0][1] + 24), 6);
  assert.throws(
    () => editEdge(reach.entities.at(-1), [1, 1], [reach.entities.at(-1)], "Extend Entities"),
    /boundary/,
  );

  console.log(
    "Solved coupled dimensions, arcs, symmetry, polygons, conflicts and freedom counts. 60-line chain in " +
      Math.round(ms) + " ms.",
  );
} finally {
  await server.close();
}
