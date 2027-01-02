// Rewrites the parts of a Parasolid body that the STEP converter cannot follow
// as the file has them, without changing the shape.
import { xtToSTEP } from "@margoengine/brep";

const BODY = 12,
  SHELL = 13,
  FACE = 14,
  LOOP = 15,
  EDGE = 16,
  REGION = 19,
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

// The links that do not lead to the shape of a face.
const ASIDE = new Set([
  "attributes_groups", "owner", "next", "previous", "geometric_owner", "face", "loop", "backward", "original",
]);

// A file with only the given faces of a body.
function onlyFaces(nodes, body, faces) {
  const some = new Map();
  const put = (index, type, fields) => some.set(index, { type, index, fields });
  const region = nodes.get(body.fields.region),
    shell = [...nodes.values()].find((node) => node.type === SHELL);
  put(1, 74, { n_entries: 1, next_block: 0, entries: [body.index] });
  put(body.index, BODY, { ...body.fields, attributes_groups: 0, region: region.index });
  put(region.index, REGION, { ...region.fields, next: 0, type: "S", shell: shell.index });
  put(shell.index, SHELL, { ...shell.fields, next: 0, face: faces[0].index, front_face: 0 });
  const pending = [];
  const reach = (node, links) => {
    for (const name of links)
      for (const to of [node.fields[name]].flat()) if (to > 0 && nodes.has(to)) pending.push(to);
  };
  for (const [i, face] of faces.entries()) {
    put(face.index, FACE, { ...face.fields, attributes_groups: 0, next: faces[i + 1]?.index || 0 });
    reach(face, ["loop", "surface"]);
  }
  const names = new Map();
  while (pending.length) {
    const node = nodes.get(pending.pop());
    if (some.has(node.index) || [10, 11, BODY, SHELL, FACE, REGION, 101].includes(node.type)) continue;
    some.set(node.index, node);
    if (!names.has(node.type))
      names.set(
        node.type,
        Object.keys(node.fields).filter((name) => POINTERS.has(name) && !ASIDE.has(name)),
      );
    reach(node, names.get(node.type));
    if (node.type === LOOP) reach(node, ["next"]);
  }
  return some;
}
const POINTERS = new Set(
  ("loop fin forward other edge vertex point curve surface nurbs bspline_vertices knots knot_mult u_knots v_knots " +
    "u_knot_mult v_knot_mult basis_curve b_curve section profile spine chart start end").split(" "),
);

// The spline that the converter made for the blend in a STEP text.
function readSpline(step) {
  const entity = (id) => new RegExp(`^#${id}=(.*);$`, "m").exec(step)?.[1] ?? "";
  const surface = /^#\d+=ADVANCED_FACE\('',\([^)]*\),#(\d+),/m.exec(step)?.[1];
  const base = /^RECTANGULAR_TRIMMED_SURFACE\('',#(\d+),/.exec(entity(surface))?.[1];
  const text = entity(base);
  const grid = /B_SPLINE_SURFACE\((\d+),(\d+),\((.*?)\),\.UNSPECIFIED/.exec(text),
    knots = /B_SPLINE_SURFACE_WITH_KNOTS\(\(([^)]*)\),\(([^)]*)\),\(([^)]*)\),\(([^)]*)\)/.exec(text),
    weights = /RATIONAL_B_SPLINE_SURFACE\(\((.*?)\)\)REPRESENTATION/.exec(text);
  if (!grid || !knots || !weights) return;
  const points = new Map(
    Array.from(step.matchAll(/^#(\d+)=CARTESIAN_POINT\('',\(([^)]*)\)\);$/gm), (m) => [m[1], m[2]]),
  );
  const numbers = (list) => list.split(",").map(Number);
  const rows = (list) => list.split("),(").map((row) => row.replace(/[()]/g, "").split(","));
  const w = rows(weights[1]).map((row) => row.map(Number));
  const vertices = rows(grid[3]).flatMap((row, i) =>
    row.flatMap((ref, j) => [...numbers(points.get(ref.slice(1))).map((x) => x * w[i][j]), w[i][j]]),
  );
  const [u_mult, v_mult, u_knots, v_knots] = knots.slice(1).map(numbers);
  return { degrees: [+grid[1], +grid[2]], counts: [w.length, w[0].length], vertices, u_mult, v_mult, u_knots, v_knots };
}

// A fillet can roll along another fillet. The converter makes the surfaces of
// all fillets at the end and then cannot find the other one, so make those
// first, and store them as splines.
function splineBlends(nodes, write) {
  const isBlend = (node) => node?.type === BLEND && node.fields.range?.some((r) => r);
  const needed = new Set();
  for (const node of nodes.values())
    if (isBlend(node))
      for (const index of node.fields.surface) {
        let on = nodes.get(index);
        while (on?.type === OFFSET) on = nodes.get(on.fields.surface);
        if (isBlend(on)) needed.add(on);
      }
  if (!needed.size) return;
  const body = [...nodes.values()].find((node) => node.type === BODY);
  if (!body || !nodes.get(body.fields.region)) return;
  const facesOn = new Map();
  for (const node of nodes.values())
    if (node.type === FACE) {
      if (!facesOn.has(node.fields.surface)) facesOn.set(node.fields.surface, []);
      facesOn.get(node.fields.surface).push(node);
    }
  let next = 0;
  for (const index of nodes.keys()) next = Math.max(next, index);
  const add = (type, fields) => {
    nodes.set(++next, { type, index: next, fields });
    return next;
  };
  const visit = (blend) => {
    if (!needed.delete(blend)) return;
    for (const index of blend.fields.surface) {
      const on = nodes.get(index);
      if (needed.has(on)) visit(on);
    }
    const faces = facesOn.get(blend.index);
    if (!faces) return;
    let spline;
    try {
      spline = readSpline(xtToSTEP(write(onlyFaces(nodes, body, faces))).step);
    } catch {
      return;
    }
    if (!spline) return;
    const nurbs = add(126, {
      u_degree: spline.degrees[0],
      v_degree: spline.degrees[1],
      n_u_vertices: spline.counts[0],
      n_v_vertices: spline.counts[1],
      n_u_knots: spline.u_knots.length,
      n_v_knots: spline.v_knots.length,
      rational: true,
      vertex_dim: 4,
      bspline_vertices: add(45, { vertices: spline.vertices }),
      u_knot_mult: add(127, { mult: spline.u_mult }),
      v_knot_mult: add(127, { mult: spline.v_mult }),
      u_knots: add(128, { knots: spline.u_knots }),
      v_knots: add(128, { knots: spline.v_knots }),
    });
    // The converter turns a fillet's surface over when its spine runs forward.
    const { sense, node_id, owner } = blend.fields;
    const turned = nodes.get(blend.fields.spine)?.fields.sense !== "-";
    nodes.set(blend.index, {
      type: B_SURFACE,
      index: blend.index,
      fields: { node_id, owner, sense: turned === (sense !== "-") ? "-" : "+", nurbs, data: 0 },
    });
  };
  for (const blend of [...needed]) visit(blend);
}

// write gives the text of a set of nodes.
export function prepareBody(nodes, write) {
  moveSurfaceCurves(nodes);
  wrapClosedCurves(nodes);
  splineBlends(nodes, write);
}
