import { trace, distance } from "./sketchCurves";
import { arcGeometry } from "./dimensions";
import { solveSketch } from "./sketcher";

// Interval clipping avoids missing an entity that crosses the entire selection.
function intersects(a, b, lo, hi) {
  let start = 0,
    end = 1;
  for (const k of [0, 1]) {
    const d = b[k] - a[k];
    if (!d) {
      if (a[k] < lo[k] || a[k] > hi[k]) return false;
      continue;
    }
    const p = (lo[k] - a[k]) / d,
      q = (hi[k] - a[k]) / d;
    start = Math.max(start, Math.min(p, q));
    end = Math.min(end, Math.max(p, q));
    if (start > end) return false;
  }
  return true;
}
export function windowSelection(entities, from, to) {
  const lo = from.map((v, i) => Math.min(v, to[i])),
    hi = from.map((v, i) => Math.max(v, to[i]));
  const inside = (p) => p.every((x, k) => x >= lo[k] && x <= hi[k]);
  return entities
    .filter((e) => {
      const points = trace(e);
      if (to[0] >= from[0]) return points.every(inside);
      return points.some(
        (p, i) => inside(p) || (i && intersects(points[i - 1], p, lo, hi)),
      );
    })
    .map((e) => e.id);
}

export function entityEditor(sk, id, unit) {
  const source = sk.entities.find((e) => e.id === id);
  const points = source.controls || source.points;
  const fields = {},
    bindings = [];
  // Keep the exact model coordinate when a rounded text field is untouched.
  const display = (mm) => +(mm * unit.factor).toPrecision(10);
  const read = (input, mm) =>
    +input === display(mm) ? mm : input / unit.factor;
  function add(key, label, value, positive = false) {
    fields[key] = {
      label: label + " (" + unit.len + ")",
      value: display(value),
      min: positive ? 1e-6 * unit.factor : -1e7,
      max: 1e7,
    };
  }
  if (points) {
    fields.point = {
      label: "Control point",
      value: 0,
      options: points.map((_, i) => "Point " + (i + 1)),
    };
    add("px", "X", points[0][0]);
    add("py", "Y", points[0][1]);
  } else {
    for (const [key, name] of Object.entries({
      cx: "Center X",
      cy: "Center Y",
      x1: "X1",
      y1: "Y1",
      x2: "X2",
      y2: "Y2",
      x3: "Arc point X",
      y3: "Arc point Y",
      r: "Radius",
    })) {
      if (source[key] != null) {
        add(
          key,
          source.kind === "point" ? key[1].toUpperCase() : name,
          source[key],
          key === "r",
        );
        bindings.push(key);
      }
    }
  }
  fields.construction = {
    label: "For construction",
    type: "checkbox",
    value: source.kind === "centerline" || !!source.construction,
  };
  const clone = structuredClone(source);
  const controls = clone.controls || clone.points;
  let index = 0;
  return {
    fields,
    updatePoint(next, form) {
      if (index === next) return;
      if (form.px.value !== "" && form.py.value !== "")
        controls[index] = [
          read(form.px.value, controls[index][0]),
          read(form.py.value, controls[index][1]),
        ];
      index = next;
      form.px.value = display(controls[index][0]);
      form.py.value = display(controls[index][1]);
    },
    plan(values) {
      const copy = structuredClone(sk);
      const e = structuredClone(clone);
      for (const k of bindings) e[k] = read(values[k], e[k]);
      if (points)
        (e.controls || e.points)[index] = [
          read(values.px, controls[index][0]),
          read(values.py, controls[index][1]),
        ];
      if (e.kind === "line" || e.kind === "centerline")
        e.kind = values.construction ? "centerline" : "line";
      else e.construction = values.construction;
      if (sk.relations.some((r) => r.type === "Fix" && r.a === id))
        throw Error("Delete the Fix relation to edit this entity.");
      const expected = structuredClone(e);
      copy.entities[sk.entities.indexOf(source)] = e;
      // A moved corner turns a regular shape into a free polygon.
      if (
        e.form && e.points &&
        e.points.some((p, i) => distance(p, source.points[i]) > 1e-9)
      )
        delete e.form;
      solveSketch(copy, { drag: { ids: [id], hold: true } });
      if (e.kind === "arc" && !arcGeometry(e))
        throw Error("Choose three points defining a circular arc.");
      if (e.kind === "rect" && (e.x2 <= e.x1 || e.y2 <= e.y1))
        throw Error("Set X2 and Y2 above X1 and Y1.");
      if (e.kind === "ellipse") {
        const [a, b, c] = e.controls;
        const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(d) < 1e-7) throw Error("Choose two nonzero ellipse axes.");
        if (
          Math.abs(
            (b[0] - a[0]) * (c[0] - a[0]) + (b[1] - a[1]) * (c[1] - a[1]),
          ) >
          1e-6 * Math.abs(d)
        )
          throw Error("Keep the ellipse axes perpendicular.");
      }
      if (
        ["line", "centerline", "slot"].includes(e.kind) &&
        Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < 1e-7
      )
        throw Error("Choose two different endpoints.");
      if (
        (copy._conflicts && !sk._conflicts) ||
        bindings.some((k) => Math.abs(e[k] - expected[k]) > 1e-6) ||
        (points &&
          (e.controls || e.points).some(
            (p, i) =>
              distance(p, (expected.controls || expected.points)[i]) > 1e-6,
          ))
      )
        throw Error(
          "A dimension or relation controls this value. Edit the constraint instead.",
        );
      return copy;
    },
  };
}

