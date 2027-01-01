import {
  arcGeometry,
  measureDimension,
  resolveReference,
} from "./dimensions";
import { bezierBends, lawEntity } from "./curveForms";

// Nonlinear constraint solver for sketches. Every relation and driving
// dimension becomes a residual that is zero when satisfied. A minimum-change
// Newton iteration closes the residuals, and the rank of their Jacobian tells
// which entities can still move.
const tau = 2 * Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const size = (v) => Math.hypot(v[0], v[1]);
const dist = (a, b) => size(sub(a, b));
const unit = (v) => {
  const l = size(v);
  return [v[0] / l, v[1] / l];
};
const wrapPi = (t) => t - tau * Math.round(t / tau);
const isLine = (e) => e.kind === "line" || e.kind === "centerline";
const ACCEPT = 1e-7;

// Long outlines such as sketch text move, turn and scale as one shape.
const rigid = (e) =>
  e.fitted ||
  (e.kind === "polygon" && (e.form === "regular" || e.points.length > 12));
// Two distant points fix the pose of a rigid shape.
const spread = (list) => [0, Math.floor(list.length / 2)];

// Points that describe an entity, in an order its copies share.
function samplePoints(e) {
  const list = e.controls || e.points;
  if (list) return rigid(e) ? spread(list).map((i) => list[i]) : list;
  if (e.cx != null) return [[e.cx, e.cy]];
  const ends = [
    [e.x1, e.y1],
    [e.x2, e.y2],
  ];
  if (e.kind === "arc") return [...ends, arcGeometry(e)?.a || [NaN, NaN]];
  if (e.kind === "rect")
    return [ends[0], [e.x2, e.y1], ends[1], [e.x1, e.y2]];
  return ends;
}

// Distance between an entity and its offset, plus the conditions that keep
// the two evenly spaced.
export function offsetMeasure(e, f) {
  const line = (a, b, c, d) => {
    const n = unit(sub(b, a));
    return [cross(n, sub(c, a)), cross(n, sub(d, a))];
  };
  const even = (g) => ({
    gap: Math.abs(g[0]),
    shape: g.slice(1).map((v) => v - g[0]),
  });
  if (isLine(e) && isLine(f))
    return even(line(...samplePoints(e), ...samplePoints(f)));
  if (e.kind !== f.kind && !(e.r && f.r)) return null;
  if (e.kind === "circle" || e.kind === "arc") {
    const [g, h] = [e, f].map((x) =>
      x.kind === "arc" ? arcGeometry(x) : { a: [x.cx, x.cy], r: x.r },
    );
    return { gap: Math.abs(g.r - h.r), shape: sub(g.a, h.a) };
  }
  if (e.kind === "slot")
    return {
      gap: Math.abs(e.r - f.r),
      shape: [e.x1 - f.x1, e.y1 - f.y1, e.x2 - f.x2, e.y2 - f.y2],
    };
  if (e.kind === "rect") {
    if (e.fillets?.[0] || f.fillets?.[0]) return null;
    const range = (x, k) => [x[k + 1], x[k + 2]].sort((a, b) => a - b);
    return even(
      ["x", "y"].flatMap((k) => {
        const [a, b] = range(e, k),
          [c, d] = range(f, k);
        return [a - c, d - b];
      }),
    );
  }
  if (e.kind === "polygon") {
    if (e.points.length !== f.points.length || (rigid(e) && !e.form))
      return null;
    const n = e.points.length;
    const sides = rigid(e) ? [0, 1, 2] : e.points.map((_, i) => i);
    return even(
      sides.flatMap((i) =>
        line(
          e.points[i],
          e.points[(i + 1) % n],
          f.points[i],
          f.points[(i + 1) % n],
        ),
      ),
    );
  }
  return null;
}

function parameters(e) {
  if (rigid(e)) {
    const name = e.controls ? "controls" : "points";
    const base = e[name].map((p) => [...p]);
    const c = [0, 1].map(
      (k) => base.reduce((n, p) => n + p[k], 0) / base.length,
    );
    const span = Math.max(1e-6, ...base.map((p) => dist(p, c)));
    let state = [0, 0, 0, 0];
    return {
      read: () => [...state],
      write(v) {
        state = [...v];
        const a = 1 + v[2] / span,
          b = v[3] / span;
        e[name] = base.map(([x, y]) => [
          c[0] + v[0] + a * (x - c[0]) - b * (y - c[1]),
          c[1] + v[1] + b * (x - c[0]) + a * (y - c[1]),
        ]);
      },
    };
  }
  const list = e.controls ? "controls" : e.points ? "points" : null;
  if (list)
    return {
      read: () => e[list].flat(),
      write(v) {
        e[list] = e[list].map((_, i) => [v[2 * i], v[2 * i + 1]]);
      },
    };
  const keys = ["cx", "cy", "x1", "y1", "x2", "y2", "x3", "y3", "r"].filter(
    (k) => Number.isFinite(e[k]),
  );
  return {
    read: () => keys.map((k) => e[k]),
    write: (v) => keys.forEach((k, i) => (e[k] = v[i])),
  };
}

