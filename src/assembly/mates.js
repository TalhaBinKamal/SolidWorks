import * as T from "three";
import { place } from "../features/featureLinks";
import { refreshShapes } from "./mateShapes";

// Assembly mates. Each mate keeps the faces, axes and points it was built on.
// After every edit the components move until all mates hold again.
const V = T.Vector3,
  M = T.Matrix4,
  Q = T.Quaternion;
const rad = T.MathUtils.degToRad;

export const mateTypes = [
  "Coincident", "Parallel", "Perpendicular", "Tangent", "Concentric", "Lock", "Distance", "Angle",
  "Symmetric", "Width", "Linear Coupler", "Path",
  "Cam", "Slot", "Gear", "Rack Pinion", "Screw", "Hinge", "Universal Joint",
];
// How a pin sits in its slot, and how a point sits on its path.
export const slotModes = ["Free", "Center in slot", "Distance along slot", "Percent along slot"];
export const pathModes = ["Free", "Distance along path", "Percent along path"];
export const mateGroups = [
  ["Standard Mates", mateTypes.slice(0, 8)],
  ["Advanced Mates", mateTypes.slice(8, 12)],
  ["Mechanical Mates", mateTypes.slice(12)],
];
// What to pick for each mate, in order. "any" takes a face, edge or point.
export const mateWants = (type) =>
  ({
    Concentric: ["axis", "axis"],
    Width: ["plane", "plane", "plane", "plane"],
    Symmetric: ["any", "any", "plane"],
    Gear: ["axis", "axis"],
    Screw: ["axis", "axis"],
    "Rack Pinion": ["direction", "axis"],
    "Linear Coupler": ["direction", "direction"],
    Hinge: ["axis", "axis", "plane", "plane"],
    Path: ["point", "path"],
    Cam: ["cam", "any"],
    Slot: ["slot", "axis"],
    "Universal Joint": ["axis", "axis"],
  })[type] || ["any", "any"];

// Components that move together: everything inserted from one file.
export const rigidKey = (f) => (f.part ? "p" + f.part.id : f.cadId ? "b" + f.cadId : null);
const bodyKey = (doc, ref) => {
  const f = ref.body && doc.items.find((i) => i.cadId === ref.body);
  return f ? rigidKey(f) : null;
};
export const entityOf = (ref) => {
  const m = new M().fromArray(ref.matrix);
  return {
    kind: ref.kind || "plane",
    r: ref.r || 0,
    o: new V().setFromMatrixPosition(m),
    d: new V().setFromMatrixColumn(m, 2).normalize(),
    x: new V().setFromMatrixColumn(m, 0).normalize(),
    ...(ref.pts ? pathData(ref) : {}),
    ...(ref.ring ? { ring: ref.ring.map((p) => new T.Vector2(...p)) } : {}),
    ...(ref.len ? { len: ref.len } : {}),
  };
};
// Paths and outlines stay in the frame of their component while it moves.
const pathData = (ref) => {
  const pts = ref.pts.map((p) => new V(...p)), sum = [0];
  for (let i = 1; i < pts.length; i++) sum.push(sum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, sum };
};
const inside = (e, p) => p.clone().applyMatrix4(frameOf(e).invert());
function nearestOn({ pts, sum }, p) {
  let best = { d: Infinity };
  const v = new V(), u = new V();
  for (let i = 1; i < pts.length; i++) {
    v.subVectors(pts[i], pts[i - 1]);
    const t = T.MathUtils.clamp(u.subVectors(p, pts[i - 1]).dot(v) / (v.lengthSq() || 1), 0, 1);
    const q = pts[i - 1].clone().addScaledVector(v, t), d = q.distanceTo(p);
    if (d < best.d) best = { d, q, s: sum[i - 1] + t * (sum[i] - sum[i - 1]) };
  }
  return best;
}
const pointAt = ({ pts, sum }, s) => {
  const i = Math.max(1, sum.findIndex((x) => x >= s - 1e-9));
  return pts[i - 1].clone().lerp(pts[i], (s - sum[i - 1]) / (sum[i] - sum[i - 1] || 1));
};
// Direction of travel, blended across the points of the path.
function tangentAt(path, s) {
  const { pts, sum } = path, total = sum.at(-1), closed = pts[0].distanceTo(pts.at(-1)) < 1e-4;
  const h = Math.max(total / 400, 1e-3);
  const at = (x) => pointAt(path, closed ? ((x % total) + total) % total : T.MathUtils.clamp(x, 0, total));
  return at(s + h).sub(at(s - h)).normalize();
}
// Distance from an outline, negative inside it.
function outside(ring, x, y) {
  let d = Infinity, within = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], u = b.x - a.x, v = b.y - a.y;
    const t = T.MathUtils.clamp(((x - a.x) * u + (y - a.y) * v) / (u * u + v * v || 1), 0, 1);
    d = Math.min(d, Math.hypot(x - a.x - t * u, y - a.y - t * v));
    if (a.y > y !== b.y > y && x < a.x + ((y - a.y) * u) / v) within = !within;
  }
  return within ? -d : d;
}
const moved = (e, m) => ({
  ...e,
  o: e.o.clone().applyMatrix4(m),
  d: e.d.clone().transformDirection(m),
  x: e.x.clone().transformDirection(m),
});