const eps = 1e-6;
function intersection(s, t) {
  const a = s.a,
    b = s.b,
    c = t.a,
    d = t.b;
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    ex = d[0] - c[0],
    ey = d[1] - c[1],
    x = c[0] - a[0],
    y = c[1] - a[1];
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-11) {
    if (Math.abs(x * dy - y * dx) > 1e-9) return;
    const i = Math.abs(dx) > Math.abs(dy) ? 0 : 1;
    if (Math.min(s.max[i], t.max[i]) - Math.max(s.min[i], t.min[i]) > eps)
      return "Overlapping segments";
    return;
  }
  const u = (x * ey - y * ex) / det,
    v = (x * dy - y * dx) / det;
  if (u < -eps || v < -eps || u > 1 + eps || v > 1 + eps) return;
  if ((u > eps && u < 1 - eps) || (v > eps && v < 1 - eps))
    return "Crossing or branching segments";
}

export function sketchIssues(sk) {
  const issues = new Map(),
    segments = [],
    ends = [];
  const mark = (why, ...ids) => {
    if (!issues.has(why)) issues.set(why, new Set());
    for (const id of ids) issues.get(why).add(id);
  };
  for (const e of sk.entities) {
    if (e.construction || e.kind === "point" || e.kind === "centerline")
      continue;
    const ps = trace(e);
    if (!e.closed && ["line", "arc", "spline"].includes(e.kind))
      ends.push({ e, p: ps[0] }, { e, p: ps.at(-1) });
    for (let i = 1; i < ps.length; i++) {
      const a = ps[i - 1],
        b = ps[i];
      if (distance(a, b) < 1e-8) {
        mark("Zero-length segments", e.id);
        continue;
      }
      segments.push({
        id: e.id,
        a,
        b,
        min: a.map((x, k) => Math.min(x, b[k])),
        max: a.map((x, k) => Math.max(x, b[k])),
      });
    }
  }
  for (const end of ends) {
    const matches = ends.filter((t) => distance(t.p, end.p) < 1e-5);
    if (matches.length === 1) mark("Open endpoints", end.e.id);
    if (matches.length > 2) mark("Branch points", end.e.id);
  }
  segments.sort((a, b) => a.min[0] - b.min[0]);
  for (let i = 0; i < segments.length; i++) {
    const a = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const b = segments[j];
      if (b.min[0] > a.max[0] + eps) break;
      if (b.max[1] < a.min[1] - eps || a.max[1] < b.min[1] - eps) continue;
      const problem = intersection(a, b);
      if (problem) mark(problem, a.id, b.id);
    }
  }
  return issues;
}

// Every line, arc and open spline joined end to end with the given shapes.
export function connectedChain(sk, ids) {
  const ends = new Map();
  for (const e of sk.entities)
    if (["line", "centerline", "arc", "spline"].includes(e.kind) && !e.closed) {
      const t = trace(e);
      ends.set(e.id, [t[0], t.at(-1)]);
    }
  const chain = new Set(ids);
  for (const id of chain)
    for (const [other, list] of ends)
      if (ends.has(id) && list.some((p) => ends.get(id).some((q) => distance(p, q) < 1e-3)))
        chain.add(other);
  return [...chain];
}
