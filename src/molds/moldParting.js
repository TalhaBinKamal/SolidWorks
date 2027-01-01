import * as T from "three";
import { meshTriangles } from "../geometry/faces";
import { fillLoop, meshOf, openLoops, weld } from "../surfaces/surfaces";

// Parting lines that follow the silhouette of a part, and the sheets and
// tooling halves built on them.
const V = T.Vector3, P = T.Vector2;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
// Faces that the mold half on the pull side touches. A wall without draft
// belongs to it only when it does not lead on to a face of the other half.
function pullSide(g, axis) {
  const tris = meshTriangles(g).filter((t) => t.normal.lengthSq()), side = new Map();
  for (const t of tris) {
    const d = t.normal.getComponent(axis);
    side.set(t, d > 1e-3 ? 1 : d < -1e-3 ? -1 : 0);
  }
  const seen = new Set();
  for (const first of tris) {
    if (side.get(first) || seen.has(first)) continue;
    const wall = [first];
    let low = false, high = false;
    seen.add(first);
    for (const t of wall)
      for (const e of t.edges)
        for (const u of e.faces) {
          if (side.get(u) === -1) low = true;
          else if (side.get(u) === 1) high = true;
          else if (!seen.has(u)) {
            seen.add(u);
            wall.push(u);
          }
        }
    for (const t of wall) side.set(t, high && !low ? 1 : -1);
  }
  return { up: tris.filter((t) => side.get(t) === 1), down: tris.filter((t) => side.get(t) === -1) };
}
// Two axes that make a right-handed frame with the pull direction.
const flat = (p, axis) => new P(p.getComponent((axis + 1) % 3), p.getComponent((axis + 2) % 3));
const lift = (q, z, axis) => new V().setComponent((axis + 1) % 3, q.x).setComponent((axis + 2) % 3, q.y).setComponent(axis, z);

export function partingLines(g, axis) {
  const { up, down } = pullSide(g, axis);
  need(up.length && down.length, "No parting line was found for this direction.");
  const points = up.flatMap((t) => t.verts.map((p) => p.clone())), data = weld(points);
  const loops = openLoops(data).map((l) => l.map((i) => data.vertices[i]));
  const area = (l) => T.ShapeUtils.area(l.map((p) => flat(p, axis)));
  loops.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  need(loops.length && Math.abs(area(loops[0])) > 1e-6, "No parting line was found for this direction.");
  return { up: points, down: down.flatMap((t) => t.verts.map((p) => p.clone())), outer: loops[0], holes: loops.slice(1), area };
}
// Patches over the holes that go through the part.
export function shutOffs(g, axis) {
  const { holes } = partingLines(g, axis), out = [];
  need(holes.length, "This part has no through holes along this direction.");
  for (const loop of holes) fillLoop(loop.slice().reverse(), out);
  return out;
}
// A sheet from the parting line out to a rectangle around the part.
export function outerSheet({ outer }, axis, margin) {
  const ring = outer.map((p) => flat(p, axis)), box = new T.Box2().setFromPoints(ring).expandByScalar(margin);
  const { min, max } = box, rim = [min, new P(max.x, min.y), max, new P(min.x, max.y)];
  const level = outer.reduce((n, p) => n + p.getComponent(axis), 0) / outer.length;
  const all = [...rim, ...ring], out = [];
  const at = (i) => (i < 4 ? lift(all[i], level, axis) : outer[i - 4].clone());
  for (const t of T.ShapeUtils.triangulateShape(rim, [ring])) {
    const [a, b, c] = t, turn = all[b].clone().sub(all[a]).cross(all[c].clone().sub(all[a]));
    out.push(...(turn > 0 ? [a, b, c] : [a, c, b]).map(at));
  }
  const sum = (list) => list.reduce((n, _, i) => (i % 3 ? n : n + T.ShapeUtils.area([0, 1, 2].map((k) => flat(list[i + k], axis)))), 0);
  const expected = (max.x - min.x) * (max.y - min.y) - Math.abs(T.ShapeUtils.area(ring));
  need(Math.abs(sum(out) - expected) < 1e-3 * expected, "The parting line crosses itself from this direction. Use a planar section.");
  return { sheet: out, rim: rim.map((q) => lift(q, level, axis)), level, sum };
}
// One half of the tooling. It lies between the parting sheet, closed over the
// holes, and a flat outer face, so the part needs no boolean.
export function toolingHalf(g, { axis, margin, upper, up, down }) {
  const lines = partingLines(g, axis), { sheet, rim, level, sum } = outerSheet(lines, axis, margin);
  const patches = [];
  for (const loop of lines.holes) fillLoop(loop.slice().reverse(), patches);
  const own = upper ? lines.up : lines.down.slice().reverse();
  const ground = [...sheet, ...patches, ...own];
  const { min, max } = new T.Box2().setFromPoints(rim.map((q) => flat(q, axis)));
  const whole = (max.x - min.x) * (max.y - min.y);
  // Every vertical line has to cross the sheet once.
  let cover = 0;
  for (let i = 0; i < ground.length; i += 3) cover += Math.abs(T.ShapeUtils.area([0, 1, 2].map((k) => flat(ground[i + k], axis))));
  need(Math.abs(sum(ground) - whole) < 2e-3 * whole && Math.abs(cover - whole) < 2e-3 * whole,
    "The part has undercuts along this direction, so two halves cannot release it. Turn the part or use a planar section.");
  const box = new T.Box3().setFromPoints([...lines.up, ...lines.down]);
  const end = upper ? (up ? level + up : box.max.getComponent(axis) + margin) : down ? level - down : box.min.getComponent(axis) - margin;
  const heights = ground.map((p) => p.getComponent(axis));
  need(upper ? end > Math.max(...heights) + 1e-3 : end < Math.min(...heights) - 1e-3, "Make the block deeper than the part.");
  const out = [], far = (p) => p.clone().setComponent(axis, end);
  for (let i = 0; i < ground.length; i += 3) {
    const tri = ground.slice(i, i + 3);
    out.push(...(upper ? tri.slice().reverse() : tri).map((p) => p.clone()));
  }
  const back = rim.map(far);
  for (const t of [[0, 1, 2], [0, 2, 3]]) out.push(...(upper ? t : t.slice().reverse()).map((i) => back[i].clone()));
  rim.forEach((a, i) => {
    const b = rim[(i + 1) % 4], [p, q] = upper ? [a, b] : [b, a];
    out.push(p, q, far(q), p.clone(), far(q), far(p));
  });
  return meshOf(out);
}
