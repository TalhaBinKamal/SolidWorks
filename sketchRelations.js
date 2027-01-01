import { arcGeometry, resolveReference } from "./dimensions";
import { entityReference, referenceKind, relationIds } from "./sketchSolver";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const isLine = (e) => e.kind === "line" || e.kind === "centerline";
const near = 1e-5;

// Selections name a whole entity ("e3"), one of its points ("e3#v1", "e3#c"),
// one of its sides ("e3#e2") or the sketch origin.
export function pickKey(sk, ref) {
  if (ref.type === "origin") return "origin";
  if (!ref.id) return null;
  const e = sk.entities.find((x) => x.id === ref.id);
  if (ref.type === "center") return ref.id + "#c";
  if (ref.type === "vertex")
    return e.kind === "point" ? ref.id : ref.id + "#v" + (ref.i || 0);
  if (ref.type === "edge" && ["rect", "polygon"].includes(e.kind))
    return ref.id + "#e" + (ref.i || 0);
  return ref.id;
}
export const pickEntity = (key) => key.split("#")[0];
export function pickLabel(sk, key) {
  if (key === "origin") return "Origin";
  const [id, part] = key.split("#");
  const kind = sk.entities.find((e) => e.id === id)?.kind || "";
  const name = kind[0]?.toUpperCase() + kind.slice(1) + " " + id;
  if (!part) return name;
  if (part === "c") return "Center of " + name;
  return (part[0] === "v" ? "Point " : "Side ") + (+part.slice(1) + 1) + " of " + name;
}
export function pickReferenceOf(sk, key) {
  if (key === "origin") return { type: "origin", a: [0, 0] };
  const [id, part] = key.split("#");
  const e = sk.entities.find((x) => x.id === id);
  if (!e) return null;
  if (!part) return entityReference(e);
  if (part === "c") return { type: "center", id };
  return { type: part[0] === "v" ? "vertex" : "edge", id, i: +part.slice(1) };
}

