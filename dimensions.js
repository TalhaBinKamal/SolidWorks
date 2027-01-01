// References keep the entity and sub-element, so dimensions follow later edits.
const add = ([x, y], [u, v], k = 1) => [x + k * u, y + k * v];
const sub = (a, b) => add(a, b, -1);
const dot = ([a, b], [c, d]) => a * c + b * d;
const cross = ([a, b], [c, d]) => a * d - b * c;
const length = (v) => Math.hypot(...v);
const unit = (v) => (length(v) ? v.map((x) => x / length(v)) : [1, 0]);
const angle = ([x, y]) => Math.atan2(y, x);
const direction = (t) => [Math.cos(t), Math.sin(t)];
const mid = (a, b) => add(a, sub(b, a), 0.5);
const tau = 2 * Math.PI;
const wrap = (t) => ((t % tau) + tau) % tau;
const eps = 1e-7;

export function arcGeometry(e) {
  const a = [e.x1, e.y1],
    u = sub([e.x2, e.y2], a),
    v = sub([e.x3, e.y3], a);
  const k = 2 * cross(u, v);
  if (Math.abs(k) < eps) return null;
  const center = add(a, [
    (dot(u, u) * v[1] - dot(v, v) * u[1]) / k,
    (dot(v, v) * u[0] - dot(u, u) * v[0]) / k,
  ]);
  const start = angle(sub(a, center)),
    end = angle(sub([e.x2, e.y2], center));
  const sweep = wrap(end - start);
  const delta =
    wrap(angle(sub([e.x3, e.y3], center)) - start) <= sweep
      ? sweep
      : sweep - tau;
  return { a: center, r: length(sub(a, center)), start, delta };
}
function onArc(arc, p) {
  return (
    arc.delta == null ||
    wrap((angle(sub(p, arc.a)) - arc.start) * Math.sign(arc.delta)) <=
      Math.abs(arc.delta) + eps
  );
}
export function arcPath(e, pt, scale) {
  const g = arcGeometry(e);
  const r = g?.r * scale;
  return `M${pt([e.x1, e.y1])} ${g ? `A${r} ${r} 0 ${Math.abs(g.delta) > Math.PI ? 1 : 0} ${g.delta < 0 ? 1 : 0}` : "L"} ${pt([e.x2, e.y2])}`;
}

function vertices(e) {
  if (e.kind === "point") return [[e.cx, e.cy]];
  if (e.controls) return e.controls;
  if (e.points) return e.points;
  if (e.kind === "rect")
    return [
      [e.x1, e.y1],
      [e.x2, e.y1],
      [e.x2, e.y2],
      [e.x1, e.y2],
    ];
  return [
    [e.x1, e.y1],
    [e.x2, e.y2],
  ];
}
export function resolveReference(sk, ref) {
  if (!ref) return null;
  if (!ref.id) return ref;
  const e = sk.entities.find((x) => x.id === ref.id);
  if (!e) return null;
  if (ref.type === "center" || ref.type === "round") {
    const g =
      e.kind === "arc"
        ? arcGeometry(e)
        : e.kind === "ellipse"
          ? { a: e.controls[0] }
          : ["rect", "slot"].includes(e.kind)
            ? { a: [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2] }
            : { a: [e.cx, e.cy], r: e.r };
    if (!g) return null;
    return ref.type === "center" ? { a: g.a, e } : { ...g, e };
  }
  if (ref.type === "width") {
    const u = unit([e.x2 - e.x1, e.y2 - e.y1]),
      normal = [-u[1], u[0]];
    const c = [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2];
    return { a: add(c, normal, e.r), b: add(c, normal, -e.r), e };
  }
  const pts = vertices(e),
    i = ref.i || 0;
  return {
    a: pts[i],
    b: ref.type === "edge" ? pts[(i + 1) % pts.length] : null,
    e,
  };
}
function projected(point, a, b, bounded = false) {
  const v = sub(b, a),
    t = dot(sub(point, a), v) / (dot(v, v) || 1);
  return add(a, v, bounded ? Math.max(0, Math.min(1, t)) : t);
}

