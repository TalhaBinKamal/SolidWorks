import * as T from "three";
import { axisFrame, cylinderAxis, facePatch, meshTriangles } from "../geometry/faces";
import { blendTargets, tangentChain } from "../features/edgeBlends";
import { pathPoints } from "../features/solidFeatures";
import { featureId } from "../features/featureLinks";
import { solid } from "../features/featureRefs";

// Slots, cam profiles and paths that mates follow, read from the model. Each
// gives the fields stored with a mate reference: a frame and what lies in it.
const V = T.Vector3,
  M = T.Matrix4;
const round = (x) => +x.toFixed(6);

// The smooth wall around a picked triangle.
function wall(g, index) {
  const list = meshTriangles(g), seen = new Set([list[index]]);
  for (const t of seen)
    for (const e of t.edges)
      for (const n of e.faces) if (!seen.has(n) && n.normal.dot(t.normal) > 0.9) seen.add(n);
  return [...seen].filter((t) => t.normal.lengthSq());
}
// Section of a straight wall: its axis, its middle and the outline across it.
function section(tris) {
  const a = tris[0].normal, b = tris.find((t) => Math.abs(t.normal.dot(a)) < 0.9)?.normal;
  if (!b) return null;
  const d = a.clone().cross(b).normalize();
  for (const k of [0, 1, 2]) if (Math.abs(d.getComponent(k)) > 0.99999) d.set(0, 0, 0).setComponent(k, 1);
  if (tris.some((t) => Math.abs(t.normal.dot(d)) > 1e-3)) return null;
  const pts = tris.flatMap((t) => t.verts), level = pts.map((p) => p.dot(d));
  const low = Math.min(...level), high = Math.max(...level);
  const frame = axisFrame(d, d.clone().multiplyScalar((low + high) / 2));
  const local = (p) => p.clone().applyMatrix4(inverse);
  const inverse = frame.clone().invert();
  // Walk the lower rim.
  const set = new Set(tris), next = new Map();
  for (const t of tris)
    for (const e of t.edges) {
      if (e.faces.every((f) => set.has(f)) && e.faces.length > 1) continue;
      if (Math.abs(e.a.dot(d) - low) > 1e-3 || Math.abs(e.b.dot(d) - low) > 1e-3) continue;
      for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) next.set(p, [...(next.get(p) || []), q]);
    }
  const first = next.keys().next().value, ring = [];
  for (let p = first, last = null; p; ) {
    ring.push(local(p));
    const to = next.get(p)?.find((q) => q !== last && (q !== first || ring.length > 2));
    last = p;
    p = to === first ? null : to;
    if (ring.length > next.size) return null;
  }
  if (ring.length < 6 || ring.length < next.size) return null;
  return { d, frame, ring: ring.map((p) => new T.Vector2(p.x, p.y)) };
}
// Two half circles joined by parallel sides. X runs along the slot.
export function slotOf(g, index) {
  const s = section(wall(g, index));
  if (!s) return null;
  const { ring, frame } = s;
  let long = null, best = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], d = q.distanceTo(p);
    if (d > best) (best = d), (long = q.clone().sub(p).normalize());
  });
  const across = new T.Vector2(-long.y, long.x);
  const u = ring.map((p) => p.dot(long)), v = ring.map((p) => p.dot(across));
  const mid = (l) => (Math.min(...l) + Math.max(...l)) / 2, size = (l) => Math.max(...l) - Math.min(...l);
  const r = size(v) / 2, len = size(u) - 2 * r, c = [mid(u), mid(v)];
  if (len < 1e-3) return null;
  const off = ring.some((_, i) => {
    const x = u[i] - c[0], y = v[i] - c[1];
    return Math.abs(Math.hypot(Math.max(0, Math.abs(x) - len / 2), y) - r) > r * 0.01;
  });
  if (off) return null;
  const turn = new M().makeRotationZ(Math.atan2(long.y, long.x));
  const at = long.clone().multiplyScalar(c[0]).addScaledVector(across, c[1]);
  return { kind: "slot", r: round(r), len: round(len), matrix: frame.multiply(new M().makeTranslation(at.x, at.y, 0)).multiply(turn).toArray() };
}
// A closed, smooth wall of any shape. `ring` is its outline across the axis.
export function camOf(g, index) {
  const tris = wall(g, index), s = section(tris);
  if (!s) return null;
  return { kind: "cam", matrix: s.frame.toArray(), ring: s.ring.map((p) => [round(p.x), round(p.y)]) };
}
const local = (pts) => {
  const o = pts[0];
  return { kind: "path", matrix: new M().makeTranslation(o.x, o.y, o.z).toArray(), pts: pts.map((p) => p.clone().sub(o).toArray().map(round)) };
};
// A sketch, or the smooth chain of edges around a picked one.
export const pathOfSketch = (sk) => local(pathPoints(sk));
export function pathOfEdge(g, target) {
  const chain = tangentChain(blendTargets(g).targets, target);
  const left = chain.flatMap((t) => t.segments.map((s) => [s.a, s.b]));
  const near = (a, b) => a.distanceTo(b) < 1e-4;
  const pts = left.shift().slice();
  while (left.length) {
    const i = left.findIndex(([a, b]) => [a, b].some((p) => near(p, pts[0]) || near(p, pts.at(-1))));
    if (i < 0) break;
    const [a, b] = left.splice(i, 1)[0];
    if (near(a, pts.at(-1))) pts.push(b);
    else if (near(b, pts.at(-1))) pts.push(a);
    else pts.unshift(near(a, pts[0]) ? b : a);
  }
  return local(pts);
}

