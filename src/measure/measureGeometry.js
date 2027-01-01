import * as T from "three";
import { outlines } from "../geometry/faces";
import { arcGeometry } from "../sketch/dimensions";

const V = T.Vector3,
  tau = Math.PI * 2;
const delta = (a, b) => a.clone().sub(b);
const midpoint = (a, b) => a.clone().lerp(b, 0.5);
export const pointEntity = (pos) => ({ kind: "point", pos });
export const lineEntity = (a, b) => ({
  kind: "line",
  pos: midpoint(a, b),
  path: [a, b],
  length: a.distanceTo(b),
});
const sum = (items, f) => items.reduce((v, x) => v + f(x), 0);

// The displayed mesh contains triangle edges and many subdivisions of a
// single CAD edge. Only use the boundary of the connected surface patch.
function fitArc(path, closed) {
  if (path.length < (closed ? 12 : 5)) return null;
  const a = path[0],
    b = path[Math.floor(path.length * (closed ? 1 / 3 : 1 / 2))],
    c = closed ? path[Math.floor((path.length * 2) / 3)] : path.at(-1);
  const u = delta(b, a),
    v = delta(c, a),
    n = u.clone().cross(v);
  if (n.lengthSq() < 1e-14) return null;
  const center = v
    .clone()
    .cross(n)
    .multiplyScalar(u.lengthSq())
    .addScaledVector(n.clone().cross(u), v.lengthSq())
    .divideScalar(2 * n.lengthSq())
    .add(a);
  const radius = a.distanceTo(center),
    normal = n.normalize();
  const tol = Math.max(0.00005, radius * 0.00005);
  let sweep = 0,
    previous;
  for (const p of path) {
    const dir = delta(p, center);
    if (
      Math.abs(dir.dot(normal)) > tol ||
      Math.abs(dir.length() - radius) > tol
    )
      return null;
    if (previous) {
      const step = previous.angleTo(dir);
      if (step > 0.55) return null;
      sweep += step;
    }
    previous = dir;
  }
  if (closed) sweep = tau;
  return {
    kind: "arc",
    path,
    closed,
    center,
    radius,
    normal,
    sweep,
    length: sweep * radius,
    pos: path[0],
  };
}

function splitLoop(loop) {
  const clean = loop.filter((p, i) => {
    const a = delta(p, loop.at(i - 1)),
      b = delta(loop[(i + 1) % loop.length], p);
    return a.normalize().dot(b.normalize()) < 0.99999999;
  });
  const n = clean.length;
  if (n < 3) return [];
  const ring = fitArc(clean, true);
  if (ring) {
    ring.path = [...clean, clean[0]];
    return [ring];
  }
  const breaks = [];
  for (let i = 0; i < n; i++) {
    const a = delta(clean[i], clean.at(i - 1)),
      b = delta(clean[(i + 1) % n], clean[i]);
    const ratio = a.length() / b.length();
    if (ratio > 1.8 || ratio < 1 / 1.8 || a.angleTo(b) > 0.3) breaks.push(i);
  }
  if (!breaks.length) breaks.push(0);
  const edges = [];
  breaks.forEach((first, i) => {
    const end = breaks[i + 1] ?? breaks[0] + n;
    const path = Array.from(
      { length: end - first + 1 },
      (_, j) => clean[(first + j) % n],
    );
    const arc = fitArc(path, false);
    if (arc) edges.push(arc);
    else
      for (let j = 1; j < path.length; j++)
        edges.push(lineEntity(path[j - 1], path[j]));
  });
  return edges;
}

function polygonArea(loop) {
  const normal = new V();
  for (let j = 0; j < loop.length; j++)
    normal.add(loop[j].clone().cross(loop[(j + 1) % loop.length]));
  return normal.length() * 0.5;
}

