import * as T from "three";

// Sketched bends and jogs: straight lines across the flat web along which
// the material beyond the line is bent. Lines are kept in the coordinates of
// the unbent web, so bends stay independent of each other.
const V = T.Vector3;
const rad = T.MathUtils.degToRad;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const foldPositions = ["Bend Centerline", "Material Inside", "Material Outside", "Bend Outside"];

// Everything about one fold: where its strip starts, how wide it is in the
// web, how long it is developed, and its path seen from the side.
export function foldSpec(f, fold, bendLength) {
  const t = f.thickness, r = fold.radius ?? f.radius, R = r + t / 2, a = rad(fold.angle);
  const ba = bendLength(f, { angle: fold.angle, radius: r, length: 1e6 });
  const [x1, y1, x2, y2] = fold.line;
  const w = new V(x2 - x1, y2 - y1, 0).normalize();
  const u = new V(w.y, -w.x, 0).multiplyScalar(fold.flipSide ? -1 : 1);
  const k = Math.tan(Math.min(a, Math.PI / 2) / 2);
  const start = new V(x1, y1, 0).dot(u) - [ba / 2, (r + t) * k, r * k, 0][fold.position || 0];
  const parts = [{ angle: a, length: ba }];
  if (fold.kind === "jog") {
    const rise = fold.offset + [0, t, -t][fold.measure || 0];
    const straight = (rise - 2 * R * (1 - Math.cos(a))) / Math.sin(a);
    need(straight >= -1e-9, "Increase the jog offset, or reduce the bend radius or jog angle.");
    if (straight > 1e-9) parts.push({ angle: 0, length: straight });
    parts.push({ angle: -a, length: ba });
  }
  const sign = fold.reverse ? -1 : 1;
  const at = (s) => {
    let x = 0, z = 0, theta = 0;
    for (const p of parts) {
      const part = Math.min(1, Math.max(0, s) / p.length);
      if (p.angle) {
        const next = theta + p.angle * part, c = Math.sign(p.angle) * R;
        x += c * (Math.sin(next) - Math.sin(theta));
        z += c * (Math.cos(theta) - Math.cos(next));
        theta = next;
      } else {
        x += Math.cos(theta) * p.length * part;
        z += Math.sin(theta) * p.length * part;
      }
      s -= p.length;
      if (s <= 0) break;
    }
    return { x, z: z * sign, theta: theta * sign };
  };
  const length = parts.reduce((n, p) => n + p.length, 0), end = at(length);
  const width = fold.kind === "jog" && fold.stretch ? end.x : length;
  // Places where the web is divided, and the ends of each bent piece.
  const cuts = [], zones = [start], centers = [];
  let s = 0;
  for (const p of parts) {
    const n = p.angle ? Math.ceil(T.MathUtils.radToDeg(Math.abs(p.angle)) / 5) : 1;
    for (let i = 0; i < n; i++) cuts.push(start + ((s + (p.length * i) / n) * width) / length);
    if (p.angle) centers.push({ x: start + ((s + p.length / 2) * width) / length, up: p.angle > 0 === sign > 0 });
    s += p.length;
    zones.push(start + (s * width) / length);
  }
  cuts.push(start + width);
  return { u, w, start, width, length, at, end, cuts, zones, centers, ba, angle: fold.angle };
}

// Folds further out are bent first and carried along by the inner ones.
function ordered(f, bendLength) {
  const list = (f.folds || []).map((fold, index) => ({ fold, index, s: foldSpec(f, fold, bendLength) }));
  const beyond = (a, b) => {
    const [x1, y1, x2, y2] = a.fold.line;
    return new V((x1 + x2) / 2, (y1 + y2) / 2, 0).dot(b.s.u) > b.s.start + b.s.width / 2;
  };
  const out = [], rest = list.slice();
  while (rest.length) {
    const k = rest.findIndex((a) => !rest.some((b) => b !== a && beyond(b, a)));
    need(k >= 0, "Two bends would move each other. Flip the fixed side of one of them.");
    out.push(...rest.splice(k, 1));
  }
  return out;
}
const isFlat = (f, fold) => f.flat || fold.unfolded;