export function pickReference(sk, p, tol, support = []) {
  let best = null,
    score = Infinity;
  function consider(ref) {
    const g = resolveReference(sk, ref);
    if (!g) return;
    let dist;
    if (g.r) {
      if (!onArc(g, p)) return;
      dist = Math.abs(length(sub(p, g.a)) - g.r);
    } else if (g.b) {
      dist = length(sub(p, projected(p, g.a, g.b, true)));
      if (g.e?.kind === "slot") dist = Math.min(dist, Math.abs(dist - g.e.r));
    } else dist = length(sub(p, g.a));
    const priority = dist + (g.b || g.r ? tol * 0.85 : 0);
    if (dist <= tol && priority < score) {
      score = priority;
      best = ref;
    }
  }
  const ends = (e) =>
    e.form === "bezier" && !sk.handles ? e.controls.map((_, i) => i).filter((i) => i % 3 === 0) : e.fitted ? (e.closed ? [] : [0, e.controls.length - 1]) : null;
  consider({ type: "origin", a: [0, 0] });
  for (const e of sk.entities) {
    const id = e.id;
    if (e.kind === "point" || e.controls) {
      (ends(e) || vertices(e).map((_, i) => i)).forEach((i) =>
        consider({ type: "vertex", id, i }),
      );
      continue;
    }
    if (e.kind === "slot") {
      const d = length(sub(p, projected(p, [e.x1, e.y1], [e.x2, e.y2], true)));
      if (
        Math.abs(d - e.r) <= tol &&
        Math.abs(d - e.r) < d &&
        Math.abs(d - e.r) < score
      ) {
        score = Math.abs(d - e.r);
        best = { type: "width", id };
      }
    }
    if (e.kind === "circle" || e.kind === "arc") {
      consider({ type: "center", id });
      consider({ type: "round", id });
      if (e.kind === "circle") continue;
    }
    if (
      !["rect", "line", "centerline", "slot", "arc", "polygon"].includes(e.kind)
    )
      continue;
    const pts = vertices(e);
    for (let i = 0; i < pts.length; i++) {
      consider({ id, i, type: "vertex" });
      if (e.kind !== "arc" && (i === 0 || pts.length > 2))
        consider({ id, i, type: "edge" });
    }
  }
  for (const loop of support) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i],
        b = loop[(i + 1) % loop.length];
      if (length(sub(a, b)) < tol * 2) continue;
      consider({ type: "fixed", a });
      consider({ type: "fixed", a, b });
    }
  }
  return best;
}

export function dimensionOrientation(a, b, p, aligned = false) {
  if (aligned) return "A";
  if (Math.abs(a[0] - b[0]) < eps) return "V";
  if (Math.abs(a[1] - b[1]) < eps) return "H";
  const outsideX = (p[0] - a[0]) * (p[0] - b[0]) > 0;
  const outsideY = (p[1] - a[1]) * (p[1] - b[1]) > 0;
  if (outsideX === outsideY) return "A";
  return outsideX ? "V" : "H";
}
function spacing(a, b) {
  if (a.b) return [projected(b.a, a.a, a.b), b.a];
  if (b.b) return [a.a, projected(a.a, b.a, b.b)];
  return [a.a, b.a];
}
function intersection(a, b) {
  const u = sub(a.b, a.a),
    v = sub(b.b, b.a);
  if (Math.abs(cross(unit(u), unit(v))) < eps) return null;
  return add(a.a, u, cross(sub(b.a, a.a), v) / cross(u, v));
}
// Choose the pair of rays enclosing the pointer, including supplementary angles.
function sector(a, b, p, c) {
  const u = angle(sub(a.b, a.a)),
    v = angle(sub(b.b, b.a)),
    t = angle(sub(p, c));
  const du = wrap(t - u),
    dv = wrap(t - v);
  let revA = du >= Math.PI,
    revB = dv >= Math.PI;
  // Keep the closest preceding ray and the next ray from the other line.
  if (du % Math.PI < dv % Math.PI) revB = !revB;
  else revA = !revA;
  const delta = wrap(v - u + (Number(revB) - Number(revA)) * Math.PI);
  const signed = delta > Math.PI ? delta - tau : delta;
  return {
    revA,
    revB,
    sign: Math.sign(signed),
    value: (Math.abs(signed) * 360) / tau,
  };
}
const projectedLength = (a, b, orient) =>
  orient === "H"
    ? Math.abs(a[0] - b[0])
    : orient === "V"
      ? Math.abs(a[1] - b[1])
      : length(sub(a, b));

