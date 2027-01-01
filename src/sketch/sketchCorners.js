import { cornerPieces, distance, segment, trace } from "./sketchCurves";
import { replaceEdges } from "./sketchEdits";
import { measureDimension } from "./dimensions";

// Keep the original segments as pick targets throughout a preview. A rectangle
// has four selectable sides even though it has just one sketch entity ID.
export function sketchCorners(sk) {
  const edges = [],
    corners = [],
    vertices = new Map();
  for (const e of sk.entities) {
    if (
      e.construction ||
      !["line", "rect", "polygon"].includes(e.kind) ||
      e.fillets?.some(Boolean)
    )
      continue;
    const path = trace(e);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      if (distance(a, b) < 1e-6) continue;
      const edge = {
        a,
        b,
        id: e.id,
        line: e.kind === "line",
        label: "Line" + (edges.length + 1),
      };
      edges.push(edge);
      for (const p of [a, b]) {
        const key = p.map((x) => Math.round(x * 1e6)).join(",");
        if (!vertices.has(key)) vertices.set(key, { p, sides: [] });
        vertices.get(key).sides.push(edge);
      }
    }
  }
  for (const vertex of vertices.values()) {
    const [a, b] = vertex.sides;
    if (vertex.sides.length !== 2) continue;
    const cross =
      (a.b[0] - a.a[0]) * (b.b[1] - b.a[1]) -
      (a.b[1] - a.a[1]) * (b.b[0] - b.a[0]);
    if (Math.abs(cross) > 1e-8)
      corners.push({ ...vertex, label: "Corner" + (corners.length + 1) });
  }
  return { edges, corners };
}

export function applyCorners(sk, edges, selected, size, round) {
  selected = [...selected];
  const copy = structuredClone(sk);
  const trimmed = new Map(),
    touched = new Set(),
    joins = [];
  for (const { p, sides: pair } of selected) {
    const [, join] = cornerPieces(
      pair.map((e) => segment(e.a, e.b)),
      size,
      round,
    );
    joins.push(join);
    pair.forEach((edge, i) => {
      if (!trimmed.has(edge)) trimmed.set(edge, [edge.a, edge.b]);
      const end = distance(p, edge.a) < 1e-6 ? 0 : 1;
      trimmed.get(edge)[end] = i ? [join.x2, join.y2] : [join.x1, join.y1];
      touched.add(edge.id);
    });
  }
  const pieces = [];
  const sides = new Map();
  for (const edge of edges) {
    if (!touched.has(edge.id)) continue;
    const [a, b] = trimmed.get(edge) || [edge.a, edge.b];
    const remaining =
      (b[0] - a[0]) * (edge.b[0] - edge.a[0]) +
      (b[1] - a[1]) * (edge.b[1] - edge.a[1]);
    if (remaining <= 1e-8)
      throw Error("The corners overlap. Reduce the size or remove a corner.");
    sides.set(edge, pieces.length);
    pieces.push(segment(a, b));
  }
  const made = replaceEdges(copy, [...touched], [...pieces, ...joins], {
    join: true,
  });
  // Fillets stay tangent, and one dimension controls equal radii.
  const arcs = made.slice(pieces.length);
  const nextName = () => {
    let n = copy.dimensions.length + 1;
    while (copy.dimensions.some((d) => d.name === "D" + n + "@" + copy.name))
      n++;
    return "D" + n + "@" + copy.name;
  };
  if (!round)
    selected.forEach((corner, i) => {
      if (i) {
        copy.relations.push({ type: "Equal", a: arcs[0].id, b: arcs[i].id });
        return;
      }
      // Locate each end of the chamfer from the opposite side.
      corner.sides.forEach((side, k) => {
        const other = made[sides.get(corner.sides[1 - k])].id;
        const refs = [
          { type: "edge", id: other, i: 0 },
          { type: "vertex", id: arcs[0].id, i: k },
        ];
        const d = {
          kind: "spacing",
          orient: "A",
          entityId: other,
          entityB: arcs[0].id,
          refs,
          name: nextName(),
        };
        copy.dimensions.push({ ...d, value: measureDimension(copy, d) });
      });
    });
  if (round)
    selected.forEach((corner, i) => {
      for (const side of corner.sides)
        copy.relations.push({
          type: "Tangent",
          a: made[sides.get(side)].id,
          b: arcs[i].id,
        });
      if (i) copy.relations.push({ type: "Equal", a: arcs[0].id, b: arcs[i].id });
      else {
        copy.dimensions.push({
          entityId: arcs[0].id,
          kind: "radius",
          value: size,
          refs: [{ type: "round", id: arcs[0].id }],
          name: nextName(),
        });
      }
    });
  return { copy, joins };
}