const isSketch = (f) => f.type === "Sketch" && !f.depth && !f.revolve;
const axisOf = (m) => {
  const k = new M().fromArray(m);
  return { o: new V().setFromMatrixPosition(k), d: new V().setFromMatrixColumn(k, 2).normalize() };
};
// Walls of a body that run along the same line as a stored frame.
function candidates(g, d, read) {
  const list = meshTriangles(g), done = new Set(), out = [];
  list.forEach((t, i) => {
    if (done.has(t) || !t.normal.lengthSq() || Math.abs(t.normal.dot(d)) > 1e-3) return;
    for (const x of wall(g, i)) done.add(x);
    const found = read(g, i);
    if (found) out.push(found);
  });
  return out;
}
const seen = new Map();
// After an edit, read again what each mate measured on its component: the
// radius of a cylinder, the size of a slot, a cam outline or a path.
export function refreshShapes(doc) {
  for (const mate of doc.mates || [])
    for (const ref of mate.refs) {
      const shape = ["slot", "cam", "path"].includes(ref.kind);
      if (!shape && !(ref.r && ["Tangent", "Cam", "Slot"].includes(mate.type))) continue;
      const f = ref.body && doc.items.find((i) => i.cadId === ref.body);
      if (!f || f.suppressed) continue;
      const key = mate.id + ":" + ref.rid, state = JSON.stringify([f, ref.matrix]);
      const known = seen.get(key);
      if (known?.state !== state) {
        const next = structuredClone(ref);
        try {
          refresh(f, next);
        } catch {
          // The mate reports a lost reference on its own.
        }
        seen.set(key, { state, next });
      }
      Object.assign(ref, structuredClone(seen.get(key).next));
    }
}
function refresh(f, ref) {
  if (ref.kind === "path" && isSketch(f)) {
    Object.assign(ref, pathOfSketch(f));
    return;
  }
  const g = solid(f);
  if (!g) return;
  const { o, d } = axisOf(ref.matrix);
  const near = (list) => {
    const gap = (c) => {
      const q = axisOf(c.matrix), v = q.o.clone().sub(o);
      return v.addScaledVector(d, -v.dot(d)).length() + Math.abs((c.r || 0) - (ref.r || 0)) / 10;
    };
    return list.sort((a, b) => gap(a) - gap(b))[0];
  };
  if (ref.kind === "slot" || ref.kind === "cam") {
    const hit = near(candidates(g, d, ref.kind === "slot" ? slotOf : camOf));
    if (!hit) return;
    // Keep the directions the mate was made with.
    const was = new M().fromArray(ref.matrix), now = new M().fromArray(hit.matrix);
    const x = (m, k) => new V().setFromMatrixColumn(m, k);
    if (x(was, 2).dot(x(now, 2)) < 0) now.multiply(new M().makeRotationX(Math.PI));
    if (ref.kind === "slot" && x(was, 0).dot(x(now, 0)) < 0) now.multiply(new M().makeRotationZ(Math.PI));
    if (ref.kind === "cam" && !now.equals(new M().fromArray(hit.matrix)))
      hit.ring = hit.ring.map(([a, b]) => [a, -b]);
    Object.assign(ref, hit, { matrix: now.toArray() });
    return;
  }
  if (ref.kind === "path") {
    const { targets } = blendTargets(g);
    const pts = ref.pts.map((p) => new V(...p).applyMatrix4(new M().fromArray(ref.matrix))), mid = pts[pts.length >> 1];
    const away = (t) => Math.min(...t.segments.map((s) => new T.Line3(s.a, s.b).closestPointToPoint(mid, true, new V()).distanceTo(mid)));
    const best = targets.map((t) => ({ t, d: away(t) })).sort((a, b) => a.d - b.d)[0];
    if (best && best.d < 1e-3) Object.assign(ref, pathOfEdge(g, best.t));
    return;
  }
  // Radii of the cylinders that share this axis, smallest first.
  const mesh = new T.Mesh(g), radii = new Set(), patches = new Set();
  meshTriangles(g).forEach((t, i) => {
    if (!t.normal.lengthSq() || Math.abs(t.normal.dot(d)) > 1e-3) return;
    const patch = facePatch({ object: mesh, faceIndex: i });
    if (patches.has(patch)) return;
    patches.add(patch);
    const c = cylinderAxis(patch);
    if (!c || Math.abs(c.axis.dot(d)) < 0.99999) return;
    const v = c.center.clone().sub(o);
    if (v.addScaledVector(d, -v.dot(d)).length() < 1e-2) radii.add(+c.radius.toFixed(4));
  });
  const list = [...radii].sort((a, b) => a - b);
  if (!list.length) return;
  const exact = list.findIndex((r) => Math.abs(r - ref.r) < 2e-3);
  if (exact >= 0) ref.rank = [exact, list.length];
  else if (ref.rank?.[1] === list.length) ref.r = list[ref.rank[0]];
  else ref.r = list.reduce((a, b) => (Math.abs(b - ref.r) < Math.abs(a - ref.r) ? b : a));
}
// Sketches are picked by what they draw, so give them an id.
export const sketchRef = (doc, sk) => ({ ...pathOfSketch(sk), body: featureId(doc, sk) });
