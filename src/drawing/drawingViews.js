import * as T from "three";
import { MeshBVH } from "three-mesh-bvh";
import { modelEdges, updateSilhouette } from "../geometry/modelEdges";
import { sliceMesh } from "../geometry/section";
import { planeCut, csg } from "../geometry/solidOps";
import { SUBTRACTION, INTERSECTION } from "three-bvh-csg";
import { bodyFeatures } from "../evaluate/dimxpert";

// Drawing views as vector linework. Each view keeps its direction, scale and
// place on the sheet, and is projected again whenever the model changes.
const V = T.Vector3,
  M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const round = (x) => Math.round(x * 1000) / 1000;
// Direction toward the viewer, and up on the sheet.
export const orientations = {
  Front: [[0, 0, 1], [0, 1, 0]],
  Top: [[0, 1, 0], [0, 0, -1]],
  Right: [[1, 0, 0], [0, 1, 0]],
  Back: [[0, 0, -1], [0, 1, 0]],
  Left: [[-1, 0, 0], [0, 1, 0]],
  Bottom: [[0, -1, 0], [0, 0, 1]],
  Isometric: [[1, 1, 1], [0, 1, 0]],
  Trimetric: [[0.85, 0.62, 1.15], [0, 1, 0]],
  Dimetric: [[1, 0.52, 1], [0, 1, 0]],
};
export const styles = ["Hidden Lines Removed", "Hidden Lines Visible", "Wireframe"];
export function axes({ to, up }) {
  const z = new V(...to).normalize();
  const x = new V(...up).cross(z).normalize();
  return { x, y: z.clone().cross(x), z };
}

// A closed curve through the points clicked for a broken-out section.
export const outlineOf = (points) =>
  new T.CatmullRomCurve3(points.map(([u, v]) => new V(u, v, 0)), true, "centripetal").getPoints(points.length * 6).slice(0, -1).map((p) => [p.x, p.y]);
// Broken-out sections remove material behind a closed outline, down to a
// depth from the front of the model. Returns the cut bodies and their cut faces.
function breakOut(list, view, mid, { x, y, z }, flat) {
  const hatch = [], rings = [];
  let front = -Infinity;
  for (const g of list) for (let i = 0; i < g.attributes.position.count; i++) front = Math.max(front, new V().fromBufferAttribute(g.attributes.position, i).dot(z));
  front -= mid.dot(z);
  for (const { outline, depth } of view.broken) {
    const ring = outlineOf(outline), floor = front - depth;
    rings.push(ring);
    const frame = new M().makeBasis(x, y, z).setPosition(mid);
    const tool = new T.ExtrudeGeometry(new T.Shape(ring.map((p) => new T.Vector2(...p))), { depth: depth + 1, bevelEnabled: false }).translate(0, 0, floor).applyMatrix4(frame);
    const level = frame.clone().multiply(new M().makeTranslation(0, 0, floor + depth * 1e-4));
    let met = false;
    list = list.map((g) => {
      const inside = csg(g, tool, INTERSECTION);
      if (!inside.attributes.position?.count) return g;
      met = true;
      for (const { loop } of sliceMesh(new T.Mesh(inside), level).loops) hatch.push(loop.map((p) => flat(new V(p.x, p.y, 0).applyMatrix4(level))));
      return csg(g, tool, SUBTRACTION);
    }).filter((g) => g.attributes.position?.count);
    need(met, "The broken-out section does not reach the model.");
  }
  return { list, hatch, rings };
}
function onRing(ring, [x1, y1, x2, y2], tol) {
  const near = (px, py) => ring.some(([ax, ay], i) => {
    const [bx, by] = ring[(i + 1) % ring.length], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
    return Math.hypot(ax + dx * t - px, ay + dy * t - py) < tol;
  });
  return near(x1, y1) && near(x2, y2) && near((x1 + x2) / 2, (y1 + y2) / 2);
}