// Move a point of the web. `origin` is where it lies in the unbent web.
function mover(f, bendLength, always) {
  const list = ordered(f, bendLength).map(({ fold, s }) => {
    const flat = always || isFlat(f, fold);
    const extra = s.length - s.width, { end } = s;
    const shift = flat
      ? new T.Matrix4().makeTranslation(...s.u.clone().multiplyScalar(extra))
      : (() => {
          const z = new V(0, 0, 1), c = Math.cos(end.theta), n = Math.sin(end.theta);
          const x2 = s.u.clone().multiplyScalar(c).addScaledVector(z, n), z2 = s.u.clone().multiplyScalar(-n).addScaledVector(z, c);
          const from = new T.Matrix4().makeBasis(s.u, s.w, z).setPosition(s.u.clone().multiplyScalar(s.start + s.width));
          const to = new T.Matrix4().makeBasis(x2, s.w, z2).setPosition(s.u.clone().multiplyScalar(s.start + end.x).addScaledVector(z, end.z));
          // The two bases share the line direction, so this is a rigid move.
          return to.multiply(from.invert());
        })();
    return { s, flat, shift };
  });
  return (origin, strict = true) => {
    const p = origin.clone();
    for (const { s, flat, shift } of list) {
      const x = origin.dot(s.u) - s.start;
      if (x <= 1e-9) continue;
      if (x >= s.width - 1e-9) {
        p.applyMatrix4(shift);
        continue;
      }
      need(!strict || Math.abs(origin.z) <= f.thickness / 2 + 1e-6, "The bend line crosses a flange. Move the line or remove the flange.");
      const q = s.at((x * s.length) / s.width);
      if (flat) p.addScaledVector(s.u, (x * s.length) / s.width - x);
      else {
        const h = origin.z;
        p.addScaledVector(s.u, q.x - h * Math.sin(q.theta) - x);
        p.z = q.z + h * Math.cos(q.theta);
      }
    }
    return p;
  };
}
export const foldPoint = (f, p, bendLength) => (f.folds?.length ? mover(f, bendLength)(p, false) : p.clone());

// Divide convex faces at x = value along a direction. Shared edges are cut at
// the same point from both sides. Pieces stay whole until every cut is made,
// so the number of triangles grows with the cuts and not with their square.
function divide(ring, u, value, out) {
  let over = false, under = false;
  const d = ring.map((p) => {
    const x = p.dot(u) - value;
    if (x >= 1e-7) over = true;
    else if (x <= -1e-7) under = true;
    return Math.abs(x) < 1e-7 ? 0 : x;
  });
  if (!over || !under) return out.push(ring);
  const before = (a, b) => a.x - b.x || a.y - b.y || a.z - b.z;
  const cross = (i, j) => {
    if (before(ring[i], ring[j]) > 0) [i, j] = [j, i];
    return ring[i].clone().lerp(ring[j], d[i] / (d[i] - d[j]));
  };
  const sides = [[], []];
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    if (d[i] >= 0) sides[0].push(ring[i]);
    if (d[i] <= 0) sides[1].push(ring[i]);
    if (d[i] * d[j] < 0) {
      const p = cross(i, j);
      sides[0].push(p);
      sides[1].push(p);
    }
  }
  out.push(...sides);
}
// Bend a flat sheet given as loose triangles with the end of each face.
export function foldTriangles(f, vertices, ends, bendLength) {
  const folds = ordered(f, bendLength);
  const move = mover(f, bendLength), points = [], faces = [];
  let from = 0;
  for (const end of ends) {
    let list = [];
    for (let i = from; i < end; i++) list.push(vertices.slice(3 * i, 3 * i + 3));
    from = end;
    for (const { s } of folds)
      for (const x of s.cuts) {
        const next = [];
        for (const t of list) divide(t, s.u, x, next);
        list = next;
      }
    // A face that crosses a bend becomes one face per straight or bent piece.
    const groups = new Map();
    for (const t of list) {
      const c = t.reduce((sum, p) => sum.add(p), new V()).divideScalar(t.length);
      const key = folds.map(({ s }) => s.zones.filter((z) => c.dot(s.u) > z).length).join();
      if (!groups.has(key)) groups.set(key, []);
      for (let i = 2; i < t.length; i++) groups.get(key).push([t[0], t[i - 1], t[i]]);
    }
    for (const group of groups.values()) {
      for (const t of group) points.push(...t.map((p) => move(p)));
      faces.push(points.length / 3);
    }
  }
  return { points, ends: faces };
}

