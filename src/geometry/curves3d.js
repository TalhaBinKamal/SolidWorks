import * as T from "three";
import { profileFrame } from "../features/extrusion";
import { spaceCurves } from "../sketch/sketch3d";
import { trace } from "../sketch/sketchCurves";
import { meshTriangles } from "./faces";
import { boundsOf, pickedFace, trianglesIn } from "./solidOps";

// Curve features: a helix or spiral from a circle, and a sketch projected onto
// faces or onto another sketch. They are stored as 3D sketches whose points
// come from their inputs, so sweeps, patterns and members can follow them.
const V = T.Vector3,
  rad = T.MathUtils.degToRad;
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
export const curveCommands = ["Helix and Spiral", "Projected Curve"];

export const circleOf = (sk) => {
  const list = (sk?.entities || []).filter((e) => !e.construction);
  return list.length === 1 && list[0].kind === "circle" ? list[0] : null;
};

// Heights and turns of a helix from whichever two values define it.
export function helixSize({ definedBy, pitch, turns, height, variable, endPitch }) {
  if (definedBy === 3) return { pitch, turns, height: 0 };
  const mean = variable && definedBy === 0 ? (pitch + endPitch) / 2 : pitch;
  if (definedBy === 1) return { turns, height, pitch: height / turns };
  if (definedBy === 2) return { height, pitch, turns: height / pitch };
  return { pitch, turns, height: mean * turns };
}
function helix(f) {
  const base = circleOf(f.path);
  need(base, "Use a sketch with one circle for the helix.");
  const { pitch, turns, height } = helixSize(f);
  need(turns > 0 && turns <= 500, "Use up to 500 revolutions.");
  const spiral = f.definedBy === 3,
    varied = f.variable && f.definedBy === 0;
  const steps = Math.max(8, Math.ceil(turns * (turns > 60 ? 24 : 36)));
  const side = f.reverse ? -1 : 1,
    turn = f.clockwise ? -1 : 1;
  const frame = profileFrame(f.path);
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = (turns * i) / steps,
      a = rad(f.start || 0) + turn * t * 2 * Math.PI;
    const z = spiral ? 0 : varied ? pitch * t + ((f.endPitch - pitch) * t * t) / (2 * turns) : pitch * t;
    let r = base.r;
    if (spiral) r += side * pitch * t;
    else if (varied) r += ((f.endDiameter / 2 - base.r) * i) / steps;
    else if (f.taper) r += (f.taperOut ? 1 : -1) * z * Math.tan(rad(f.taper));
    need(r > 1e-3, spiral ? "The spiral passes its center. Reduce the revolutions or reverse it." : "The taper closes the helix. Reduce the angle or the height.");
    out.push(new V(base.cx + r * Math.cos(a), base.cy + r * Math.sin(a), spiral ? 0 : side * z).applyMatrix4(frame));
  }
  need(height < 1e6, "Reduce the height of the helix.");
  return [out];
}

// Each drawn curve of a 2D sketch as points in its plane.
const runs = (sk) =>
  sk.entities
    .filter((e) => !e.construction && !["point", "centerline", "text"].includes(e.kind))
    .map((e) => {
      const p = trace(e);
      if (e.closed || ["circle", "ellipse", "rect", "slot", "polygon"].includes(e.kind))
        if (Math.hypot(p[0][0] - p.at(-1)[0], p[0][1] - p.at(-1)[1]) > 1e-6) return [...p, p[0]];
      return p;
    });
