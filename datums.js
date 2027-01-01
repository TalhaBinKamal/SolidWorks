import * as T from "three";
import { cylinderAxis } from "./faces";

// Reference axes and points from picked geometry, by the same choices as the
// desktop PropertyManager.
const V = T.Vector3;
export const axisTypes = ["One Line/Edge/Axis", "Two Planes", "Two Points/Vertices", "Cylindrical/Conical Face", "Point and Face/Plane", "Coordinates"];
export const pointTypes = ["Arc Center", "Center of Face", "Intersection", "Projection", "On Point", "Along Edge", "Coordinates"];
export const picksNeeded = (axis, type) => (axis ? [1, 2, 2, 1, 2, 0][type] : [1, 1, 2, 2, 1, 1, 0][type]);
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const planeOf = (r) => {
  const m = r.support?.matrix;
  return m && { n: new V(...m.slice(8, 11)).normalize(), o: new V(...m.slice(12, 15)) };
};
const lineOf = (r) => {
  if (r.edge?.straight) return { p: r.edge.a.clone(), d: r.edge.b.clone().sub(r.edge.a).normalize() };
  const c = r.edge?.ring ? null : cylinderAxis(r.patch);
  return c && { p: c.center.clone(), d: c.axis.clone().normalize() };
};
export function usable(axis, type, r, index) {
  const point = r.vertex || r.edge?.ring, plane = planeOf(r), line = lineOf(r);
  if (axis) {
    if (type === 0) return line || r.edge?.ring ? "" : "Pick a straight edge or an axis.";
    if (type === 1) return plane ? "" : "Pick a flat face or a reference plane.";
    if (type === 2) return point ? "" : "Pick a vertex or a circular edge.";
    if (type === 3) return cylinderAxis(r.patch) ? "" : "Pick a cylindrical or conical face.";
    if (type === 4) return index ? (plane ? "" : "Pick a flat face or a reference plane.") : point ? "" : "Pick a vertex or a circular edge first.";
    return "";
  }
  if (type === 0) return r.edge?.ring || cylinderAxis(r.patch) ? "" : "Pick a circular edge.";
  if (type === 1) return r.patch ? "" : "Pick a face.";
  if (type === 2) return line || plane ? "" : "Pick an edge, axis or flat face.";
  if (type === 3) return index ? (plane ? "" : "Pick a flat face or a reference plane.") : point ? "" : "Pick a vertex or a circular edge first.";
  if (type === 4) return r.vertex ? "" : "Pick a vertex.";
  if (type === 5) return r.edge?.straight ? "" : "Pick a straight edge.";
  return "";
}
// Two flat faces that meet in an edge are picked as that edge, so read the
// face under the pointer for plane picks and the edge for line picks.
const spot = (r) => (r.vertex || r.edge?.ring?.center)?.clone();
export function axisFrom(type, [a, b]) {
  if (type === 0) {
    const l = lineOf(a);
    return l ? { center: l.p, direction: l.d } : { center: a.edge.ring.center.clone(), direction: a.edge.ring.normal.clone() };
  }
  if (type === 3) {
    const c = cylinderAxis(a.patch);
    return { center: c.center.clone(), direction: c.axis.clone() };
  }
  if (type === 1) {
    const p = planeOf(a), q = planeOf(b), d = p.n.clone().cross(q.n);
    need(d.length() > 1e-6, "The two planes are parallel. Pick planes that cross.");
    const len = d.lengthSq(), h = p.n.dot(p.o), k = q.n.dot(q.o);
    const at = q.n.clone().cross(d).multiplyScalar(h).add(d.clone().cross(p.n).multiplyScalar(k)).divideScalar(len);
    d.normalize();
    // Stay beside the first face instead of far along the line.
    return { center: at.addScaledVector(d, p.o.clone().sub(at).dot(d)), direction: d };
  }
  if (type === 2) {
    const p = spot(a), d = spot(b).sub(p);
    need(d.length() > 1e-6, "Pick two different points.");
    return { center: p, direction: d.normalize() };
  }
  return { center: spot(a), direction: planeOf(b).n };
}
export function pointFrom(type, [a, b], { percent = 50 } = {}) {
  if (type === 0) return a.edge?.ring ? a.edge.ring.center.clone() : cylinderAxis(a.patch).center.clone();
  if (type === 1) {
    const v = a.patch.vertices, sum = new V();
    let area = 0;
    for (let i = 0; i + 2 < v.length; i += 3) {
      const k = new T.Triangle(v[i], v[i + 1], v[i + 2]).getArea();
      sum.addScaledVector(v[i].clone().add(v[i + 1]).add(v[i + 2]), k / 3);
      area += k;
    }
    return sum.divideScalar(area);
  }
  if (type === 2) {
    const l = lineOf(a), m = lineOf(b);
    if (l && m) {
      const w = l.p.clone().sub(m.p), k = l.d.dot(m.d), D = 1 - k * k;
      need(D > 1e-9, "The two lines are parallel.");
      const p = l.p.clone().addScaledVector(l.d, (k * m.d.dot(w) - l.d.dot(w)) / D);
      const q = m.p.clone().addScaledVector(m.d, p.clone().sub(m.p).dot(m.d));
      need(p.distanceTo(q) < 1e-3, "The two lines do not meet.");
      return p;
    }
    const line = l || m, plane = planeOf(l ? b : a);
    need(line && plane, "Pick a line with a face, or two lines.");
    const k = line.d.dot(plane.n);
    need(Math.abs(k) > 1e-9, "The line runs along the face and never meets it.");
    return line.p.addScaledVector(line.d, plane.o.clone().sub(line.p).dot(plane.n) / k);
  }
  if (type === 3) {
    const p = spot(a), { n, o } = planeOf(b);
    return p.addScaledVector(n, o.sub(p).dot(n));
  }
  if (type === 4) return a.vertex.clone();
  return a.edge.a.clone().lerp(a.edge.b, percent / 100);
}