export function entityReference(e) {
  if (isLine(e)) return { type: "edge", id: e.id, i: 0 };
  if (e.kind === "circle" || e.kind === "arc")
    return { type: "round", id: e.id };
  if (e.kind === "point") return { type: "vertex", id: e.id, i: 0 };
  return { type: "shape", id: e.id };
}
export function referenceKind(ref) {
  if (ref.type === "edge" || (ref.type === "fixed" && ref.b)) return "line";
  if (ref.type === "round" || ref.type === "shape") return ref.type;
  return "point";
}

function relationReferences(rel, byId) {
  return ["a", "b", "c"]
    .map((k) => {
      const ref = rel["r" + k];
      if (ref) return ref.id && !byId.has(ref.id) ? null : ref;
      return byId.has(rel[k]) ? entityReference(byId.get(rel[k])) : null;
    });
}

// Returns a residual function for a relation, or null if it cannot apply.
function relationResidual(sk, rel, byId, joined) {
  const at = (ref) => resolveReference(sk, ref);
  const a = byId.get(rel.a),
    b = byId.get(rel.b);
  const points = (p, q) => () => sub(at(p).a, at(q).a);
  const vertex = (e, i) => ({ type: "vertex", id: e.id, i });
  const origin = { type: "origin", a: [0, 0] };
  const { type } = rel;
  if (type === "Coincident" && !rel.ra && !rel.rb) {
    if (!a) return null;
    if (rel.toOrigin) {
      if (a.kind === "rect" && !a.centered)
        return () => [rel.right ? a.x2 : a.x1, rel.top ? a.y2 : a.y1];
      if (["circle", "arc", "ellipse", "rect"].includes(a.kind))
        return points({ type: "center", id: a.id }, origin);
      return a.kind === "slot" ? null : points(vertex(a, 0), origin);
    }
    if (b && isLine(a) && isLine(b))
      return rel.endA
        ? points(vertex(a, rel.endA - 1), vertex(b, rel.endB - 1))
        : points(vertex(a, 1), vertex(b, 0));
  }
  if (isGenerated(rel)) return null;
  if (type === "Pattern") return patternResidual(sk, rel, byId);
  if (type === "Offset") {
    if (!a || !b || !offsetMeasure(a, b)) return null;
    const [c, d] = [byId.get(rel.c), byId.get(rel.d)];
    if (rel.c && !(c && d && offsetMeasure(c, d))) return null;
    return () => {
      const m = offsetMeasure(a, b),
        out = [...m.shape];
      if (c) out.push(m.gap - offsetMeasure(c, d).gap);
      // Free ends of an open offset stay square to the ends of the source.
      for (const [i, j] of rel.ends || []) {
        const s = samplePoints(a)[i],
          t = samplePoints(b)[j];
        if (isLine(a))
          out.push(dot(unit(sub([a.x2, a.y2], [a.x1, a.y1])), sub(t, s)));
        else {
          const g = arcGeometry(a);
          out.push(cross(unit(sub(s, g.a)), sub(t, g.a)));
        }
      }
      return out;
    };
  }
  let [p, q, axis] = relationReferences(rel, byId);
  if (!p) return null;
  if (type === "Tangent" && q) {
    [p, q] = [splineEnd(byId, p, q), splineEnd(byId, q, p)];
  }
  let kp = referenceKind(p),
    kq = q && referenceKind(q);
  const ellipse = [p, q].find((r) => byId.get(r?.id)?.kind === "ellipse");
  if (type === "Tangent" && ellipse?.type === "shape") {
    const other = ellipse === p ? q : p;
    if (referenceKind(other) !== "line") return null;
    return () => {
      const [c, u, v] = byId.get(ellipse.id).controls,
        g = at(other),
        d = unit(sub(g.b, g.a));
      const reach = Math.hypot(cross(d, sub(u, c)), cross(d, sub(v, c)));
      return [Math.abs(cross(d, sub(c, g.a))) - reach];
    };
  }
  const normal = (ref) => {
    const g = at(ref);
    return unit(sub(g.b, g.a));
  };
  if (type === "Horizontal" || type === "Vertical") {
    const k = type === "Horizontal" ? 1 : 0;
    if (kp === "line") return () => [at(p).a[k] - at(p).b[k]];
    return kp === "point" && kq === "point"
      ? () => [at(p).a[k] - at(q).a[k]]
      : null;
  }
  if (!q) return null;
  if (type === "Symmetric") {
    if (!axis || referenceKind(axis) !== "line" || kp !== kq) return null;
    const mirror = (x) => {
      const g = at(axis),
        u = unit(sub(g.b, g.a)),
        v = sub(x, g.a),
        t = 2 * dot(u, v);
      return [g.a[0] + t * u[0] - v[0], g.a[1] + t * u[1] - v[1]];
    };
    // Lines are symmetric as infinite lines. A mirrored copy also pairs ends.
    if (kp === "line" && !rel.ends)
      return () => {
        const g = at(p),
          o = mirror(g.a),
          n = unit(sub(mirror(g.b), o)),
          h = at(q);
        return [cross(n, sub(h.a, o)), cross(n, sub(h.b, o))];
      };
    const samples = (ref) => {
      if (ref.type !== "shape" && ref.type !== "round") {
        const g = at(ref);
        return g.b ? [g.a, g.b] : [g.a];
      }
      const e = byId.get(ref.id);
      if (e.kind === "circle") return [[e.cx, e.cy]];
      const list = e.controls || e.points;
      if (list) return samplePoints(e);
      return [
        [e.x1, e.y1],
        [e.x2, e.y2],
      ];
    };
    const one = samples(p).map(mirror),
      two = samples(q);
    if (one.length !== two.length) return null;
    const twist =
      one.length === 2 &&
      !rigid(byId.get(q.id) || {}) &&
      dist(one[0], two[1]) + dist(one[1], two[0]) <
        dist(one[0], two[0]) + dist(one[1], two[1]) - 1e-9;
    // Mirrored rectangle corners swap sides along one axis.
    const rects =
      kp === "shape" &&
      byId.get(p.id).kind === "rect" &&
      byId.get(q.id).kind === "rect";
    if (rects)
      return () => {
        const m = samples(p).map(mirror),
          t = samples(q);
        const range = (s, k) => [s[0][k], s[1][k]].sort((x, y) => x - y);
        return [0, 1].flatMap((k) => sub(range(m, k), range(t, k)));
      };
    const e = byId.get(p.id),
      f = byId.get(q.id);
    return () => {
      const t = samples(q);
      if (twist) t.reverse();
      const out = samples(p).flatMap((x, i) => sub(mirror(x), t[i]));
      if (kp === "round") out.push(at(p).r - at(q).r);
      else if (kp === "shape" && e?.r && f?.r) out.push(e.r - f.r);
      // The third point chooses the bulge direction of a mirrored arc.
      if (kp === "round" && e.kind === "arc" && f.kind === "arc")
        out.push(...sub(mirror(at(p).a), at(q).a));
      return out;
    };
  }
  if (kp === "point" && kq !== "point") {
    [p, q] = [q, p];
    [kp, kq] = [kq, kp];
  }
  // p is now the curve and q the point whenever the two kinds differ.
  if (type === "Midpoint") {
    if (kp !== "line") return null;
    if (kq === "round") q = { type: "center", id: q.id };
    else if (kq !== "point") return null;
    return () => {
      const g = at(p),
        c = at(q).a;
      return [0, 1].map((k) => (g.a[k] + g.b[k]) / 2 - c[k]);
    };
  }
  if (type === "Coincident") {
    if (kp === "point" && kq === "point") return points(p, q);
    if (kq !== "point") return null;
    if (kp === "line")
      return () => [cross(normal(p), sub(at(q).a, at(p).a))];
    if (kp === "round")
      return () => [dist(at(p).a, at(q).a) - at(p).r];
    if (byId.get(p.id).kind === "ellipse")
      return () => {
        const [c, u, v] = byId.get(p.id).controls,
          x = sub(at(q).a, c),
          [du, dv] = [sub(u, c), sub(v, c)];
        const k = Math.hypot(
          dot(x, du) / dot(du, du),
          dot(x, dv) / dot(dv, dv),
        );
        return [(k - 1) * Math.min(size(du), size(dv))];
      };
    return null;
  }
  if (type === "Concentric") {
    const center = (ref, k) =>
      k === "round" ? { type: "center", id: ref.id } : k === "point" ? ref : null;
    const c = center(p, kp),
      d = center(q, kq);
    return c && d ? points(c, d) : null;
  }
  if (kp === "line" && kq === "line") {
    const length = (g) => dist(g.a, g.b);
    const span = Math.max(1, length(at(q)));
    const turn = () => cross(normal(p), normal(q)) * span;
    if (type === "Parallel" || type === "Tangent") return () => [turn()];
    if (type === "Perpendicular")
      return () => [dot(normal(p), normal(q)) * span];
    if (type === "Equal") return () => [length(at(p)) - length(at(q))];
    if (type === "Collinear")
      return () => {
        const n = normal(p),
          g = at(q),
          o = at(p).a;
        return [cross(n, sub(g.a, o)), cross(n, sub(g.b, o))];
      };
    return null;
  }
  if (kp === "round" && kq === "round") {
    if (type === "Equal") return () => [at(p).r - at(q).r];
    if (type === "Coradial")
      return () => [...sub(at(p).a, at(q).a), at(p).r - at(q).r];
  }
  if (type !== "Tangent") return null;
  if (kq === "line") {
    [p, q] = [q, p];
    [kp, kq] = [kq, kp];
  }
  if (kq !== "round" || (kp !== "round" && kp !== "line")) return null;
  // At a shared endpoint the distance formula has no slope, so compare the
  // directions there instead.
  const joint = joined(p, q);
  if (joint) {
    if (kp === "line")
      return () => [dot(normal(p), sub(at(joint).a, at(q).a))];
    const r = Math.max(at(p).r, at(q).r);
    return () => {
      const j = at(joint).a;
      return [
        cross(unit(sub(at(p).a, j)), unit(sub(at(q).a, j))) * r,
      ];
    };
  }
  if (kp === "line")
    return () => [
      Math.abs(cross(normal(p), sub(at(q).a, at(p).a))) - at(q).r,
    ];
  const d0 = dist(at(p).a, at(q).a);
  const inner =
    Math.abs(d0 - Math.abs(at(p).r - at(q).r)) <
    Math.abs(d0 - at(p).r - at(q).r);
  const sign = Math.sign(at(p).r - at(q).r) || 1;
  return () => {
    const g = at(p),
      h = at(q);
    return [
      dist(g.a, h.a) - (inner ? sign * (g.r - h.r) : g.r + h.r),
    ];
  };
}

