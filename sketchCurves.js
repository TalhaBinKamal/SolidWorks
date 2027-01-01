import * as T from "three";
import { arcGeometry } from "./dimensions";
import { constructForm, formCurve, lawEntity, formPart, sweepFrom, toBezier } from "./curveForms";

const tau = 2 * Math.PI,
  eps = 1e-6;
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
const cross = (u, v) => u[0] * v[1] - u[1] * v[0];
const polar = (a, r, t) => add(a, [Math.cos(t), Math.sin(t)], r);
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const unit = (a, b) => sub(b, a).map((x) => x / distance(a, b));
const normal = ([x, y]) => [-y, x];
const seq = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
export const segment = (a, b, kind = "line") => ({
  kind,
  x1: a[0],
  y1: a[1],
  x2: b[0],
  y2: b[1],
});
export function arc(a, r, start, delta) {
  const end = polar(a, r, start + delta),
    mid = polar(a, r, start + delta / 2);
  return { ...segment(polar(a, r, start), end, "arc"), x3: mid[0], y3: mid[1] };
}
function splineCurve(e) {
  if (e.form) {
    const { at } = formCurve(e);
    const getPoint = (t) => new T.Vector3(...at(t), 0);
    return { getPoint, getPoints: (n) => seq(n, getPoint) };
  }
  return new T.CatmullRomCurve3(
    e.controls.map(([x, y]) => new T.Vector3(x, y, 0)),
    !!e.closed,
  );
}

function ellipseCurve(e) {
  const [a, b, c] = e.controls.map(([x, y]) => new T.Vector2(x, y));
  const u = b.sub(a),
    v = c.sub(a);
  const getPoint = (t) =>
    a
      .clone()
      .addScaledVector(u, Math.cos(t * tau))
      .addScaledVector(v, Math.sin(t * tau));
  return { getPoint, getPoints: (n) => seq(n, getPoint) };
}

// A constant normal offset of an ellipse or cubic generally needs a new
// spline. Sample the normal field and fit extra points at tight bends.
export function offsetSpline(e, d) {
  const ellipse = e.kind === "ellipse";
  const closed = ellipse || !!e.closed;
  const spans = ellipse ? 4 : e.form ? formCurve(e).spans : e.controls.length - (closed ? 0 : 1);
  if (spans < (closed ? 3 : 1) || !Number.isFinite(d) || !d)
    throw Error("Choose a valid curve and a nonzero distance.");
  const curve = ellipse ? ellipseCurve(e) : splineCurve(e);
  const side =
    closed && T.ShapeUtils.area(curve.getPoints(spans * 8)) > 0 ? -1 : 1;
  const fail = () => {
    throw Error(
      "The offset folds or crosses itself. Reduce the distance or reverse direction.",
    );
  };
  const samples = [];
  let prev;
  const steps = Math.max(8, Math.ceil(240 / spans));
  const count = steps * spans;
  const h = 0.0001 / spans;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = curve.getPoint(t);
    const a = curve.getPoint(closed && t === 0 ? 1 - h : Math.max(0, t - h));
    const b = curve.getPoint(closed && t === 1 ? h : Math.min(1, t + h));
    const tangent = b.sub(a).normalize();
    if (!tangent.lengthSq()) fail();
    const q = new T.Vector2(
      p.x - side * d * tangent.y,
      p.y + side * d * tangent.x,
    );
    if (prev) {
      const step = q.clone().sub(samples.at(-1));
      if (step.x * (p.x - prev.x) + step.y * (p.y - prev.y) <= 0) fail();
    }
    samples.push(q);
    prev = p;
  }

  // Subdivide where a chord misses the offset by more than 0.01 mm.
  const controls = [samples[0]];
  const refine = (i, j) => {
    const a = samples[i],
      b = samples[j];
    const chord = b.clone().sub(a);
    let max = 0.01,
      split;
    for (let k = i + 1; k < j; k++) {
      const v = samples[k].clone().sub(a);
      const t = T.MathUtils.clamp(v.dot(chord) / (chord.lengthSq() || 1), 0, 1);
      const error = v.addScaledVector(chord, -t).length();
      if (error > max) {
        max = error;
        split = k;
      }
    }
    if (split) {
      refine(i, split);
      refine(split, j);
    } else controls.push(b);
  };
  for (let i = 0; i < count; i += steps) refine(i, i + steps);
  const orientation = (a, b, p) =>
    (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  for (let i = 1; i < controls.length; i++) {
    const a = controls[i - 1],
      b = controls[i];
    for (let j = i + 2; j < controls.length; j++) {
      if (closed && i === 1 && j === controls.length - 1) continue;
      const c = controls[j - 1],
        f = controls[j];
      if (
        orientation(a, b, c) * orientation(a, b, f) < 0 &&
        orientation(c, f, a) * orientation(c, f, b) < 0
      )
        fail();
    }
  }
  if (closed) controls.pop();
  return {
    kind: "spline",
    closed,
    controls: controls.map((p) => p.toArray()),
    fitted: true,
  };
}

