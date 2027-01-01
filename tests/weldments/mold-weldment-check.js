import { createServer } from "vite";
import * as T from "three";
import assert from "node:assert/strict";

// Mold tools and weldments compared with sizes worked out by hand.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
let passed = 0, failed = 0;
const check = (name, fn) => {
  try { fn(); passed++; } catch (e) { failed++; console.log("✗ " + name + ": " + (process.env.TRACE ? e.stack : e.message)); }
};
try {
  const { geometry, massProperties } = await server.ssrLoadModule("/src/features/model.js");
  const { featurePanel } = await server.ssrLoadModule("/src/features/workshop.js");
  const { inspection } = await server.ssrLoadModule("/src/molds/molds.js");
  const { memberFrame, cutList } = await server.ssrLoadModule("/src/weldments/members.js");
  const plan = (cmd, item, v = {}, items = item ? [item] : []) => {
    const panel = featurePanel(cmd, { item, items, edit: false, orientation: 0, planes: [] });
    const fields = Object.fromEntries(panel.groups.flatMap((g) => Object.entries(g.fields)));
    const values = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
    for (const [k, x] of Object.entries(v)) {
      assert.ok(k in fields, "no field " + k);
      values[k] = typeof x === "string" ? fields[k].options.indexOf(x) : x;
      assert.notEqual(values[k], -1, k + " has no option " + x);
      const { sizeOptions, ...more } = panel.onSelect?.[k]?.(values[k]) || {};
      Object.assign(values, more);
    }
    return panel.plan(values).items;
  };
  const near = (a, b, eps = 1e-2) => assert.ok(Math.abs(a - b) < eps, a + " vs " + b);
  const volume = (f) => massProperties([new T.Mesh(geometry(f))]).volumeMm3;
  const box = (f) => new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
  const block = { type: "Block", name: "Body", width: 60, height: 40, depth: 30 };

  check("scale about the centroid or origin, per axis", () => {
    const moved = { ...block, x: 100 };
    const [a] = plan("Scale", moved, { kx: 2 });
    near(volume(a), 72000 * 8, 0.1); near(box(a).min.x, 40); near(box(a).max.x, 160);
    const [b] = plan("Scale", moved, { kx: 2, about: "Origin" });
    near(box(b).min.x, 140); near(box(b).max.x, 260);
    const [c] = plan("Scale", block, { uniform: false, kx: 1, ky: 1.5, kz: 2 });
    near(volume(c), 72000 * 3, 0.1);
  });
  check("tooling split is closed by default and uses block depths", () => {
    const [core, cavity] = plan("Tooling Split", block, { line: "Planar section", up: 50, down: 30, margin: 10 });
    near(box(core).min.y, -30); near(box(core).max.y, 0); near(box(cavity).min.y, 0); near(box(cavity).max.y, 50);
    near(volume(core) + volume(cavity), 80 * 80 * 50 - 72000, 0.5);
  });
  check("undercut analysis finds the blocked faces", () => {
    const t = { ...block, ops: [{ cut: true, item: { type: "Block", width: 20, height: 10, depth: 30, x: 25 } }] };
    const { summary } = inspection(geometry(t), { command: "Undercut Analysis", axis: 1 });
    assert.match(summary, /· Undercut [1-9]/, summary);
    assert.match(inspection(geometry(block), { command: "Undercut Analysis", axis: 1 }).summary, /Undercut 0\.0%/);
  });
  const line = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 });
  const frame = { type: "Sketch", name: "Path", plane: "Front", entities: [{ kind: "rect", x1: 0, y1: 0, x2: 300, y2: 200 }] };
  check("mitered frame has no gaps or overlaps", () => {
    const list = plan("Structural Member", frame, { section: "Solid bar", width: 20, height: 20 });
    assert.equal(list.length, 4);
    near(list.reduce((n, f) => n + volume(f), 0), 20 * (320 * 220 - 280 * 180), 0.1);
    near(Math.abs(list[0].startMiter), 45);
    const all = list.reduce((b, f) => b.union(box(f)), new T.Box3());
    near(all.min.x, -10); near(all.max.x, 310); near(all.max.y, 210);
  });
  check("butt joints", () => {
    const l = { type: "Sketch", name: "L", plane: "Front", entities: [line(0, 0, 300, 0), line(300, 0, 300, 200)] };
    for (const corner of ["End Butt 1", "End Butt 2"]) {
      const list = plan("Structural Member", l, { section: "Solid bar", width: 20, height: 20, corner });
      near(list.reduce((n, f) => n + volume(f), 0), 400 * (300 + 200), 0.1);
      const run = corner === "End Butt 1" ? [310, 190] : [290, 210];
      list.forEach((f, i) => near(memberFrame(f).length, run[i]));
    }
    near(memberFrame(plan("Structural Member", l, { corner: "None" })[0]).length, 300);
  });
  check("members follow their sketch", () => {
    const [f] = plan("Structural Member", frame, {});
    f.profile = structuredClone(f.profile);
    f.profile.entities[0].x2 = 400;
    near(memberFrame(f).length, 400);
  });
  check("standard sizes fill in the section", () => {
    const [f] = plan("Structural Member", frame, { section: "Round pipe", size: "Ø33.7 × 4" });
    assert.deepEqual([f.width, f.wall], [33.7, 4]);
    assert.match(cutList(plan("Structural Member", frame, { section: "Round pipe" }))[0].label, /21.3 × 2.3/);
  });
  check("trim and extend to another member", () => {
    const bar = (name, x1, y1, x2, y2) => ({ type: "Member", command: "Structural Member", name, section: 5, width: 20, height: 20, wall: 2, roll: 0, trimStart: 0, trimEnd: 0, x1, y1, z1: 0, x2, y2, z2: 0 });
    const post = bar("Post", 200, -200, 200, 200), rail = bar("Rail", 0, 0, 200, 0), short = bar("Short", 0, 50, 120, 50);
    near(box(plan("Trim/Extend", rail, { boundary: "Post" }, [rail, post])[0]).max.x, 190);
    near(box(plan("Trim/Extend", short, { boundary: "Post" }, [short, post])[0]).max.x, 190);
    const brace = bar("Brace", 0, 0, 200, 100);
    const [cut] = plan("Trim/Extend", brace, { boundary: "Post" }, [brace, post]);
    near(box(cut).max.x, 190); near(Math.abs(cut.endMiter), (Math.atan(0.5) * 180) / Math.PI);
  });
  console.log("Mold and weldment checks: " + passed + " passed, " + failed + " failed");
  if (failed) process.exitCode = 1;
} finally {
  await server.close();
}