// A spline leaves its end along the line to the neighbouring control point.
function splineEnd(byId, ref, other) {
  const e = byId.get(ref.id);
  if (e?.kind !== "spline" || e.closed || ref.type !== "shape") return ref;
  const f = byId.get(other.id);
  const ends = f.controls
    ? [f.controls[0], f.controls.at(-1)]
    : f.x1 != null
      ? samplePoints(f).slice(0, 2)
      : samplePoints(f);
  const gap = (p) => Math.min(...ends.map((q) => dist(p, q)));
  const last = gap(e.controls.at(-1)) < gap(e.controls[0]);
  return { type: "edge", id: e.id, i: last ? e.controls.length - 2 : 0 };
}

// Copies repeat the shape of their source. Linear copies take their step from
// the first copy, so one spacing dimension drives the whole pattern.
function patternResidual(sk, rel, byId) {
  const [a, b, lead, first, second] = ["a", "b", "c", "d", "e"].map((k) =>
    byId.get(rel[k]),
  );
  if (!a || !b || samplePoints(a).length !== samplePoints(b).length)
    return null;
  const radius = (out) => {
    if (a.cx != null || a.kind === "slot") if (a.r != null) out.push(a.r - b.r);
    return out;
  };
  if (rel.turn != null) {
    const cos = Math.cos(rel.turn),
      sin = Math.sin(rel.turn);
    return () => {
      const c = resolveReference(sk, rel.rc).a,
        to = samplePoints(b);
      return radius(
        samplePoints(a).flatMap((p, i) => {
          const [x, y] = sub(p, c);
          return [
            c[0] + cos * x - sin * y - to[i][0],
            c[1] + sin * x + cos * y - to[i][1],
          ];
        }),
      );
    };
  }
  if (rel.c && !lead) return null;
  return () => {
    const from = samplePoints(a),
      to = samplePoints(b);
    let shift = [0, 0];
    const step = (copy, n) => {
      if (!copy || !n) return;
      const v = sub(samplePoints(copy)[0], samplePoints(lead)[0]);
      shift = [shift[0] + n * v[0], shift[1] + n * v[1]];
    };
    if (lead) {
      step(first, rel.i);
      step(second, rel.j);
    } else shift = sub(to[0], from[0]);
    return radius(
      from
        .flatMap((p, i) => [
          p[0] + shift[0] - to[i][0],
          p[1] + shift[1] - to[i][1],
        ])
        .slice(lead ? 0 : 2),
    );
  };
}