export function proposeDimension(sk, refs, p, shift = false, mode = "auto") {
  const orientAt = (u, v) =>
    !shift &&
    ["H", "V", "A"].includes(mode) &&
    projectedLength(u, v, mode) > eps
      ? mode
      : dimensionOrientation(u, v, p, shift);
  if (!sk || !refs?.length || !p) return null;
  let [r, s] = refs;
  const isAnchored = (ref) =>
    !ref?.id ||
    ref.type === "origin" ||
    sk.relations?.some(
      (rel) =>
        rel.a === ref.id &&
        (rel.type === "Fix" || (rel.type === "Coincident" && rel.toOrigin)),
    );
  if (s && isAnchored(s) && !isAnchored(r)) [r, s] = [s, r];
  let a = resolveReference(sk, r),
    b = resolveReference(sk, s);
  if (!a || (!r.id && !s?.id)) return null;
  // An endpoint on the origin shares the same pick location. Use its
  // actual vertex when sizing this entity, keeping the anchor in place.
  if (r.type === "origin" && s?.type === "vertex" && b?.e) {
    const i = vertices(b.e).findIndex((v) => length(v) < eps);
    if (i >= 0 && i !== s.i)
      return proposeDimension(
        sk,
        [{ type: "vertex", id: s.id, i }, s],
        p,
        shift,
        mode,
      );
  }
  const d = { entityId: r.id || s?.id, tx: p[0], ty: p[1], refs: [r] };
  if (r.type === "width") {
    if (s) return null;
    Object.assign(d, { kind: "slotWidth", orient: "A", value: a.e.r * 2 });
  } else if (s) {
    if (!b || s.type === "width") return null;
    if (a.b && b.b) {
      const c = intersection(a, b);
      if (c) {
        // Rotate a free line, never distort a rectangular reference.
        const fixed = (g) =>
          !["line", "centerline"].includes(g.e?.kind) ||
          sk.relations?.some(
            (rel) =>
              rel.a === g.e?.id &&
              [
                "Horizontal",
                "Vertical",
                "Perpendicular",
                "Parallel",
                "Fix",
              ].includes(rel.type),
          );
        if (fixed(b) && !fixed(a)) [a, b, r, s] = [b, a, s, r];
        Object.assign(d, { kind: "angle", ...sector(a, b, p, c) });
        if (fixed(b)) d.readOnly = true;
      }
    }
    if (!d.kind) {
      const [u, v] = spacing(a, b);
      const orient = a.b || b.b ? "A" : orientAt(u, v);
      const value = projectedLength(u, v, orient);
      if (value < eps) return null;
      Object.assign(d, { kind: "spacing", orient, value });
      if (r.type === "origin" && b.e.kind === "circle" && orient !== "A") {
        d.kind = orient === "H" ? "originX" : "originY";
        d.sign = Math.sign(v[orient === "H" ? 0 : 1]) || 1;
      }
      if (r.id === s.id) {
        if (
          a.e.kind === "rect" &&
          (Math.abs(u[0] - v[0]) < eps || Math.abs(u[1] - v[1]) < eps)
        )
          d.kind = Math.abs(u[0] - v[0]) < eps ? "rectHeight" : "rectWidth";
        else if (["line", "centerline"].includes(a.e.kind) && !a.b && !b.b)
          d.kind = "lineLength";
        else if (a.e.kind === "ellipse" && (r.i === 0 || s.i === 0)) {
          d.kind = "ellipseRadius";
          d.index = r.i || s.i;
          d.orient = "A";
          d.value = length(sub(u, v));
        } else d.readOnly = true;
      }
    }
    d.refs = [r, s];
    d.entityId = r.id || s.id;
    if (r.id && s.id && r.id !== s.id) d.entityB = s.id;
  } else if (a.r) {
    const radius =
      (mode === "radius" || (mode !== "diameter" && a.e.kind === "arc")) !==
      shift;
    d.kind = radius ? "radius" : "diameter";
    d.value = a.r * (radius ? 1 : 2);
  } else if (a.b) {
    const k = a.e.kind;
    d.kind =
      k === "slot"
        ? "slotLength"
        : k === "rect"
          ? r.i % 2
            ? "rectHeight"
            : "rectWidth"
          : "lineLength";
    d.orient = k === "slot" ? "A" : orientAt(a.a, a.b);
    d.value = projectedLength(a.a, a.b, d.orient);
    if (k === "polygon" && !a.e.form) d.readOnly = true;
  } else return null;
  if (
    sk.relations?.some(
      (rel) => rel.type === "Fix" && rel.a === (d.entityB || d.entityId),
    )
  )
    d.readOnly = true;
  if (d.readOnly) d.driven = true;
  return d.value > eps ? d : null;
}