export function trace(e) {
  if (e.kind === "point") return [[e.cx, e.cy]];
  if (e.kind === "circle")
    return seq(96, (t) => polar([e.cx, e.cy], e.r, t * tau));
  if (e.kind === "arc") {
    const g = arcGeometry(e);
    if (g)
      return seq(
        Math.max(6, Math.ceil((Math.abs(g.delta) * 96) / tau - 1e-9)),
        (t) => polar(g.a, g.r, g.start + t * g.delta),
      );
  }
  if (e.kind === "ellipse")
    return ellipseCurve(e)
      .getPoints(96)
      .map((p) => p.toArray());
  if (e.kind === "spline") {
    if (e.form) return seq(Math.max(24, (e.form === "law" && e.law.type !== "ellipse" ? 12 : 32) * formCurve(e).spans), formCurve(e).at);
    return splineCurve(e)
      .getPoints(Math.max(16, (e.fitted ? 4 : 16) * e.controls.length))
      .map((p) => [p.x, p.y]);
  }
  if (e.kind === "polygon") return [...e.points, e.points[0]];
  const a = [e.x1, e.y1],
    b = [e.x2, e.y2];
  if (e.kind === "rect") return [a, [e.x2, e.y1], b, [e.x1, e.y2], a];
  if (e.kind === "slot") {
    const t = angle(a, b);
    const half = (p, t) => seq(48, (u) => polar(p, e.r, t + Math.PI * u));
    const start = half(a, t + Math.PI / 2);
    return [...start, ...half(b, t - Math.PI / 2), start[0]];
  }
  return [a, b];
}
// Offset straight contours using the intersections of adjacent parallel
// edges. Reject collapsed mitres instead of generating inverted segments.
export function offsetChain(points, d, closed = true) {
  const pts = points.map((p) => new T.Vector2(...p));
  const side = closed && T.ShapeUtils.area(pts) > 0 ? -1 : 1;
  const dirs = pts
    .slice(closed ? 0 : 1)
    .map((_, i) => pts[(i + 1) % pts.length].clone().sub(pts[i]).normalize());
  const normals = dirs.map((dir) =>
    new T.Vector2(-dir.y, dir.x).multiplyScalar(side),
  );
  const out = pts.map((p, i) => {
    const a = normals[i - 1] || (closed ? normals.at(-1) : normals[0]);
    const b = normals[i] || normals.at(-1);
    if (1 + a.dot(b) < 1e-6) throw Error("Cannot offset a reversing corner.");
    return p.clone().addScaledVector(a.clone().add(b), d / (1 + a.dot(b)));
  });
  if (
    dirs.some(
      (u, i) => out[(i + 1) % out.length].clone().sub(out[i]).dot(u) < 1e-6,
    )
  )
    throw Error("Reduce the offset to keep each edge.");
  return out.map((p) => p.toArray());
}

