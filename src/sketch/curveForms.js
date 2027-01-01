// Sketch curves that are defined by a rule instead of fit points. Each one is a
// "spline" entity with a `form`, so paths, profiles and relations treat it as
// any other open curve. The first and last controls are its ends, and the
// controls beside them lie along the end tangents.
//   conic, parabola: controls [start, top vertex, end] with rho
//   bezier:          controls [point, handle, handle, point, ...]
//   law:             an ellipse arc or equation; five controls carry its pose
const tau = 2 * Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1]];
const mix = (a, b, t) => add(a, sub(b, a), t);
const size = (v) => Math.hypot(v[0], v[1]);

const names = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, arcsin: Math.asin,
  acos: Math.acos, arccos: Math.acos, atan: Math.atan, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, log: Math.log10,
  ln: Math.log, sqr: Math.sqrt, sqrt: Math.sqrt, abs: Math.abs, sgn: Math.sign, int: Math.trunc,
};
const compiled = new Map();
// Compile an equation in one variable. Angles are in radians.
export function compile(text, variable) {
  const key = variable + ":" + text;
  if (compiled.has(key)) return compiled.get(key);
  const tokens = String(text).toLowerCase().match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-z]+|\S/g) || [];
  let i = 0;
  const bad = () => { throw Error("Check the equation near “" + (tokens[i] ?? "the end") + "”."); };
  const sum = () => {
    let a = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const f = a, minus = tokens[i++] === "-", g = product();
      a = (t) => (minus ? f(t) - g(t) : f(t) + g(t));
    }
    return a;
  };
  const product = () => {
    let a = signed();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const f = a, over = tokens[i++] === "/", g = signed();
      a = (t) => (over ? f(t) / g(t) : f(t) * g(t));
    }
    return a;
  };
  const signed = () => {
    if (tokens[i] === "-") { i++; const f = signed(); return (t) => -f(t); }
    if (tokens[i] === "+") i++;
    return power();
  };
  const power = () => {
    const f = atom();
    if (tokens[i] !== "^") return f;
    i++;
    const g = signed();
    return (t) => f(t) ** g(t);
  };
  const atom = () => {
    const s = tokens[i];
    if (s === "(") {
      i++;
      const f = sum();
      if (tokens[i++] !== ")") { i--; bad(); }
      return f;
    }
    if (/^[\d.]/.test(s || "") && Number.isFinite(+s)) { i++; return () => +s; }
    if (s === variable) { i++; return (t) => t; }
    if (s === "pi") { i++; return () => Math.PI; }
    if (s === "e") { i++; return () => Math.E; }
    if (Object.hasOwn(names, s ?? "") && tokens[i + 1] === "(") { i++; const f = atom(); return (t) => names[s](f(t)); }
    return bad();
  };
  const f = sum();
  if (i < tokens.length) bad();
  if (compiled.size > 200) compiled.clear();
  compiled.set(key, f);
  return f;
}

// A point of the rule in its own coordinates.
function lawPoint(law) {
  if (law.type === "ellipse")
    return (t) => {
      const a = law.start + law.delta * t;
      return [law.rx * Math.cos(a), law.ry * Math.sin(a)];
    };
  const span = law.to - law.from, k = law.unit || 1;
  const y = compile(law.y, law.x == null ? "x" : "t"), x = law.x == null ? (t) => t : compile(law.x, "t");
  return (t) => { const u = law.from + span * t; return [x(u) * k, y(u) * k]; };
}
function lawControls(law) {
  const at = lawPoint(law), h = 1e-5, a = at(0), b = at(1), m = at(0.5);
  const reach = Math.max(size(sub(m, a)), size(sub(b, m))) / 4 || 1;
  const along = (p, q) => { const v = sub(q, p), l = size(v) || 1; return add(p, v, reach / l); };
  return [a, along(a, at(h)), m, along(b, at(1 - h)), b];
}
// The turn, scale, shift and reflection that place the rule in the sketch.
export function lawPose(e) {
  const base = lawControls(e.law), c = e.controls;
  const u = sub(base[2], base[0]), v = sub(c[2], c[0]), d = u[0] ** 2 + u[1] ** 2 || 1;
  const make = (s) => {
    const w = [u[0], s * u[1]];
    const a = (w[0] * v[0] + w[1] * v[1]) / d, b = (w[0] * v[1] - w[1] * v[0]) / d;
    return (p) => { const q = sub(p, base[0]); q[1] *= s; return [c[0][0] + a * q[0] - b * q[1], c[0][1] + b * q[0] + a * q[1]]; };
  };
  const error = (f) => [1, 3, 4].reduce((n, i) => n + size(sub(f(base[i]), c[i])), 0);
  const plain = make(1), mirrored = make(-1);
  return error(plain) <= error(mirrored) + 1e-9 ? plain : mirrored;
}
export function lawEntity(law, pose = (p) => p) {
  const controls = lawControls(law).map(pose);
  if (!controls.flat().every(Number.isFinite)) throw Error("The equation has no value somewhere in this range.");
  if (size(sub(controls[2], controls[0])) < 1e-6) throw Error("The curve has no length. Change the range.");
  return { kind: "spline", form: "law", fitted: true, closed: false, law, controls };
}
// Change the rule and keep the curve where it is.
export function setLaw(e, patch) {
  const next = lawEntity({ ...e.law, ...patch }, lawPose(e));
  e.law = next.law;
  e.controls = next.controls;
}
export const conicWeight = (rho) => rho / (1 - rho);
const cut3 = (P, t) => {
  const A = [0, 1, 2].map((i) => P[i].map((x, k) => x + (P[i + 1][k] - x) * t));
  const B = [0, 1].map((i) => A[i].map((x, k) => x + (A[i + 1][k] - x) * t));
  const c = B[0].map((x, k) => x + (B[1][k] - x) * t);
  return [[P[0], A[0], B[0], c], [c, B[1], A[2], P[3]]];
};
const spanOf = (P) => (t) => cut3(P, t)[0][3];
const lift = (e) => { const w = conicWeight(e.rho), [a, b, c] = e.controls; return [[...a, 1], [b[0] * w, b[1] * w, w], [...c, 1]]; };
const drop = (p) => [p[0] / p[2], p[1] / p[2]];

