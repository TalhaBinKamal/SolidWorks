import { offsetChain, offsetSpline } from "./sketchCurves";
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
    const gap = distanceOf(sk, rel);
    try {
      shape = offsetShape(from, rel.side * gap);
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
    rel.gap = gap;
  });
  return { moved, failed };
}
