import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Surface results compared with areas and volumes worked out by hand.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { checkGeometry } = await server.ssrLoadModule("/src/evaluate/evaluationReports.js");
  const { meshTriangles } = await server.ssrLoadModule("/src/geometry/faces.js");
  const { faceRef } = await server.ssrLoadModule("/src/geometry/solidOps.js");
  const make = (cmd, item, v = {}, items = item ? [item] : [], pick) => {
    const panel = featurePanel(cmd, { item, items, edit: false, orientation: 0, planes: [] });
    for (const p of pick || []) panel.pickReference(p, {});
    const fields = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)));
    const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
    for (const [k, x] of Object.entries(v)) {
      assert.ok(k in fields, "no field " + k);
      values[k] = typeof x === "string" ? fields[k].options.indexOf(x) : x;
      assert.notEqual(values[k], -1, k + " has no option " + x);
      panel.onSelect?.[k]?.(values[k]);
    }
    return panel.plan(values).items[0];
  };
  const near = (a, b, eps = 1e-2) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const props = (f) => massProperties([new T.Mesh(geometry(f))]);
  const area = (f) => props(f).surfaceAreaMm2, volume = (f) => props(f).volumeMm3;
  const box = (f) => new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const closed = (f) => { const r = checkGeometry(geometry(f)); assert.ok(!r.open && !r.shared, JSON.stringify(r)); };
  const line = (x1, y1, x2, y2, kind = "line") => ({ kind, x1, y1, x2, y2 });
  const sk = (name, plane, entities, rest) => ({ type: "Sketch", name, plane, entities, ...rest });

  check("extruded surface, mid plane and second direction", () => {
    const p = sk("S", "Front", [line(0, 0, 30, 0), line(30, 0, 30, 20)]);
    near(area(make("Extruded Surface", p, { height: 40 })), 50 * 40);
    const mid = box(make("Extruded Surface", p, { height: 40, mid: true }));
    near(mid.min.z, -20); near(mid.max.z, 20);
    near(area(make("Extruded Surface", p, { height: 40, both: true, height2: 10 })), 50 * 50);
  });
  check("profile lines can be drawn in any order", () => {
    const p = sk("S", "Front", [line(10, 0, 10, 30), line(40, 30, 40, 0), line(10, 30, 40, 30)]);
    near(area(make("Revolved Surface", p)), 2 * Math.PI * (10 * 30 + 40 * 30) + Math.PI * (1600 - 100), 40);
  });
  check("revolved surface uses the centerline as its axis", () => {
    const p = sk("S", "Front", [line(0, 10, 50, 10), line(0, 0, 50, 0, "centerline")]);
    near(area(make("Revolved Surface", p)), 2 * Math.PI * 10 * 50, 3);
    const b = box(make("Revolved Surface", p)).getSize(new T.Vector3());
    near(b.x, 50); near(b.y, 20, 0.03);
  });
  check("swept surface keeps sharp corners of its path", () => {
    const path = sk("P", "Front", [line(0, 0, 0, 50), line(0, 50, 50, 50)]);
    const f = make("Swept Surface", path, { radius: 5 });
    const b = box(f);
    near(b.max.y, 55, 0.05); near(b.min.x, -5, 0.05);
    near(area(f), 100 * 48 * 2 * 5 * Math.sin(Math.PI / 48), 1);
  });
  check("swept surface with an open profile sketch", () => {
    const path = sk("P", "Front", [line(0, 0, 0, 50)]);
    const prof = sk("Q", "Top", [line(-10, 0, 10, 0)]);
    near(area(make("Swept Surface", path, { profileSketch: "Q" }, [path, prof])), 1000);
  });
  check("lofted surface between open and closed profiles", () => {
    const a = sk("A", "Top", [{ kind: "rect", x1: -20, y1: -20, x2: 20, y2: 20 }]);
    const b = sk("B", "Top", [{ kind: "rect", x1: -20, y1: -20, x2: 20, y2: 20 }], { planeOffset: 30 });
    near(area(make("Lofted Surface", a, {}, [a, b])), 160 * 30, 1);
    const c = sk("C", "Top", [line(0, 0, 50, 0)]), d = sk("D", "Top", [line(50, 0, 0, 0)], { planeOffset: 30 });
    near(area(make("Lofted Surface", c, {}, [c, d])), 1500);
    assert.throws(() => geometry(make("Lofted Surface", a, {}, [a, d])), /all open or all closed/);
  });
  const square = sk("Sq", "Top", [{ kind: "rect", x1: 0, y1: 0, x2: 40, y2: 30 }]);
  const wall = make("Extruded Surface", square, { height: 20 });
  const bottom = make("Planar Surface", square);
  const top = make("Offset Surface", bottom, { distance: 20, reverse: box(make("Offset Surface", bottom, { distance: 20 })).max.y < 1 !== box(wall).max.y < 1 });
  check("knit three surfaces into a solid", () => {
    near(box(top).max.y, box(wall).max.y > 1 ? 20 : 0);
    const knit = make("Knit Surface", wall, { add: "All surfaces", solid: true }, [wall, bottom, top].map((f, i) => Object.assign(f, { name: "s" + i })));
    closed(knit); near(volume(knit), 24000);
    const open = make("Knit Surface", wall, { add: "s1" }, [wall, bottom, top]);
    near(area(open), 140 * 20 + 1200);
    assert.throws(() => geometry({ ...open, solid: true }), /do not enclose/);
  });
  check("thicken on both sides", () => {
    const f = make("Thicken", bottom, { distance: 2, both: true });
    near(volume(f), 1200 * 4); near(box(f).min.y, -2); near(box(f).max.y, 2); closed(f);
  });
  check("filled surface closes an opening", () => {
    const fill = make("Filled Surface", wall);
    near(area(fill), 2 * 1200);
    const both = make("Knit Surface", wall, { solid: true }, [wall, Object.assign(fill, { name: "fill" })]);
    near(volume(both), 24000); closed(both);
  });
  check("extend and ruled surfaces", () => {
    near(area(make("Extend Surface", bottom, { distance: 5 })), 50 * 40);
    near(area(make("Ruled Surface", bottom, { ruled: "Normal to surface", distance: 10 })), 140 * 10);
    const pick = [{ item: bottom, edge: { a: new T.Vector3(0, 0, 0), b: new T.Vector3(40, 0, 0) } }];
    near(area(make("Extend Surface", bottom, { distance: 5 }, [bottom], pick)), 40 * 35);
  });
  const block = { type: "Block", name: "Body", width: 60, height: 40, depth: 30 };
  check("delete face, open and filled", () => {
    const g = geometry(block);
    const tri = meshTriangles(g).findIndex((t) => t.normal.y > 0.9);
    const pick = [{ item: block, hit: { object: { geometry: g }, faceIndex: tri } }];
    near(area(make("Delete Face", block, {}, [block], pick)), 10800 - 1800);
    const filled = make("Delete Face", block, { mode: "Delete and Fill" }, [block], pick);
    near(volume(filled), 72000); closed(filled);
    assert.ok(faceRef(g, tri).normal[1] > 0.9);
  });
  check("cut with a flat and with a curved surface", () => {
    near(volume(make("Cut With Surface", block, { tool: "X plane at a coordinate", offset: 10 })), 72000 / 3, 0.1);
    near(volume(make("Cut With Surface", block, { tool: "X plane at a coordinate", offset: 10, reverse: true })), 48000, 0.1);
    // A shallow roof: y = 10 at the middle, 0 at x = ±40.
    const roof = Object.assign(make("Extruded Surface", sk("R", "Front", [line(-40, 0, 0, 10), line(0, 10, 40, 0)]), { height: 60, mid: true }), { name: "Roof" });
    const under = 30 * (60 * 20 + 2 * (30 * (10 + 2.5)) / 2);
    const a = volume(make("Cut With Surface", block, { tool: "Roof" }, [block, roof]));
    const b = volume(make("Cut With Surface", block, { tool: "Roof", reverse: true }, [block, roof]));
    near(a + b, 72000, 0.5); assert.ok(Math.min(Math.abs(a - under), Math.abs(b - under)) < 0.5, a + " / " + b + " vs " + under);
  });
  check("thickened cut removes a slab", () => {
    const sheet = Object.assign(make("Planar Surface", undefined, { width: 100, depth: 100 }), { name: "Sheet" });
    near(volume(make("Thickened Cut", block, { distance: 3, both: true }, [block, sheet])), 72000 - 1800 * 6, 0.5);
  });
  check("trim with a flat surface", () => {
    const sheet = Object.assign(make("Planar Surface", undefined, { width: 200, depth: 200 }), { name: "Sheet" });
    const tall = Object.assign(make("Extruded Surface", sk("T", "Front", [line(0, -10, 0, 30)]), { height: 20 }), { name: "Tall" });
    const a = area(make("Trim Surface", tall, { tool: "Sheet" }, [tall, sheet]));
    assert.ok(Math.abs(a - 600) < 0.01 || Math.abs(a - 200) < 0.01, a);
  });
  console.log("Surface checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