// Relation choices for a selection. Each entry makes one or more relations.
export function relationChoices(sk, keys) {
  const picks = keys
    .map((key) => ({ key, ref: pickReferenceOf(sk, key) }))
    .filter((p) => p.ref)
    .map((p) => ({
      ...p,
      kind: referenceKind(p.ref),
      whole: !p.key.includes("#") && p.key !== "origin",
      e: sk.entities.find((e) => e.id === p.ref.id),
    }));
  const out = new Map();
  if (!picks.length) return out;
  const make = (type, p, q, axis) => {
    if (!p.ref.id) [p, q] = [q, p];
    const r = { type, a: p.ref.id, b: q?.ref.id || null };
    if (!p.whole) r.ra = p.ref;
    if (q && !q.whole) r.rb = q.ref;
    if (axis) {
      r.c = axis.ref.id;
      if (!axis.whole) r.rc = axis.ref;
    }
    return r;
  };
  const all = (kind) => picks.every((p) => p.kind === kind);
  const [a, b] = picks;
  const chain = (type) =>
    out.set(
      type,
      picks.slice(1).map((q) => make(type, a, q)),
    );
  const pair = (type, p = a, q = b) => out.set(type, [make(type, p, q)]);
  if (all("line"))
    for (const type of ["Horizontal", "Vertical"])
      out.set(
        type,
        picks.map((p) => make(type, p)),
      );
  if (picks.length === 1) {
    if (!a.e) return out;
    if (
      (a.whole && a.kind !== "shape") ||
      ["rect", "ellipse"].includes(a.e.kind)
    )
      out.set("Coincident to Origin", [
        { type: "Coincident", a: a.e.id, b: null, toOrigin: true },
      ]);
    out.set("Fix", [{ type: "Fix", a: a.e.id, b: null }]);
    return out;
  }
  if (all("line")) {
    chain("Equal");
    chain("Parallel");
    if (picks.length === 2) pair("Perpendicular");
    chain("Collinear");
    if (picks.length === 2 && a.whole && b.whole && isLine(a.e) && isLine(b.e))
      pair("Coincident");
  } else if (all("point")) {
    chain("Coincident");
    chain("Horizontal");
    chain("Vertical");
  } else if (all("round")) {
    chain("Equal");
    chain("Concentric");
    chain("Coradial");
    if (picks.length === 2) pair("Tangent");
  } else if (picks.length === 2) {
    const [p, q] = b.kind === "line" ? [b, a] : [a, b];
    const kinds = new Set([a.kind, b.kind]);
    if (kinds.has("line") && kinds.has("round")) {
      pair("Tangent", p, q);
      pair("Midpoint", p, q);
    } else if (kinds.has("line") && kinds.has("point")) {
      pair("Coincident", p, q);
      pair("Midpoint", p, q);
    } else if (kinds.has("point") && kinds.has("round")) {
      pair("Coincident");
      pair("Concentric");
    } else if (kinds.has("shape")) {
      const [s, t] = a.kind === "shape" ? [a, b] : [b, a];
      if (s.e.kind === "ellipse") {
        if (t.kind === "line") pair("Tangent", t, s);
        if (t.kind === "point") pair("Coincident", t, s);
      } else if (
        t.whole &&
        [s.e, t.e].every((e) => endRefs(e).length) &&
        [s.e, t.e].some((e) => e.kind === "spline") &&
        endRefs(s.e).some((u) =>
          endRefs(t.e).some(
            (v) =>
              dist(resolveReference(sk, u).a, resolveReference(sk, v).a) < near,
          ),
        )
      )
        pair("Tangent", s, t);
    }
  }
  if (picks.length === 3) {
    const axis = picks.find((p) => p.e?.kind === "centerline");
    const rest = picks.filter((p) => p !== axis);
    if (
      axis &&
      rest[0].kind === rest[1].kind &&
      (rest[0].kind !== "shape" || rest[0].e.kind === rest[1].e.kind)
    )
      out.set("Symmetric", [make("Symmetric", rest[0], rest[1], axis)]);
  }
  return out;
}
// Both ends of an open line, arc or spline.
function endRefs(e) {
  const last = isLine(e) || e.kind === "arc" ? 1 : e.kind === "spline" && !e.closed ? e.controls.length - 1 : 0;
  return last ? [0, last].map((i) => ({ type: "vertex", id: e.id, i })) : [];
}
const sameRef = (r, s) => JSON.stringify(r || null) === JSON.stringify(s || null);
export function sameRelation(r, t) {
  if (r.type !== t.type || !!r.toOrigin !== !!t.toOrigin) return false;
  const half = (x, k) => [
    x[k] || null,
    x["r" + k] || null,
    x[k === "a" ? "endA" : "endB"] || null,
  ];
  const one = [half(r, "a"), half(r, "b")],
    two = [half(t, "a"), half(t, "b")];
  return (
    (sameRef(one, two) || sameRef(one, [two[1], two[0]])) &&
    (r.c || null) === (t.c || null)
  );
}

// Points whose position defines an entity while drawing.
function definingPoints(e) {
  const v = (i) => ({ type: "vertex", id: e.id, i });
  const center = { type: "center", id: e.id };
  if (["line", "centerline", "slot"].includes(e.kind)) return [v(0), v(1)];
  if (e.kind === "arc") return [v(0), v(1), center];
  if (e.kind === "circle") return [center];
  if (e.kind === "point") return [v(0)];
  if (e.kind === "ellipse") return [v(0)];
  if (e.kind === "rect") return e.centered ? [center] : [v(0), v(2)];
  if (e.kind === "spline")
    return e.closed ? [] : [v(0), v(e.controls.length - 1)];
  if (["rectangle", "parallelogram"].includes(e.form))
    return [v(0), v(1), v(2), v(3)];
  return [];
}
function namedPoints(e) {
  const list = definingPoints(e);
  if (e.kind === "rect")
    return [0, 1, 2, 3]
      .map((i) => ({ type: "vertex", id: e.id, i }))
      .concat(e.centered ? { type: "center", id: e.id } : []);
  if (e.kind === "polygon" && e.points.length <= 12)
    return e.points.map((_, i) => ({ type: "vertex", id: e.id, i }));
  return list;
}
function onCurve(sk, e, p) {
  if (e.kind === "circle" || e.kind === "arc") {
    const g = resolveReference(sk, { type: "round", id: e.id });
    if (!g || Math.abs(dist(p, g.a) - g.r) > near) return null;
    if (e.kind === "arc") {
      const t = Math.atan2(p[1] - g.a[1], p[0] - g.a[0]);
      const turn = ((t - g.start) * Math.sign(g.delta)) % (2 * Math.PI);
      if ((turn + 2 * Math.PI) % (2 * Math.PI) > Math.abs(g.delta)) return null;
    }
    return { type: "round", id: e.id };
  }
  const count = isLine(e)
    ? 1
    : e.kind === "rect" && !e.fillets?.[0]
      ? 4
      : e.kind === "polygon" && e.points.length <= 12
        ? e.points.length
        : 0;
  for (let i = 0; i < count; i++) {
    const ref = { type: "edge", id: e.id, i };
    const { a, b } = resolveReference(sk, ref);
    const l = dist(a, b);
    if (l < near) continue;
    const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l,
      off = ((p[1] - a[1]) * (b[0] - a[0]) - (p[0] - a[0]) * (b[1] - a[1])) / l;
    if (Math.abs(off) < near && t > near && t < l - near) return ref;
  }
  return null;
}