export const sketchTools = {
  "Midpoint Line": ["Midpoint", "End"],
  Point: ["Position"],
  "3 Point Corner Rectangle": ["First corner", "End of side", "Opposite side"],
  "3 Point Center Rectangle": ["Center", "Midpoint of side", "Corner"],
  Parallelogram: ["First corner", "End of side", "Third corner"],
  "Perimeter Circle": ["First point", "Second point", "Third point"],
  "3 Point Arc": ["Start", "End", "Point on arc"],
  "Centerpoint Arc": ["Center", "Start", "End direction"],
  "Tangent Arc": ["Line or arc endpoint", "End"],
  Ellipse: ["Center", "First radius", "Second radius"],
  "Partial Ellipse": ["Center", "First radius", "Second radius and start", "End direction"],
  Parabola: ["Focus", "Apex", "Start", "End"],
  "Jog Line": ["Point on a line", "Opposite corner of the jog"],
  Conic: ["Start", "End", "Top vertex", "Bulge (rho)"],
  Spline: [
    "Fit points · Enter or double-click to finish · Click the start to close",
  ],
  "Straight Slot": ["Start center", "End center", "Width"],
  "Centerpoint Straight Slot": ["Midpoint", "End center", "Width"],
  "3 Point Arc Slot": ["Start", "End", "Point on arc", "Width"],
  "Centerpoint Arc Slot": ["Center", "Start", "End direction", "Width"],
  "Regular Polygon": ["Center", "Vertex"],
};
export function construct(tool, p, sk, closed = false, sides = 6) {
  const [a, b, c, d] = p;
  const fail = (msg) => {
    throw Error(msg);
  };
  if (tool === "Point") return { kind: "point", cx: a[0], cy: a[1] };
  if (!b || distance(a, b) < eps) fail("Pick distinct points.");
  if (tool === "Spline") return { kind: "spline", controls: p, closed };
  if (tool === "Midpoint Line") return segment(add(a, sub(a, b)), b);
  if (constructForm[tool]) return constructForm[tool](p);
  const u = unit(a, b),
    v = normal(u),
    r = distance(a, b);
  const polygon = (points, form) => ({
    kind: "polygon",
    points,
    ...(form && { form }),
  });
  if (tool === "Regular Polygon")
    return polygon(
      seq(sides, (t) => polar(a, r, angle(a, b) + t * tau)).slice(0, -1),
      "regular",
    );
  if (tool === "Tangent Arc") {
    let tangent;
    for (const e of sk?.entities || []) {
      if (!["line", "arc", "centerline"].includes(e.kind)) continue;
      for (const [end, other, k] of [
        [[e.x1, e.y1], [e.x2, e.y2], -1],
        [[e.x2, e.y2], [e.x1, e.y1], 1],
      ]) {
        if (distance(end, a) > eps) continue;
        const g = e.kind === "arc" && arcGeometry(e);
        tangent = g
          ? normal(unit(g.a, a)).map((x) => x * k * Math.sign(g.delta))
          : unit(other, end);
      }
    }
    if (!tangent) fail("Snap to the end of a line or arc.");
    const h = 2 * cross(tangent, sub(b, a));
    if (Math.abs(h) < eps) fail("Move the end off the tangent.");
    const center = add(a, normal(tangent), (r * r) / h);
    const t = angle(center, a),
      delta = angle(center, b) - t;
    return arc(
      center,
      distance(center, a),
      t,
      delta * h < 0 ? delta + Math.sign(h) * tau : delta,
    );
  }
  if (!c) fail("Pick the next point.");
  const w = cross(u, sub(c, a));
  if (tool.includes("Straight Slot")) {
    if (Math.abs(w) < 0.01) fail("Pick a nonzero slot width.");
    return {
      ...segment(
        tool.startsWith("Centerpoint") ? add(a, sub(a, b)) : a,
        b,
        "slot",
      ),
      r: Math.abs(w),
    };
  }
  if (
    tool.includes("Rectangle") ||
    tool === "Parallelogram" ||
    tool === "Ellipse"
  ) {
    if (Math.abs(w) < 0.001) fail("Pick a nonzero height.");
    if (tool === "Ellipse")
      return { kind: "ellipse", controls: [a, b, add(a, v, w)] };
    const shift = tool === "Parallelogram" ? sub(c, b) : v.map((x) => x * w);
    if (tool === "3 Point Center Rectangle") {
      const q = add(a, sub(a, b));
      return polygon([
        add(q, shift, -1),
        add(b, shift, -1),
        add(b, shift),
        add(q, shift),
      ], "rectangle");
    }
    return polygon(
      [a, b, add(b, shift), add(a, shift)],
      tool === "Parallelogram" ? "parallelogram" : "rectangle",
    );
  }
  const delta = tool.startsWith("Centerpoint") ? sweepFrom(b, angle(a, b), angle(a, c)) : 0;
  const g = tool.startsWith("Centerpoint")
    ? { a, r, start: angle(a, b), delta }
    : arcGeometry({ ...segment(a, b), x3: c[0], y3: c[1] });
  if (!g || Math.abs(g.delta) < eps || distance(a, c) < eps)
    fail("Choose three distinct points defining a curve.");
  if (tool === "Perimeter Circle")
    return { kind: "circle", cx: g.a[0], cy: g.a[1], r: g.r };
  if (!tool.endsWith("Slot")) return arc(g.a, g.r, g.start, g.delta);
  if (!d) return arc(g.a, g.r, g.start, g.delta);
  const thickness = Math.abs(distance(g.a, d) - g.r);
  if (thickness < 0.01 || thickness >= g.r)
    fail("Choose a half width smaller than the arc radius.");
  const path = (rad) => seq(96, (t) => polar(g.a, rad, g.start + t * g.delta));
  const end = g.start + g.delta,
    sign = Math.sign(g.delta);
  const cap = (t, s) =>
    seq(32, (x) =>
      polar(polar(g.a, g.r, t), thickness, t + s + sign * x * Math.PI),
    ).slice(1, -1);
  if (
    Math.abs(g.delta) > Math.PI &&
    distance(path(g.r)[0], path(g.r).at(-1)) <= 2 * thickness
  )
    fail("Reduce the slot width to separate its ends.");
  return polygon([
    ...path(g.r + thickness),
    ...cap(end, 0),
    ...path(g.r - thickness).reverse(),
    ...cap(g.start, Math.PI),
  ]);
}