// Which pairs each standard mate accepts.
export function mateProblem(type, ents) {
  const kinds = ents.map((e) => e.kind);
  const points = kinds.filter((k) => k === "point").length;
  const pair = kinds.slice(0, 2);
  if (["Parallel", "Perpendicular", "Angle"].includes(type) && points)
    return type + " needs faces, edges or axes, not a point.";
  if (type === "Tangent" && !ents.slice(0, 2).some((e) => e.kind === "axis" && e.r))
    return "Tangent needs at least one cylindrical face.";
  if (type === "Tangent" && points) return "Tangent needs a cylinder with a face or another cylinder.";
  if (type === "Cam" && pair[1] === "axis" && Math.abs(ents[0].d.dot(ents[1].d)) < 0.999)
    return "The follower must be parallel to the axis of the cam.";
  if (type === "Symmetric" && pair[0] !== pair[1])
    return "Symmetric needs two entities of the same kind.";
  return "";
}

const signed = (a, b, axis) => Math.atan2(a.clone().cross(b).dot(axis), a.dot(b));
const twist = (m, axis) => {
  const q = new Q().setFromRotationMatrix(m);
  return 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
};

// Every residual is zero when the mate holds. Lengths come divided by `L`.
// `e` holds current entities, `s` the entities before this solve, and `m` the
// motion of each entity's component during this solve.
function residuals(mate, e, L, s, m) {
  const [a, b, c, d] = e;
  const out = [];
  const vec = (v, k = 1) => out.push(v.x * k, v.y * k, v.z * k);
  const sign = mate.align === -1 ? -1 : 1;
  const gap = () => b.o.clone().sub(a.o);
  const same = (p = a, q = b, k = sign) => vec(p.d.clone().addScaledVector(q.d, -k));
  const mixed = a.kind !== b.kind;
  const plane = a.kind === "plane" ? a : b.kind === "plane" ? b : null,
    other = plane === a ? b : a;
  const coaxial = (p = a, q = b) => vec(q.o.clone().sub(p.o).cross(p.d), 1 / L);
  const distance = (value) => {
    if (a.kind === "point" && b.kind === "point") return out.push((gap().length() - value) / L);
    if (plane) {
      const h = other.o.clone().sub(plane.o).dot(plane.d);
      if (other.kind === "plane") same();
      else if (other.kind === "axis") out.push(other.d.dot(plane.d));
      return out.push((h - (mate.flip ? -1 : 1) * value) / L);
    }
    const line = a.kind === "axis" ? a : b,
      far = line === a ? b : a;
    if (far.kind === "axis") same();
    out.push((far.o.clone().sub(line.o).cross(line.d).length() - value) / L);
  };
  switch (mate.type) {
    case "Coincident":
      if (a.kind === "point" && b.kind === "point") vec(gap(), 1 / L);
      else if (!plane) {
        if (a.kind === "axis" && b.kind === "axis") same();
        if (a.kind === "axis") coaxial();
        else coaxial(b, a);
      } else {
        if (other.kind === "plane") same();
        else if (other.kind === "axis") out.push(other.d.dot(plane.d));
        out.push(gap().dot(plane.d) / L);
      }
      break;
    case "Concentric":
      same();
      coaxial();
      if (mate.lock) out.push(signed(a.x, rotateRef(mate, s, b), a.d));
      break;
    case "Parallel":
      if (mixed) out.push(a.d.dot(b.d));
      else same();
      break;
    case "Perpendicular":
      if (mixed) same();
      else out.push(a.d.dot(b.d));
      break;
    case "Tangent":
      if (plane) {
        out.push(other.d.dot(plane.d));
        out.push((other.o.clone().sub(plane.o).dot(plane.d) - sign * other.r) / L);
      } else {
        const k = a.d.dot(b.d) < 0 ? -1 : 1;
        same(a, b, k);
        const reach = sign > 0 ? a.r + b.r : Math.abs(a.r - b.r);
        out.push((gap().cross(a.d).length() - reach) / L);
      }
      break;
    case "Distance": {
      if (!mate.limit) {
        distance(mate.value);
        break;
      }
      const now = spanOf(a, b) * (plane && mate.flip ? -1 : 1);
      if (now < mate.min || now > mate.max) distance(now < mate.min ? mate.min : mate.max);
      else if (a.kind === "plane" && b.kind === "plane") same();
      break;
    }
    case "Angle": {
      const now = T.MathUtils.radToDeg(Math.acos(T.MathUtils.clamp(a.d.dot(b.d) * sign, -1, 1)));
      const want = mate.limit ? T.MathUtils.clamp(now, mate.min, mate.max) : mate.value;
      if (!mate.limit || want !== now) {
        const u = a.d.clone().cross(b.d).length(),
          v = a.d.dot(b.d) * sign;
        out.push(Math.atan2(u, v) - rad(want));
      }
      break;
    }
    case "Lock": {
      // The pose of b seen from a stays as it was when the mate was made.
      const p = frameOf(a).invert().multiply(frameOf(b));
      const k = mate.pose;
      for (let i = 0; i < 12; i++)
        if (i % 4 !== 3) out.push(p.elements[i] - k[i]);
      for (let i = 12; i < 15; i++) out.push((p.elements[i] - k[i]) / L);
      break;
    }
    case "Symmetric": {
      const n = c.d;
      const image = (v, dir) => v.clone().addScaledVector(n, -2 * (dir ? v.dot(n) : v.clone().sub(c.o).dot(n)));
      const p = image(a.o);
      if (a.kind === "point") vec(b.o.clone().sub(p), 1 / L);
      else {
        const d1 = image(a.d, true);
        vec(d1.clone().addScaledVector(b.d, d1.dot(b.d) < 0 ? 1 : -1));
        if (a.kind === "plane") out.push(b.o.clone().sub(p).dot(b.d) / L);
        else vec(b.o.clone().sub(p).cross(b.d), 1 / L);
      }
      break;
    }
    case "Width": {
      // Faces a and b belong to the groove, c and d to the tab.
      const k = a.d.dot(c.d) < 0 ? -1 : 1;
      same(a, c, k);
      const middle = a.o.clone().add(b.o).sub(c.o).sub(d.o);
      out.push(middle.dot(a.d) / 2 / L);
      break;
    }
    case "Linear Coupler": {
      const travel = (i) => e[i].o.clone().sub(s[i].o).dot(s[i].d);
      out.push((travel(1) * mate.ratioA - travel(0) * mate.ratioB * (mate.reverse ? -1 : 1)) / L);
      break;
    }
    case "Path": {
      const p = inside(b, a.o), near = nearestOn(b, p), total = b.sum.at(-1);
      const s = mate.mode ? T.MathUtils.clamp(mate.mode === 2 ? (total * mate.value) / 100 : mate.value, 0, total) : near.s;
      vec(p.clone().sub(mate.mode ? pointAt(b, s) : near.q), 1 / L);
      const turn = frameOf(b), go = tangentAt(b, s).transformDirection(turn);
      const own = (k) => new V(...k).transformDirection(frameOf(a));
      if (mate.follow) vec(own(mate.follow).addScaledVector(go, mate.align === -1 ? 1 : -1));
      if (mate.up) out.push(own(mate.up).dot(new V(...mate.upTo)));
      break;
    }
    case "Cam": {
      if (b.kind === "plane") {
        // The flat face rests on the point of the cam that reaches out most.
        const m = frameOf(a), n = b.d.clone().transformDirection(m.clone().invert()), o = inside(a, b.o);
        let low = Infinity;
        for (const p of a.ring) low = Math.min(low, (p.x - o.x) * n.x + (p.y - o.y) * n.y);
        out.push(low / L);
        break;
      }
      const p = inside(a, b.o);
      out.push((outside(a.ring, p.x, p.y) - (mate.inner ? -1 : 1) * b.r) / L);
      break;
    }
    case "Slot": {
      same();
      const side = a.d.clone().cross(a.x);
      out.push(gap().dot(side) / L);
      const along = gap().dot(a.x), half = a.len / 2;
      const want = mate.mode === 1 ? 0 : mate.mode === 2 ? mate.value - half : mate.mode === 3 ? (a.len * mate.value) / 100 - half : null;
      if (want != null) out.push((along - T.MathUtils.clamp(want, -half, half)) / L);
      else if (Math.abs(along) > half) out.push((along - Math.sign(along) * half) / L);
      break;
    }
    case "Universal Joint": {
      // The two pins of the cross stay square to each other.
      const own = (x, k) => new V(...k).transformDirection(frameOf(x));
      out.push(own(a, mate.yoke[0]).dot(own(b, mate.yoke[1])));
      if (mate.joint) {
        const at = (x, k) => new V(...k).applyMatrix4(frameOf(x));
        vec(at(a, mate.joint[0]).sub(at(b, mate.joint[1])), 1 / L);
      }
      break;
    }
    case "Gear":
      out.push(twist(m[0], s[0].d) * mate.ratioA +
        twist(m[1], s[1].d) * mate.ratioB * (mate.reverse ? -1 : 1) * (s[0].d.dot(s[1].d) < 0 ? -1 : 1));
      break;
    case "Rack Pinion": {
      const travel = a.o.clone().sub(s[0].o).dot(s[0].d);
      out.push((travel - (twist(m[1], s[1].d) * mate.travel * (mate.reverse ? -1 : 1)) / (2 * Math.PI)) / L);
      break;
    }
    case "Screw": {
      same();
      coaxial();
      const turn = twist(m[0], s[0].d) - twist(m[1], s[0].d);
      const travel = a.o.clone().sub(s[0].o).sub(b.o.clone().sub(s[1].o)).dot(s[0].d);
      out.push((travel - (turn * mate.travel * (mate.reverse ? -1 : 1)) / (2 * Math.PI)) / L);
      break;
    }
    case "Hinge":
      same();
      coaxial();
      same(c, d, mate.align2 === 1 ? 1 : -1);
      out.push(d.o.clone().sub(c.o).dot(c.d) / L);
      break;
  }
  return out;
}
const frameOf = (e) => new M().makeBasis(e.x, e.d.clone().cross(e.x), e.d).setPosition(e.o);
// Lock Rotation compares the x directions against the angle they had.
function rotateRef(mate, s, b) {
  return b.x.clone().applyAxisAngle(b.d, -(mate.turn || 0) * (mate.align === -1 ? -1 : 1));
}
export function spanOf(a, b) {
  const g = b.o.clone().sub(a.o);
  if (a.kind === "plane") return g.dot(a.d);
  if (b.kind === "plane") return -g.dot(b.d);
  if (a.kind === "axis") return g.cross(a.d).length();
  if (b.kind === "axis") return g.cross(b.d).length();
  return g.length();
}
// Values that describe the current placement, used when a mate is created.
export function mateDefaults(type, refs, align) {
  const e = refs.map(entityOf);
  const [a, b] = e;
  const dot = b ? a.d.dot(b.d) : 1;
  const out = { align: align ?? (dot < 0 ? -1 : 1) };
  if (!b) return out;
  if (type === "Distance") {
    const s = spanOf(a, b);
    out.value = Math.abs(s);
    out.flip = s < 0;
  }
  if (type === "Angle") out.value = T.MathUtils.radToDeg(Math.acos(T.MathUtils.clamp(dot * out.align, -1, 1)));
  if (type === "Tangent") {
    if (a.kind === "plane" || b.kind === "plane") {
      const plane = a.kind === "plane" ? a : b,
        other = plane === a ? b : a;
      out.align = align ?? (other.o.clone().sub(plane.o).dot(plane.d) < 0 ? -1 : 1);
    } else out.align = align ?? 1;
  }
  if (type === "Concentric") {
    const k = out.align;
    const x = b.x.clone();
    // Measured after b's axis is turned onto a's.
    x.applyQuaternion(new Q().setFromUnitVectors(b.d, a.d.clone().multiplyScalar(k)));
    out.turn = signed(a.x, x, a.d);
  }
  if (type === "Universal Joint") {
    const pin = a.d.clone().cross(b.d);
    if (pin.length() < 1e-6) pin.copy(a.x);
    pin.normalize();
    const own = (e, v) => v.clone().transformDirection(frameOf(e).invert()).toArray();
    out.yoke = [own(a, pin), own(b, b.d.clone().cross(pin).normalize())];
    // Where the two shafts come closest.
    const w = a.o.clone().sub(b.o), k = a.d.dot(b.d), den = 1 - k * k;
    const s = den < 1e-9 ? -w.dot(a.d) : (k * w.dot(b.d) - w.dot(a.d)) / den;
    const t = den < 1e-9 ? 0 : (w.dot(b.d) - k * w.dot(a.d)) / den;
    out.joint = [[0, 0, s], [0, 0, t]];
  }
  if (type === "Cam") out.inner = b.kind !== "plane" && a.ring && outside(a.ring, inside(a, b.o).x, inside(a, b.o).y) < -1e-6 || undefined;
  if (type === "Lock") out.pose = frameOf(a).invert().multiply(frameOf(b)).toArray();
  if (type === "Hinge" && e[3]) out.align2 = e[2].d.dot(e[3].d) < 0 ? -1 : 1;
  return out;
}