function dimensionResidual(sk, d, byId) {
  if (!byId.has(d.entityId)) return null;
  if (d.entityB && !byId.has(d.entityB)) return null;
  const value = Math.max(1e-7, Number(d.value) || 0.1);
  if (d.kind === "angle") {
    const l = d.refs?.[0] || { type: "edge", id: d.entityId },
      m = d.refs?.[1] || { type: "edge", id: d.entityB };
    const turn = () => {
      const [u, v] = [l, m].map((ref) => {
        const g = resolveReference(sk, ref);
        return Math.atan2(g.b[1] - g.a[1], g.b[0] - g.a[0]);
      });
      return v - u + ((d.revB ? 1 : 0) - (d.revA ? 1 : 0)) * Math.PI;
    };
    if (!resolveReference(sk, l)?.b || !resolveReference(sk, m)?.b) return null;
    const goal = ((d.sign || 1) * value * tau) / 360;
    return () => [wrapPi(turn() - goal) * 10];
  }
  if (!Number.isFinite(measureDimension(sk, d))) return null;
  const [r, s] = d.refs || [];
  const parallel =
    d.kind === "spacing" &&
    s &&
    referenceKind(r) === "line" &&
    referenceKind(s) === "line";
  return () => {
    const out = [measureDimension(sk, d) - value];
    if (parallel) {
      const [g, h] = [r, s].map((x) => resolveReference(sk, x));
      out.push(cross(unit(sub(g.b, g.a)), unit(sub(h.b, h.a))) * 10);
    }
    return out;
  };
}