// Nearest points between an entity and its offset, for the offset dimension.
function offsetSpan(e, f) {
  const center = (x) =>
    x.kind === "arc" ? arcGeometry(x) : { a: [x.cx, x.cy], r: x.r };
  if (["circle", "arc"].includes(e.kind)) {
    const g = center(e),
      h = center(f);
    if (!g || !h) return null;
    const v = direction(
      g.delta == null ? Math.PI / 4 : g.start + g.delta / 2,
    );
    return { a: add(g.a, v, g.r), b: add(g.a, v, h.r), orient: "A" };
  }
  // Rebuilt curves start at the offset of the source's first point.
  if (e.controls && f.controls)
    return {
      a: e.controls[e.kind === "ellipse" ? 1 : 0],
      b: f.controls[0],
      orient: "A",
    };
  const side = (x) => {
    const [a, b] =
      x.kind === "rect"
        ? [
            [Math.min(x.x1, x.x2), Math.min(x.y1, x.y2)],
            [Math.max(x.x1, x.x2), Math.min(x.y1, x.y2)],
          ]
        : vertices(x);
    if (x.kind !== "slot") return [a, b];
    const u = unit(sub(b, a)),
      n = [-u[1], u[0]];
    return [add(a, n, x.r), add(b, n, x.r)];
  };
  const [a, b] = side(e),
    to = mid(...side(f));
  return { a: projected(to, a, b), b: to, orient: "A" };
}

function geometry(sk, d) {
  const e = sk.entities.find((e) => e.id === d.entityId);
  if (!e) return null;
  const [a, b] = d.refs?.map((r) => resolveReference(sk, r)) || [];
  if (d.kind === "diameter" || d.kind === "radius")
    return e.kind === "arc" ? arcGeometry(e) : { a: [e.cx, e.cy], r: e.r };
  if (d.kind === "angle") {
    const l = a || resolveReference(sk, { type: "edge", id: d.entityId }),
      m = b || resolveReference(sk, { type: "edge", id: d.entityB });
    const c = l && m && intersection(l, m);
    if (!c) return null;
    const u = angle(sub(l.b, l.a)) + (d.revA ? Math.PI : 0);
    const v = angle(sub(m.b, m.a)) + (d.revB ? Math.PI : 0);
    const delta = wrap(v - u + Math.PI) - Math.PI;
    return { c, u, delta, l, m };
  }
  if (d.kind === "rectWidth") {
    const y =
      (d.ty ?? Infinity) > (e.y1 + e.y2) / 2
        ? Math.max(e.y1, e.y2)
        : Math.min(e.y1, e.y2);
    return { a: [e.x1, y], b: [e.x2, y], orient: "H" };
  }
  if (d.kind === "rectHeight") {
    const x =
      (d.tx ?? Infinity) > (e.x1 + e.x2) / 2
        ? Math.max(e.x1, e.x2)
        : Math.min(e.x1, e.x2);
    return { a: [x, e.y1], b: [x, e.y2], orient: "V" };
  }
  if (d.kind === "offset") {
    const f = sk.entities.find((x) => x.id === d.entityB);
    return f ? offsetSpan(e, f) : null;
  }
  if (d.kind === "ellipseRadius")
    return { a: e.controls[0], b: e.controls[d.index], orient: "A" };
  if (d.kind === "spacing") {
    if (!a || !b) return null;
    const [p, q] = spacing(a, b);
    return { a: p, b: q, orient: d.orient };
  }
  if (d.kind === "originX" || d.kind === "originY")
    return {
      a: [0, 0],
      b: [e.cx ?? e.x1, e.cy ?? e.y1],
      orient: d.kind === "originX" ? "H" : "V",
    };
  if (d.kind === "distance") {
    const second = sk.entities.find((x) => x.id === d.entityB);
    if (!second) return null;
    return { a: [e.cx, e.cy], b: [second.cx, second.cy], orient: d.orient };
  }
  if (a?.b) return { a: a.a, b: a.b, orient: d.orient };
  return { a: [e.x1, e.y1], b: [e.x2, e.y2], orient: d.orient };
}