// Gaussian elimination with full column bookkeeping for the freedom count.
function reduce(rows, n) {
  const pivots = [];
  let r = 0;
  for (let c = 0; c < n && r < rows.length; c++) {
    let best = r;
    for (let i = r + 1; i < rows.length; i++)
      if (Math.abs(rows[i][c]) > Math.abs(rows[best][c])) best = i;
    if (Math.abs(rows[best]?.[c] ?? 0) < 1e-5) continue;
    [rows[r], rows[best]] = [rows[best], rows[r]];
    const p = rows[r][c];
    for (let k = c; k < n; k++) rows[r][k] /= p;
    for (let i = 0; i < rows.length; i++) {
      const f = rows[i][c];
      if (i === r || !f) continue;
      for (let k = c; k < n; k++) rows[i][k] -= f * rows[r][k];
    }
    pivots.push(c);
    r++;
  }
  return pivots;
}
function linearSolve(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i;
    if (Math.abs(A[p][c]) < 1e-300) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let i = c + 1; i < n; i++) {
      const f = A[i][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[i][k] -= f * A[c][k];
      b[i] -= f * b[c];
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i] -= A[i][k] * b[k];
    b[i] /= A[i][i];
  }
  return b;
}

export const activeMates = (doc) =>
  (doc.mates || []).filter(
    (m) =>
      !m.suppressed &&
      !m.refs.some((r) => {
        const f = r.body && doc.items.find((i) => i.cadId === r.body);
        return r.lost || (r.body && (!f || f.suppressed));
      }),
  );

