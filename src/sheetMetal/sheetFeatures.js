import * as T from "three";
import { ADDITION, SUBTRACTION } from "three-bvh-csg";
import { profileFrame } from "../features/extrusion";
import { trace } from "../sketch/sketchCurves";
import { blendTargets } from "../features/edgeBlends";
import { applyTools, boundsOf, csg } from "../geometry/solidOps";
import { meshOf } from "../surfaces/surfaces";

// Features that are applied to a thin body and stay in its history: rips,
// vents and forming tools.
const V = T.Vector3, P = T.Vector2, M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const sheetFeatureTypes = { Rip: "RipFeature", Vent: "VentFeature", "Forming Tool": "FormingFeature" };
const pose = (f) => profileFrame({ ...f, support: null, plane: "Front", planeOffset: 0 });
const prism = (ring, depth, frame) =>
  new T.ExtrudeGeometry(ring instanceof T.Shape ? ring : new T.Shape(ring), { depth, bevelEnabled: false, curveSegments: 32 }).applyMatrix4(frame);

// --- Rip ---------------------------------------------------------------
export const ripDirections = ["Both directions", "First wall", "Second wall"];
// Distance through the wall behind a face.
function wallBehind(g, p, n) {
  const ray = new T.Ray(p.clone().addScaledVector(n, -1e-4), n.clone().negate()), hit = new V();
  const pos = g.attributes.position, at = (i) => new V().fromBufferAttribute(pos, g.index ? g.index.getX(i) : i);
  let d = Infinity;
  for (let i = 0; i < (g.index?.count ?? pos.count); i += 3)
    if (ray.intersectTriangle(at(i), at(i + 1), at(i + 2), false, hit)) d = Math.min(d, hit.distanceTo(p));
  return d;
}
function rip(g, f) {
  const { targets } = blendTargets(g);
  const list = f.edges.map((id) => targets.find((t) => t.id === id));
  need(list.length && list.every(Boolean), "The original edges have changed. Select the edges again.");
  const tools = [];
  for (const e of list) {
    need(e.straight, "Rip straight edges between two flat walls.");
    const [n, m] = e.segments[0].faces.map((t) => t.normal), line = e.b.clone().sub(e.a), long = line.length();
    line.normalize();
    need(Math.abs(n.dot(m)) < 0.9, "Rip an edge between two walls that meet at an angle.");
    // Directions along each wall, away from the edge.
    const along = (own, other) => other.clone().addScaledVector(own, -other.dot(own)).normalize().negate();
    const a = along(n, m), b = along(m, n), mid = e.a.clone().lerp(e.b, 0.5);
    const size = boundsOf(g).getSize(new V()).length();
    // Look for the inner side of each wall a little away from the corner.
    const thick = (dir, normal) => {
      for (const k of [0.15, 0.3, 0.02]) {
        const d = wallBehind(g, mid.clone().addScaledVector(dir, size * k * 0.5), normal);
        if (d < size * 0.2) return d;
      }
      return Infinity;
    };
    const ta = thick(a, n), tb = thick(b, m);
    need(Number.isFinite(ta) && Number.isFinite(tb), "Rip works on thin walls. Shell the body first.");
    const pad = Math.max(0.05, Math.min(ta, tb) * 0.05);
    const at = (x, y) => e.a.clone().addScaledVector(a, x).addScaledVector(b, y);
    // Wall A spans 0..ta across b, wall B spans 0..tb across a.
    const ring = f.direction === 1 ? [at(tb, -pad), at(tb + f.gap, -pad), at(tb + f.gap, ta + pad), at(tb, ta + pad)]
      : f.direction === 2 ? [at(-pad, ta), at(tb + pad, ta), at(tb + pad, ta + f.gap), at(-pad, ta + f.gap)]
        : [at(-pad, -pad), at(tb + f.gap / 2, -pad), at(tb + f.gap / 2, ta + f.gap / 2), at(-pad, ta + f.gap / 2)];
    const y = line.clone().cross(a);
    const frame = new M().makeBasis(a, y, line).setPosition(e.a.clone().addScaledVector(line, -pad));
    const back = frame.clone().invert();
    const flat = ring.map((p) => p.addScaledVector(line, -pad).applyMatrix4(back)).map((p) => new P(p.x, p.y));
    if (T.ShapeUtils.isClockWise(flat)) flat.reverse();
    tools.push(prism(flat, long + 2 * pad, frame));
  }
  return applyTools(g, tools, SUBTRACTION);
}