export function measureDimension(sk, d) {
  const g = geometry(sk, d);
  if (!g) return NaN;
  if (g.c) return (Math.abs(g.delta) * 360) / tau;
  if (g.r != null) return g.r * (d.kind === "diameter" ? 2 : 1);
  return projectedLength(g.a, g.b, g.orient);
}

export function driveDimension(sk, d, val) {
  if (d.kind === "angle") {
    const g = geometry(sk, d);
    if (!g || !g.m.e) return;
    const e = g.m.e;
    const v = direction(
      g.u + ((d.sign || 1) * val * tau) / 360 - (d.revB ? Math.PI : 0),
    );
    const len = length(sub(g.m.b, g.m.a));
    // Keep a shared vertex in place, even when it is the line's second end.
    if (length(sub(g.c, g.m.b)) < eps) [e.x1, e.y1] = add(g.m.b, v, -len);
    else [e.x2, e.y2] = add(g.m.a, v, len);
  } else if (d.kind === "spacing") {
    const [a, b] = d.refs.map((r) => resolveReference(sk, r));
    if (!a || !b?.e) return;
    const [from, to] = spacing(a, b),
      v = sub(to, from);
    if (d.orient === "H") v[1] = 0;
    if (d.orient === "V") v[0] = 0;
    const [dx, dy] = add([0, 0], unit(v), val - length(v));
    const e = b.e;
    const refB = d.refs[1];
    if (e.kind === "rect" && (refB?.type === "edge" || refB?.type === "vertex")) {
      // Windows SOLIDWORKS behavior: moving a single rectangle edge or corner
      // adjusts only that edge/corner while keeping the other edges fixed,
      // unless a driving width/height dimension locks that span.
      const hasLockedW = sk.dimensions?.some(
        (q) => !q.driven && q.entityId === e.id && q.kind === "rectWidth",
      );
      const hasLockedH = sk.dimensions?.some(
        (q) => !q.driven && q.entityId === e.id && q.kind === "rectHeight",
      );
      const originAnchored = sk.relations?.some(
        (rel) => rel.type === "Coincident" && rel.toOrigin && rel.a === e.id,
      );
      const i = refB.i || 0;
      const moveAxis = (primary, opposite, delta, locked) => {
        if (Math.abs(delta) <= eps) return;
        if (locked) {
          e[primary] += delta;
          e[opposite] += delta;
        } else if (e.centered && originAnchored) {
          e[primary] += delta;
          e[opposite] -= delta;
        } else {
          const next = e[primary] + delta;
          if (Math.abs(next - e[opposite]) < 1e-4) {
            e[primary] = next;
            e[opposite] += delta;
          } else {
            e[primary] = next;
          }
        }
      };
      if (refB.type === "edge") {
        if (i === 0) {
          moveAxis("y1", "y2", dy, hasLockedH);
          if (Math.abs(dx) > eps) {
            e.x1 += dx;
            e.x2 += dx;
          }
        } else if (i === 2) {
          moveAxis("y2", "y1", dy, hasLockedH);
          if (Math.abs(dx) > eps) {
            e.x1 += dx;
            e.x2 += dx;
          }
        } else if (i === 3) {
          moveAxis("x1", "x2", dx, hasLockedW);
          if (Math.abs(dy) > eps) {
            e.y1 += dy;
            e.y2 += dy;
          }
        } else if (i === 1) {
          moveAxis("x2", "x1", dx, hasLockedW);
          if (Math.abs(dy) > eps) {
            e.y1 += dy;
            e.y2 += dy;
          }
        }
      } else {
        const xKey = i === 1 || i === 2 ? "x2" : "x1";
        const xOpp = xKey === "x1" ? "x2" : "x1";
        const yKey = i === 2 || i === 3 ? "y2" : "y1";
        const yOpp = yKey === "y1" ? "y2" : "y1";
        moveAxis(xKey, xOpp, dx, hasLockedW);
        moveAxis(yKey, yOpp, dy, hasLockedH);
      }
    } else if (
      (e.kind === "line" || e.kind === "centerline") &&
      refB?.type === "vertex" &&
      !sk.dimensions?.some(
        (q) => !q.driven && q.entityId === e.id && q.kind === "lineLength",
      )
    ) {
      const k = refB.i ? 2 : 1;
      const isH = sk.relations?.some(
        (rel) => rel.a === e.id && rel.type === "Horizontal",
      );
      const isV = sk.relations?.some(
        (rel) => rel.a === e.id && rel.type === "Vertical",
      );
      if (isV) {
        e.x1 += dx;
        e.x2 += dx;
      } else {
        e["x" + k] += dx;
      }
      if (isH) {
        e.y1 += dy;
        e.y2 += dy;
      } else {
        e["y" + k] += dy;
      }
    } else if (e.controls) e.controls = e.controls.map((p) => add(p, [dx, dy]));
    else if (e.kind === "circle" || e.kind === "point") {
      e.cx += dx;
      e.cy += dy;
    } else if (e.kind === "polygon") {
      if (e.form) {
        e.points = e.points.map((p) => add(p, [dx, dy]));
      } else if (refB?.type === "edge") {
        const n = e.points.length;
        const i = refB.i || 0;
        const j = (i + 1) % n;
        e.points[i] = add(e.points[i], [dx, dy]);
        e.points[j] = add(e.points[j], [dx, dy]);
      } else if (refB?.type === "vertex") {
        const i = refB.i || 0;
        e.points[i] = add(e.points[i], [dx, dy]);
      } else {
        e.points = e.points.map((p) => add(p, [dx, dy]));
      }
    } else
      for (let i = 1; i <= (e.kind === "arc" ? 3 : 2); i++) {
        e["x" + i] += dx;
        e["y" + i] += dy;
      }
  } else if (d.kind === "radius" || d.kind === "diameter") {
    const e = sk.entities.find((e) => e.id === d.entityId);
    const r = d.kind === "radius" ? val : val / 2;
    if (e.kind === "arc") {
      const arc = arcGeometry(e);
      if (!arc) return;
      for (let i = 1; i <= 3; i++) {
        const v = sub([e["x" + i], e["y" + i]], arc.a);
        [e["x" + i], e["y" + i]] = add(arc.a, v, r / arc.r);
      }
    } else e.r = r;
  }
}