// Builds the system for the mates of a document. Poses are kept as motions
// from the current placement, so nothing in the document changes until commit.
export function mateSystem(doc, mates = activeMates(doc)) {
  const bodies = new Map();
  for (const f of doc.items) {
    const key = rigidKey(f);
    if (!key) continue;
    if (!bodies.has(key)) bodies.set(key, { key, items: [], fixed: false, m: new M() });
    const b = bodies.get(key);
    b.items.push(f);
    // Pattern instances follow their seed.
    if (f.fixed || f.instance || (f.type === "Sketch" && !f.depth && !f.revolve)) b.fixed = true;
  }
  const box = new T.Box3();
  const rows = mates.map((mate) => {
    const start = mate.refs.map(entityOf);
    start.forEach((e) => box.expandByPoint(e.o));
    return { mate, start, keys: mate.refs.map((r) => bodyKey(doc, r)) };
  });
  const L = Math.max(10, box.isEmpty() ? 0 : box.getSize(new V()).length());
  for (const b of bodies.values()) {
    const pts = rows.flatMap((r) => r.start.filter((_, i) => r.keys[i] === b.key).map((e) => e.o));
    b.center = pts.length
      ? pts.reduce((s, p) => s.add(p), new V()).divideScalar(pts.length)
      : new V(b.items[0].x || 0, b.items[0].y || 0, b.items[0].z || 0);
  }
  return { bodies, rows, L };
}
const still = new M();
const motionOf = (sys, key) => sys.bodies.get(key)?.m || still;
function evaluateRow(sys, row, override) {
  const m = row.keys.map((k) => (override && k === override.key ? override.m : motionOf(sys, k)));
  return residuals(row.mate, row.start.map((e, i) => moved(e, m[i])), sys.L, row.start, m);
}
const stepped = (b, L, w, t) => {
  const c = b.center.clone().applyMatrix4(b.m);
  const angle = w.length();
  const r = new M();
  if (angle > 1e-15) r.makeRotationAxis(w.clone().divideScalar(angle), angle);
  return new M()
    .makeTranslation(c.x + t.x * L, c.y + t.y * L, c.z + t.z * L)
    .multiply(r)
    .multiply(new M().makeTranslation(-c.x, -c.y, -c.z))
    .multiply(b.m);
};
function jacobian(sys, rows, order, extra) {
  const n = order.length * 6,
    J = [],
    R = [];
  const at = new Map(order.map((b, i) => [b.key, i]));
  const h = 1e-6;
  const list = rows.map((row) => ({
    keys: [...new Set(row.keys)].filter((k) => at.has(k)),
    run: (o) => evaluateRow(sys, row, o),
  }));
  for (const x of extra || [])
    if (at.has(x.key)) list.push({ keys: [x.key], run: (o) => x.run(o ? o.m : motionOf(sys, x.key)) });
  for (const { keys, run } of list) {
    const base = run();
    const lines = base.map(() => new Float64Array(n));
    for (const key of keys) {
      const b = sys.bodies.get(key),
        col = at.get(key) * 6;
      for (let k = 0; k < 6; k++) {
        const w = new V(),
          t = new V();
        (k < 3 ? w : t).setComponent(k % 3, h);
        const up = run({ key, m: stepped(b, sys.L, w, t) });
        const down = run({ key, m: stepped(b, sys.L, w.negate(), t.negate()) });
        // A limit can switch on or off across the step.
        if (up.length !== base.length || down.length !== base.length) continue;
        for (let i = 0; i < base.length; i++) lines[i][col + k] = (up[i] - down[i]) / (2 * h);
      }
    }
    J.push(...lines);
    R.push(...base);
  }
  return { J, R, n };
}
const size = (r) => r.reduce((s, x) => s + x * x, 0);
function iterate(sys, rows, order, extra, limit = 40) {
  let damping = 1e-6;
  let { J, R, n } = jacobian(sys, rows, order, extra);
  let error = size(R);
  for (let pass = 0; pass < limit && error > 1e-22; pass++) {
    const A = Array.from({ length: n }, () => new Float64Array(n)),
      g = new Float64Array(n);
    J.forEach((row, i) => {
      for (let a = 0; a < n; a++) {
        if (!row[a]) continue;
        g[a] -= row[a] * R[i];
        for (let b = 0; b < n; b++) A[a][b] += row[a] * row[b];
      }
    });
    let done = true;
    for (let attempt = 0; attempt < 8; attempt++) {
      const D = A.map((row, i) => {
        const copy = row.slice();
        copy[i] += damping;
        return copy;
      });
      const x = linearSolve(D, g.slice());
      if (!x) break;
      const before = order.map((b) => b.m);
      order.forEach((b, i) => {
        const w = new V(x[i * 6], x[i * 6 + 1], x[i * 6 + 2]);
        if (w.length() > 1) w.setLength(1);
        b.m = stepped(b, sys.L, w, new V(x[i * 6 + 3], x[i * 6 + 4], x[i * 6 + 5]));
      });
      const next = jacobian(sys, rows, order, extra);
      const e = size(next.R);
      if (e < error) {
        done = error - e < 1e-16 * error || (error - e < 1e-24);
        ({ J, R } = next);
        error = e;
        damping = Math.max(1e-10, damping / 5);
        break;
      }
      order.forEach((b, i) => (b.m = before[i]));
      damping *= 12;
    }
    if (done) break;
  }
  return error;
}
// Mates connect components into islands that can be solved on their own.
function islands(sys) {
  const parent = new Map([...sys.bodies.keys()].map((k) => [k, k]));
  const root = (k) => (parent.get(k) === k ? k : root(parent.get(k)));
  const free = (k) => k && sys.bodies.has(k) && !sys.bodies.get(k).fixed;
  for (const row of sys.rows) {
    const keys = row.keys.filter(free);
    for (const k of keys.slice(1)) parent.set(root(k), root(keys[0]));
  }
  const out = new Map();
  const of = (k) => {
    if (!out.has(k)) out.set(k, { rows: [], order: [] });
    return out.get(k);
  };
  for (const b of sys.bodies.values()) if (!b.fixed) of(root(b.key)).order.push(b);
  const loose = [];
  for (const row of sys.rows) {
    const k = row.keys.find(free);
    if (k) of(root(k)).rows.push(row);
    else loose.push(row);
  }
  return { list: [...out.values()], loose };
}
const ANGLE = 2e-5,
  LENGTH = 2e-3;