const resample = (pts, step) => {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil(pts[i].distanceTo(pts[i - 1]) / step));
    for (let k = 1; k <= n; k++) out.push(pts[i - 1].clone().lerp(pts[i], k / n));
  }
  return out;
};
function ontoFaces(f, build) {
  const g = build(f.source);
  const faces = f.faces?.length
    ? [...new Set(f.faces.flatMap((ref) => trianglesIn(g, pickedFace(g, ref))))]
    : meshTriangles(g);
  const frame = profileFrame(f.path),
    dir = new V().setFromMatrixColumn(frame, 2).normalize();
  const size = boundsOf(g).getSize(new V()).length();
  const hit = new V();
  const cast = (p, d) => {
    const ray = new T.Ray(p.clone().addScaledVector(d, -1e-4), d);
    let best = null, far = Infinity;
    for (const t of faces) {
      if (!t.normal.lengthSq() || !ray.intersectTriangle(...t.verts, false, hit)) continue;
      const at = hit.distanceTo(p);
      if (at < far) (far = at), (best = hit.clone());
    }
    return best;
  };
  const project = (d) =>
    runs(f.path).flatMap((run) => {
      const parts = [[]];
      for (const p of resample(run.map((q) => new V(...q, 0).applyMatrix4(frame)), size / 120)) {
        const q = cast(p, d);
        if (q) parts.at(-1).push(q);
        else if (parts.at(-1).length) parts.push([]);
      }
      return parts.filter((p) => p.length > 1);
    });
  // The sketch may sit on either side of the part.
  const back = dir.clone().negate();
  let out = project(f.reverse ? dir : back);
  if (!out.length) out = project(f.reverse ? back : dir);
  need(out.length, "The sketch does not project onto the selected faces.");
  return out;
}
// The curve whose views along both sketch normals match the two sketches.
function ontoSketch(f) {
  const A = profileFrame(f.path), B = profileFrame(f.profile);
  const n = new V().setFromMatrixColumn(A, 2), m = new V().setFromMatrixColumn(B, 2);
  const w = n.clone().cross(m);
  need(w.length() > 1e-3, "Draw the two sketches on planes that are not parallel.");
  w.normalize();
  const chain = (sk, frame) => {
    const list = runs(sk).map((r) => r.map((q) => new V(...q, 0).applyMatrix4(frame)));
    need(list.length, "Draw a curve in each sketch.");
    const path = list.shift();
    const near = (a, b) => a.distanceTo(b) < 1e-4;
    while (list.length) {
      const i = list.findIndex((l) => [l[0], l.at(-1)].some((p) => near(p, path[0]) || near(p, path.at(-1))));
      need(i >= 0, "Each sketch needs one continuous curve.");
      const next = list.splice(i, 1)[0];
      if ([next[0], next.at(-1)].some((p) => near(p, path.at(-1)))) {
        if (!near(next[0], path.at(-1))) next.reverse();
        path.push(...next.slice(1));
      } else {
        if (!near(next.at(-1), path[0])) next.reverse();
        path.unshift(...next.slice(0, -1));
      }
    }
    return path;
  };
  const b = chain(f.profile, B), raw = chain(f.path, A);
  const size = new T.Box3().setFromPoints([...raw, ...b]).getSize(new V()).length();
  const a = resample(raw, size / 160);
  // A point of the first sketch moves along n until it lies over the second.
  const meet = (p, last) => {
    const level = p.dot(w);
    let best = null, far = Infinity;
    for (let i = 1; i < b.length; i++) {
      const u = b[i - 1].dot(w) - level, v = b[i].dot(w) - level;
      if (u * v > 1e-12 || Math.abs(u - v) < 1e-9) continue;
      const q = b[i - 1].clone().lerp(b[i], T.MathUtils.clamp(u / (u - v), 0, 1));
      // Solve p + s n = q + t m.
      const c = n.dot(m), d = q.clone().sub(p);
      const s = (d.dot(n) - c * d.dot(m)) / (1 - c * c);
      const at = p.clone().addScaledVector(n, s);
      const gap = last ? at.distanceTo(last) : 0;
      if (gap < far) (far = gap), (best = at);
    }
    return best;
  };
  const parts = [[]];
  for (const p of a) {
    const q = meet(p, parts.at(-1).at(-1));
    if (q) parts.at(-1).push(q);
    else if (parts.at(-1).length) parts.push([]);
  }
  const out = parts.filter((p) => p.length > 1);
  need(out.length, "The two sketches do not overlap when projected.");
  return out;
}

const cache = new WeakMap();
export function curveRuns(f, build) {
  const key = JSON.stringify(f);
  const old = cache.get(f);
  if (old?.key === key) return old.runs;
  const list =
    f.command === "Helix and Spiral" ? helix(f) : f.onSketch ? ontoSketch(f) : ontoFaces(f, build);
  cache.set(f, { key, runs: list });
  return list;
}
// What the 3D sketch code reads: the drawn nodes, or the derived points.
export const spaceOf = (f, build) =>
  f.curve
    ? { nodes: [], corners: {}, curves: curveRuns(f, build).map((points) => ({ kind: "derived", points })) }
    : f.space;
export const curveLength = (f, build) =>
  spaceCurves(spaceOf(f, build)).reduce((n, c) => n + c.points.reduce((s, p, i) => s + (i ? p.distanceTo(c.points[i - 1]) : 0), 0), 0);