// A curve for any form: getPoint over 0 to 1 and the count of smooth spans.
export function formCurve(e) {
  if (e.form === "law") {
    const at = lawPoint(e.law), pose = lawPose(e);
    return { at: (t) => pose(at(t)), spans: e.law.type === "ellipse" ? Math.max(1, Math.ceil((Math.abs(e.law.delta) / tau) * 8)) : 16, open: true };
  }
  if (e.form === "bezier") {
    const n = (e.controls.length - 1) / 3;
    return {
      spans: n,
      at(t) {
        const i = Math.max(0, Math.min(n - 1, Math.floor(t * n)));
        return spanOf(e.controls.slice(3 * i, 3 * i + 4))(t * n - i);
      },
    };
  }
  const P = lift(e);
  return {
    spans: 4,
    at: (t) => drop([0, 1, 2].map((k) => (1 - t) ** 2 * P[0][k] + 2 * t * (1 - t) * P[1][k] + t * t * P[2][k])),
  };
}
// The stretch between two parameters, which keeps its form.
export function formPart(e, t, u) {
  const made = { kind: "spline", form: e.form, closed: false };
  if (e.form === "law") {
    const { law } = e, pose = lawPose(e), range = (a, d) => [a + d * t, d * (u - t)];
    if (law.type === "ellipse") { const [start, delta] = range(law.start, law.delta); return lawEntity({ ...law, start, delta }, pose); }
    const d = law.to - law.from;
    return lawEntity({ ...law, from: law.from + d * t, to: law.from + d * u }, pose);
  }
  if (e.form === "bezier") return { ...made, controls: bezierPart(e.controls, t, u) };
  // Blossom of the conic in homogeneous coordinates.
  const P = lift(e), f = (a, b) => [0, 1, 2].map((k) => (1 - a) * (1 - b) * P[0][k] + ((1 - a) * b + a * (1 - b)) * P[1][k] + a * b * P[2][k]);
  const [a, b, c] = [f(t, t), f(t, u), f(u, u)];
  const w = b[2] / Math.sqrt(a[2] * c[2]);
  return { ...made, rho: e.form === "parabola" ? 0.5 : w / (1 + w), controls: [drop(a), drop(b), drop(c)] };
}
function bezierPart(list, t, u) {
  const n = (list.length - 1) / 3, out = [];
  const a = t * n, b = u * n;
  for (let i = Math.max(0, Math.floor(a + 1e-9)); i < Math.min(n, Math.ceil(b - 1e-9)); i++) {
    let P = list.slice(3 * i, 3 * i + 4);
    const lo = Math.max(0, a - i), hi = Math.min(1, b - i);
    if (hi < 1) P = cut3(P, hi)[0];
    if (lo > 0) P = cut3(P, lo / hi)[1];
    out.push(...(out.length ? P.slice(1) : P));
  }
  return out;
}
// Rewrite piecewise cubic fit points as a Bezier chain with the same shape.
export function toBezier(getPoint, spans) {
  const out = [];
  for (let i = 0; i < spans; i++) {
    const [p, q, r, s] = [0, 1, 2, 3].map((k) => getPoint((i + k / 3) / spans));
    const one = [0, 1].map((k) => (-5 * p[k] + 18 * q[k] - 9 * r[k] + 2 * s[k]) / 6), two = [0, 1].map((k) => (2 * p[k] - 9 * q[k] + 18 * r[k] - 5 * s[k]) / 6);
    out.push(...(i ? [] : [p]), one, two, s);
  }
  return out;
}
// Bends of a Bezier chain stay smooth while its points or handles move.
export function bezierBends(controls) {
  const out = [];
  for (let i = 3; i < controls.length - 1; i += 3) {
    const a = sub(controls[i], controls[i - 1]), b = sub(controls[i + 1], controls[i]), l = size(a) * size(b);
    if (l > 1e-12) out.push(((a[0] * b[1] - a[1] * b[0]) / l) * Math.min(size(a), size(b)));
  }
  return out;
}
// Drag one control. Points carry their handles; a handle turns the one across.
export function dragForm(e, i, [dx, dy]) {
  const c = e.controls, v = [dx, dy];
  if (e.form === "bezier") {
    if (i % 3 === 0) for (const k of [i - 1, i, i + 1]) { if (c[k]) c[k] = add(c[k], v); }
    else {
      c[i] = add(c[i], v);
      const p = i % 3 === 1 ? i - 1 : i + 1, o = 2 * p - i;
      if (c[o]) {
        const d = sub(c[p], c[i]), l = size(d);
        if (l > 1e-9) c[o] = add(c[p], d, size(sub(c[o], c[p])) / l);
      }
    }
  } else c[i] = add(c[i], v);
}
// Controls a user can see and attach to.
export const formPoints = (e) =>
  e.form === "bezier" ? e.controls.map((_, i) => i).filter((i) => i % 3 === 0) : e.form === "law" ? [0, e.controls.length - 1] : null;