const cache = new WeakMap();
export function measureFace(object, patch, pos) {
  if (!cache.has(patch)) {
    const world = (p) => p.clone().applyMatrix4(object.matrixWorld);
    const loops = outlines(patch.boundary, world);
    const edgesByLoop = loops.map(splitLoop),
      edges = edgesByLoop.flat();
    const vertices = patch.vertices.map(world);
    const data = {
      kind: "face",
      object,
      patch,
      edges,
      vertices,
      area: patch.area,
      perimeter: sum(edges, (e) => e.length),
    };
    const rings = edges.filter((e) => e.closed);
    if (!patch.curved) {
      data.normal = patch.normal.clone().transformDirection(object.matrixWorld);
      // Correct the chordal approximation of round outer rims and holes.
      const areas = loops.map(polygonArea);
      const outer = areas.indexOf(Math.max(...areas));
      edgesByLoop.forEach(([rim], i) => {
        if (rim?.closed)
          data.area +=
            (i === outer ? 1 : -1) * (Math.PI * rim.radius ** 2 - areas[i]);
      });
      if (edges.length === 1 && rings.length) {
        data.radius = rings[0].radius;
        data.center = rings[0].center;
      }
    } else if (rings.length === 2 && edges.length === 2) {
      const [a, b] = rings,
        dir = delta(b.center, a.center),
        h = dir.length();
      if (
        h > 1e-6 &&
        Math.abs(a.radius - b.radius) < 0.0001 &&
        Math.abs(dir.normalize().dot(a.normal)) > 0.99999 &&
        Math.abs(a.normal.dot(b.normal)) > 0.99999
      ) {
        data.spine = [a.center, b.center];
        data.axis = dir;
        data.center = midpoint(...data.spine);
        data.radius = (a.radius + b.radius) * 0.5;
        data.area = tau * data.radius * h;
      }
    } else if (!patch.boundary.length) {
      const center = new T.Box3().setFromPoints(vertices).getCenter(new V());
      const radius = center.distanceTo(vertices[0]);
      if (
        vertices.every(
          (v) => Math.abs(v.distanceTo(center) - radius) < radius * 0.00005,
        )
      ) {
        Object.assign(data, {
          center,
          radius,
          sphere: true,
          area: 4 * Math.PI * radius ** 2,
        });
      }
    }
    cache.set(patch, data);
  }
  return { ...cache.get(patch), pos };
}

export function measureBody(object) {
  const g = object.geometry,
    vertices = [];
  const count = g.index?.count ?? g.attributes.position.count;
  for (let i = 0; i < count; i++)
    vertices.push(
      new V()
        .fromBufferAttribute(
          g.attributes.position,
          g.index ? g.index.getX(i) : i,
        )
        .applyMatrix4(object.matrixWorld),
    );
  const box = new T.Box3().setFromPoints(vertices);
  const size = box.getSize(new V());
  let area = 0;
  for (let i = 0; i < vertices.length; i += 3)
    area += new T.Triangle(
      vertices[i],
      vertices[i + 1],
      vertices[i + 2],
    ).getArea();
  return {
    kind: "body",
    object,
    vertices,
    pos: box.getCenter(new V()),
    area,
    size,
  };
}

