import * as T from "three";
import { axisFrame, cylinderAxis } from "../geometry/faces";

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
// Each pick is kept as a frame with a role, so that the reference can be worked
// out again when the picked geometry moves. Frames carry a line along Z, a face
// normal along Z, or a point at their origin.
export function datumPicks(axis, type, picks) {
  const frame = (d, p) => axisFrame(d, p).toArray();
  const point = (r) => {
    const p = r.vertex || r.edge?.ring?.center || cylinderAxis(r.patch)?.center;
    return { role: "point", kind: r.vertex ? "point" : "axis", item: r.item, matrix: r.vertex || !r.edge?.ring ? new T.Matrix4().setPosition(p).toArray() : frame(r.edge.ring.normal, p) };
  };
  const line = (r) => {
    const l = lineOf(r) || { d: r.edge.ring.normal, p: r.edge.ring.center };
    return { role: "axis", kind: "axis", item: r.item, matrix: frame(l.d, l.p) };
  };
  const face = (r) => ({ role: "plane", kind: "plane", item: r.item, planeName: r.planeName || r.support.planeName, matrix: r.support.matrix.slice() });
  const [a, b] = picks;
  if (axis) return [() => [line(a)], () => [face(a), face(b)], () => [point(a), point(b)], () => [line(a)], () => [point(a), face(b)]][type]();
  if (type === 0) return [a.edge?.ring ? point(a) : line(a)];
  if (type === 1) {
    if (a.support) return [{ ...face(a), loops: a.support.loops, size: a.support.size }];
    return [{ role: "point", kind: "point", item: a.item, matrix: new T.Matrix4().setPosition(faceCenter(a.patch.vertices)).toArray() }];
  }
  if (type === 2) return picks.map((r) => (lineOf(r) ? line(r) : face(r)));
  if (type === 3) return [point(a), face(b)];
  if (type === 4) return [point(a)];
  return [a.edge.a, a.edge.b].map((p) => ({ role: "point", kind: "point", item: a.item, matrix: new T.Matrix4().setPosition(p).toArray() }));
}
function faceCenter(v) {
  const sum = new V();
  let area = 0;
  for (let i = 0; i + 2 < v.length; i += 3) {
    const k = new T.Triangle(v[i], v[i + 1], v[i + 2]).getArea();
    sum.addScaledVector(v[i].clone().add(v[i + 1]).add(v[i + 2]), k / 3);
    area += k;
  }
  return sum.divideScalar(area);
}
function loopCenter(loops) {
  let area = 0, x = 0, y = 0;
  const signed = loops.map((l) => T.ShapeUtils.area(l.map((p) => new T.Vector2(...p))));
  const big = Math.max(...signed.map(Math.abs));
  loops.forEach((l, i) => {
    // The largest outline is the face. The others are holes in it.
    const side = Math.abs(signed[i]) === big ? 1 : -1, s = Math.sign(signed[i]);
    l.forEach((p, k) => {
      const q = l[(k + 1) % l.length], c = ((p[0] * q[1] - q[0] * p[1]) / 2) * s * side;
      area += c;
      x += (c * (p[0] + q[0])) / 3;
      y += (c * (p[1] + q[1])) / 3;
    });
  });
  return new V(x / area, y / area, 0);
}
// The axis or point that stored picks define.
export function datumFrom({ axis, type, percent = 50 }, refs) {
  const R = refs.map(({ role, matrix, loops }) => {
    const m = new T.Matrix4().fromArray(matrix);
    return { role, m, loops, p: new V().setFromMatrixPosition(m), d: new V().setFromMatrixColumn(m, 2).normalize() };
  });
  const [a, b] = R;
  if (axis) {
    if (type === 1) {
      const d = a.d.clone().cross(b.d);
      need(d.length() > 1e-6, "The two planes are parallel. Pick planes that cross.");
      const len = d.lengthSq(), h = a.d.dot(a.p), k = b.d.dot(b.p);
      const at = b.d.clone().cross(d).multiplyScalar(h).add(d.clone().cross(a.d).multiplyScalar(k)).divideScalar(len);
      d.normalize();
      // Stay beside the first face instead of far along the line.
      return { center: at.addScaledVector(d, a.p.clone().sub(at).dot(d)), direction: d };
    }
    if (type === 2) {
      const d = b.p.clone().sub(a.p);
      need(d.length() > 1e-6, "Pick two different points.");
      return { center: a.p, direction: d.normalize() };
    }
    return { center: a.p, direction: type === 4 ? b.d : a.d };
  }
  if (type === 1 && a.loops?.length) return { center: loopCenter(a.loops).applyMatrix4(a.m) };
  if (type === 2) {
    const [l, m] = [R.find((r) => r.role === "axis"), R.filter((r) => r.role === "axis")[1]];
    if (m) {
      const w = l.p.clone().sub(m.p), k = l.d.dot(m.d), D = 1 - k * k;
      need(D > 1e-9, "The two lines are parallel.");
      const p = l.p.clone().addScaledVector(l.d, (k * m.d.dot(w) - l.d.dot(w)) / D);
      const q = m.p.clone().addScaledVector(m.d, p.clone().sub(m.p).dot(m.d));
      need(p.distanceTo(q) < 1e-3, "The two lines do not meet.");
      return { center: p };
    }
    const plane = R.find((r) => r.role === "plane");
    need(l && plane, "Pick a line with a face, or two lines.");
    const k = l.d.dot(plane.d);
    need(Math.abs(k) > 1e-9, "The line runs along the face and never meets it.");
    return { center: l.p.addScaledVector(l.d, plane.p.clone().sub(l.p).dot(plane.d) / k) };
  }
  if (type === 3) return { center: a.p.addScaledVector(b.d, b.p.clone().sub(a.p).dot(b.d)) };
  if (type === 5) return { center: a.p.lerp(b.p, percent / 100) };
  return { center: a.p };
}
