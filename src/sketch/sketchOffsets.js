import { offsetChain, offsetSpline } from "./sketchCurves";
import { resolveReference } from "./dimensions";
import { transformEntity } from "./sketchCurves";
import { offsetMeasure, isGenerated } from "./sketchSolver";

// Offsets of ellipses, splines, lettering and rounded rectangles change shape
// with their distance, so they are rebuilt from the source after each solve
// instead of being moved by constraints.
export function offsetShape(e, d) {
  if (e.kind === "ellipse" || e.kind === "spline") return offsetSpline(e, d);
  if (e.kind === "polygon")
    return { kind: "polygon", points: offsetChain(e.points, d) };
  if (e.kind !== "rect") return null;
  const range = (k) => [e[k + 1], e[k + 2]].sort((a, b) => a - b);
  const [x1, x2] = range("x"),
    [y1, y2] = range("y");
  const out = { x1: x1 - d, y1: y1 - d, x2: x2 + d, y2: y2 + d };
  if (out.x2 - out.x1 < 1e-6 || out.y2 - out.y1 < 1e-6)
    throw Error("Reduce the offset to keep the rectangle.");
  return {
    kind: "rect",
    ...out,
    fillets: (e.fillets || [0, 0, 0, 0]).map((r) =>
      r ? Math.max(0, r + d) : 0,
    ),
  };
}

function distanceOf(sk, rel) {
  if (rel.c) {
    const lead = sk.relations.find(
      (r) => r.type === "Offset" && r.a === rel.c && r.b === rel.d,
    );
    if (lead && isGenerated(lead)) return distanceOf(sk, lead);
    const [c, d] = [rel.c, rel.d].map((id) =>
      sk.entities.find((e) => e.id === id),
    );
    return (c && d && offsetMeasure(c, d)?.gap) || rel.gap;
  }
  const dim = sk.dimensions.find(
    (d) =>
      d.kind === "offset" &&
      !d.driven &&
      d.entityId === rel.a &&
      d.entityB === rel.b,
  );
  return dim ? Number(dim.value) || rel.gap : rel.gap;
}

// Mirrored and patterned copies of a fitted curve are redrawn from it, since
// its points change in number. Steps of a pattern come from its lead copies.
function copyShape(sk, rel, from) {
  const entity = (id) => sk.entities.find((e) => e.id === id);
  const line = (rel.c || rel.rc) && resolveReference(sk, rel.rc || { type: "edge", id: rel.c, i: 0 });
  let fn;
  if (rel.type === "Symmetric") {
    const { a, b } = line, u = [b[0] - a[0], b[1] - a[1]], l = u[0] ** 2 + u[1] ** 2;
    fn = (p) => {
      const k = (2 * ((p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1])) / l;
      return [2 * a[0] + k * u[0] - p[0], 2 * a[1] + k * u[1] - p[1]];
    };
  } else if (rel.turn != null) {
    const [x, y] = line.a, c = Math.cos(rel.turn), s = Math.sin(rel.turn);
    fn = (p) => [x + c * (p[0] - x) - s * (p[1] - y), y + s * (p[0] - x) + c * (p[1] - y)];
  } else {
    let shift = rel.shift;
    if (rel.c) {
      const spot = (e) => resolveReference(sk, ["circle", "arc"].includes(e.kind) ? { type: "center", id: e.id } : { type: "vertex", id: e.id, i: 0 }).a;
      const lead = spot(entity(rel.c));
      shift = [0, 0];
      for (const [id, n] of [[rel.d, rel.i], [rel.e, rel.j]])
        if (id && n) spot(entity(id)).forEach((v, k) => (shift[k] += n * (v - lead[k])));
    }
    fn = (p) => [p[0] + shift[0], p[1] + shift[1]];
  }
  const { id, construction, _defined, ...shape } = transformEntity(from, fn);
  return shape;
}

const numbers = (e) =>
  (e.controls || e.points || [[e.x1, e.y1], [e.x2, e.y2], e.fillets || []]).flat();

// Rebuild every linked shape. Returns how far geometry moved and the
// relations that could not be rebuilt.
export function rebuildOffsets(sk) {
  let moved = 0;
  const failed = [];
  sk.relations.forEach((rel, index) => {
    if (!isGenerated(rel)) return;
    const from = sk.entities.find((e) => e.id === rel.a),
      to = sk.entities.find((e) => e.id === rel.b);
    if (!from || !to) return;
    let shape;
    const gap = rel.generated ? 0 : distanceOf(sk, rel);
    try {
      shape = rel.generated ? copyShape(sk, rel, from) : offsetShape(from, rel.side * gap);
    } catch {
      /* Reported below */
    }
    if (!shape || !numbers(shape).every(Number.isFinite)) {
      failed.push(index);
      return;
    }
    const was = numbers(to),
      now = numbers(shape);
    moved = Math.max(
      moved,
      was.length !== now.length
        ? Infinity
        : was.reduce((m, v, i) => Math.max(m, Math.abs(v - now[i])), 0),
    );
    // The fit may use more points than before. Keep references to its end.
    const last = (to.controls?.length || 0) - 1,
      next = (shape.controls?.length || 0) - 1;
    if (last > 0 && next !== last)
      for (const ref of [
        ...sk.relations.flatMap((r) => [r.ra, r.rb, r.rc]),
        ...sk.dimensions.flatMap((d) => d.refs || []),
      ])
        if (ref?.id === to.id && ref.type === "vertex" && ref.i === last)
          ref.i = next;
    Object.assign(to, shape);
    if (!rel.generated) rel.gap = gap;
  });
  return { moved, failed };
}
