// Rewrites the parts of a Parasolid body that the STEP converter cannot follow
// as the file has them, without changing the shape.
import { createGeometry, nameOf } from "./xtFillets.js";

const FACE = 14,
  EDGE = 16,
  BLEND = 56,
  OFFSET = 60,
  B_SURFACE = 124,
  TRIMMED = 133,
  SP_CURVE = 137;

// An edge can lie on a curve that is drawn in a surface's own coordinates. The
// converter follows such curves only from the side of a face, so hand the
// curve to the side that runs the same way as the edge.
function moveSurfaceCurves(nodes) {
  for (const { type, fields } of nodes.values()) {
    if (type !== EDGE) continue;
    const curve = nodes.get(fields.curve);
    if ((curve?.type === TRIMMED ? nodes.get(curve.fields.basis_curve) : curve)?.type !== SP_CURVE)
      continue;
    const fin = nodes.get(fields.fin);
    const side = [fin, nodes.get(fin?.fields.other)].find((f) => f && f.fields.sense !== "-");
    if (!side) continue;
    side.fields.curve = curve.index;
    fields.curve = 0;
    fields.tolerance = Math.max(fields.tolerance || 0, 1e-5);
  }
}

// How far a closed surface goes round in its own two coordinates, 0 for open.
function periods(nodes, surface) {
  for (let depth = 0; surface?.type === OFFSET && depth < 8; depth++)
    surface = nodes.get(surface.fields.surface);
  const turn = 2 * Math.PI;
  switch (surface?.type) {
    case 51: // cylinder
    case 52: // cone
    case 53: // sphere
      return [turn, 0];
    case 54: // torus
      return [turn, turn];
    case B_SURFACE: {
      const nurbs = nodes.get(surface.fields.nurbs)?.fields;
      return ["u", "v"].map((way) => {
        if (!nurbs?.[way + "_closed"] && !nurbs?.[way + "_periodic"]) return 0;
        // The knots of a periodic surface go on past both ends of its range.
        const mult = nodes.get(nurbs[way + "_knot_mult"])?.fields.mult || [];
        const knots = nodes
          .get(nurbs[way + "_knots"])
          ?.fields.knots.flatMap((knot, i) => Array(mult[i] || 0).fill(knot));
        return knots?.[nurbs[`n_${way}_vertices`]] - knots?.[nurbs[way + "_degree"]] || 0;
      });
    }
  }
  return [0, 0];
}

// The edge of a hole can start anywhere on a curve that goes round a closed
// surface once, and then runs past the end of that curve. Mark the curve as
// periodic, so that the converter goes on from its start.
function wrapClosedCurves(nodes) {
  for (const { type, fields } of nodes.values()) {
    if (type !== TRIMMED) continue;
    const curve = nodes.get(fields.basis_curve);
    if (curve?.type !== SP_CURVE) continue;
    const nurbs = nodes.get(nodes.get(curve.fields.b_curve)?.fields.nurbs)?.fields;
    const knots = nodes.get(nurbs?.knots)?.fields.knots,
      points = nodes.get(nurbs?.bspline_vertices)?.fields.vertices;
    if (!knots?.length || !points || nurbs.periodic) continue;
    const [low, high] = [knots[0], knots.at(-1)];
    const slack = (high - low) * 1e-6;
    if ([fields.parm_1, fields.parm_2].every((t) => t >= low - slack && t <= high + slack)) continue;
    const dim = nurbs.vertex_dim,
      round = periods(nodes, nodes.get(curve.fields.surface));
    const at = (from, k) => points[from + k] / (nurbs.rational ? points[from + dim - 1] : 1);
    const meets = [0, 1].every((k) => {
      const gap = Math.abs(at(points.length - dim, k) - at(0, k));
      return Math.min(gap, Math.abs(gap - round[k])) < 1e-6 * Math.max(1, round[k]);
    });
    if (meets) nurbs.periodic = true;
  }
}

// Gives a function that adds a node and returns its number.
function adder(nodes) {
  let next = 0;
  for (const index of nodes.keys()) next = Math.max(next, index);
  return (type, fields) => {
    nodes.set(++next, { type, index: next, fields });
    return next;
  };
}