// Parameterize the picked edge so only the interval between intersections
// is removed. Keep the surviving circular portions as dimensionable arcs.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const wrap = (t) => ((t % tau) + tau) % tau;
// Refit an open stretch of a smooth curve. Dense points keep it within a
// thousandth of a millimeter, and both ends land exactly on the curve.
function curvePiece(at, t, u) {
  let controls;
  for (let n = 16; n <= 256; n *= 2) {
    controls = seq(n, (k) => at(t + (u - t) * k));
    const fit = splineCurve({ controls });
    const fine = seq(n * 8, (k) => at(t + (u - t) * k));
    const off = Math.max(
      ...seq(n * 2, (k) => k).map((k) => {
        const q = fit.getPoint(k),
          p = [q.x, q.y];
        let best = Infinity;
        for (let i = 1; i < fine.length; i++) {
          const a = fine[i - 1],
            v = sub(fine[i], a);
          const s = T.MathUtils.clamp(
            dot(sub(p, a), v) / (dot(v, v) || 1),
            0,
            1,
          );
          best = Math.min(best, distance(p, add(a, v, s)));
        }
        return best;
      }),
    );
    if (off < 1e-3) break;
  }
  return { kind: "spline", closed: false, fitted: true, controls };
}
// A trimmed ellipse stays an ellipse, with a start and an end.
function ellipsePart(e, t, u) {
  const [c, a, b] = e.controls, p = sub(a, c), q = sub(b, c), rx = Math.hypot(...p), ry = Math.hypot(...q);
  return lawEntity({ type: "ellipse", rx, ry, start: tau * t, delta: tau * (u - t) }, ([x, y]) => add(add(c, p, x / rx), q, y / ry));
}
const isCurve = (e) => e.kind === "ellipse" || e.kind === "spline";
function smoothEdge(e) {
  const curve = e.kind === "ellipse" ? ellipseCurve(e) : splineCurve(e);
  const closed = e.kind === "ellipse" || !!e.closed;
  const at = (t) => {
    const p = curve.getPoint(
      closed ? t - Math.floor(t) : T.MathUtils.clamp(t, 0, 1),
    );
    return [p.x, p.y];
  };
  const count = Math.max(200, 8 * (e.controls?.length || 0));
  const samples = seq(count, at);
  // Nearest parameter: coarse search, then shrink the interval.
  const param = (p) => {
    let best = 0;
    samples.forEach((q, i) => {
      if (distance(p, q) < distance(p, samples[best])) best = i;
    });
    let lo = (best - 1) / count,
      hi = (best + 1) / count;
    if (!closed) {
      lo = Math.max(0, lo);
      hi = Math.min(1, hi);
    }
    for (let i = 0; i < 80; i++) {
      const a = lo + (hi - lo) / 3,
        b = hi - (hi - lo) / 3;
      if (distance(p, at(a)) < distance(p, at(b))) hi = b;
      else lo = a;
    }
    const t = (lo + hi) / 2;
    return closed ? t - Math.floor(t) : t;
  };
  return {
    smooth: true,
    closed,
    samples,
    at,
    param,
    part: (t, u) => {
      if (e.kind === "ellipse") return ellipsePart(e, t, u);
      if (e.form) return formPart(e, t, u);
      if (e.fitted || closed) return curvePiece(at, t, u);
      return formPart({ form: "bezier", controls: toBezier(at, e.controls.length - 1) }, t, u);
    },
    // Continue straight along the end direction to the nearest boundary.
    extend(atStart, boundaries) {
      if (e.form && e.form !== "bezier") {
        // A curve with a rule carries on along itself.
        const { at: on, spans } = formCurve(e), top = e.law?.type === "ellipse" ? tau / Math.abs(e.law.delta) - 1 : e.form === "conic" ? 0.45 : 2;
        const n = Math.max(200, Math.ceil(spans * top) * 8), walk = (k) => on(atStart ? -k * top : 1 + k * top);
        const tail = { smooth: true, samples: seq(n, walk), at: walk };
        let low = Infinity;
        for (const m of boundaries)
          for (const q of intersections(tail, m)) {
            const u = m.param(q);
            if (u < -eps || u > 1 + eps) continue;
            const i = tail.samples.reduce((a, s, k) => (distance(s, q) < distance(tail.samples[a], q) ? k : a), 0);
            let lo = Math.max(0, i - 1) / n, hi = Math.min(n, i + 1) / n;
            for (let k = 0; k < 80; k++) {
              const x = lo + (hi - lo) / 3, y = hi - (hi - lo) / 3;
              if (distance(q, walk(x)) < distance(q, walk(y))) hi = y; else lo = x;
            }
            if (lo * top > 1e-6) low = Math.min(low, lo * top);
          }
        if (low === Infinity) throw Error("No intersecting boundary in that direction.");
        return atStart ? formPart(e, -low, 1) : formPart(e, 0, 1 + low);
      }
      const end = atStart ? 0 : 1,
        p = at(end),
        inner = at(atStart ? 1e-5 : 1 - 1e-5);
      // A spline leaves its end along the line to the neighbouring point.
      const speed = distance(p, inner) / 1e-5;
      const beside = e.controls.at(atStart ? 1 : -2);
      const v = unit(beside, p).map((x) => x * speed);
      const ray = edge(segment(p, add(p, v)));
      let reach = Infinity;
      for (const m of boundaries)
        for (const q of intersections(ray, m)) {
          const u = m.param(q);
          if (u < -eps || u > 1 + eps) continue;
          const s = ray.param(q);
          if (s * Math.hypot(...v) > eps) reach = Math.min(reach, s);
        }
      if (reach === Infinity)
        throw Error("No intersecting boundary in that direction.");
      if (!e.fitted) {
        // Keep the points and add one where the curve meets the boundary.
        const list = e.form ? e.controls : toBezier(at, e.controls.length - 1);
        const tip = add(p, v, reach), rest = [1, 2].map((k) => add(p, v, (reach * k) / 3));
        return { kind: "spline", form: "bezier", closed: false, controls: atStart ? [tip, rest[1], rest[0], ...list] : [...list, ...rest, tip] };
      }
      const along = (t) =>
        t < 0 ? add(at(0), v, -t) : t > 1 ? add(at(1), v, t - 1) : at(t);
      return atStart
        ? curvePiece(along, -reach, 1)
        : curvePiece(along, 0, 1 + reach);
    },
  };
}
function smoothIntersections(l, m) {
  const n = l.samples.length - 1,
    found = [];
  const keep = (p) => {
    if (!found.some((q) => distance(p, q) < 1e-5)) found.push(p);
  };
  if (!m.smooth) {
    // Signed distance to the infinite line or full circle.
    const f = m.g
      ? (p) => distance(p, m.g.a) - m.g.r
      : (p) => cross(m.d, sub(p, m.a)) / Math.hypot(...m.d);
    for (let i = 0; i < n; i++) {
      let lo = i / n,
        hi = (i + 1) / n,
        a = f(l.samples[i]);
      const b = f(l.samples[i + 1]);
      if (Math.abs(a) < 1e-9) {
        keep(l.samples[i]);
        continue;
      }
      if (Math.abs(b) < 1e-9) {
        keep(l.samples[i + 1]);
        continue;
      }
      if (a * b > 0) continue;
      for (let k = 0; k < 60; k++) {
        const t = (lo + hi) / 2,
          v = f(l.at(t));
        if (v * a > 0) {
          lo = t;
          a = v;
        } else hi = t;
      }
      keep(l.at((lo + hi) / 2));
    }
    return found;
  }
  const k = m.samples.length - 1;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < k; j++) {
      const a = l.samples[i],
        c = m.samples[j],
        u = sub(l.samples[i + 1], a),
        v = sub(m.samples[j + 1], c),
        det = cross(u, v);
      if (Math.abs(det) < 1e-14) continue;
      let s = cross(sub(c, a), v) / det,
        t = cross(sub(c, a), u) / det;
      if (s < -0.01 || s > 1.01 || t < -0.01 || t > 1.01) continue;
      s = (i + s) / n;
      t = (j + t) / k;
      for (let step = 0; step < 12; step++) {
        const p = l.at(s),
          q = m.at(t),
          h = 1e-6;
        const du = sub(l.at(s + h), l.at(s - h)).map((x) => x / (2 * h)),
          dv = sub(m.at(t + h), m.at(t - h)).map((x) => x / (2 * h)),
          e = cross(du, dv);
        if (Math.abs(e) < 1e-9) break;
        const r = sub(q, p);
        s += cross(r, dv) / e;
        t += cross(r, du) / e;
      }
      if (distance(l.at(s), m.at(t)) < 1e-6) keep(l.at(s));
    }
  return found;
}