const holds = (sys, row) =>
  evaluateRow(sys, row).every((x) => Math.abs(x) < Math.max(ANGLE, LENGTH / sys.L));

// Directions that start out reversed sit on a saddle. Turn the component over.
function unflip(sys, rows, pinned) {
  for (const row of rows) {
    const { mate, keys } = row;
    const pairs = {
      Coincident: [[0, 1]], Concentric: [[0, 1]], Parallel: [[0, 1]], Distance: [[0, 1]], Screw: [[0, 1]], Slot: [[0, 1]],
      Hinge: [[0, 1], [2, 3, mate.align2 === 1 ? 1 : -1]],
    }[mate.type];
    for (const [i, j, own] of pairs || []) {
      const a = moved(row.start[i], motionOf(sys, keys[i])),
        b = moved(row.start[j], motionOf(sys, keys[j]));
      if (a.kind !== b.kind || a.kind === "point") continue;
      const sign = own ?? (mate.align === -1 ? -1 : 1);
      if (a.d.dot(b.d) * sign > -0.5) continue;
      const free = [i, j].filter((k) => keys[k] && !sys.bodies.get(keys[k]).fixed);
      const pick = free.find((k) => keys[k] !== pinned) ?? free[0];
      if (pick == null) continue;
      const e = pick === i ? a : b,
        body = sys.bodies.get(keys[pick]);
      body.m = new M()
        .makeTranslation(e.o.x, e.o.y, e.o.z)
        .multiply(new M().makeRotationAxis(e.x, Math.PI))
        .multiply(new M().makeTranslation(-e.o.x, -e.o.y, -e.o.z))
        .multiply(body.m);
    }
  }
}