// Each pick of a center and a moving end can pass half a turn, so remember how
// far the pointer has gone around since the previous pick.
let swept = null;
export function sweepFrom(key, start, now) {
  const turn = (x) => x - tau * Math.round(x / tau);
  if (swept?.key !== key) swept = { key, angle: 0 };
  let next = swept.angle + turn(now - start - swept.angle);
  if (Math.abs(next) >= tau) next = turn(next);
  swept.angle = next;
  return next;
}
export const constructForm = {
  "Partial Ellipse"([c, a, b, d]) {
    const u = sub(a, c), rx = size(u), local = (p) => { const q = sub(p, c); return [(q[0] * u[0] + q[1] * u[1]) / rx, (u[0] * q[1] - u[1] * q[0]) / rx]; };
    if (!b) throw Error("Pick the next point.");
    const [x, y] = local(b);
    const ry = Math.abs(x) < rx * 0.999 ? Math.abs(y) / Math.sqrt(1 - (x / rx) ** 2) : 0;
    if (ry < 1e-3) throw Error("Pick a start point beside the first radius.");
    const spot = (p) => { const [s, t] = local(p); return Math.atan2(t / ry, s / rx); };
    const pose = ([s, t]) => [c[0] + (u[0] * s - u[1] * t) / rx, c[1] + (u[1] * s + u[0] * t) / rx];
    const delta = d ? sweepFrom(b, spot(b), spot(d)) : tau;
    if (Math.abs(delta) < 1e-3) throw Error("Pick an end away from the start.");
    return lawEntity({ type: "ellipse", rx, ry, start: spot(b), delta: d ? delta : tau * 0.9999 }, pose);
  },
  Parabola([f, a, p, q]) {
    const d = sub(f, a), focal = size(d), n = d.map((x) => x / focal), side = [n[1], -n[0]];
    const at = (s, y = s * s / (4 * focal)) => add(add(a, side, s), n, y), s = (x) => { const v = sub(x, a); return v[0] * side[0] + v[1] * side[1]; };
    const [s1, s2] = p && q ? [s(p), s(q)] : [-4 * focal, 4 * focal];
    if (Math.abs(s1 - s2) < 1e-3) throw Error("Pick an end away from the start.");
    return { kind: "spline", form: "parabola", closed: false, rho: 0.5, controls: [at(s1), at((s1 + s2) / 2, (s1 * s2) / (4 * focal)), at(s2)] };
  },
  Conic([a, b, t, p]) {
    if (!t) throw Error("Pick the next point.");
    const m = mix(a, b, 0.5), v = sub(t, m), l = v[0] ** 2 + v[1] ** 2;
    if (Math.abs((b[0] - a[0]) * (t[1] - a[1]) - (b[1] - a[1]) * (t[0] - a[0])) < 1e-6) throw Error("Pick a top vertex away from the line between the ends.");
    const w = p && sub(p, m), rho = p ? Math.min(0.95, Math.max(0.05, (w[0] * v[0] + w[1] * v[1]) / l)) : 0.5;
    return { kind: "spline", form: "conic", closed: false, rho, controls: [a, t, b] };
  },
};
// Step a straight line sideways between two picked points.
export function jogLine(line, p, q) {
  const a = [line.x1, line.y1], b = [line.x2, line.y2], d = sub(b, a), l = size(d), u = d.map((x) => x / l), n = [-u[1], u[0]];
  const along = (x) => { const v = sub(x, a); return v[0] * u[0] + v[1] * u[1]; };
  const v = sub(q, a), high = v[0] * n[0] + v[1] * n[1];
  const [s, t] = [along(p), along(q)].sort((x, y) => x - y);
  if (s < 1e-3 || t > l - 1e-3) throw Error("Keep the jog inside the line.");
  if (t - s < 1e-3 || Math.abs(high) < 1e-3) throw Error("Move away from the line to set the jog size.");
  const at = (x, y = 0) => add(add(a, u, x), n, y);
  const pts = [a, at(s), at(s, high), at(t, high), at(t), b];
  return pts.slice(1).map((w, i) => ({ kind: line.kind, x1: pts[i][0], y1: pts[i][1], x2: w[0], y2: w[1] }));
}