// Cut one body with a plane, and hatch what the plane meets.
function slice(g, n, o) {
  const x = new V(...(Math.abs(n.y) > 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(n).normalize();
  const frame = new M().makeBasis(x, n.clone().cross(x), n).setPosition(o);
  return sliceMesh(new T.Mesh(g), frame).loops.map(({ loop }) => loop.map((p) => new V(p.x, p.y, 0).applyMatrix4(frame)));
}
function cutAt(g, n, o, hatch, flat) {
  const off = Array.from({ length: g.attributes.position.count }, (_, i) => new V().fromBufferAttribute(g.attributes.position, i).sub(o).dot(n));
  if (Math.min(...off) > -1e-6) return null;
  if (Math.max(...off) <= 1e-6) return g;
  if (hatch) for (const loop of slice(g, n, o)) hatch.push(loop.map(flat));
  return planeCut(g, n, o, false);
}
// An aligned section looks square at each leg of a bent cutting line. What
// lies along the second leg is turned about the bend, in line with the first.
function bendCut(g, { origin, normal, bend }, hatch, flat) {
  const o = new V(...bend.point), t1 = new V(...bend.first), t2 = new V(...bend.second), z = new V(...bend.axis);
  const turn = new M().makeTranslation(...o).multiply(new M().makeRotationAxis(z, bend.angle)).multiply(new M().makeTranslation(...o.clone().negate()));
  const a = cutAt(g, t1, o), b = cutAt(g, t2.clone().negate(), o);
  const first = a && cutAt(a, new V(...normal), new V(...origin));
  const second = b && cutAt(b, new V(...bend.normal), o);
  // Hatch the part of each cutting plane that belongs to its leg.
  for (const [n, away, move] of [[normal, t1], [bend.normal, t2.clone().negate(), turn]])
    for (const loop of slice(g, new V(...n), o)) {
      const kept = loop.flatMap((p, i) => {
        const q = loop[(i + 1) % loop.length], d = p.clone().sub(o).dot(away), e = q.clone().sub(o).dot(away);
        return [...(d <= 0 ? [p.clone()] : []), ...(d * e < 0 ? [p.clone().lerp(q, d / (d - e))] : [])];
      });
      if (kept.length > 2) hatch.push(kept.map((p) => flat(move ? p.applyMatrix4(move) : p)));
    }
  return [first, second && second.clone().applyMatrix4(turn)].filter((x) => x?.attributes.position.count);
}

// Project visible bodies. Lines come back in view units relative to the
// middle of the model, with Y up.
// `other` gives the bodies of another configuration, for alternate positions.
export function projectView(meshes, view, other, fixed) {
  const { x, y, z } = axes(view);
  const box = new T.Box3();
  for (const m of meshes) box.union(new T.Box3().setFromBufferAttribute(m.geometry.attributes.position));
  need(!box.isEmpty(), "Show a solid body to create a view.");
  const mid = fixed || box.getCenter(new V()), size = box.getSize(new V()).length() || 1;
  const flat = (p) => [p.clone().sub(mid).dot(x), p.clone().sub(mid).dot(y)];
  const hatch = [], parts = [];
  let bodies = meshes.map((m) => m.geometry), rings = [];
  if (view.broken?.length) {
    const made = breakOut(bodies, view, mid, { x, y, z }, flat);
    ({ list: bodies, rings } = made);
    if (!view.cut) hatch.push(...made.hatch);
  }
  for (let g of bodies) {
    if (view.cut) {
      // Remove what lies between the viewer and the cutting plane.
      if (view.cut.bend) {
        parts.push(...bendCut(g, view.cut, hatch, flat));
        continue;
      }
      g = cutAt(g, new V(...view.cut.normal), new V(...view.cut.origin), hatch, flat);
      if (!g) continue;
    }
    parts.push(g);
  }
  need(parts.length, "The section line does not cut the model.");
  const tris = [];
  for (const g of parts) {
    const p = g.attributes.position;
    for (let i = 0; i < (g.index?.count ?? p.count); i++) tris.push(...new V().fromBufferAttribute(p, g.index ? g.index.getX(i) : i).toArray());
  }
  const solid = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(tris, 3));
  const bvh = new MeshBVH(solid);
  const camera = new T.OrthographicCamera();
  camera.position.copy(z);
  camera.up.copy(y);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const eps = size * 1e-3, ray = new T.Ray(new V(), z);
  const seen = (p) => {
    ray.origin.copy(p).addScaledVector(z, eps);
    return !bvh.raycastFirst(ray, T.DoubleSide);
  };
  const visible = [], hidden = [], thin = [], used = new Set();
  // The two halves of an aligned section meet without an edge.
  const seam = view.cut?.bend && [flat(new V(...view.cut.bend.point)), flat(new V(...view.cut.bend.point).add(new V(...view.cut.bend.axis)))];
  const onSeam = (l) => seam && [l.slice(0, 2), l.slice(2)].every((p) => {
    const d = [seam[1][0] - seam[0][0], seam[1][1] - seam[0][1]];
    return Math.abs((p[0] - seam[0][0]) * d[1] - (p[1] - seam[0][1]) * d[0]) < size * 1e-4 + 2e-3;
  });
  const add = (list, a, b) => {
    const line = [...flat(a), ...flat(b)].map(round);
    if (Math.hypot(line[0] - line[2], line[1] - line[3]) < size * 1e-4) return;
    const key = [line.slice(0, 2).join(), line.slice(2).join()].sort().join("|");
    if (used.has(key) || onSeam(line)) return;
    used.add(key);
    // The edge of a broken-out section is a thin break line.
    (rings.some((r) => onRing(r, line, size * 2e-4 + 2e-3)) ? thin : list).push(line);
  };
  const later = [];
  for (const g of parts) {
    const e = modelEdges(g);
    updateSilhouette(e, camera);
    const at = (i) => new V().fromBufferAttribute(e.attributes.position, e.index.getX(i));
    const count = e.drawRange.count;
    for (let i = 0; i < count; i += 2) {
      const a = at(i), b = at(i + 1), d = b.clone().sub(a);
      if (view.style === 2) {
        add(visible, a, b);
        continue;
      }
      const length = Math.hypot(d.dot(x), d.dot(y));
      if (length < size * 1e-4) continue;
      const n = Math.min(count > 20000 ? 3 : 32, Math.max(1, Math.ceil((length / size) * 60)));
      const point = (t) => a.clone().addScaledVector(d, t);
      const state = Array.from({ length: n }, (_, k) => seen(point((k + 0.5) / n)));
      let from = 0;
      for (let k = 0; k < n; k++) {
        if (k < n - 1 && state[k] === state[k + 1]) continue;
        let to = 1;
        if (k < n - 1) {
          let lo = (k + 0.5) / n, hi = (k + 1.5) / n;
          for (let j = 0; j < 9; j++) {
            const m = (lo + hi) / 2;
            if (seen(point(m)) === state[k]) lo = m;
            else hi = m;
          }
          to = (lo + hi) / 2;
        }
        if (state[k]) add(visible, point(from), point(to));
        else later.push([point(from), point(to)]);
        from = to;
      }
    }
    e.dispose();
  }
  if (view.style === 1) for (const [a, b] of later) add(hidden, a, b);
  // Circles seen square on, for center marks, diameters and hole callouts.
  const circles = [];
  for (const m of meshes)
    for (const f of bodyFeatures(m)) {
      if (f.kind !== "axis" || Math.abs(f.d.dot(z)) < 0.9999) continue;
      const [cx, cy] = flat(f.o).map(round), r = round(f.r);
      if (circles.some((c) => Math.hypot(c.x - cx, c.y - cy) < 1e-2 && Math.abs(c.r - r) < 1e-2)) continue;
      if ([...visible, ...hidden].some((l) => onCircle({ x: cx, y: cy, r }, l))) {
        const circle = { x: cx, y: cy, r, hole: f.hole, body: m.userData.id };
        if (f.hole) {
          const t = f.patch.vertices.map((p) => p.dot(z)), deep = Math.min(...t), high = Math.max(...t);
          const middle = f.o.clone().addScaledVector(z, (deep + high) / 2 - f.o.dot(z));
          circle.depth = round(high - deep);
          circle.through = [z, z.clone().negate()].every((d) => !bvh.raycastFirst(new T.Ray(middle, d), T.DoubleSide));
        }
        const arc = openArc(circle, [...visible, ...hidden]);
        circles.push(arc ? { ...circle, arc } : circle);
      }
    }
  // Alternate positions show only what differs, in phantom lines.
  const alternate = [], same = new Set([...visible, ...hidden].map((l) => lineKey(l)));
  for (const { config } of view.alternates || []) {
    const { alternates, ...plain } = view;
    const made = projectView(other(config), { ...plain, style: 0, broken: undefined, whole: true }, null, mid);
    alternate.push(...joined(made.raw.filter((l) => !same.has(lineKey(l)))));
  }
  return { visible: joined(visible), hidden: joined(hidden), thin, alternate, circles, hatch, mid: mid.toArray().map(round), ...(view.whole ? { raw: visible } : {}) };
}
const lineKey = (l) => [l.slice(0, 2), l.slice(2)].map((p) => p.map((v) => v.toFixed(2)).join()).sort().join("|");
export const onCircle = (c, [x1, y1, x2, y2]) =>
  [[x1, y1], [x2, y2]].every(([x, y]) => Math.abs(Math.hypot(x - c.x, y - c.y) - c.r) < Math.max(0.01, c.r * 0.004));
// The part of a circle that is drawn: nothing when it is closed, otherwise
// the two end angles of the arc.
function openArc(c, lines) {
  const spans = lines.filter((l) => onCircle(c, l)).map(([x1, y1, x2, y2]) => {
    let a = Math.atan2(y1 - c.y, x1 - c.x), d = Math.atan2(y2 - c.y, x2 - c.x) - a;
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    if (d < 0) { a += d; d = -d; }
    return [(a + 4 * Math.PI) % (2 * Math.PI), d];
  }).sort((a, b) => a[0] - b[0]);
  let gap = 0, start, end, reach = spans[0][0] + spans[0][1];
  for (const [a, d] of [...spans.slice(1), [spans[0][0] + 2 * Math.PI, 0]]) {
    if (a - reach > gap) [gap, start, end] = [a - reach, a, reach];
    reach = Math.max(reach, a + d);
  }
  return gap > 0.05 ? [round(start % (2 * Math.PI)), round(end < start ? end + 2 * Math.PI : end)].map((v, i, l) => (i && v < l[0] ? v + 2 * Math.PI : v)) : null;
}
// Straight pieces that continue each other become one line.
function joined(lines) {
  const out = lines.map((l) => l.slice());
  for (let again = true, pass = 0; again && pass < 4; pass++) {
    again = false;
    const ends = new Map();
    out.forEach((l, i) => l && [[l[0], l[1]], [l[2], l[3]]].forEach((p) => {
      const k = p.map((v) => v.toFixed(2)).join();
      ends.set(k, [...(ends.get(k) || []), i]);
    }));
    for (const list of ends.values()) {
      if (list.length !== 2) continue;
      const [i, j] = list, a = out[i], b = out[j];
      if (i === j || !a || !b) continue;
      const u = new T.Vector2(a[2] - a[0], a[3] - a[1]), v = new T.Vector2(b[2] - b[0], b[3] - b[1]);
      if (Math.abs(u.cross(v)) > 2e-4 * u.length() * v.length()) continue;
      const pts = [[a[0], a[1]], [a[2], a[3]], [b[0], b[1]], [b[2], b[3]]];
      const along = pts.map((p) => p[0] * u.x + p[1] * u.y);
      out[i] = [...pts[along.indexOf(Math.min(...along))], ...pts[along.indexOf(Math.max(...along))]];
      out[j] = null;
      again = true;
    }
  }
  return out.filter(Boolean);
}

// Standard scales, largest first.
const scales = [10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100];
export const scaleText = (s) => (s >= 1 ? +s.toFixed(3) + ":1" : "1:" + +(1 / s).toFixed(3));
export function readScale(text) {
  const m = /^\s*([\d.]+)\s*:\s*([\d.]+)\s*$/.exec(text || "");
  const s = m && m[1] / m[2];
  return s > 0 && Number.isFinite(s) ? s : 1;
}
export const nearScale = (s) => scales.reduce((a, b) => (Math.abs(Math.log(b / s)) < Math.abs(Math.log(a / s)) ? b : a));
export function fitScale(size, width, height) {
  return scales.find((s) => (size.x + size.z) * s <= width && (size.y + size.z) * s <= height) || scales.at(-1);
}

// Break lines shorten a long view. Each break removes the part between `a`
// and `b`, in view units, and leaves a gap in sheet millimetres. What is
// left moves together around the middle.
const along = (breaks, axis, scale) => (breaks || []).filter((b) => b.axis === axis).sort((p, q) => p.a - q.a).map((b) => ({ ...b, drop: b.b - b.a - b.gap / scale }));
const halfDrop = (list) => list.reduce((n, b) => n + b.drop, 0) / 2;
function shorten(list, u) {
  let s = u + halfDrop(list);
  for (const b of list) s -= u >= b.b ? b.drop : u > b.a ? (b.drop * (u - b.a)) / (b.b - b.a) : 0;
  return s;
}
function lengthen(list, s) {
  let u = s - halfDrop(list);
  for (const b of list) {
    if (u <= b.a) return u;
    const gap = b.b - b.a - b.drop;
    if (u < b.a + gap) return b.a + ((u - b.a) * (b.b - b.a)) / gap;
    u += b.drop;
  }
  return u;
}
const broken = (e, scale = e.scaleValue) => (e.breaks?.length ? [0, 1].map((k) => along(e.breaks, k, scale)) : null);
// The pieces of a line outside every break.
function outside(lists, l) {
  let parts = [[0, 1]];
  lists.forEach((list, k) => {
    for (const { a, b } of list) {
      const p = l[k], d = l[k + 2] - p;
      if (Math.abs(d) < 1e-9) {
        if (p > a + 1e-6 && p < b - 1e-6) parts = [];
        continue;
      }
      const [t0, t1] = [(a - p) / d, (b - p) / d].sort((m, n) => m - n);
      parts = parts.flatMap(([m, n]) => [[m, Math.min(n, t0)], [Math.max(m, t1), n]]).filter(([m, n]) => n - m > 1e-6);
    }
  });
  const at = (t) => [l[0] + (l[2] - l[0]) * t, l[1] + (l[3] - l[1]) * t];
  return parts.map(([m, n]) => ({ line: [...at(m), ...at(n)], whole: m > 0 || n < 1 ? l : null }));
}
function keepSide(loop, k, limit, sign) {
  const out = [], d = (p) => sign * (p[k] - limit);
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length], a = d(p), b = d(q);
    if (a <= 0) out.push(p);
    if (a * b < 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
}
function breakView(drawn, lists) {
  const map = ([u, v]) => [shorten(lists[0], u), shorten(lists[1], v)];
  const whole = { visible: {}, hidden: {} };
  const cut = (name) => {
    const out = [];
    for (const l of drawn[name] || []) for (const p of outside(lists, l)) {
      if (p.whole && whole[name]) whole[name][out.length] = p.whole;
      out.push([...map(p.line.slice(0, 2)), ...map(p.line.slice(2))]);
    }
    return out;
  };
  let loops = drawn.hatch;
  lists.forEach((list, k) => {
    for (const { a, b } of list) loops = loops.flatMap((loop) => [keepSide(loop, k, a, 1), keepSide(loop, k, b, -1)]).filter((l) => l.length > 2);
  });
  const clear = (c, k) => lists[k].every(({ a, b }) => c[k] + c.r <= a + 1e-6 || c[k] - c.r >= b - 1e-6);
  return {
    ...drawn, visible: cut("visible"), hidden: cut("hidden"), thin: cut("thin"), alternate: cut("alternate"), whole, hatch: loops.map((l) => l.map(map)),
    circles: drawn.circles.filter((c) => [0, 1].every((k) => clear({ 0: c.x, 1: c.y, r: c.r }, k))).map((c) => { const [x, y] = map([c.x, c.y]); return { ...c, x, y }; }),
  };
}
export const breakStyles = ["Straight Cut", "Curve Cut", "Zig Zag Cut", "Small Zig Zag Cut"];
function breakLine(style, from, to, at, axis) {
  const n = style === 1 ? 24 : style === 3 ? Math.max(4, 2 * Math.round((to - from) / 6)) : 0, L = to - from, mid = (from + to) / 2;
  const pts = style === 1 ? Array.from({ length: n + 1 }, (_, i) => [from + (L * i) / n, 1.6 * Math.sin((2 * Math.PI * i) / n)])
    : style === 2 ? [[from, 0], [mid - 2, 0], [mid - 1, 2.5], [mid + 1, -2.5], [mid + 2, 0], [to, 0]]
      : style === 3 ? Array.from({ length: n + 1 }, (_, i) => [from + (L * i) / n, i === 0 || i === n ? 0 : i % 2 ? 1 : -1])
        : [[from, 0], [to, 0]];
  return pts.map(([s, d]) => (axis ? [s, at + d] : [at + d, s]));
}

// Put a projection on the sheet. The middle of the model stays at `center`.
export function placeView(e, drawn, scale, center) {
  const lists = broken(e, scale);
  if (lists) {
    need(!e.clip, "Remove the crop before breaking this view.");
    need(lists.flat().every((b) => b.drop > 0), "The break removes less than its gap. Place the break lines further apart.");
    drawn = breakView(drawn, lists);
    need(drawn.visible.length, "The break removes the whole view.");
  }
  const clip = e.clip && { r: e.clip.r * scale };
  const shift = e.clip || { x: 0, y: 0 };
  const map = (l) => [(l[0] - shift.x) * scale, -(l[1] - shift.y) * scale, (l[2] - shift.x) * scale, -(l[3] - shift.y) * scale];
  const cut = (list) => (clip ? list.map(map).map((l) => inCircle(l, clip.r)).filter(Boolean) : list.map(map));
  const lines = cut(drawn.visible), hidden = cut(drawn.hidden), thin = cut(drawn.thin || []), alternate = cut(drawn.alternate || []);
  const hatch = drawn.hatch.map((loop) => loop.map(([x, y]) => [(x - shift.x) * scale, -(y - shift.y) * scale]));
  const xs = clip ? [-clip.r, clip.r] : [...lines, ...hidden, ...alternate].flatMap((l) => [l[0], l[2]]);
  const ys = clip ? [-clip.r, clip.r] : [...lines, ...hidden, ...alternate].flatMap((l) => [l[1], l[3]]);
  need(xs.length, "The view is empty.");
  const x0 = xs.reduce((a, b) => Math.min(a, b)), x1 = xs.reduce((a, b) => Math.max(a, b));
  const y0 = ys.reduce((a, b) => Math.min(a, b)), y1 = ys.reduce((a, b) => Math.max(a, b));
  const local = (l) => [l[0] - x0, l[1] - y0, l[2] - x0, l[3] - y0].map(round);
  const circles = drawn.circles.map((c) => ({ ...c, x: round((c.x - shift.x) * scale - x0), y: round(-(c.y - shift.y) * scale - y0), r: round(c.r * scale) }))
    .filter((c) => !clip || Math.hypot(c.x + x0, c.y + y0) + c.r < clip.r);
  Object.assign(e, {
    scaleValue: scale, lines: lines.map(local), hidden: hidden.map(local), circles,
    hatch: hatch.map((loop) => loop.map(([x, y]) => [round(x - x0), round(y - y0)])),
    thin: thin.map(local), alternate: alternate.map(local),
    c: [round(-x0), round(-y0)], x: center[0] + x0, y: center[1] + y0, w: x1 - x0, h: y1 - y0, mid: drawn.mid,
    ...(clip ? { round: clip.r } : {}),
  });
  delete e.img;
  delete e.breakLines;
  delete e.whole;
  if (lists) {
    // Break lines reach a little past the outline. Cut lines remember their
    // full length, so that dimensions on them stay true.
    e.breakLines = lists.flatMap((list, k) => list.flatMap(({ a, b, style }) => [a, b].map((u) =>
      breakLine(style, k ? x0 - 3 : y0 - 3, k ? x1 + 3 : y1 + 3, (k ? -1 : 1) * shorten(list, u) * scale, k).map(([x, y]) => [round(x - x0), round(y - y0)]))));
    e.whole = { ...drawn.whole.visible, ...Object.fromEntries(Object.entries(drawn.whole.hidden).map(([i, l]) => [+i + lines.length, l])) };
  }
  return e;
}
function inCircle([x1, y1, x2, y2], r) {
  const dx = x2 - x1, dy = y2 - y1, a = dx * dx + dy * dy;
  const b = 2 * (x1 * dx + y1 * dy), c = x1 * x1 + y1 * y1 - r * r, D = b * b - 4 * a * c;
  if (a < 1e-12 || D <= 0) return null;
  const t0 = Math.max(0, (-b - Math.sqrt(D)) / (2 * a)), t1 = Math.min(1, (-b + Math.sqrt(D)) / (2 * a));
  return t1 - t0 < 1e-6 ? null : [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
}
export const centerOf = (e) => [e.x + (e.c?.[0] || 0), e.y + (e.c?.[1] || 0)];
// Where the middle of the model lies, also for a view clipped around a detail.
export const midOf = (e) => {
  const [x, y] = centerOf(e), k = e.clip || { x: 0, y: 0 };
  return [x - k.x * e.scaleValue, y + k.y * e.scaleValue];
};
export const viewAt = (items, p, pad = 0) =>
  items.findLastIndex((e) => e.type === "Model View" && e.lines && p[0] >= e.x - pad && p[0] <= e.x + e.w + pad && p[1] >= e.y - pad && p[1] <= e.y + e.h + pad);
export const byId = (items, id) => id != null && items.find((e) => e.sheetId === id);
export function numbered(items, e) {
  e.sheetId ||= Math.max(0, ...items.map((o) => o.sheetId || 0)) + 1;
  return e.sheetId;
}
// From a sheet point to view units and back, and to a point in the model.
export function toView(e, p) {
  const c = midOf(e);
  const at = [(p[0] - c[0]) / e.scaleValue, -(p[1] - c[1]) / e.scaleValue], lists = broken(e);
  return lists ? at.map((s, k) => lengthen(lists[k], s)) : at;
}
export function toSheet(e, [u, v]) {
  const c = midOf(e), lists = broken(e);
  if (lists) [u, v] = [shorten(lists[0], u), shorten(lists[1], v)];
  return [c[0] + u * e.scaleValue, c[1] - v * e.scaleValue];
}
export function toModel(e, p) {
  const { x, y } = axes(e.view), [u, v] = toView(e, p);
  return new V(...e.mid).addScaledVector(x, u).addScaledVector(y, v);
}

// Annotations placed on a view keep their place in it when the view moves,
// changes scale or is projected again. Text keeps its distance on the sheet.
const anchors = (e) => (e.type === "Dimension" || e.type === "Model Dimension" ? ["ox", "oy"] : e.tx != null ? ["tx", "ty"] : e.lx != null ? ["lx", "ly"] : e.cx != null ? ["cx", "cy"] : ["x", "y"]);
export function attach(e, view, items) {
  e.on = numbered(items, view);
  if (e.p1) e.at = { p1: toView(view, e.p1), p2: toView(view, e.p2), ...(e.bend ? { bend: toView(view, e.bend) } : {}) };
  else if (e.points) e.at = { points: e.points.map((p) => toView(view, p)) };
  else {
    const [a, b] = anchors(e);
    e.at = { p: toView(view, [e[a], e[b]]) };
    if (e.type === "Detail View" || e.scaled) e.at.r = (e.type === "Detail View" ? e.r : e.size - 3) / view.scaleValue;
  }
  return e;
}
function follow(e, view) {
  if (e.at.p1) return Object.assign(e, { p1: toSheet(view, e.at.p1), p2: toSheet(view, e.at.p2), ...(e.at.bend ? { bend: toSheet(view, e.at.bend) } : {}) });
  if (e.at.points) return Object.assign(e, { points: e.at.points.map((p) => toSheet(view, p)) });
  const [a, b] = anchors(e), p = toSheet(view, e.at.p);
  const dx = p[0] - e[a], dy = p[1] - e[b];
  for (const [k, l] of [["ox", "oy"], ["tx", "ty"], ["lx", "ly"], ["cx", "cy"], ["x", "y"]])
    if (e[k] != null) { e[k] += dx; e[l] += dy; }
  if (e.at.r) e.type === "Detail View" ? (e.r = e.at.r * view.scaleValue) : (e.size = e.at.r * view.scaleValue + 3);
}
// Move a view or an annotation. Folded views stay in line with their parent.
export function settleSheet(items) {
  for (const e of items) {
    const parent = byId(items, e.parent);
    if (e.type === "Model View" && parent?.lines && e.fold != null && !e.free) {
      const [px, py] = midOf(parent), [x, y] = midOf(e);
      const d = [Math.cos(e.fold), -Math.sin(e.fold)];
      const k = (x - px) * d[0] + (y - py) * d[1];
      e.x += px + d[0] * k - x;
      e.y += py + d[1] * k - y;
    }
  }
  for (const e of items) if (e.at) { const v = byId(items, e.on); if (v?.lines) follow(e, v); }
}
export function dragged(items, index) {
  const e = items[index], view = byId(items, e.on);
  if (view) attach(e, view, items);
  settleSheet(items);
}

export function viewScale(drawing, e) {
  const source = byId(drawing.entities, e.source);
  if (source?.type === "Detail View") {
    const parent = byId(drawing.entities, e.parent);
    return (parent?.scaleValue || 1) * (e.factor || 2);
  }
  return e.ownScale || readScale(drawing.scale);
}
// Derived views take their direction from the view they came from.
function derive(items, e) {
  const parent = byId(items, e.parent), source = byId(items, e.source);
  if (!parent?.view) return;
  const keep = { style: e.view?.style, ...(e.view?.broken ? { broken: e.view.broken } : {}), ...(e.view?.alternates ? { alternates: e.view.alternates } : {}) };
  if (source?.type === "Section Line") e.view = { ...sectionView(parent, source.p1, source.p2, e.flip, source.bend).view, ...keep };
  else if (source?.type === "Detail View") {
    e.view = { ...parent.view, ...keep, alternates: parent.view.alternates };
    const [x, y] = toView(parent, [source.cx, source.cy]);
    e.clip = { x, y, r: source.r / parent.scaleValue };
  } else if (e.corner) e.view = { ...cornerView(parent, e.corner), ...keep };
  else if (e.fold != null) e.view = { ...foldedView(parent, e.fold), ...keep };
}
export function refreshViews(drawing, meshes, other) {
  const items = drawing.entities || [], cache = new Map(), problems = [];
  for (const e of items) {
    if (e.type !== "Model View" || !e.view) continue;
    try {
      // Lines already placed on the parent must be in place first.
      for (const a of items) if (a.at && a.on === e.parent) follow(a, byId(items, a.on));
      derive(items, e);
      const key = JSON.stringify(e.view);
      if (!cache.has(key)) cache.set(key, projectView(meshes, e.view, other));
      const before = { lines: e.lines, circles: e.circles };
      const at = e.lines ? midOf(e) : centerOf(e), scale = viewScale(drawing, e), k = e.clip || { x: 0, y: 0 };
      const center = e.lines && e.scaleValue === scale ? [at[0] + k.x * scale, at[1] - k.y * scale] : centerOf(e);
      placeView(e, cache.get(key), scale, center);
      if (before.lines) rematch(items, e, before);
      delete e.error;
    } catch (error) {
      e.error = error.message;
      problems.push(error.message);
    }
  }
  settleSheet(items);
  return problems;
}
// Dimensions name the lines they measure by number. After a rebuild, find
// the same lines again; a dimension that lost its edge is left dangling.
function rematch(items, view, old) {
  const prefix = "s" + view.sheetId + ".";
  const lines = JSON.stringify(old.lines) === JSON.stringify(view.lines);
  if (lines || !view.sheetId) return;
  const size = Math.hypot(view.w, view.h) || 1;
  const find = (list, before, i, same, distance) => {
    if (list.length === before.length && list[i] && same(list[i], before[i])) return i;
    let best = -1, score = size * 0.25;
    list.forEach((l, j) => { const d = same(l, before[i]) ? distance(l, before[i]) : Infinity; if (d < score) [best, score] = [j, d]; });
    return best;
  };
  const parallel = (a, b) => Math.abs((a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0])) < 0.02 * Math.hypot(a[2] - a[0], a[3] - a[1]) * Math.hypot(b[2] - b[0], b[3] - b[1]);
  const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);
  for (const e of items)
    for (const r of e.dimension?.refs || []) {
      if (!r.id?.startsWith(prefix)) continue;
      const id = r.id.slice(prefix.length), round = id[0] === "c", i = +id.replace("c", "");
      const list = round ? view.circles : view.lines, before = round ? old.circles : old.lines;
      const j = before[i] ? find(list, before, i, round ? (a, b) => !a.arc === !b.arc : parallel, round ? (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.r - b.r) : gap) : -1;
      r.id = prefix + (round ? "c" : "") + (j < 0 ? "lost" : j);
    }
}
// Delete an entity together with whatever depends on it.
export function dependents(items, e) {
  const out = new Set([e]);
  for (let size = 0; size !== out.size;) {
    size = out.size;
    const ids = new Set([...out].map((x) => x.sheetId).filter(Boolean));
    for (const x of items)
      if (ids.has(x.on) || ids.has(x.source) || x.dimension?.refs.some((r) => ids.has(+r.id?.slice(1).split(".")[0]))) out.add(x);
    // A section or detail view leaves with its line or circle, both ways.
    for (const x of out) { const s = byId(items, x.source); if (s) out.add(s); }
  }
  return out;
}