// Solve every mate. Returns the mates that cannot hold and leaves the motion
// of each component in `sys.bodies`.
export function solveMates(doc, { mates, pinned, retry = true } = {}) {
  const sys = mateSystem(doc, mates);
  const { list, loose } = islands(sys);
  const failed = new Set(loose.filter((r) => !holds(sys, r)).map((r) => r.mate));
  for (const { rows, order } of list) {
    if (!rows.length || rows.every((r) => holds(sys, r) && exact(sys, r))) continue;
    const attempt = (prepare) => {
      for (const b of order) b.m = new M();
      prepare?.();
      unflip(sys, rows, pinned);
      // Let other components follow the one that was just placed.
      if (pinned && order.length > 1 && order.some((b) => b.key === pinned)) {
        const rest = order.filter((b) => b.key !== pinned);
        iterate(sys, rows, rest);
        if (rows.every((r) => holds(sys, r))) return 0;
      }
      const e = iterate(sys, rows, order);
      return rows.every((r) => holds(sys, r)) ? 0 : e;
    };
    let best = attempt();
    let poses = order.map((b) => b.m);
    if (best && retry) {
      // A poor start can trap the solver. Try the components turned around.
      outer: for (const b of order.slice(0, 6))
        for (const [axis, angle] of [["X", 90], ["Y", 90], ["Z", 90], ["X", 180], ["Y", 180], ["Z", 180]]) {
          const e = attempt(() => {
            const c = b.center;
            b.m = new M()
              .makeTranslation(c.x, c.y, c.z)
              .multiply(new M()["makeRotation" + axis](rad(angle)))
              .multiply(new M().makeTranslation(-c.x, -c.y, -c.z));
          });
          if (e < best) {
            best = e;
            poses = order.map((o) => o.m);
          }
          if (!best) break outer;
        }
    }
    if (best) {
      // Keep the placement and report the newest mates that do not fit.
      for (const b of order) b.m = new M();
      for (const r of blame(sys, rows, order)) failed.add(r.mate);
    } else order.forEach((b, i) => (b.m = poses[i]));
  }
  return { sys, failed: [...failed] };
}
const exact = (sys, row) => evaluateRow(sys, row).every((x) => Math.abs(x) < 1e-9);
// Add mates one at a time and leave out those that conflict with earlier ones.
function blame(sys, rows, order) {
  const kept = [],
    bad = [];
  for (const row of rows) {
    const before = order.map((b) => b.m);
    unflip(sys, [row]);
    iterate(sys, [...kept, row], order);
    if ([...kept, row].every((r) => holds(sys, r))) kept.push(row);
    else {
      order.forEach((b, i) => (b.m = before[i]));
      bad.push(row);
    }
  }
  return bad;
}