// --- Vent --------------------------------------------------------------
const closedKinds = ["circle", "ellipse", "rect", "slot", "polygon"];
export function ventParts(sk) {
  const closed = [], open = [];
  for (const e of sk.entities) {
    if (e.construction || ["point", "centerline", "text"].includes(e.kind)) continue;
    const pts = trace(e).map(([x, y]) => new P(x, y));
    if (!closedKinds.includes(e.kind) && !e.closed) {
      open.push({ id: e.id, pts });
      continue;
    }
    if (pts[0].distanceTo(pts.at(-1)) < 1e-6) pts.pop();
    if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
    closed.push({ id: e.id, pts, area: T.ShapeUtils.area(pts) });
  }
  closed.sort((a, b) => b.area - a.area);
  return { boundary: closed[0], spars: closed.slice(1), ribs: open };
}
const grown = (ring, d) =>
  ring.map((p, i) => {
    const a = ring.at(i - 1), b = ring[(i + 1) % ring.length];
    const u = p.clone().sub(a).normalize(), v = b.clone().sub(p).normalize();
    const n = new P(u.y + v.y, -u.x - v.x), k = n.lengthSq();
    return k < 1e-9 ? p.clone() : p.clone().addScaledVector(n, (2 * d) / k);
  });
const inside = (p, ring) => {
  let on = false;
  ring.forEach((a, i) => {
    const b = ring.at(i - 1);
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on;
  });
  return on;
};
// The openings of a vent: one solid for each space between spars.
export function ventTools(f) {
  const { boundary, spars, ribs } = ventParts(f.profile);
  need(boundary, "Draw a closed boundary for the vent, such as a circle or rectangle.");
  const frame = profileFrame(f.profile), t = f.depth;
  const low = frame.clone().multiply(new M().makeTranslation(0, 0, -t - 0.02)), deep = 2 * t + 0.04;
  const under = frame.clone().multiply(new M().makeTranslation(0, 0, -t - 0.06)), past = deep + 0.08;
  const keep = [];
  for (const { pts } of ribs)
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].clone().sub(pts[i - 1]), n = new P(-d.y, d.x).setLength(f.ribWidth / 2), e = d.clone().setLength(i === 1 || i === pts.length - 1 ? 0.01 : f.ribWidth / 8);
      const a = pts[i - 1].clone().sub(e), b = pts[i].clone().add(e);
      keep.push(prism([a.clone().sub(n), b.clone().sub(n), b.clone().add(n), a.clone().add(n)], past, under));
    }
  const half = f.sparWidth / 2, rings = spars.map(({ pts }) => ({ out: grown(pts, half), in: grown(pts, -half) }));
  for (const { out } of rings)
    need(out.every((p) => inside(p, boundary.pts)), "Keep every spar inside the boundary.");
  rings.forEach((a, i) => rings.slice(i + 1).forEach((b) => {
    const n = b.out.filter((p) => inside(p, a.in)).length;
    need(n === b.out.length || !b.out.some((p) => inside(p, a.out)), "The spars overlap. Move them apart or reduce their width.");
  }));
  // Each spar lies directly inside the smallest one around it.
  const home = rings.map((r, i) => rings.findLastIndex((q, k) => k < i && inside(r.out[0], q.in)));
  const space = (ring, at) => {
    const shape = new T.Shape(ring);
    rings.forEach((r, i) => home[i] === at && shape.holes.push(new T.Path(r.out.slice().reverse())));
    return prism(shape, deep, low);
  };
  const spaces = [space(boundary.pts, -1)];
  rings.forEach((r, i) => {
    // A filled-in vent keeps the middle of its innermost spars.
    if ((f.fill && !home.includes(i)) || T.ShapeUtils.area(r.in) < 1e-3) return;
    spaces.push(space(r.in, i));
  });
  const open = spaces.map((g) => keep.reduce((out, k) => csg(out, k, SUBTRACTION), g)).filter((g) => g.attributes.position?.count);
  need(open.length, "The ribs cover the whole vent. Reduce their width.");
  return open;
}