// Relations captured while drawing: shared points, midpoints, points on a
// curve and the tangency of a tangent arc. ent must already be in the sketch.
export function inferRelations(sk, ent, { skip = [], tool = "", curves = true } = {}) {
  const others = sk.entities.filter((e) => e !== ent && e.id !== ent.id);
  const found = [];
  const add = (type, ra, rb) => {
    // Whole curves are stored by entity so panels can list them simply.
    const plain = rb.type === "round" || (rb.type === "edge" && isLine(sk.entities.find((e) => e.id === rb.id)));
    found.push({ type, a: ent.id, b: rb.id || null, ra, ...(!plain && { rb }) });
  };
  for (const ref of definingPoints(ent)) {
    if (skip.some((s) => sameRef(s, ref))) continue;
    const p = resolveReference(sk, ref)?.a;
    if (!p?.every(Number.isFinite)) continue;
    let target = null;
    for (const e of others) {
      target = namedPoints(e).find((r) => {
        const q = resolveReference(sk, r)?.a;
        return q && dist(p, q) < near;
      });
      if (target) break;
    }
    if (target) add("Coincident", ref, target);
    else if (Math.hypot(...p) < near)
      add("Coincident", ref, { type: "origin", a: [0, 0] });
    else {
      const half = others.find(
        (e) => isLine(e) && dist(p, [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2]) < near,
      );
      if (half) add("Midpoint", ref, entityReference(half));
      else if (curves)
        for (const e of others) {
          const curve = onCurve(sk, e, p);
          if (curve) {
            add("Coincident", ref, curve);
            break;
          }
        }
    }
  }
  if (tool === "Tangent Arc") {
    const start = found.find((r) => r.ra?.type === "vertex" && r.ra.i === 0);
    const other = others.find((e) => e.id === start?.b);
    if (other && (isLine(other) || other.kind === "arc"))
      found.push({ type: "Tangent", a: other.id, b: ent.id });
  }
  return found;
}

const carrier = (e) =>
  isLine(e)
    ? [[e.x1, e.y1], [e.x2, e.y2]]
    : null;
function sameCarrier(e, f) {
  if (isLine(e) && isLine(f)) {
    const [a, b] = carrier(e),
      l = dist(a, b);
    return carrier(f).every(
      (p) =>
        Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) /
          l <
        near,
    );
  }
  const round = (x) =>
    x.kind === "circle"
      ? { a: [x.cx, x.cy], r: x.r }
      : x.kind === "arc" && arcGeometry(x);
  const g = round(e),
    h = round(f);
  return g && h && dist(g.a, h.a) < near && Math.abs(g.r - h.r) < near;
}

const corners = (e) =>
  e.kind === "rect"
    ? [[e.x1, e.y1], [e.x2, e.y1], [e.x2, e.y2], [e.x1, e.y2]]
    : e.points || (e.controls && e.kind === "spline" && !e.closed ? [e.controls[0], e.controls.at(-1)] : null) || (e.x1 != null ? [[e.x1, e.y1], [e.x2, e.y2]] : []);

// Line to line joints use the compact form that the ordered passes follow.
function joint(sk, ra, rb) {
  const line = (r) => isLine(sk.entities.find((e) => e.id === r.id));
  return {
    type: "Coincident",
    a: ra.id,
    b: rb.id,
    ...(line(ra) && line(rb)
      ? { endA: ra.i + 1, endB: rb.i + 1 }
      : { ra, rb }),
  };
}