// Stores rolling-ball fillets as splines where the converter cannot make them:
// those that roll along another fillet, and any others that the caller names
// after a first try. It cannot follow edges drawn on a fillet either.
function splineFillets(nodes, { fillets: named = [], edges = [], all }) {
  const isFillet = (node) => node?.type === BLEND && node.fields.range?.every((r) => r);
  const baseOf = (index) => {
    let node = nodes.get(index);
    for (let depth = 0; node?.type === OFFSET && depth < 8; depth++) node = nodes.get(node.fields.surface);
    return node;
  };
  const wanted = new Set(named);
  for (const index of edges) {
    const fin = nodes.get(nodes.get(index)?.fields.fin);
    for (const side of [fin, nodes.get(fin?.fields.other)]) {
      const curve = nodes.get(side?.fields.curve);
      wanted.add((curve?.type === TRIMMED ? nodes.get(curve.fields.basis_curve) : curve)?.fields.surface);
    }
  }
  const fillets = [...nodes.values()].filter(
    (node) =>
      isFillet(node) &&
      (all || wanted.has(node.index) || node.fields.surface.some((index) => isFillet(baseOf(index)))),
  );
  const notes = [];
  if (!fillets.length) return notes;
  const facesOn = new Map();
  for (const node of nodes.values())
    if (node.type === FACE) {
      if (!facesOn.has(node.fields.surface)) facesOn.set(node.fields.surface, []);
      facesOn.get(node.fields.surface).push(node);
    }
  const add = adder(nodes);
  const { fillet } = createGeometry(nodes);
  const made = [];
  const drawn = new Map();
  for (const { type, fields } of nodes.values())
    if (type === SP_CURVE) drawn.set(fields.surface, [...(drawn.get(fields.surface) || []), fields]);
  for (const node of fillets) {
    const faces = facesOn.get(node.index);
    const spline = faces && fillet(node.fields, faces, all === "tube");
    if (spline?.knots) made.push([node, spline]);
    else if (spline) notes.push(`fillet not built: ${spline}`);
  }
  for (const [{ index, fields }, { knots, vertices, period, parts }] of made) {
    // A fillet that passes the start of a circle goes on past a whole turn. Take
    // the curves drawn on it along.
    for (const curve of (period && drawn.get(index)) || []) {
      const nurbs = nodes.get(nodes.get(curve.b_curve)?.fields.nurbs)?.fields,
        points = nodes.get(nurbs?.bspline_vertices)?.fields.vertices;
      if (!points || nurbs.rational) continue;
      const u = points.filter((_, i) => i % nurbs.vertex_dim === 0);
      const middle = (Math.min(...u) + Math.max(...u)) / 2;
      const turns = Math.round(((knots[0] + knots.at(-1)) / 2 - middle) / period) * period;
      if (turns)
        nurbs.bspline_vertices = add(45, {
          vertices: points.map((x, i) => (i % nurbs.vertex_dim ? x : x + turns)),
        });
    }
    const nurbs = add(126, {
      u_degree: 1,
      v_degree: 2,
      n_u_vertices: knots.length,
      n_v_vertices: 2 * parts + 1,
      n_u_knots: knots.length,
      n_v_knots: parts + 1,
      rational: true,
      vertex_dim: 4,
      bspline_vertices: add(45, { vertices }),
      u_knot_mult: add(127, { mult: knots.map((_, i) => (i % (knots.length - 1) ? 1 : 2)) }),
      v_knot_mult: add(127, { mult: Array.from({ length: parts + 1 }, (_, i) => (i % parts ? 2 : 3)) }),
      u_knots: add(128, { knots }),
      v_knots: add(128, { knots: Array.from({ length: parts + 1 }, (_, i) => i / parts) }),
    });
    const { node_id, owner, sense } = fields;
    nodes.set(index, { type: B_SURFACE, index, fields: { node_id, owner, sense, nurbs, data: 0 } });
  }
  return notes;
}

// Parasolid keeps an edge as curves on its two faces. They can miss its ends by
// more than the file says. Accept a gap, in metres, that is small, or small next to
// the edge, so that its faces are shown.
// Returns whether the gap is accepted.
const SMALL_GAP = 1e-4;
function endsOf(nodes, edge) {
  const first = nodes.get(edge.fields.fin)?.fields;
  return [nodes.get(first?.other)?.fields, first].map(
    (fin) => nodes.get(nodes.get(fin?.vertex)?.fields.point)?.fields.pvec,
  );
}
function allowGap(nodes, index, gap) {
  const edge = nodes.get(index);
  if (edge?.type !== EDGE) return true;
  const [a, b] = endsOf(nodes, edge);
  const length = a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0;
  if (gap <= Math.max(SMALL_GAP, length / 20)) return (edge.fields.tolerance = gap), true;
  return false;
}

// Draws edges again, where their two faces meet.
function redrawEdges(nodes, edges) {
  const notes = [];
  if (!edges.length) return notes;
  const { meeting } = createGeometry(nodes);
  const add = adder(nodes);
  for (const index of edges) {
    const edge = nodes.get(index);
    const fins = [edge.fields.fin, nodes.get(edge.fields.fin)?.fields.other].map((fin) => nodes.get(fin)?.fields);
    const [one, two] = fins.map((fin) => nodes.get(nodes.get(nodes.get(fin?.loop)?.fields.face)?.fields.surface)?.index);
    const [a, b] = endsOf(nodes, edge);
    const points = one && two && one !== two && a && b && meeting(one, two, a, b);
    if (!points) {
      notes.push(`edge not drawn between ${[one, two].map((i) => nameOf(nodes.get(i))).join(" and ")}`);
      continue;
    }
    const ts = [0];
    for (let i = 1; i < points.length; i++) ts.push(ts[i - 1] + Math.hypot(...points[i].map((x, k) => x - points[i - 1][k])));
    const nurbs = add(136, {
      degree: 1,
      n_vertices: points.length,
      vertex_dim: 3,
      n_knots: points.length,
      knot_type: 1,
      periodic: false,
      closed: false,
      rational: false,
      curve_form: 1,
      bspline_vertices: add(45, { vertices: points.flat() }),
      knot_mult: add(127, { mult: ts.map((_, i) => (i % (ts.length - 1) ? 1 : 2)) }),
      knots: add(128, { knots: ts }),
    });
    edge.fields.curve = add(134, { owner: index, sense: "+", nurbs, data: 0 });
    for (const fin of fins) fin.curve = 0;
  }
  return notes;
}

// fixes, from a first try, can give edges a larger tolerance by their number, and
// name fillets to make here and edges that could not be followed. all makes every
// fillet here: "ball" from its two contacts, "tube" from its path and edges. Returns notes
// about what could not be made.
export function prepareBody(nodes, fixes = {}) {
  const redraw = (fixes.gaps || []).filter(([edge, gap]) => !allowGap(nodes, edge, gap)).map(([edge]) => edge);
  moveSurfaceCurves(nodes);
  const notes = splineFillets(nodes, fixes);
  notes.push(...redrawEdges(nodes, redraw));
  wrapClosedCurves(nodes);
  return notes;
}