// Move the picked point toward the cursor while the mates keep holding.
export function dragMates(sys, key, grab, target) {
  const { list } = islands(sys);
  const island = list.find((i) => i.order.some((b) => b.key === key));
  if (!island) return false;
  const pull = {
    key,
    run: (m) => {
      const p = grab.clone().applyMatrix4(m).sub(target).multiplyScalar(0.03 / sys.L);
      return [p.x, p.y, p.z];
    },
  };
  return follow(sys, island, [pull]);
}
// Turn a component by an angle about its own center, as a right-button drag.
export function turnMates(sys, key, axis, angle) {
  const { list } = islands(sys);
  const island = list.find((i) => i.order.some((b) => b.key === key));
  if (!island) return false;
  const start = sys.bodies.get(key).m.clone().invert();
  const goal = axis.clone().multiplyScalar(angle);
  const pull = {
    key,
    run: (m) => {
      const q = new Q().setFromRotationMatrix(m.clone().multiply(start));
      const s = q.w < 0 ? -2 : 2;
      return [(q.x * s - goal.x) * 0.03, (q.y * s - goal.y) * 0.03, (q.z * s - goal.z) * 0.03];
    },
  };
  return follow(sys, island, [pull]);
}
// A motor sets the turn or travel of one component along an axis.
export function driveMates(sys, motors) {
  const extra = motors.map(({ key, axis, angle, distance }) => ({
    key,
    run: (m) => {
      if (distance != null) {
        const p = axis.o.clone().applyMatrix4(m).sub(axis.o).dot(axis.d);
        return [(p - distance) / sys.L];
      }
      let d = twist(m, axis.d) - angle;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      return [d];
    },
  }));
  const { list } = islands(sys);
  let ok = true;
  for (const island of list) {
    const mine = extra.filter((x) => island.order.some((b) => b.key === x.key));
    if (!mine.length) continue;
    const before = island.order.map((b) => b.m);
    iterate(sys, island.rows, island.order, mine, 30);
    const off = mine.some((x) => x.run(motionOf(sys, x.key)).some((v) => Math.abs(v) > 1e-4));
    if (off || !island.rows.every((r) => holds(sys, r))) {
      island.order.forEach((b, i) => (b.m = before[i]));
      ok = false;
    }
  }
  return ok;
}
function follow(sys, { rows, order }, extra) {
  const before = order.map((b) => b.m);
  iterate(sys, rows, order, extra, 12);
  if (rows.length) iterate(sys, rows, order, null, 12);
  if (rows.every((r) => holds(sys, r))) return true;
  order.forEach((b, i) => (b.m = before[i]));
  return false;
}

