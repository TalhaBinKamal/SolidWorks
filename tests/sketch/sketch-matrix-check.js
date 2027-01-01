import assert from "node:assert/strict";
import { createServer } from "vite";
import { flyouts, partTabs } from "../../src/ui/partRibbon.js";

// Exercise tool combinations as well as individual creation commands.
const server = await createServer({
  server: { middlewareMode: true, hmr: false },
  configFile: false,
});
try {
  const { sketchTools, construct, trace, distance, segment } =
    await server.ssrLoadModule("/src/sketch/sketchCurves.js");
  const { editPanel } = await server.ssrLoadModule("/src/sketch/sketchEdits.js");
  const { extractSketchShapes } = await server.ssrLoadModule("/src/sketch/sketcher.js");
  const { geometry } = await server.ssrLoadModule("/src/features/model.js");
  const a = [0, 0],
    b = [30, 0],
    c = [30, 15];
  const inputs = {
    "Midpoint Line": [a, b],
    Point: [b],
    "3 Point Corner Rectangle": [a, b, c],
    "3 Point Center Rectangle": [a, b, c],
    Parallelogram: [a, b, [40, 15]],
    "Perimeter Circle": [a, b, c],
    "3 Point Arc": [a, b, c],
    "Centerpoint Arc": [a, b, c],
    "Tangent Arc": [a, c],
    Ellipse: [a, b, c],
    "Partial Ellipse": [a, b, [10, 12], [-30, 2]],
    Parabola: [[0, 5], a, [-10, 5], [20, 5]],
    Conic: [a, b, [15, 20], [15, 12]],
    Spline: [a, [15, 6], b],
    "Straight Slot": [a, b, c],
    "Centerpoint Straight Slot": [a, b, c],
    "3 Point Arc Slot": [a, b, c, [35, 10]],
    "Centerpoint Arc Slot": [a, b, c, [35, 0]],
    "Regular Polygon": [a, b],
  };
  assert.deepEqual(
    Object.keys(inputs).sort(),
    Object.keys(sketchTools).filter((n) => n !== "Jog Line").sort(),
    "Add sample points for each new sketch tool",
  );
  const ribbon = new Set(
    partTabs.Sketch.flat().flatMap((name) => flyouts[name] || [name]),
  );
  const samples = {
    Line: segment(a, b),
    Centerline: segment(a, b, "centerline"),
    Rectangle: { kind: "rect", x1: 0, y1: 0, x2: 30, y2: 15 },
    "Center Rectangle": {
      kind: "rect",
      centered: true,
      x1: -30,
      y1: -15,
      x2: 30,
      y2: 15,
    },
    Circle: { kind: "circle", cx: 5, cy: 2, r: 10 },
    Polygon: { kind: "polygon", points: [a, b, c] },
  };
  for (const [name, pts] of Object.entries(inputs)) {
    assert.ok(ribbon.has(name), name + " missing from ribbon");
    samples[name] = construct(name, pts, { entities: [segment([-10, 0], a)] });
  }
  const failures = [];
  let total = 0;
  for (const [name, e] of Object.entries(samples)) {
    const sk = {
      type: "Sketch",
      entities: [{ ...e, id: "e1" }],
      relations: [],
      dimensions: [],
    };
    const original = structuredClone(sk);
    const check = (op, fn) => {
      total++;
      try {
        fn();
        assert.deepEqual(sk, original);
      } catch (error) {
        failures.push(name + " / " + op + " — " + error.message);
      }
    };
    const apply = (cmd, values = {}) => {
      const panel = editPanel(cmd, sk, ["e1"], { factor: 1, len: "mm" });
      const defaults = Object.fromEntries(
        Object.entries(panel.fields).map(([key, f]) => [key, f.value]),
      );
      const out = panel.plan({ ...defaults, ...values });
      assert.equal(
        new Set(out.entities.map((x) => x.id)).size,
        out.entities.length,
      );
      for (const entity of out.entities)
        assert.ok(trace(entity).flat().every(Number.isFinite));
      return out.entities;
    };
    check("Copy", () => {
      const copy = apply("Copy Entities", { dx: 20, dy: -4 });
      assert.equal(copy.length, 2);
      const copyTrace = trace(copy[1]);
      trace(e).forEach(([x, y], i) =>
        assert.ok(distance(copyTrace[i], [x + 20, y - 4]) < 1e-6),
      );
    });
    check("Scale", () => {
      const [scaled] = apply("Scale Entities", { factor: 2 });
      const scaledTrace = trace(scaled);
      trace(e).forEach(([x, y], i) =>
        assert.ok(distance(scaledTrace[i], [2 * x, 2 * y]) < 1e-6),
      );
    });
    check("Linear pattern", () =>
      assert.equal(apply("Linear Sketch Pattern").length, 3),
    );
    check("Circular pattern", () =>
      assert.equal(apply("Circular Sketch Pattern").length, 6),
    );
    if (e.kind !== "centerline")
      check("Mirror", () => assert.equal(apply("Mirror Entities").length, 2));
    if (e.kind !== "point")
      check("Offset", () => {
        const out = apply("Offset Entities", { distance: 0.5, bi: true });
        assert.equal(out.length, 3);
        assert.ok(distance(trace(out[1])[0], trace(out[2])[0]) > 0.9);
      });
    if (e.kind === "ellipse") {
      check("Ellipse radii", () => {
        const [, outer, inner] = apply("Offset Entities", {
          distance: 2,
          bi: true,
        });
        for (const [curve, d] of [
          [outer, 2],
          [inner, -2],
        ]) {
          assert.equal(curve.closed, true);
          assert.equal(curve.kind, "spline");
          for (const p of [
            [30 + d, 0],
            [0, 15 + d],
            [-30 - d, 0],
            [0, -15 - d],
          ])
            assert.ok(curve.controls.some((q) => distance(p, q) < 1e-6));
        }
        assert.throws(
          () => apply("Offset Entities", { distance: 9, reverse: true }),
          /Reduce/,
        );
      });
    }
    if (["Circle", "Rectangle", "Straight Slot"].includes(name)) {
      check("Small inward offset", () => {
        const [, inner] = apply("Offset Entities", {
          distance: (e.r || 7.5) - 0.25,
          reverse: true,
        });
        assert.ok(
          Math.abs((inner.r ?? (inner.y2 - inner.y1) / 2) - 0.25) < 1e-6,
        );
        assert.throws(() =>
          apply("Offset Entities", { distance: 100, reverse: true }),
        );
      });
    }
    if (["rect", "polygon", "circle", "ellipse", "slot"].includes(e.kind))
      check("Extrude", () => {
        const solid = { ...structuredClone(sk), depth: 8, plane: "Front" };
        assert.equal(extractSketchShapes(solid).length, 1);
        const g = geometry(solid);
        assert.ok(
          g.attributes.position.count > 0 &&
            g.attributes.position.array.every(Number.isFinite),
        );
        g.computeBoundingBox();
        assert.ok(
          Math.abs(g.boundingBox.max.z - g.boundingBox.min.z - 8) < 1e-5,
        );
        g.dispose();
      });
  }
  console.log(
    total + " checks across " + Object.keys(samples).length + " sketch tools.",
  );
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  await server.close();
}