// Sketches and drawing sheets supply analytic geometry in a local XY frame.
export function sketchEdges(sk, frame = new T.Matrix4()) {
  const result = [];
  const vec = (x, y) => new V(x, y, 0).applyMatrix4(frame);
  const normal = new V(0, 0, 1).transformDirection(frame);
  for (const e of sk?.entities || []) {
    const line = (a, b) => {
      if (a.distanceTo(b) > 1e-8) result.push(lineEntity(a, b));
    };
    const arc = (x, y, r, start, span) => {
      const center = vec(x, y),
        sweep = Math.abs(span);
      const count = Math.max(16, Math.ceil((96 * sweep) / tau));
      const path = Array.from({ length: count + 1 }, (_, i) => {
        const t = start + (span * i) / count;
        return vec(x + r * Math.cos(t), y + r * Math.sin(t));
      });
      result.push({
        kind: "arc",
        center,
        radius: r,
        normal: normal.clone().multiplyScalar(Math.sign(span)),
        sweep,
        closed: sweep >= tau - 1e-7,
        length: r * sweep,
        path,
        pos: path[0],
      });
    };
    if (e.kind === "circle") arc(e.cx, e.cy, e.r, 0, tau);
    if (e.kind === "arc") {
      const g = arcGeometry(e);
      if (g) arc(...g.a, g.r, g.start, g.delta);
    }
    if (e.kind === "line" || e.kind === "centerline")
      line(vec(e.x1, e.y1), vec(e.x2, e.y2));
    if (e.kind === "polygon")
      e.points.forEach((p, i) => line(vec(...e.points.at(i - 1)), vec(...p)));
    if (e.kind === "rect") {
      const x = Math.min(e.x1, e.x2),
        y = Math.min(e.y1, e.y2),
        w = Math.abs(e.x1 - e.x2),
        h = Math.abs(e.y1 - e.y2);
      const r = Math.min(e.fillets?.[0] || 0, w / 2, h / 2);
      line(vec(x + r, y), vec(x + w - r, y));
      line(vec(x + w, y + r), vec(x + w, y + h - r));
      line(vec(x + w - r, y + h), vec(x + r, y + h));
      line(vec(x, y + h - r), vec(x, y + r));
      if (r > 0) {
        arc(x + r, y + r, r, Math.PI, tau / 4);
        arc(x + w - r, y + r, r, -tau / 4, tau / 4);
        arc(x + w - r, y + h - r, r, 0, tau / 4);
        arc(x + r, y + h - r, r, tau / 4, tau / 4);
      }
    }
    if (e.kind === "slot") {
      const a = Math.atan2(e.y2 - e.y1, e.x2 - e.x1) + tau / 4;
      arc(e.x1, e.y1, e.r, a, Math.PI);
      arc(e.x2, e.y2, e.r, a + Math.PI, Math.PI);
      const dx = e.r * Math.cos(a),
        dy = e.r * Math.sin(a);
      for (const k of [-1, 1])
        line(
          vec(e.x1 + k * dx, e.y1 + k * dy),
          vec(e.x2 + k * dx, e.y2 + k * dy),
        );
    }
  }
  return result;
}

export function referenceEntity(name, planes, span) {
  if (name === "Origin") return { ...pointEntity(new V()), name };
  const cp = planes.find((p) => p.name === name);
  const base = cp?.base || name,
    offset = cp?.offset || 0;
  const normal =
    base === "Front"
      ? new V(0, 0, 1)
      : base === "Top"
        ? new V(0, 1, 0)
        : new V(1, 0, 0);
  const pos = normal.clone().multiplyScalar(offset);
  const u = new V(1, 0, 0);
  if (base === "Right") u.set(0, 0, -1);
  const v = new V().crossVectors(normal, u);
  const outline = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ].map(([x, y]) =>
    pos
      .clone()
      .addScaledVector(u, x * span * 0.5)
      .addScaledVector(v, y * span * 0.39),
  );
  return {
    kind: "plane",
    normal,
    pos,
    outline,
    name: cp ? name : name + " Plane",
  };
}

export function entityName(e) {
  if (e.name) return e.name;
  if (e.kind === "face")
    return e.axis
      ? "Cylindrical face"
      : e.sphere
        ? "Spherical face"
        : e.normal
          ? "Face"
          : "Curved face";
  if (e.kind === "arc") return e.closed ? "Circular edge" : "Arc";
  return { point: e.free ? "Point" : "Vertex", line: "Edge", body: "Body" }[
    e.kind
  ];
}

export function sameEntity(a, b) {
  if (!a || !b || a.kind !== b.kind || a.object !== b.object) return false;
  if (a.kind === "plane") return a.name === b.name;
  if (a.kind === "face") return a.patch === b.patch;
  if (a.kind === "body") return true;
  const near = (x, y) => x.distanceToSquared(y) < 1e-10;
  if (a.kind === "point") return near(a.pos, b.pos);
  if (a.kind === "arc") {
    if (
      !near(a.center, b.center) ||
      Math.abs(a.radius - b.radius) > 1e-5 ||
      Math.abs(a.normal.dot(b.normal)) < 0.99999
    )
      return false;
    if (a.closed || b.closed) return a.closed === b.closed;
    if (
      !near(
        a.path[Math.floor(a.path.length / 2)],
        b.path[Math.floor(b.path.length / 2)],
      )
    )
      return false;
  }
  const [x, y] = [a.path[0], a.path.at(-1)],
    u = b.path[0],
    v = b.path.at(-1);
  return (near(x, u) && near(y, v)) || (near(x, v) && near(y, u));
}