// Rebuild constraints after entities were cut into pieces. before is the
// sketch as it was, pieces the new entities in sk.
export function carryConstraints(before, sk, ids, pieces) {
  const old = before.entities.filter((e) => ids.includes(e.id));
  const ends = pieces.flatMap((e) =>
    endRefs(e).map((ref) => ({ ref, p: resolveReference(sk, ref).a })),
  );
  const mapCurve = (id) => {
    if (!ids.includes(id)) return id;
    const e = old.find((x) => x.id === id);
    return pieces.find((p) => sameCarrier(e, p))?.id;
  };
  // Find where a point, side or center of a removed entity lives now.
  const mapRef = (ref) => {
    if (!ref?.id || !ids.includes(ref.id)) return ref;
    const g = resolveReference(before, ref);
    if (!g) return null;
    if (ref.type === "vertex")
      return ends.find((x) => dist(x.p, g.a) < near)?.ref || null;
    if (ref.type === "edge") {
      const side = { kind: "line", x1: g.a[0], y1: g.a[1], x2: g.b[0], y2: g.b[1] };
      const e = pieces.find((p) => isLine(p) && sameCarrier(side, p));
      return e ? { type: "edge", id: e.id, i: 0 } : null;
    }
    const id = mapCurve(ref.id);
    return id && id !== ref.id && ["round", "center"].includes(ref.type)
      ? { type: ref.type, id }
      : null;
  };
  const add = (r) => {
    if (r && !sk.relations.some((t) => sameRelation(t, r))) sk.relations.push(r);
  };
  const end = (e, k) => mapRef({ type: "vertex", id: e.id, i: k });
  for (const r of before.relations) {
    if (!relationIds(r).some((id) => ids.includes(id))) continue;
    if (["Fix", "Equal", "Midpoint", "Symmetric", "Pattern", "Offset"].includes(r.type)) continue;
    const e = before.entities.find((x) => x.id === r.a),
      f = before.entities.find((x) => x.id === r.b);
    if (r.type === "Coincident" && !r.ra && !r.rb) {
      if (r.toOrigin) {
        if (isLine(e)) {
          const ra = end(e, 0);
          if (ra)
            add(
              ra.i
                ? { type: "Coincident", a: ra.id, b: null, ra, rb: { type: "origin", a: [0, 0] } }
                : { type: "Coincident", a: ra.id, toOrigin: true },
            );
        } else if (e.kind === "circle" || e.kind === "arc") {
          const id = mapCurve(e.id);
          if (id) add({ type: "Coincident", a: id, b: null, ra: { type: "center", id }, rb: { type: "origin", a: [0, 0] } });
        }
      } else if (f) {
        const ra = end(e, (r.endA || 2) - 1) || null,
          rb = end(f, (r.endB || 1) - 1) || null;
        if (ra && rb) add(joint(sk, ra, rb));
      }
      continue;
    }
    if ((r.type === "Horizontal" || r.type === "Vertical") && !r.b && !r.ra) {
      for (const p of pieces)
        if (isLine(p) && sameCarrier(e, p)) add({ type: r.type, a: p.id });
      continue;
    }
    const next = { ...r };
    let ok = true;
    for (const k of ["a", "b", "c"]) {
      if (!next[k] && !next["r" + k]) continue;
      if (next["r" + k]) {
        next["r" + k] = mapRef(next["r" + k]);
        if (!next["r" + k]) ok = false;
        else next[k] = next["r" + k].id || null;
      } else if (!(next[k] = mapCurve(next[k]))) ok = false;
    }
    if (ok) add(next);
  }
  // A spline cut or extended into one piece still drives its offsets.
  const heir = new Map();
  for (const e of old)
    if (e.kind === "spline" && !e.closed && old.length === 1 && pieces.length === 1)
      heir.set(e.id, pieces[0].id);
  const pass = (id) => heir.get(id) || id;
  const alive = (...list) =>
    list.every((id) => !id || sk.entities.some((e) => e.id === id));
  for (const r of before.relations) {
    if (r.type !== "Offset" || ![r.a, r.c].some((id) => heir.has(id))) continue;
    const next = { ...r, a: pass(r.a), ...(r.c && { c: pass(r.c) }) };
    if (alive(next.a, next.b, next.c, next.d)) add(next);
  }
  for (const d of before.dimensions)
    if (d.kind === "offset" && heir.has(d.entityId) && alive(d.entityB))
      sk.dimensions.push({ ...d, entityId: pass(d.entityId) });
  // Pieces of one sloped line or arc stay on their common curve.
  for (const e of old) {
    const [first, ...rest] = pieces.filter((p) => sameCarrier(e, p));
    if (!first) continue;
    const level =
      isLine(e) &&
      sk.relations.some(
        (r) => ["Horizontal", "Vertical"].includes(r.type) && r.a === first.id,
      );
    for (const p of rest)
      add(
        level
          ? { type: "Coincident", a: first.id, b: p.id, rb: { type: "vertex", id: p.id, i: 0 } }
          : { type: isLine(e) ? "Collinear" : "Coradial", a: first.id, b: p.id },
      );
  }
  // A new end made by trimming stays on the curve that cut it.
  for (const p of pieces) {
    if (!endRefs(p).length) continue;
    const skip = [{ type: "center", id: p.id }];
    for (const { ref, p: q } of ends)
      if (
        ref.id === p.id &&
        (old.some((e) => corners(e).some((c) => dist(c, q) < near)) ||
          pieces.some(
            (o) =>
              o !== p &&
              ends.some((x) => x.ref.id === o.id && dist(x.p, q) < near),
          ))
      )
        skip.push(ref);
    inferRelations(sk, p, { skip }).forEach(add);
  }
  // Sides cut from a rectangle stay square, and its location stays put.
  for (const e of old) {
    if (e.kind !== "rect") continue;
    const sides = [0, 1, 2, 3].map((i) => mapRef({ type: "edge", id: e.id, i }));
    for (const p of pieces) {
      if (!isLine(p)) continue;
      if (Math.abs(p.y1 - p.y2) < near) add({ type: "Horizontal", a: p.id });
      else if (Math.abs(p.x1 - p.x2) < near) add({ type: "Vertical", a: p.id });
    }
    const lock = before.relations.find((r) => r.toOrigin && r.a === e.id);
    if (lock && !e.centered) {
      for (const side of [sides[lock.right ? 1 : 3], sides[lock.top ? 2 : 0]])
        if (side)
          add({ type: "Coincident", a: side.id, b: null, rb: { type: "origin", a: [0, 0] } });
    } else if (lock)
      for (const [i, j, b] of [
        [3, 1, [0, 1]],
        [0, 2, [1, 0]],
      ])
        if (sides[i] && sides[j])
          add({
            type: "Symmetric",
            a: sides[i].id,
            b: sides[j].id,
            rc: { type: "fixed", a: [0, 0], b },
          });
    for (const d of before.dimensions) {
      if (d.driven || d.entityId !== e.id) continue;
      const pair =
        d.kind === "rectWidth" ? [3, 1] : d.kind === "rectHeight" ? [0, 2] : null;
      const refs = pair?.map((i) => sides[i]);
      if (refs?.every(Boolean))
        sk.dimensions.push({
          ...d,
          kind: "spacing",
          orient: "A",
          entityId: refs[0].id,
          entityB: refs[1].id,
          refs,
        });
    }
  }
  for (const d of before.dimensions) {
    if (![d.entityId, d.entityB].some((id) => ids.includes(id))) continue;
    if (["radius", "diameter"].includes(d.kind)) {
      const id = mapCurve(d.entityId);
      if (id)
        sk.dimensions.push({
          ...d,
          entityId: id,
          ...(d.refs && { refs: [{ type: "round", id }] }),
        });
    } else if (["angle", "spacing"].includes(d.kind) && d.refs) {
      const refs = d.refs.map(mapRef);
      if (refs.every(Boolean) && refs[0].id !== refs[1]?.id)
        sk.dimensions.push({
          ...d,
          refs,
          entityId: refs[0].id || refs[1].id,
          ...(refs[0].id && refs[1]?.id ? { entityB: refs[1].id } : {}),
        });
    }
  }
}

// Tie neighbouring pieces together at their shared ends.
export function joinPieces(sk, pieces) {
  const ends = pieces.flatMap((e) => endRefs(e).map(({ i }) => ({ e, i })));
  const at = ({ e, i }) => resolveReference(sk, { type: "vertex", id: e.id, i }).a;
  ends.forEach((u, n) => {
    const v = ends.slice(0, n).find((x) => x.e !== u.e && dist(at(x), at(u)) < near);
    if (!v) return;
    sk.relations.push(
      joint(
        sk,
        { type: "vertex", id: v.e.id, i: v.i },
        { type: "vertex", id: u.e.id, i: u.i },
      ),
    );
  });
}