// Remaining freedom per component: 0 is fully defined, 6 is free.
export function freedom(doc) {
  const sys = mateSystem(doc);
  const out = new Map([...sys.bodies.values()].map((b) => [b.key, b.fixed ? 0 : 6]));
  for (const { rows, order } of islands(sys).list) {
    if (!rows.length) continue;
    const { J, n } = jacobian(sys, rows, order);
    const pivots = reduce(J, n);
    const fixed = new Set(pivots);
    const loose = [];
    for (let c = 0; c < n; c++) if (!fixed.has(c)) loose.push(c);
    order.forEach((b, i) => {
      const block = [];
      for (let k = i * 6; k < i * 6 + 6; k++) {
        const r = pivots.indexOf(k);
        block.push(Float64Array.from(loose, (c) => (r < 0 ? +(c === k) : -J[r][c])));
      }
      out.set(b.key, loose.length ? reduce(block, loose.length).length : 0);
    });
  }
  return out;
}

const tidy = (x) => {
  const r = Math.round(x * 1e7) / 1e7;
  return Object.is(r, -0) ? 0 : r;
};
const clean = (f) => {
  for (const k of ["x", "y", "z", "rx", "ry", "rz"]) if (f[k]) f[k] = tidy(f[k]);
  for (const op of f.ops || []) clean(op.item);
};
const unmoved = (m) => m.elements.every((x, i) => Math.abs(x - still.elements[i]) < (i > 11 ? 1e-7 : 1e-10));
// Write the solved motion into the document.
export function commitMotion(doc, sys) {
  let any = false;
  for (const b of sys.bodies.values()) {
    if (unmoved(b.m)) continue;
    any = true;
    const ids = new Set(b.items.map((f) => f.cadId).filter(Boolean));
    for (const f of b.items) {
      place(f, b.m);
      clean(f);
    }
    for (const mate of doc.mates || [])
      for (const ref of mate.refs)
        if (ids.has(ref.body)) {
          ref.matrix = b.m.clone().multiply(new M().fromArray(ref.matrix)).toArray();
          if (ref.face) ref.face = b.m.clone().multiply(new M().fromArray(ref.face)).toArray();
        }
  }
  return any;
}

// Runs after each edit. Conflicting mates are marked and the rest still hold.
export function settleMates(doc, options) {
  // Mates on deleted components go with them.
  if (doc.mates)
    doc.mates = doc.mates.filter((m) => m.refs.every((r) => !r.body || doc.items.some((f) => f.cadId === r.body)));
  if (!doc.mates?.length) return false;
  refreshShapes(doc);
  const { sys, failed } = solveMates(doc, options);
  for (const m of doc.mates) {
    const lost = m.refs.some((r) => r.lost);
    const error = lost
      ? "A face or edge of this mate no longer exists. Edit the mate and pick it again."
      : failed.includes(m)
        ? "This mate conflicts with the other mates or a fixed component."
        : null;
    if (error) m.error = error;
    else delete m.error;
  }
  return commitMotion(doc, sys);
}

// The component an edit placed by hand, which others should follow.
export function placedByHand(beforeText, doc) {
  const old = new Map(JSON.parse(beforeText).items.filter((f) => f.cadId).map((f) => [f.cadId, f]));
  const keys = new Set();
  for (const f of doc.items) {
    const was = old.get(f.cadId);
    if (was && ["x", "y", "z", "rx", "ry", "rz"].some((k) => (was[k] || 0) !== (f[k] || 0))) keys.add(rigidKey(f));
  }
  return keys.size === 1 ? [...keys][0] : undefined;
}