// Folding a view over one of its sides, in third-angle projection: the new
// view looks from that side, and lines along the fold keep their direction.
export function foldedView(parent, angle) {
  const { x, y, z } = axes(parent.view);
  const to = x.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y, Math.sin(angle));
  const fold = z.clone().cross(to);
  // Away from the parent, the sheet shows what lay behind it.
  const up = z.clone().negate().multiplyScalar(Math.sin(angle)).addScaledVector(fold, Math.cos(angle));
  return { to: to.toArray().map((v) => +v.toFixed(9)), up: up.toArray().map((v) => +v.toFixed(9)) };
}
// A section seen square to a line drawn on a parent view. The arrows point
// the way the viewer looks.
// A bent line gives an aligned section, seen square to its first leg.
export function sectionView(parent, a, b, flip, corner) {
  const p = toModel(parent, a), q = toModel(parent, corner || b);
  const d = q.clone().sub(p).normalize(), { z } = axes(parent.view);
  need(d.lengthSq() > 0.5, "Draw a longer section line.");
  const lookAlong = (d) => z.clone().cross(d).multiplyScalar(flip ? 1 : -1).normalize();
  const look = lookAlong(d);
  let bend;
  if (corner) {
    const e = toModel(parent, b).sub(q).normalize();
    need(e.lengthSq() > 0.5, "Draw a longer section line.");
    need(e.dot(d) > -0.999, "The two legs of the section line must not fold back on each other.");
    bend = { point: q.toArray(), first: d.toArray(), second: e.toArray(), axis: z.toArray(), normal: lookAlong(e).negate().toArray(), angle: Math.atan2(e.clone().cross(d).dot(z), e.dot(d)) };
  }
  const to = look.clone().negate();
  const angle = Math.atan2(to.dot(axes(parent.view).y), to.dot(axes(parent.view).x));
  const view = foldedView(parent, angle);
  return { view: { ...view, cut: { origin: p.toArray(), normal: to.toArray(), ...(bend ? { bend } : {}) } }, angle, look };
}

// Looking from a corner of the parent gives a pictorial view.
export function cornerView(parent, [u, v]) {
  const { x, y, z } = axes(parent.view);
  return { to: x.clone().multiplyScalar(u).addScaledVector(y, v).add(z).normalize().toArray(), up: y.toArray() };
}