// Conditions that keep an entity's own shape valid.
function shapeResidual(e) {
  // An equation keeps its real size, whatever else moves.
  if (e.law?.type === "equation") {
    const size = lawEntity(e.law).controls;
    const span = dist(size[0], size[2]);
    return () => [dist(e.controls[0], e.controls[2]) - span];
  }
  if (e.form === "bezier" && e.controls.length > 4) return () => bezierBends(e.controls);
  if (e.kind === "ellipse")
    return () => {
      const [c, a, b] = e.controls;
      return [dot(unit(sub(a, c)), sub(b, c))];
    };
  if (e.form === "rectangle" || e.form === "parallelogram")
    return () => {
      const [a, b, c, d] = e.points;
      const out = sub(sub(b, a), sub(c, d));
      if (e.form === "rectangle") out.push(dot(unit(sub(b, a)), sub(d, a)));
      return out;
    };
  // An arc stores a middle point that could slide along it unnoticed. Keep it
  // at the same share of the chord so the arc never turns inside out.
  if (e.kind === "arc") {
    const share = () => {
      const v = sub([e.x2, e.y2], [e.x1, e.y1]),
        l = size(v);
      return [dot(v, sub([e.x3, e.y3], [e.x1, e.y1])) / l, l];
    };
    const [d, l] = share();
    if (!(l > 1e-6)) return null;
    return () => {
      const [x, now] = share();
      return [x - (d / l) * now];
    };
  }
  return null;
}

// Linked offsets that are rebuilt from their source after each solve.
export const isGenerated = (r) => (r.type === "Offset" && !!r.side) || !!r.generated;

export function relationIds(rel) {
  return ["a", "b", "c", "d", "e"]
    .map((k) => rel[k] || rel["r" + k]?.id)
    .filter(Boolean);
}

// Independent groups of entities are solved separately.
function components(sketch) {
  const byId = new Map(sketch.entities.map((e) => [e.id, e]));
  const fixed = new Set(
    sketch.relations.flatMap((r) =>
      r.type === "Fix" ? [r.a] : isGenerated(r) ? [r.b] : [],
    ),
  );
  const parent = new Map(sketch.entities.map((e) => [e.id, e.id]));
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const sources = [];
  const use = (source, ids) => {
    ids = [...new Set(ids)].filter((id) => byId.has(id));
    if (!ids.length) return;
    const free = ids.filter((id) => !fixed.has(id));
    for (const id of free) parent.set(find(id), find(free[0]));
    sources.push({ ...source, ids, root: free[0] || ids[0] });
  };
  sketch.relations.forEach((relation, index) => {
    if (relation.type !== "Fix") use({ relation, index }, relationIds(relation));
  });
  sketch.dimensions.forEach((dimension, index) => {
    const rebuilt =
      dimension.kind === "offset" &&
      sketch.relations.some(
        (r) => isGenerated(r) && r.b === dimension.entityB,
      );
    if (!dimension.driven && !rebuilt)
      use({ dimension, index }, [
        dimension.entityId,
        dimension.entityB,
        ...(dimension.refs || []).map((r) => r?.id),
      ]);
  });
  const groups = new Map();
  const group = (id) => {
    const key = find(id);
    if (!groups.has(key))
      groups.set(key, { ids: new Set(), sources: [], entities: [] });
    return groups.get(key);
  };
  for (const e of sketch.entities) {
    const g = group(e.id);
    g.ids.add(e.id);
    if (!fixed.has(e.id)) g.entities.push(e);
  }
  for (const s of sources) {
    const g = group(s.root);
    g.sources.push(s);
    for (const id of s.ids) g.ids.add(id);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    byId,
    local: {
      entities: [...g.ids].map((id) => byId.get(id)),
      relations: [],
      dimensions: [],
    },
  }));
}

