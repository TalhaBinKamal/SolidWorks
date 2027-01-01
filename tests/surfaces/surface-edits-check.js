import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Freeform, Replace Face, Untrim, curved trims, silhouette parting, Core,
// gusset and cap shapes and the published section sizes.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const load = (m) => server.ssrLoadModule(m);
  const { geometry, massProperties } = await load("/src/features/model.js");
  const { featurePanel } = await load("/src/features/workshop.js");
  const { inspection } = await load("/src/molds/molds.js");
  const { checkGeometry } = await load("/src/evaluate/evaluationReports.js");
  const { meshTriangles } = await load("/src/geometry/faces.js");
  const { faceRef } = await load("/src/geometry/solidOps.js");
  const { standardSizes, memberFrame } = await load("/src/weldments/members.js");
  const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const props = (f) => massProperties([new T.Mesh(geometry(f))]);
  const volume = (f) => props(f).volumeMm3, area = (f) => props(f).surfaceAreaMm2;
  const box = (f) => new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const solid = (f) => { const r = checkGeometry(geometry(f)); assert.ok(!r.open && !r.shared, JSON.stringify(r)); };
  const plan = (cmd, item, v = {}, items = [item], edit = false, face) => {
    const panel = featurePanel(cmd, { item, items, edit, orientation: 0, face });
    const fields = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)));
    const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.type === "checkbox" ? !!f.value : f.value]));
    for (const [k, x] of Object.entries(v)) {
      assert.ok(k in fields, "no field " + k);
      values[k] = typeof x === "string" ? fields[k].options.indexOf(x) : x;
      assert.notEqual(values[k], -1, k + " has no option " + x);
    }
    return panel.plan(values);
  };
  const face = (f, n) => {
    const g = geometry(f), list = meshTriangles(g);
    const high = Math.max(...list.filter((t) => t.normal.dot(n) > 0.999).map((t) => t.verts[0].dot(n)));
    return { object: { geometry: g }, faceIndex: list.findIndex((t) => t.normal.dot(n) > 0.999 && Math.abs(t.verts[0].dot(n) - high) < 1e-4) };
  };
  const Y = new T.Vector3(0, 1, 0);
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const sketch = (name, plane, entities, more) => ({ type: "Sketch", name, plane, planeOffset: 0, entities, ...more });
  const block = { type: "Block", name: "Body", width: 60, height: 40, depth: 30 };
  // A shallow arch over the block, extruded along z.
  const arch = { type: "Surface", command: "Extruded Surface", name: "Arch", height: 80, mid: true, profile: sketch("A", "Front", [{ kind: "arc", x1: -50, y1: 20, x2: 50, y2: 20, x3: 0, y3: 30 }]) };
  const R = (50 * 50 + 10 * 10) / 20, rise = (x) => Math.sqrt(R * R - x * x) - (R - 10);

  check("replace face grows the body up to a curved surface", () => {
    const f = plan("Replace Face", block, {}, [block, arch], false, face(block, Y)).items[0];
    solid(f);
    near(box(f).max.y, 30, 0.1);
    let extra = 0;
    for (let i = 0; i < 6000; i++) extra += rise(-30 + (i + 0.5) / 100) / 100;
    near(volume(f), 72000 + 30 * extra, 100);
  });
  check("replace face cuts down to a lower surface", () => {
    const low = { ...arch, y: -25 }, f = plan("Replace Face", block, {}, [block, low], false, face(block, Y)).items[0];
    solid(f);
    near(box(f).max.y, 5, 0.1);
  });
  check("replace face refuses a surface that is too small", () => {
    const small = { ...arch, height: 10 };
    assert.throws(() => geometry(plan("Replace Face", block, {}, [block, small], false, face(block, Y)).items[0]));
  });
  for (const edges of ["Contact", "Tangent"])
    check("freeform with " + edges, () => {
      const f = plan("Freeform", block, { height: 8, edges }, [block], false, face(block, Y)).items[0];
      solid(f);
      near(box(f).max.y, 28, 0.02);
      // Integral of the spline through 0, 8, 0 at evenly spaced points.
      const mean = edges === "Contact" ? 5 / 8 : 1 / 2;
      near(volume(f), 72000 + 60 * 30 * 8 * mean * mean, 60);
    });
  check("freeform keeps every control point", () => {
    const panel = featurePanel("Freeform", { item: block, items: [block], face: face(block, Y) });
    const v = { edges: 0, curves: 2, points: 2, curve: 1, point: 2, height: 4 };
    panel.plan(v);
    assert.equal(panel.onSelect.curve(2).height, 0);
    const f = panel.plan({ ...v, curve: 2, height: -3 }).items[0];
    assert.deepEqual(f.heights, [[0, 4], [0, -3]]);
    solid(f);
  });

  const sheet = { type: "Surface", command: "Planar Surface", name: "Sheet", width: 80, depth: 50, orientation: 0 };
  check("trim with a curved surface", () => {
    const wall = { type: "Surface", command: "Extruded Surface", name: "Wall", height: 60, mid: true, profile: sketch("W", "Top", [{ kind: "arc", x1: 0, y1: -40, x2: 0, y2: 40, x3: 10, y3: 0 }]) };
    const a = plan("Trim Surface", sheet, { tool: "Wall" }, [sheet, wall]).items[0];
    const b = plan("Trim Surface", sheet, { tool: "Wall", reverse: true }, [sheet, wall]).items[0];
    near(area(a) + area(b), 4000, 0.01);
    const r = (40 * 40 + 100) / 20;
    let part = 0;
    for (let i = 0; i < 5000; i++) part += (40 + Math.sqrt(r * r - (-25 + (i + 0.5) / 100) ** 2) - (r - 10)) / 100;
    near(Math.max(area(a), area(b)), part, 2);
  });
  check("trim with a tube makes a hole that untrim closes", () => {
    const tube = { type: "Surface", command: "Extruded Surface", name: "Tube", height: 40, mid: true, profile: sketch("C", "Top", [{ kind: "circle", cx: 0, cy: 0, r: 10 }]) };
    const list = ["reverse", ""].map((r) => plan("Trim Surface", sheet, { tool: "Tube", ...(r ? { reverse: true } : {}) }, [sheet, tube]).items[0]);
    const hole = list.find((f) => area(f) > 2000);
    near(area(hole), 4000 - Math.PI * 100, 2);
    near(area(plan("Untrim Surface", hole, { edges: "Internal edges" }).items[0]), 4000, 0.01);
    near(area(plan("Untrim Surface", hole, { edges: "External edges", extend: 10 }).items[0]), 4400 - Math.PI * 100 + (4000 * 1.21 - 4400), 2);
  });
  check("untrim brings back a trimmed curved surface", () => {
    const cut = plan("Trim Surface", arch, { tool: "X plane at a coordinate", offset: 0 }, [arch]).items[0];
    assert.ok(area(cut) < area(arch) * 0.6);
    near(area(plan("Untrim Surface", cut).items[0]), area(arch), 0.01);
  });

  // --- Molds ---
  const ball = { type: "Sphere", name: "Ball", radius: 20 };
  const holed = { ...block, name: "Holed", ops: [{ cut: true, item: { type: "Cylinder", radius: 5, height: 100 } }] };
  check("parting line of a ball is its equator", () => {
    const { summary } = inspection(geometry(ball), { command: "Parting Lines", axis: 1, line: 0 });
    near(parseFloat(summary.match(/Parting line ([\d.]+)/)[1]), 40 * Math.PI, 0.6);
    assert.match(inspection(geometry(holed), { command: "Parting Lines", axis: 1, line: 0 }).summary, /1 hole/);
  });
  for (const [name, part] of [["ball", ball], ["holed block", holed], ["stepped block", { ...block, ops: [{ item: { type: "Block", width: 20, height: 20, depth: 10, y: 30 } }, { cut: true, item: { type: "Block", width: 10, height: 10, depth: 10, x: 20, y: 18 } }] }]])
    for (const axis of [0, 1, 2]) {
      if (axis !== 1 && name !== "ball") continue;
      check("tooling halves of a " + name + " along " + "XYZ"[axis], () => {
        const halves = plan("Tooling Split", part, { axis, margin: 10 }).items;
        halves.forEach(solid);
        const all = halves.map(box).reduce((a, b) => a.clone().union(b)), s = all.getSize(new T.Vector3());
        near(volume(halves[0]) + volume(halves[1]) + volume(part), s.x * s.y * s.z, 2);
      });
    }
  check("an undercut is reported", () => {
    const t = { ...block, ops: [{ cut: true, item: { type: "Block", width: 20, height: 10, depth: 30, x: 25 } }] };
    assert.throws(() => geometry(plan("Tooling Split", t).items[0]), /undercuts/);
  });
  check("shut-off surfaces close the through holes", () => near(area(plan("Shut-off Surfaces", holed).items[0]), 25 * Math.PI, 0.3));
  check("core splits a mold half in two", () => {
    const half = { ...plan("Tooling Split", block, { margin: 10 }).items[0], name: "Core1" };
    const sk = sketch("Slide", "Top", [{ kind: "rect", x1: 32, y1: -5, x2: 38, y2: 5 }], { planeOffset: box(half).min.y });
    const [core, rest] = plan("Core", sk, { depth: 15 }, [half, sk]).items;
    solid(core); solid(rest);
    near(volume(core), 60 * 15, 0.1);
    near(volume(core) + volume(rest), volume(half), 0.1);
  });

  // --- Weldments ---
  const beam = { type: "Member", name: "Beam", command: "Primary Member", section: 0, width: 20, height: 20, wall: 2, roll: 0, trimStart: 0, trimEnd: 0, x1: 0, y1: 0, z1: 0, x2: 150, y2: 0, z2: 0 };
  check("polygonal gusset", () => {
    near(volume(plan("Gusset", beam, { shape: "Polygonal" }).items[0]), 3 * (900 - 200), 0.01);
    // At 45° a 10 mm outer edge leaves a 10 mm top edge.
    near(volume(plan("Gusset", beam, { shape: "Polygonal", by: "Angle a1", angle: 45 }).items[0]), 3 * 700, 0.01);
    near(volume(plan("Gusset", beam, { chamfer: 4 }).items[0]), 3 * (450 - 8), 0.01);
  });
  check("end cap directions", () => {
    const out = plan("End Cap", beam);
    near(box(out.items[0]).max.x, 153);
    const inward = plan("End Cap", beam, { direction: "Inward" });
    near(box(inward.items[0]).max.x, 150); near(box(inward.items[0]).min.x, 147);
    assert.deepEqual(inward.changes[0].set, { trimEnd: 3 });
    near(memberFrame({ ...beam, ...inward.changes[0].set }).length, 147);
    const plug = plan("End Cap", beam, { direction: "Internal", depth: 5 });
    near(box(plug.items[0]).max.x, 145); near(box(plug.items[0]).getSize(new T.Vector3()).y, 16);
  });
  check("an inward cap gives the length back when it changes", () => {
    const body = { ...beam, cadId: 7 }, made = plan("End Cap", body, { direction: "Inward" });
    const now = { ...body, trimEnd: 3 }, cap = { ...made.items[0], target: { ...made.items[0].target, cadId: 7 } };
    const again = plan("End Cap", cap, { thickness: 5 }, [now, cap], true);
    assert.equal(again.changes[0].set.trimEnd, 5);
    assert.equal(plan("End Cap", cap, { direction: "Outward" }, [now, cap], true).changes[0].set.trimEnd, 0);
  });
  check("rolled sections use their own flange thickness", () => {
    const make = (section, [width, height, wall, flange]) => volume({ ...beam, section, width, height, wall, flange }) / 150;
    // Square corners, so the fillet area of the real section is missing.
    near(make(4, standardSizes[4][1]), 2 * 55 * 5.7 + (100 - 11.4) * 4.1, 0.01);
    near(make(3, standardSizes[3][1]), 2 * 55 * 7.5 + 85 * 4.5, 0.01);
  });
  console.log("Surface edit, mold and weldment checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