function nearest({ edges, corners }, point, tolerance) {
  let best;
  for (const corner of corners) {
    const d = distance(point, corner.p);
    if (d < tolerance) {
      best = corner;
      tolerance = d;
    }
  }
  if (best) return best;
  for (const edge of edges) {
    const { a, b } = edge,
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const t = Math.max(
      0,
      Math.min(
        1,
        ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy),
      ),
    );
    const d = distance(point, [a[0] + dx * t, a[1] + dy * t]);
    if (d < tolerance) {
      best = edge;
      tolerance = d;
    }
  }
  return best;
}

export function sketchPicker(sk, ids, round, show, commit) {
  const targets = sketchCorners(sk);
  const { corners, edges } = targets;
  if (!corners.length)
    throw Error("Draw two connected lines, a rectangle or a polygon first.");
  const selected = new Set();
  let pending,
    hover,
    joins = [],
    result;
  function toggle(hit) {
    if (!hit) return "Select a corner or a straight side.";
    if (hit.p) {
      pending = null;
      if (selected.has(hit)) selected.delete(hit);
      else selected.add(hit);
    } else if (!pending || pending === hit) {
      pending = pending ? null : hit;
    } else {
      const corner = corners.find(
        (c) => c.sides.includes(hit) && c.sides.includes(pending),
      );
      if (!corner)
        return "Select a line sharing an endpoint with the first line.";
      return toggle(corner);
    }
  }
  for (const edge of edges)
    if (edge.line && ids.includes(edge.id)) toggle(edge);
  return {
    info: round ? "Select corners or pairs of adjoining lines. Pick again to remove. Fillets stay tangent and share one radius dimension." : "Select corners or pairs of adjoining lines. Pick again to remove.",
    title: "Entities to " + (round ? "Fillet" : "Chamfer"),
    allLabel: "All corners",
    all() {
      pending = null;
      for (const c of corners) selected.add(c);
    },
    clear() {
      pending = null;
      selected.clear();
    },
    entries() {
      return pending ? [...selected, pending] : [...selected];
    },
    remove(hit) {
      if (hit === pending) pending = null;
      else selected.delete(hit);
    },
    pick(point, tol) {
      hover = null;
      return toggle(nearest(targets, point, tol));
    },
    move(point, tol) {
      const next = point && nearest(targets, point, tol);
      if (next === hover) return;
      hover = next;
      show(joins.length ? result : null);
    },
    preview(size, enabled) {
      joins = [];
      result = null;
      try {
        if (!selected.size || !size) return;
        const plan = applyCorners(sk, edges, selected, size, round);
        result = plan.copy;
        if (enabled) joins = plan.joins;
      } finally {
        show(joins.length ? result : null);
      }
    },
    hint() {
      return pending
        ? "Select the adjoining line."
        : !selected.size
          ? "Select a vertex or two sides."
          : "";
    },
    markup(pt) {
      const path = (arr, color) =>
        '<polyline points="' +
        arr.map(pt).join(" ") +
        '" stroke="' +
        color +
        '" stroke-width="3.5" fill="none"/>';
      const mark = (t, color) => {
        if (!t) return "";
        if (!t.p) return path([t.a, t.b], color);
        const [x, y] = pt(t.p);
        return (
          '<circle cx="' +
          x +
          '" cy="' +
          y +
          '" r="4.5" stroke="white" fill="' +
          color +
          '"/>'
        );
      };
      return (
        '<g pointer-events="none" class="corner-preview">' +
        joins.map((e) => path(trace(e), "#e39100")).join("") +
        [...selected, pending].map((c) => mark(c, "#0077de")).join("") +
        mark(hover, "#ff7800") +
        "</g>"
      );
    },
    commit() {
      commit(result);
    },
  };
}