// The flat pattern of an outline, with the center line of every bend.
export function foldLayout(f, { perimeter, holes, bends }, bendLength) {
  const folds = ordered(f, bendLength), move = mover(f, bendLength, true);
  const loopAt = (loop) => {
    let ring = loop;
    for (const { s } of folds)
      for (const x of [s.start, s.start + s.width]) {
        const next = [];
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % ring.length], a = p.dot(s.u) - x, b = q.dot(s.u) - x;
          next.push(p);
          if (a * b < -1e-14) next.push(p.clone().lerp(q, a / (a - b)));
        });
        ring = next;
      }
    return ring.map((p) => move(new V(p.x, p.y, 0), false));
  };
  const lines = bends.map((b) => ({ ...b, a: move(b.a, false), b: move(b.b, false) }));
  for (const { fold, index, s } of folds)
    for (const { x, up } of s.centers) {
      const hits = [];
      for (const loop of [perimeter, ...holes])
        loop.forEach((p, i) => {
          const q = loop[(i + 1) % loop.length], a = p.x * s.u.x + p.y * s.u.y - x, b = q.x * s.u.x + q.y * s.u.y - x;
          if (a > 0 === b > 0) return;
          const k = a / (a - b);
          hits.push((p.x + (q.x - p.x) * k) * s.w.x + (p.y + (q.y - p.y) * k) * s.w.y);
        });
      need(hits.length, "The bend line does not cross the sheet.");
      hits.sort((a, b) => a - b);
      const at = (y) => move(s.u.clone().multiplyScalar(x).addScaledVector(s.w, y), false);
      for (let i = 0; i + 1 < hits.length; i += 2) lines.push({ fold: index, a: at(hits[i]), b: at(hits[i + 1]), up, ba: i ? 0 : s.ba, angle: fold.angle });
    }
  return { perimeter: loopAt(perimeter), holes: holes.map((h) => loopAt(h.map((p) => new V(p.x, p.y, 0)))), bends: lines };
}

// Where a point lies along a run of bends and straights that starts at the
// origin in the x direction: developed length, height off the middle of the
// sheet, and how far it is from being on the sheet at all.
export function alongStrip(parts, x, z, t) {
  let x0 = 0, z0 = 0, theta = 0, s0 = 0, best = null;
  const offer = (s, h, off, mid) => {
    const miss = Math.max(off, Math.abs(h) - t / 2, 0);
    if (!best || miss < best.miss - 1e-9) best = { s, h, miss, mid };
  };
  for (const p of parts) {
    if (p.angle) {
      const k = Math.sign(p.angle), cx = x0 - k * p.R * Math.sin(theta), cz = z0 + k * p.R * Math.cos(theta);
      const dx = x - cx, dz = z - cz, rho = Math.hypot(dx, dz);
      let turn = Math.atan2(k * dx, -k * dz) - theta;
      const mid = p.angle / 2;
      while (turn - mid > Math.PI) turn -= 2 * Math.PI;
      while (turn - mid < -Math.PI) turn += 2 * Math.PI;
      const f = turn / p.angle, over = Math.max(0, -f, f - 1) * Math.abs(p.angle) * p.R;
      offer(s0 + p.length * Math.min(1, Math.max(0, f)), k * (p.R - rho), over, cx + k * p.R * Math.sin(theta + turn));
      const next = theta + p.angle;
      x0 = cx + k * p.R * Math.sin(next);
      z0 = cz - k * p.R * Math.cos(next);
      theta = next;
    } else {
      const c = Math.cos(theta), n = Math.sin(theta), at = (x - x0) * c + (z - z0) * n;
      offer(s0 + Math.min(p.length, Math.max(0, at)), -(x - x0) * n + (z - z0) * c, Math.max(0, -at, at - p.length), x0 + at * c);
      x0 += p.length * c;
      z0 += p.length * n;
    }
    s0 += p.length;
  }
  return best;
}
// Undo the folds of a point. A point can belong to either side of a fold, so
// every reading is returned with its distance from the sheet.
export function unfoldPoint(f, point, bendLength) {
  let list = [{ p: point, miss: 0 }];
  for (const { fold, s } of ordered(f, bendLength).reverse()) {
    const R = (fold.radius ?? f.radius) + f.thickness / 2, a = rad(fold.angle), k = fold.reverse ? -1 : 1;
    const jog = fold.kind === "jog", straight = s.length - s.ba * (jog ? 2 : 1);
    const parts = [{ angle: a * k, R, length: s.ba }, ...(jog ? [...(straight > 1e-9 ? [{ angle: 0, length: straight }] : []), { angle: -a * k, R, length: s.ba }] : [])];
    const far = s.end, out = [];
    for (const { p, miss } of list) {
      const x = p.dot(s.u) - s.start;
      out.push({ p, miss: Math.max(miss, x) });
      const zone = alongStrip(parts, x, p.z, f.thickness);
      out.push({ p: p.clone().addScaledVector(s.u, (zone.s * s.width) / s.length - x).setZ(zone.h), miss: Math.max(miss, zone.miss) });
      const c = Math.cos(far.theta), n = Math.sin(far.theta), dx = x - far.x, dz = p.z - far.z;
      const at = dx * c + dz * n;
      out.push({ p: p.clone().addScaledVector(s.u, s.width + at - x).setZ(-dx * n + dz * c), miss: Math.max(miss, -at) });
    }
    list = out.filter((q) => q.miss < 0.5);
    if (!list.length) list = [out.reduce((a, b) => (b.miss < a.miss ? b : a))];
  }
  return list;
}
export const flatPoint = (f, bendLength) => (f.folds?.length ? ((m) => (p) => m(p, false))(mover(f, bendLength, true)) : (p) => p.clone());