function edge(e) {
  if (isCurve(e)) return smoothEdge(e);
  const g =
    e.kind === "circle"
      ? { a: [e.cx, e.cy], r: e.r, start: 0, delta: tau }
      : e.kind === "arc" && arcGeometry(e);
  if (g)
    return {
      g,
      at: (t) => polar(g.a, g.r, g.start + g.delta * t),
      param: (p) => {
        const raw = wrap((angle(g.a, p) - g.start) * Math.sign(g.delta));
        return (tau - raw < eps ? 0 : raw) / Math.abs(g.delta);
      },
      part: (t, u) => arc(g.a, g.r, g.start + g.delta * t, g.delta * (u - t)),
    };
  const a = [e.x1, e.y1],
    d = sub([e.x2, e.y2], a);
  const at = (t) => add(a, d, t);
  return {
    a,
    d,
    at,
    param: (p) => dot(sub(p, a), d) / dot(d, d),
    part: (t, u) => segment(at(t), at(u), e.kind),
  };
}
function intersections(l, m) {
  if (l.smooth) return smoothIntersections(l, m);
  if (m.smooth) return smoothIntersections(m, l);
  if (!l.g && !m.g) {
    const det = cross(l.d, m.d);
    return Math.abs(det) < eps ? [] : [l.at(cross(sub(m.a, l.a), m.d) / det)];
  }
  if (!l.g) return intersections(m, l);
  const { a, r } = l.g;
  if (!m.g) {
    const t = m.param(a),
      q = m.at(t),
      hh = r * r - distance(q, a) ** 2;
    if (hh < -eps) return [];
    const dt = Math.sqrt(Math.max(0, hh) / dot(m.d, m.d));
    return [m.at(t - dt), m.at(t + dt)];
  }
  const d = distance(a, m.g.a);
  if (d < eps) return [];
  const x = (r * r - m.g.r * m.g.r + d * d) / (2 * d),
    hh = r * r - x * x;
  if (hh < -eps) return [];
  const u = unit(a, m.g.a),
    p = add(a, u, x),
    v = normal(u);
  return [1, -1].map((k) => add(p, v, k * Math.sqrt(Math.max(0, hh))));
}
function edges(e) {
  if (["circle", "line", "centerline", "arc"].includes(e.kind) || isCurve(e))
    return [e];
  // Slots and rounded rectangles keep true arcs when they are cut.
  if (e.kind === "slot") {
    const a = [e.x1, e.y1],
      b = [e.x2, e.y2],
      n = normal(unit(a, b)),
      t = angle(a, b);
    return [
      segment(add(a, n, -e.r), add(b, n, -e.r)),
      arc(b, e.r, t - Math.PI / 2, Math.PI),
      segment(add(b, n, e.r), add(a, n, e.r)),
      arc(a, e.r, t + Math.PI / 2, Math.PI),
    ];
  }
  if (e.kind === "rect" && e.fillets?.[0]) {
    const [x, X] = [e.x1, e.x2].sort((u, v) => u - v),
      [y, Y] = [e.y1, e.y2].sort((u, v) => u - v);
    const r = Math.min(e.fillets[0], (X - x) * 0.45, (Y - y) * 0.45),
      q = Math.PI / 2;
    return [
      segment([x + r, y], [X - r, y]),
      arc([X - r, y + r], r, -q, q),
      segment([X, y + r], [X, Y - r]),
      arc([X - r, Y - r], r, 0, q),
      segment([X - r, Y], [x + r, Y]),
      arc([x + r, Y - r], r, q, q),
      segment([x, Y - r], [x, y + r]),
      arc([x + r, y + r], r, 2 * q, q),
    ];
  }
  const pts = trace(e);
  return pts.slice(1).map((p, i) => segment(pts[i], p));
}
export function editEdge(e, pt, entities, action) {
  const parts = edges(e);
  if (!parts.length) return [];
  if (
    !["circle", "line", "centerline", "rect", "polygon", "arc", "slot"].includes(
      e.kind,
    ) &&
    !isCurve(e)
  )
    throw Error("This entity cannot be cut.");
  const gap = (s) => {
    const l = edge(s);
    return distance(l.at(T.MathUtils.clamp(l.param(pt), 0, 1)), pt);
  };
  const pick = parts.reduce((a, b) => (gap(a) < gap(b) ? a : b));
  const l = edge(pick),
    t = l.param(pt),
    hits = [];
  const others = parts.filter((s) => s !== pick);
  if (action === "Split Entities") {
    if (pick.kind === "circle" || l.closed)
      return [l.part(t, t + 0.5), l.part(t + 0.5, t + 1)];
    if (!(t > eps && t < 1 - eps)) throw Error("Click inside the segment.");
    return [...others, l.part(0, t), l.part(t, 1)];
  }
  for (const x of entities) {
    if (x === e) continue;
    for (const m of edges(x).map(edge)) {
      for (const p of intersections(l, m)) {
        const u = m.param(p);
        if (u >= -eps && u <= 1 + eps) hits.push(l.param(p));
      }
    }
  }
  hits.sort((x, y) => x - y);
  if (action === "Extend Entities") {
    if (pick.kind === "circle" || l.closed || parts.length > 1)
      throw Error("Pick the end of a line, arc or open spline.");
    if (l.smooth) return [l.extend(t < 0.5, entities.filter((x) => x !== e).flatMap((x) => edges(x).map(edge)))];
    if (l.g) {
      // Parameters past 1 continue around the circle back to the start.
      const full = tau / Math.abs(l.g.delta);
      const gap = hits.filter((v) => v > 1 + eps && v < full - eps);
      if (!gap.length) throw Error("No intersecting boundary in that direction.");
      return [t < 0.5 ? l.part(gap.at(-1) - full, 1) : l.part(0, gap[0])];
    }
    const u =
      t < 0.5 ? hits.findLast((v) => v < -eps) : hits.find((v) => v > 1 + eps);
    if (u == null) throw Error("No intersecting boundary in that direction.");
    return [t < 0.5 ? l.part(u, 1) : l.part(0, u)];
  }
  const inner = hits.filter((v) => v > eps && v < 1 - eps);
  if ((pick.kind === "circle" || l.closed) && hits.length) {
    const a = hits.findLast((v) => v < t) ?? hits.at(-1) - 1,
      b = hits.find((v) => v >= t) ?? hits[0] + 1;
    if (a + 1 - b < eps)
      throw Error("Two intersections are needed to trim a closed curve.");
    return [l.part(b, a + 1)];
  }
  const a = inner.findLast((v) => v < t) ?? 0,
    b = inner.find((v) => v >= t) ?? 1;
  if (a > eps) others.push(l.part(0, a));
  if (b < 1 - eps) others.push(l.part(b, 1));
  return others;
}