function endpointsJoined(group) {
  const { byId, sources, local } = group;
  return (p, q) => {
    const ends = (ref) => {
      const e = byId.get(ref.id);
      if (!e || e.kind === "circle") return [];
      const n = ref.type === "edge" ? ref.i || 0 : 0;
      const count =
        (e.controls || e.points)?.length || (e.kind === "rect" ? 4 : 2);
      return [n, (n + 1) % count].map((i) => ({
        type: "vertex",
        id: ref.id,
        i,
      }));
    };
    const same = (r, s) =>
      r?.id === s.id && r.type === "vertex" && (r.i || 0) === s.i;
    for (const u of ends(p))
      for (const v of ends(q)) {
        if (
          sources.some(
            ({ relation: r }) =>
              r?.type === "Coincident" &&
              ((same(r.ra, u) && same(r.rb, v)) ||
                (same(r.ra, v) && same(r.rb, u))),
          ) ||
          dist(
            resolveReference(local, u).a,
            resolveReference(local, v).a,
          ) < 1e-6
        )
          return v;
      }
    // An endpoint lying on the other curve is also a point of tangency.
    for (const [list, other] of [
      [ends(p), q],
      [ends(q), p],
    ])
      for (const u of list)
        if (
          sources.some(
            ({ relation: r }) =>
              r?.type === "Coincident" &&
              ((same(r.ra, u) && r.b === other.id && r.rb?.type !== "vertex") ||
                (same(r.rb, u) &&
                  r.a === other.id &&
                  r.ra?.type !== "vertex")),
          )
        )
          return u;
    return null;
  };
}

function prepare(group) {
  const { entities, sources, local, byId } = group;
  const blocks = new Map();
  let n = 0;
  for (const e of entities) {
    const p = parameters(e);
    const count = p.read().length;
    blocks.set(e.id, { ...p, start: n, count });
    n += count;
  }
  const joined = endpointsJoined(group);
  const constraints = [];
  const push = (source, ids, f) => {
    if (!f) return;
    let first;
    try {
      first = f();
    } catch {
      return;
    }
    constraints.push({ source, f, rows: first.length, ids });
  };
  for (const s of sources)
    push(
      s,
      s.ids,
      s.relation
        ? relationResidual(local, s.relation, byId, joined)
        : dimensionResidual(local, s.dimension, byId),
    );
  for (const e of entities) push(null, [e.id], shapeResidual(e));
  const read = () => {
    const x = new Float64Array(n);
    for (const b of blocks.values()) x.set(b.read(), b.start);
    return x;
  };
  const write = (x) => {
    for (const b of blocks.values())
      b.write(Array.from(x.subarray(b.start, b.start + b.count)));
  };
  const evaluate = () => {
    try {
      return constraints.flatMap((c) => c.f());
    } catch {
      return [NaN];
    }
  };
  // Each row only touches the entities named by its constraint.
  const jacobian = () => {
    const rows = [];
    for (const c of constraints) {
      const out = Array.from({ length: c.rows }, () => new Map());
      for (const id of c.ids) {
        const b = blocks.get(id);
        if (!b) continue;
        const x = b.read();
        for (let k = 0; k < b.count; k++) {
          const h = 1e-5 * Math.max(1, Math.abs(x[k]) * 0.01);
          const y = [...x];
          y[k] = x[k] + h;
          b.write(y);
          const hi = c.f();
          y[k] = x[k] - h;
          b.write(y);
          const lo = c.f();
          for (let i = 0; i < c.rows; i++) {
            const v = (hi[i] - lo[i]) / (2 * h);
            if (Math.abs(v) > 1e-9) out[i].set(b.start + k, v);
          }
        }
        b.write(x);
      }
      rows.push(...out);
    }
    return rows;
  };
  return { n, blocks, constraints, read, write, evaluate, jacobian };
}

const worst = (r) => {
  let m = 0;
  for (const v of r) {
    if (!Number.isFinite(v)) return Infinity;
    m = Math.max(m, Math.abs(v));
  }
  return m;
};
const energy = (r) => {
  let s = 0;
  for (const v of r) s += v * v;
  return Number.isFinite(s) ? s : Infinity;
};

