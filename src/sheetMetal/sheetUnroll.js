import * as T from "three";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { profileFrame } from "../features/extrusion";
import { outlines, meshTriangles } from "../geometry/faces";
import { allowance, flangeStrips, webOutline, sheetFrame, sheetLayout } from "./sheetMetal";
import { alongStrip, flatPoint, unfoldPoint } from "./sheetFolds";
import { meshOf, triangles } from "../surfaces/surfaces";
import { formOutline } from "./sheetFeatures";

// Lay a sheet flat after it was cut. Each corner of the folded solid is found
// again on its flange or bend and moved to its place in the flat pattern.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const sheetSpace = (f) => profileFrame(f).multiply(sheetFrame(f));

export function unroller(f) {
  need(!f.sections, "A Lofted Bend with later cuts cannot be flattened.");
  const strips = flangeStrips(f), t = f.thickness, flat = flatPoint(f, allowance), loop = webOutline(f);
  // How far a point lies outside the flat web.
  const outside = (p) => {
    let on = false, low = Infinity;
    loop.forEach((a, i) => {
      const b = loop.at(i - 1), dx = b.x - a.x, dy = b.y - a.y;
      if (a.y > p.y !== b.y > p.y && p.x < (dx * (p.y - a.y)) / dy + a.x) on = !on;
      const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      low = Math.min(low, Math.hypot(a.x + k * dx - p.x, a.y + k * dy - p.y));
    });
    return on ? 0 : low;
  };
  return (point) => {
    let best = null;
    const offer = (p, miss, rank = miss, along) => {
      if (!best || rank < best.rank - 1e-7) best = { p, miss, rank, along };
    };
    for (const { p, miss } of f.folds?.length ? unfoldPoint(f, point, allowance) : [{ p: point, miss: 0 }]) {
      for (const s of strips) {
        const d = p.clone().sub(s.a), x = d.dot(s.out), y = d.dot(s.u);
        const beside = Math.max(0, -y, y - s.width);
        const at = alongStrip(s.parts, x, p.z, t);
        // A miter or closed corner reaches past the ends of its edge. Next to
        // a corner a point can fit two flanges, and its own comes first.
        const end = y < 0 ? 0 : 1, slope = s.slope[end];
        const room = slope ? slope * x : at.s > s.parts[0].length - 1e-6 ? s.reach[end] : 0;
        const off = Math.max(miss, at.miss, beside - Math.max(0, room));
        // A flat miter is cut square to the sheet, along its middle.
        const grow = beside && slope > 0 && x > 1e-6 ? beside * (at.mid / x - 1) * (end ? 1 : -1) : 0;
        offer(s.a.clone().addScaledVector(s.u, y + grow).addScaledVector(s.out, at.s).setZ(at.h), off, off + beside * 1e-3, f.folds?.length ? null : s);
      }
      offer(p, Math.max(miss, outside(p), Math.abs(p.z) - t / 2, 0));
    }
    const q = flat(best.p.clone());
    const h = Math.abs(Math.abs(q.z) - t / 2) < Math.max(0.01, f.radius * 2e-3) ? (Math.sign(q.z) * t) / 2 : q.z;
    return { p: q.setZ(h), miss: best.miss, along: best.along };
  };
}
const LIMIT = 0.25, WELD = 2e-3;
// Points closer than WELD share the first one seen.
function welder() {
  const cells = new Map(), at = (n) => Math.floor(n / WELD);
  return (v) => {
    const c = [at(v.x), at(v.y), at(v.z)];
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (let k = -1; k < 2; k++)
          for (const q of cells.get(c[0] + i + "," + (c[1] + j) + "," + (c[2] + k)) || [])
            if (q.distanceTo(v) < WELD) return q;
    const key = c.join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(v);
    return v;
  };
}
// A slanted cut across a bend is flat on the folded sheet and curved on the
// flat pattern. Split its triangles until they follow that curve. Both sides
// of an edge share its middle, so the mesh stays closed.
function refined(tris, at, t) {
  const ids = new Map(), id = (p) => ids.get(p) ?? (ids.set(p, ids.size), ids.size - 1);
  const middle = new Map();
  const split = (a, b) => {
    const key = id(a) < id(b) ? id(a) + "," + id(b) : id(b) + "," + id(a);
    if (!middle.has(key)) {
      const m = a.clone().lerp(b, 0.5), { p, along } = at(m);
      const bow = along && Math.abs(at(a).p.clone().lerp(at(b).p, 0.5).sub(p).dot(along.u));
      const wide = along && Math.max(...along.parts.map((q) => q.R || 0));
      middle.set(key, bow > Math.max(0.02 * t, 0.002 * wide) ? m : null);
    }
    return middle.get(key);
  };
  for (let pass = 0; pass < 5; pass++) {
    const out = [];
    for (const tri of tris) {
      const mid = tri.map((p, i) => split(p, tri[(i + 1) % 3])), n = mid.filter(Boolean).length;
      if (!n) out.push(tri);
      else if (n === 3) out.push([tri[0], mid[0], mid[2]], [mid[0], tri[1], mid[1]], [mid[2], mid[1], tri[2]], mid);
      else {
        // Turn the triangle so that its first side is split, and its last is not.
        const k = [0, 1, 2].find((i) => mid[i] && !mid[(i + 2) % 3]), [a, b, c] = [0, 1, 2].map((i) => tri[(k + i) % 3]);
        const m = mid[k], q = mid[(k + 1) % 3];
        if (q) out.push([m, b, q], [a, m, q], [a, q, c]);
        else out.push([a, m, c], [m, b, c]);
      }
    }
    if (out.length === tris.length) break;
    tris = out;
  }
  return tris;
}
// The end of a bend is an arc that becomes a straight line, so triangles along
// it lose their area. Each one is merged into its neighbor across the longest
// side, which keeps the mesh closed.
function uncapped(tris) {
  const ids = new Map(), id = (p) => ids.get(p) ?? (ids.set(p, ids.size), ids.size - 1);
  const key = (a, b) => [id(a), id(b)].sort((x, y) => x - y).join();
  const long = (t) => [0, 1, 2].reduce((m, i) => (t[i].distanceTo(t[(i + 1) % 3]) > t[m].distanceTo(t[(m + 1) % 3]) ? i : m), 0);
  const thin = (t, least = 5e-5) => {
    const i = long(t), a = t[i], d = t[(i + 1) % 3].clone().sub(a);
    return d.clone().cross(t[(i + 2) % 3].clone().sub(a)).length() < least * d.length();
  };
  // Two thin triangles on the same longest side always get shorter.
  const paired = (t, a, b) => t[long(t)] === b && t[(long(t) + 1) % 3] === a;
  const sides = new Map(), live = new Set(tris);
  const each = (t, fn) => t.forEach((p, i) => fn(key(p, t[(i + 1) % 3])));
  const add = (t) => (live.add(t), each(t, (k) => (sides.has(k) ? sides.get(k).add(t) : sides.set(k, new Set([t])))));
  const drop = (t) => (live.delete(t), each(t, (k) => sides.get(k).delete(t)));
  tris.forEach(add);
  let queue = tris.filter((t) => thin(t)), strict = true;
  for (let pass = 0; queue.length && pass < 24; pass++) {
    const wait = [];
    let moved = false;
    for (const t of queue) {
      if (!live.has(t)) continue;
      const i = long(t), a = t[i], b = t[(i + 1) % 3], m = t[(i + 2) % 3];
      const next = [...sides.get(key(a, b))].filter((u) => u !== t);
      if (next.length !== 1 || (!paired(next[0], a, b) && thin(next[0], strict ? 2e-3 : 5e-5))) {
        wait.push(t);
        continue;
      }
      const [u] = next, j = u.findIndex((p, k) => p !== a && p !== b && k >= 0), c = u[j], from = u[(j + 1) % 3], to = u[(j + 2) % 3];
      // Never make a side that other triangles already use.
      if (sides.get(key(c, m))?.size) {
        wait.push(t);
        continue;
      }
      moved = true;
      drop(t);
      drop(u);
      for (const made of [[c, from, m], [c, m, to]]) {
        add(made);
        if (thin(made)) wait.push(made);
      }
    }
    // Wide neighbors first. Narrow ones could hand the problem back and forth.
    if (!moved && !strict) break;
    strict = moved;
    queue = wait;
  }
  return [...live];
}
// `folded` is the finished solid in the model.
export function unrolled(f, folded) {
  const frame = sheetSpace(f), back = frame.clone().invert(), move = unroller(f);
  const spot = welder(), flat = new Map(), list = triangles(folded).map((v) => spot(v));
  const at = (v) => {
    if (!flat.has(v)) flat.set(v, move(v.clone().applyMatrix4(back)));
    return flat.get(v);
  };
  let tris = [];
  for (let i = 0; i < list.length; i += 3) {
    const tri = list.slice(i, i + 3);
    // Slivers left by earlier cuts would open seams once they are moved.
    if (new Set(tri).size < 3) continue;
    for (const v of tri) need(at(v).miss < LIMIT, "Only cuts, holes, vents and forming tools can lie on a sheet that is flattened.");
    tris.push(tri);
  }
  tris = refined(tris, at, f.thickness).map((tri) => tri.map((v) => flat.get(v).p));
  const points = uncapped(tris).flat().map((p) => p.clone());
  return toCreasedNormals(meshOf(points).applyMatrix4(frame), 0.3);
}
export const formOutlines = (f) => {
  const move = unroller(f), back = sheetSpace(f).invert();
  return (f.ops || [])
    .filter((op) => op.item.type === "FormingFeature" && !op.suppressed && !op.inFlat)
    .map((op) => formOutline(op.item).map((p) => move(p.applyMatrix4(back)).p.setZ(0)));
};
// Features know whether they were made on the folded or the flat sheet.
export const inState = (f, op) => f.type !== "SheetMetal" || (op.inFlat ?? !!f.flat) === !!f.flat;
export function markSheets(doc) {
  for (const f of doc.items)
    if (f.type === "SheetMetal") for (const op of [...(f.ops || []), ...(f.edgeBlends || [])]) op.inFlat ??= !!f.flat;
}
// The folded sheet whose cuts a flat pattern has to show. Forming tools are
// drawn as outlines on a flat pattern.
export function cutSheet(f) {
  if (f.type !== "SheetMetal" || !f.flat) return null;
  const keep = (op) => op.inFlat === false && !op.suppressed && op.item?.type !== "FormingFeature";
  const only = (list) => list?.map((op) => (keep(op) ? op : { ...op, suppressed: true }));
  if (![...(f.ops || []), ...(f.edgeBlends || [])].some(keep)) return null;
  const shut = (list) => list?.map((b) => b && { ...b, unfolded: false });
  return { ...f, flat: false, bends: shut(f.bends), ...(f.folds ? { folds: shut(f.folds) } : {}), ops: only(f.ops), edgeBlends: only(f.edgeBlends) };
}
// Outline of the flat pattern, including everything cut later.
export function flatPattern(f, geometry) {
  const layout = sheetLayout(f);
  if (!f.ops?.length && !f.edgeBlends?.length) return layout;
  const g = geometry({ ...f, flat: true }).clone().applyMatrix4(sheetSpace(f).invert());
  const top = new Set(meshTriangles(g).filter((t) => t.normal.z > 0.99));
  const rim = [...top].flatMap((t) => t.edges.filter((e) => e.faces.filter((x) => top.has(x)).length === 1));
  const loops = outlines(rim, (p) => new V(p.x, p.y, 0)).map(straightened);
  need(loops.length, "The flat pattern has no outline.");
  const area = (l) => Math.abs(T.ShapeUtils.area(l));
  loops.sort((a, b) => area(b) - area(a));
  return { ...layout, perimeter: loops[0], holes: loops.slice(1), forms: formOutlines(f), cut: true };
}
const straightened = (loop) =>
  loop.filter((p, i) => {
    const a = loop.at(i - 1), b = loop[(i + 1) % loop.length], d = b.clone().sub(a);
    return new V().crossVectors(d, p.clone().sub(a)).length() > 2e-4 * d.length();
  });