// Offset connected lines and arcs as one path. Positive distances move a
// closed path outward and an open path to the left of its direction.
export function offsetPath(path, d, closed) {
  if (closed) {
    const pts = path.flatMap((s) => trace(s).slice(0, -1));
    if (T.ShapeUtils.area(pts.map((p) => new T.Vector2(...p))) > 0) d = -d;
  }
  const moved = path.map((s) => {
    const g = s.kind === "arc" && arcGeometry(s);
    if (!g) {
      const a = [s.x1, s.y1],
        b = [s.x2, s.y2],
        n = normal(unit(a, b));
      return segment(add(a, n, d), add(b, n, d));
    }
    const r = g.r - Math.sign(g.delta) * d;
    if (r < 1e-6) throw Error("Reduce the offset to keep each arc.");
    return arc(g.a, r, g.start, g.delta);
  });
  const ends = moved.map((s) => [
    [s.x1, s.y1],
    [s.x2, s.y2],
  ]);
  const last = moved.length - (closed ? 0 : 1);
  for (let i = 0; i < last; i++) {
    const j = (i + 1) % moved.length;
    const p = ends[i][1],
      q = ends[j][0];
    if (distance(p, q) < eps) continue;
    const mid = add(p, sub(q, p), 0.5);
    const hit = intersections(edge(moved[i]), edge(moved[j])).sort(
      (u, v) => distance(u, mid) - distance(v, mid),
    )[0];
    if (!hit) throw Error("Reduce the offset to keep the corners joined.");
    ends[i][1] = ends[j][0] = hit;
  }
  return moved.map((s, i) => {
    const [a, b] = ends[i];
    if (s.kind !== "arc") {
      if (dot(sub(b, a), sub([s.x2, s.y2], [s.x1, s.y1])) < eps)
        throw Error("Reduce the offset to keep each edge.");
      return segment(a, b);
    }
    const g = arcGeometry(s),
      start = angle(g.a, a);
    const turn = wrap((angle(g.a, b) - start) * Math.sign(g.delta));
    if (turn < eps || Math.abs(turn - Math.abs(g.delta)) > Math.PI)
      throw Error("Reduce the offset to keep each arc.");
    return arc(g.a, g.r, start, turn * Math.sign(g.delta));
  });
}