// --- Forming tools -----------------------------------------------------
// Drawn in the frame of the face: z points out of the sheet, which lies from
// z = 0 down to -t. Each form is pressed down by its height.
export const formTypes = ["Dimple", "Bead", "Rectangular emboss", "Louver", "Lance", "Flanged hole"];
export const formFields = [
  ["diameter", "height"], ["length", "width", "height"], ["length", "width", "height"],
  ["length", "width", "height"], ["length", "width", "height"], ["diameter", "height"],
];
// Outline after drawing each open-ended side in by `k`.
function formLoop(f, k) {
  const arc = (cx, cy, r, from, to, n) => Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return new P(cx + r * Math.cos(a), cy + r * Math.sin(a));
  });
  const { kind, length: l, width: w } = f, h = Math.PI / 2;
  if (kind === 0 || kind === 5) return arc(0, 0, f.diameter / 2 - k, 0, 2 * Math.PI, 48).slice(0, -1);
  if (kind === 1) return [...arc(l / 2 - w / 2, 0, w / 2 - k, -h, h, 16), ...arc(-l / 2 + w / 2, 0, w / 2 - k, h, 3 * h, 16)];
  const x = l / 2 - k, low = -w / 2 + (kind === 2 ? k : 0), high = w / 2 - (kind === 4 ? 0 : k);
  return [new P(-x, low), new P(x, low), new P(x, high), new P(-x, high)];
}
const placed = (f) => pose(f).multiply(new M().fromArray(f.at)).multiply(new M().makeRotationZ(T.MathUtils.degToRad(f.angle || 0)));
export const formOutline = (f) => formLoop(f, 0).map((p) => new V(p.x, p.y, 0).applyMatrix4(placed(f)));
// A solid through a stack of loops with the same number of points.
function stack(levels) {
  const out = [], rings = levels.map(([ring, z]) => ring.map((p) => new V(p.x, p.y, z)));
  for (let k = 1; k < rings.length; k++)
    for (let i = 0; i < rings[0].length; i++) {
      const j = (i + 1) % rings[0].length, a = rings[k - 1], b = rings[k];
      out.push(a[i], a[j], b[j], a[i], b[j], b[i]);
    }
  for (const [k, flip] of [[0, true], [rings.length - 1, false]])
    for (const t of T.ShapeUtils.triangulateShape(levels[k][0], [])) out.push(...(flip ? t.slice().reverse() : t).map((i) => rings[k][i]));
  return meshOf(out);
}
function forming(g, f) {
  const t = f.thickness, h = f.height, frame = placed(f);
  const clear = Math.min(f.kind === 0 || f.kind === 5 ? f.diameter / 2 : Math.min(f.length, f.width) / 2, Infinity);
  const slope = Math.min(h * 0.6, clear * 0.45), e = 0.02;
  need(h > 0 && clear > 0.1, "Enter a larger forming tool.");
  const add = (list) => stack(list).applyMatrix4(frame);
  if (f.kind === 5) {
    // Drill first, then join the collar, which overlaps the rest of the sheet.
    const hole = formLoop(f, 0), collar = formLoop({ ...f, diameter: f.diameter + 2 * t }, 0);
    g = csg(g, add([[hole, -t - h - 1], [hole, 1]]), SUBTRACTION);
    const ring = new T.Shape(collar);
    ring.holes.push(new T.Path(hole.slice().reverse()));
    return csg(g, prism(ring, h + t / 2, frame.clone().multiply(new M().makeTranslation(0, 0, -t - h))), ADDITION);
  }
  need(f.kind < 3 || h > t, "Raise the opening by more than the sheet thickness.");
  // Add the pressed shape below the sheet, then clear out its upper side.
  g = csg(g, add([[formLoop(f, slope), -t - h], [formLoop(f, 0), -t], [formLoop(f, Math.min(t / 4, clear / 8)), -t / 2]]), ADDITION);
  const top = [[formLoop(f, slope), -h], [formLoop(f, 0), 0], [formLoop(f, 0), e]];
  if (f.kind >= 3) {
    // Open sides are sheared, so they are cut a hair past the edge.
    const open = (ring) => ring.map((p) => new P(p.x, p.y < 0 || f.kind === 4 ? p.y + Math.sign(p.y) * 0.05 : p.y));
    top.forEach((l) => (l[0] = open(l[0])));
  }
  return csg(g, add(top), SUBTRACTION);
}
export function applySheetFeature(g, f) {
  if (f.type === "FormingFeature") return forming(g, f);
  // Rips and vents were picked on the body before it was moved.
  const m = pose(f);
  if (f.type === "RipFeature") return rip(g, f);
  const out = applyTools(g, ventTools(f).map((t) => t.applyMatrix4(m)), SUBTRACTION);
  need(out.attributes.position.count, "The vent removes the whole body.");
  return out;
}