export function sameDimension(d, q) {
  if (d.entityId !== q.entityId || d.entityB !== q.entityB) return false;
  if (["radius", "diameter"].includes(d.kind))
    return ["radius", "diameter"].includes(q.kind);
  if (d.kind !== q.kind) return false;
  if (d.kind === "spacing")
    return (
      d.orient === q.orient && JSON.stringify(d.refs) === JSON.stringify(q.refs)
    );
  if (d.kind === "ellipseRadius") return d.index === q.index;
  if (d.kind === "lineLength") return (d.orient || "A") === (q.orient || "A");
  return true;
}

const line = (a, b) => `<path d="M${a}L${b}" fill="none"/>`;
const arrow = (tip, v) => {
  const u = unit(v),
    side = [-u[1], u[0]],
    base = add(tip, u, 9);
  return `<path d="M${tip}L${add(base, side, 1.65)}L${add(base, side, -1.65)}Z" stroke="none"/>`;
};
export function referenceSvg(sk, refs, pt, scale) {
  return refs
    .map((r, i) => {
      if (!r) return "";
      const g = resolveReference(sk, r);
      if (!g) return "";
      const a = pt(g.a);
      let mark;
      if (g.b) mark = line(a, pt(g.b));
      else if (g.e?.kind === "arc" && g.r)
        mark = `<path d="${arcPath(g.e, pt, scale)}"/>`;
      else
        mark = `<circle cx="${a[0]}" cy="${a[1]}" r="${g.r ? g.r * scale : 5}"/>`;
      return `<g pointer-events="none" fill="none" stroke-width="3" stroke="${i === 0 ? "#f58610" : "#00a1fa"}">${mark}</g>`;
    })
    .join("");
}
export function dimensionSvg(
  sk,
  d,
  idx,
  pt,
  scale,
  factor,
  customLabel,
  colorOverride,
) {
  const g = geometry(sk, d);
  if (!g) return "";
  const preview = idx < 0;
  const color = preview
    ? "#1853aa"
    : colorOverride || (d.driven ? "#707981" : "#161a23");
  const value = (d.value * (g.c ? 1 : factor)).toFixed(d.precision ?? 2);
  let label = g.c
    ? value + "°"
    : d.kind === "diameter"
      ? "Ø" + value
      : d.kind === "radius"
        ? "R" + value
        : value;
  if (d.driven) label = "(" + label + ")";
  if (customLabel) label = customLabel;
  const width = label.length * 7.1 + 8;
  let mark = "",
    pos,
    rot = 0;
  const textAt = d.tx != null ? pt([d.tx, d.ty]) : null;
  if (g.c) {
    const c = pt(g.c),
      u = -g.u,
      delta = -g.delta;
    const r = Math.max(22, textAt ? length(sub(textAt, c)) : 54);
    const at = (t) => add(c, direction(t), r);
    const a = at(u),
      b = at(u + delta);
    const sign = Math.sign(delta);
    mark =
      line(c, at(u)) +
      line(c, at(u + delta)) +
      `<path d="M${a} A${r} ${r} 0 0 ${delta > 0 ? 1 : 0} ${b}" fill="none"/>` +
      arrow(a, direction(u + (sign * Math.PI) / 2)) +
      arrow(b, direction(u + delta - (sign * Math.PI) / 2));
    pos = at(u + delta / 2);
  } else if (g.r) {
    const c = pt(g.a),
      r = g.r * scale;
    pos = textAt || add(c, [r + 50, -r - 22]);
    const side = pos[0] < c[0] ? -1 : 1;
    const elbow = add(pos, [side, 0], -width / 2 - 6);
    let v = unit(sub(elbow, c));
    if (g.delta != null && !onArc(g, [g.a[0] + v[0], g.a[1] - v[1]])) {
      const [x, y] = direction(g.start + g.delta / 2);
      v = [x, -y];
    }
    const a = add(c, v, r);
    mark = line(a, elbow) + line(elbow, pos) + arrow(a, sub(elbow, a));
    if (d.kind === "diameter" && g.delta == null) {
      const b = add(c, v, -r);
      mark += line(a, b) + arrow(b, v);
    }
  } else {
    const a = pt(g.a),
      b = pt(g.b);
    const v =
      g.orient === "H" ? [1, 0] : g.orient === "V" ? [0, -1] : unit(sub(b, a));
    const n = [v[1], -v[0]];
    const target = textAt || add(mid(a, b), n, g.orient === "V" ? -33 : 30);
    const project = (p) => add(p, n, dot(sub(target, p), n));
    const x = project(a),
      y = project(b);
    const u = unit(sub(y, x));
    const span = length(sub(y, x));
    const outside = span < width + 24;
    const t = dot(sub(target, x), u);
    pos =
      t < 0 || t > span ? target : outside ? add(y, u, width / 2 + 19) : target;
    const along = dot(sub(pos, x), u);
    const witness = (p, q) => {
      const dir = unit(sub(q, p));
      return length(sub(q, p)) > 2 ? line(add(p, dir, 3), add(q, dir, 6)) : "";
    };
    mark =
      witness(a, x) +
      witness(b, y) +
      line(
        add(x, u, Math.min(outside ? -14 : 0, along)),
        add(x, u, Math.max(span + (outside ? 14 : 0), along)),
      ) +
      arrow(x, outside ? sub(x, y) : u) +
      arrow(y, outside ? u : sub(x, y));
    rot = (angle(v) * 360) / tau;
    if (rot > 90) rot -= 180;
    if (rot < -90) rot += 180;
  }
  return `<g class="sw-dim" ${preview ? 'data-dim-preview="true" pointer-events="none"' : 'data-dim-idx="' + idx + '"'} fill="${color}" stroke="${color}" stroke-width="1.05">
  <g pointer-events="none">${mark}</g>
  <g transform="translate(${pos}) rotate(${rot})" stroke="none">
    <rect x="${-width / 2}" y="-9" height="18" width="${width}" rx="2" fill="${preview ? "#fff5c5" : "white"}" fill-opacity=".96"/>
    <text y="4.3" font-family="Tahoma,Arial" font-size="12.5" text-anchor="middle">${label}</text>
  </g></g>`;
}