export function transformEntity(e, fn, k = 1) {
  const out = { ...e };
  if (e.kind === "rect") {
    const pts = trace(e).slice(0, 4).map(fn);
    if (Math.abs(pts[0][1] - pts[1][1]) > eps) {
      if (e.fillets?.[0])
        throw Error("Rotate a rectangle before rounding its corners.");
      return {
        id: e.id,
        kind: "polygon",
        form: "rectangle",
        points: pts,
        construction: e.construction,
      };
    }
    [out.x1, out.y1] = pts[0];
    [out.x2, out.y2] = pts[2];
    if (e.fillets) out.fillets = e.fillets.map((x) => x * k);
  } else if (e.controls) out.controls = e.controls.map(fn);
  else if (e.points) out.points = e.points.map(fn);
  else if (e.cx != null) [out.cx, out.cy] = fn([e.cx, e.cy]);
  else
    for (const i of [1, 2, 3]) {
      if (e["x" + i] != null)
        [out["x" + i], out["y" + i]] = fn([e["x" + i], e["y" + i]]);
    }
  if (e.r) out.r = e.r * k;
  return out;
}

export function cornerPieces(segments, amount, round) {
  const [one, two] = segments;
  let origin, a, b;
  for (const [p, q] of [trace(one), trace(one).reverse()]) {
    for (const [s, t] of [trace(two), trace(two).reverse()]) {
      if (distance(p, s) < eps) {
        origin = p;
        a = q;
        b = t;
      }
    }
  }
  if (!origin) throw Error("Select two straight lines sharing an endpoint.");
  const u = unit(origin, a),
    v = unit(origin, b);
  const half = Math.acos(T.MathUtils.clamp(dot(u, v), -1, 1)) / 2;
  const trim = round ? amount / Math.tan(half) : amount;
  if (
    Math.abs(cross(u, v)) < eps ||
    trim >= Math.min(distance(origin, a), distance(origin, b))
  )
    throw Error("Choose a smaller size or a different corner.");
  const p = add(origin, u, trim),
    q = add(origin, v, trim);
  let join = segment(p, q);
  if (round) {
    const mid = add(
      origin,
      unit([0, 0], add(u, v)),
      amount * (1 / Math.sin(half) - 1),
    );
    join = { ...join, kind: "arc", x3: mid[0], y3: mid[1] };
  }
  return [segment(a, p), join, segment(q, b)];
}