// Cholesky solution of the small damped normal equations.
function solveSymmetric(A, b) {
  const n = b.length;
  for (let j = 0; j < n; j++) {
    const row = A[j];
    let d = row[j];
    for (let k = 0; k < j; k++) d -= row[k] * row[k];
    if (!(d > 0)) return null;
    const pivot = (row[j] = Math.sqrt(d));
    for (let i = j + 1; i < n; i++) {
      const other = A[i];
      let s = other[j];
      for (let k = 0; k < j; k++) s -= other[k] * row[k];
      other[j] = s / pivot;
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= A[i][k] * y[k];
    y[i] = s / A[i][i];
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= A[k][i] * y[k];
    y[i] = s / A[i][i];
  }
  return y;
}

function iterate(system, weights, limit = 60) {
  let r = system.evaluate();
  let damping = 1e-10;
  for (let step = 0; step < limit; step++) {
    if (worst(r) < 1e-10) return true;
    if (worst(r) === Infinity) return false;
    const J = system.jacobian();
    const m = J.length;
    const columns = new Map();
    J.forEach((row, i) =>
      row.forEach((v, k) => {
        if (!columns.has(k)) columns.set(k, []);
        columns.get(k).push([i, v]);
      }),
    );
    const base = Array.from({ length: m }, () => new Float64Array(m));
    for (const [k, list] of columns)
      for (const [i, u] of list)
        for (const [j, v] of list)
          if (j <= i) base[i][j] += u * v * weights[k];
    let trace = 0;
    for (let i = 0; i < m; i++) trace = Math.max(trace, base[i][i]);
    const x = system.read();
    const now = energy(r);
    let improved = false;
    for (let attempt = 0; attempt < 12; attempt++) {
      const A = base.map((row) => row.slice());
      for (let i = 0; i < m; i++) A[i][i] += damping * (trace || 1);
      const y = solveSymmetric(A, r);
      if (y) {
        const dx = new Float64Array(system.n);
        for (const [k, list] of columns)
          for (const [i, v] of list) dx[k] -= weights[k] * v * y[i];
        system.write(x.map((v, i) => v + dx[i]));
        const next = system.evaluate();
        if (energy(next) < now * (1 - 1e-6)) {
          r = next;
          improved = true;
          damping = Math.max(1e-13, damping / 20);
          break;
        }
      }
      damping = Math.min(1e4, damping * 20);
    }
    if (!improved) {
      system.write(x);
      break;
    }
  }
  return worst(system.evaluate()) < ACCEPT;
}

function collapsed(e, before) {
  const flat = (a, b) => size(sub(a, b)) < 1e-6;
  if (e.r != null && !(e.r > 1e-7)) return true;
  if (isLine(e))
    return (
      flat([e.x1, e.y1], [e.x2, e.y2]) &&
      !flat([before.x1, before.y1], [before.x2, before.y2])
    );
  if (e.kind === "rect")
    return (
      Math.min(Math.abs(e.x1 - e.x2), Math.abs(e.y1 - e.y2)) < 1e-6 &&
      Math.min(
        Math.abs(before.x1 - before.x2),
        Math.abs(before.y1 - before.y2),
      ) >= 1e-6
    );
  if (e.kind === "arc") {
    // Bulging the other way means the solver jumped to a mirror solution.
    const g = arcGeometry(before);
    return !!g && Math.sign(arcGeometry(e)?.delta || 0) !== Math.sign(g.delta);
  }
  if (e.points)
    return e.points.some(
      (p, i) =>
        flat(p, e.points[(i + 1) % e.points.length]) &&
        !flat(before.points[i], before.points[(i + 1) % e.points.length]),
    );
  return false;
}

const restore = (target, source) => {
  for (const k of Object.keys(target)) if (!(k in source)) delete target[k];
  Object.assign(target, structuredClone(source));
};

export function satisfied(sketch) {
  return components(sketch).every(
    (g) => worst(prepare(g).evaluate()) < 1e-9,
  );
}

// Close all constraints, starting from the current geometry. Returns the
// relations and dimensions that cannot be satisfied together.
// drag: { ids, ref, hold } names geometry that should stay under the pointer,
// or exactly in place with hold.
export function closeConstraints(sketch, entry, drag) {
  const before = new Map(entry.map((e) => [e.id, e]));
  for (const r of sketch.relations)
    if (r.type === "Fix" || isGenerated(r)) {
      const id = r.type === "Fix" ? r.a : r.b;
      const e = sketch.entities.find((x) => x.id === id);
      if (e && before.has(e.id)) restore(e, before.get(e.id));
    }
  const relations = [],
    dimensions = [];
  for (const group of components(sketch)) {
    if (!group.sources.length && !group.entities.some((e) => e.form)) continue;
    const attempt = (fromEntry, staged) => {
      if (fromEntry)
        for (const e of group.entities)
          if (before.has(e.id)) restore(e, before.get(e.id));
      const system = prepare(group);
      if (worst(system.evaluate()) < 1e-10) return true;
      const weights = new Float64Array(system.n).fill(1);
      // Copies and offsets give way before the geometry they came from.
      const followers = new Set(
        group.sources
          .filter((s) => ["Pattern", "Offset"].includes(s.relation?.type))
          .map((s) => s.relation.b),
      );
      const held = new Float64Array(system.n).fill(1);
      for (const [id, block] of system.blocks)
        if (!followers.has(id))
          held.fill(0, block.start, block.start + block.count);
      const close = (sys) =>
        (!drag && followers.size > 0 && iterate(sys, held)) ||
        iterate(sys, weights);
      for (const id of drag?.ids || []) {
        const block = system.blocks.get(id);
        if (!block) continue;
        for (let k = 0; k < block.count; k++)
          if (!drag.ref || sensitive(group.local, drag.ref, block, k))
            weights[block.start + k] = drag.hold ? 0 : 1e-5;
      }
      if (!staged) return close(system);
      // Walk large dimension changes toward the requested value.
      const changed = group.sources
        .filter((s) => s.dimension)
        .map(({ dimension: d }) => ({
          d,
          goal: d.value,
          from: measureDimension(group.local, d),
        }))
        .filter((c) => Number.isFinite(c.from) && Number.isFinite(+c.goal));
      const steps = 12;
      let good = true;
      for (let i = 1; good && i <= steps; i++) {
        for (const c of changed)
          c.d.value = c.from + ((c.goal - c.from) * i) / steps;
        good = close(prepare(group));
      }
      for (const c of changed) c.d.value = c.goal;
      return good && worst(prepare(group).evaluate()) < ACCEPT;
    };
    const valid = () =>
      group.entities.every((e) => !collapsed(e, before.get(e.id) || e));
    const solved =
      (attempt(false) && valid()) ||
      (!drag &&
        ((attempt(true, true) && valid()) || (attempt(true) && valid())));
    if (solved) continue;
    // The best compromise shows which constraints disagree.
    attempt(true);
    for (const c of prepare(group).constraints) {
      if (!c.source || worst(c.f()) < 1e-5) continue;
      if (c.source.relation) relations.push(c.source.index);
      else dimensions.push(c.source.index);
    }
    for (const e of group.entities)
      if (before.has(e.id)) restore(e, before.get(e.id));
    if (!relations.length && !dimensions.length)
      for (const s of group.sources)
        (s.relation ? relations : dimensions).push(s.index);
  }
  return { relations, dimensions };
}

function sensitive(local, ref, block, k) {
  const place = () => {
    const g = resolveReference(local, ref);
    return [...g.a, ...(g.b || []), ref.type === "round" ? g.r : 0];
  };
  const x = block.read();
  const was = place();
  const y = [...x];
  y[k] += 1e-4;
  block.write(y);
  const now = place();
  block.write(x);
  return now.some((v, i) => Math.abs(v - was[i]) > 1e-8);
}

// Row reduction with complete pivoting. A parameter is determined when its
// reduced row has no dependence on any free parameter.
function reduce(rows, n) {
  const A = rows
    .map((row) => {
      const v = new Float64Array(n);
      let s = 0;
      row.forEach((x, k) => {
        v[k] = x;
        s += x * x;
      });
      s = Math.sqrt(s);
      if (s > 1e-9) for (let k = 0; k < n; k++) v[k] /= s;
      return s > 1e-9 ? v : null;
    })
    .filter(Boolean);
  const pivots = [];
  for (let rank = 0; rank < A.length; rank++) {
    let best = 1e-6,
      pr = -1,
      pc = -1;
    for (let i = rank; i < A.length; i++)
      for (let k = 0; k < n; k++)
        if (Math.abs(A[i][k]) > best) {
          best = Math.abs(A[i][k]);
          pr = i;
          pc = k;
        }
    if (pr < 0) break;
    [A[rank], A[pr]] = [A[pr], A[rank]];
    const row = A[rank],
      p = row[pc];
    for (let k = 0; k < n; k++) row[k] /= p;
    for (let i = 0; i < A.length; i++) {
      if (i === rank || !A[i][pc]) continue;
      const f = A[i][pc];
      for (let k = 0; k < n; k++) A[i][k] -= f * row[k];
    }
    pivots.push(pc);
  }
  const taken = new Set(pivots);
  const determined = new Set(
    pivots.filter((_, i) => {
      for (let k = 0; k < n; k++)
        if (!taken.has(k) && Math.abs(A[i][k]) > 1e-5) return false;
      return true;
    }),
  );
  return { rank: pivots.length, determined };
}

// Which entities are fully located, and how many ways the sketch can move.
export function analyseSketch(sketch) {
  const defined = new Set();
  let freedom = 0;
  const copy = {
    entities: structuredClone(sketch.entities),
    relations: sketch.relations,
    dimensions: sketch.dimensions,
  };
  for (const group of components(copy)) {
    for (const id of group.ids)
      if (!group.entities.some((e) => e.id === id)) defined.add(id);
    if (!group.entities.length) continue;
    const system = prepare(group);
    if (system.n > 900) {
      freedom += 1;
      continue;
    }
    const { rank, determined } = reduce(system.jacobian(), system.n);
    freedom += system.n - rank;
    for (const [id, b] of system.blocks) {
      let free = false;
      for (let k = 0; k < b.count; k++)
        if (!determined.has(b.start + k)) free = true;
      if (!free) defined.add(id);
    }
  }
  for (const r of sketch.relations)
    if (isGenerated(r) && !defined.has(r.a)) defined.delete(r.b);
  return { defined, freedom };
}

// A new driving dimension is redundant when it removes no freedom.
export function overdefines(sketch, dimension) {
  const base = {
    entities: sketch.entities,
    relations: sketch.relations,
    dimensions: sketch.dimensions,
  };
  const next = {
    ...base,
    dimensions: [...sketch.dimensions, { ...dimension, driven: false }],
  };
  return analyseSketch(next).freedom >= analyseSketch(base).freedom;
}
