import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { extractSketchShapes } from "./sketcher";
import { profileFrame } from "./extrusion";

const V = T.Vector3,
  V2 = T.Vector2;
const rad = T.MathUtils.degToRad;
export function triangles(g) {
  const p = g.attributes.position;
  return Array.from({ length: g.index?.count ?? p.count }, (_, i) =>
    new V().fromBufferAttribute(p, g.index ? g.index.getX(i) : i),
  );
}
export function meshOf(points) {
  if (points.length < 3) throw Error("The operation leaves no surface.");
  const g = new T.BufferGeometry().setFromPoints(points);
  g.computeVertexNormals();
  g.setAttribute(
    "uv",
    new T.BufferAttribute(new Float32Array(points.length * 2), 2),
  );
  return g;
}
export function planarShapes(loops) {
  const rings = loops
    .map((arr) => arr.map(([x, y]) => new V2(x, y)))
    .sort(
      (a, b) => Math.abs(T.ShapeUtils.area(b)) - Math.abs(T.ShapeUtils.area(a)),
    );
  const s = new T.Shape(rings.shift());
  s.holes = rings.map((r) => new T.Path(r));
  return [s];
}
function shapes(f) {
  if (f.loops) return planarShapes(f.loops);
  if (f.profile) return extractSketchShapes(f.profile);
  const s = new T.Shape();
  if (f.outline === 1) s.absarc(0, 0, f.radius, 0, 2 * Math.PI, false);
  else {
    const w = f.width / 2,
      d = f.depth / 2;
    s.moveTo(-w, -d);
    s.lineTo(w, -d);
    s.lineTo(w, d);
    s.lineTo(-w, d);
    s.closePath();
  }
  return [s];
}
const placement = (f) =>
  f.frame
    ? new T.Matrix4().fromArray(f.frame)
    : profileFrame(
        f.profile || { plane: ["Top", "Front", "Right"][f.orientation] },
      );
function segments(sk) {
  return (
    sk?.entities
      ?.filter((e) => e.kind === "line")
      .map((e) => [new V(e.x1, e.y1, 0), new V(e.x2, e.y2, 0)]) || []
  );
}
function chain(lines) {
  const [a, b] = lines[0],
    path = [a, b];
  for (const pair of lines.slice(1)) {
    const k = pair.findIndex((v) => v.distanceTo(path.at(-1)) < 1e-5);
    if (k < 0) throw Error("Draw the lines as one connected chain in order.");
    path.push(pair[1 - k]);
  }
  return path;
}
function loftRing(sk) {
  const contours = extractSketchShapes(sk);
  if (contours.length !== 1 || contours[0].holes.length)
    throw Error("Each loft sketch needs one closed outer contour.");
  const pts = contours[0].getSpacedPoints(96).slice(0, 96);
  if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
  const frame = profileFrame(sk);
  return pts.map((p) => new V(p.x, p.y, 0).applyMatrix4(frame));
}

export function surfaceGeometry(f, build) {
  const points = [];
  const quad = (a, b, c, d) => points.push(a, b, c, a, c, d);
  switch (f.command) {
    case "Shut-off Surfaces":
      return new T.ShapeGeometry(
        f.loops.map((loop) => new T.Shape(loop.map((p) => new V2(...p)))),
      ).applyMatrix4(placement(f));
    case "Planar Surface": {
      const list = shapes(f);
      if (!list.length) throw Error("Select a closed sketch or planar face.");
      return new T.ShapeGeometry(list, 48).applyMatrix4(placement(f));
    }
    case "Extruded Surface": {
      const h = f.height * (f.reverse ? -1 : 1);
      const lines = segments(f.profile);
      const edge = (a, b) => quad(a, b, new V(b.x, b.y, h), new V(a.x, a.y, h));
      if (lines.length) {
        for (const [a, b] of lines) edge(a, b);
      } else {
        for (const s of shapes(f)) {
          const { shape, holes } = s.extractPoints(48);
          for (const ring of [shape, ...holes]) {
            ring.forEach((p, i) => {
              const q = ring[(i + 1) % ring.length];
              if (q.distanceTo(p) > 1e-6)
                edge(new V(p.x, p.y, 0), new V(q.x, q.y, 0));
            });
          }
        }
      }
      return meshOf(points).applyMatrix4(placement(f));
    }
    case "Revolved Surface": {
      const lines = segments(f.profile);
      const profile = lines.length
        ? chain(lines).map((p) => new V2(p.x - f.axisX, p.y))
        : [new V2(f.radius, 0), new V2(f.endRadius, f.height)];
      if (profile.some((p) => p.x < 0))
        throw Error("Move the vertical axis to the left of the profile.");
      const g = new T.LatheGeometry(profile, 96, 0, rad(f.angle)).translate(
        f.axisX,
        0,
        0,
      );
      return f.profile ? g.applyMatrix4(placement(f)) : g;
    }
    case "Swept Surface": {
      const lines = segments(f.profile);
      const path = lines.length
        ? chain(lines).map((p) => p.applyMatrix4(placement(f)))
        : [
            new V(),
            new V(f.span * 0.2, f.height * 0.7, 0),
            new V(f.span * 0.65, f.height, f.run * 0.5),
            new V(f.span, f.height, f.run),
          ];
      if (path.some((p, i) => i && p.distanceTo(path[i - 1]) < 1e-5))
        throw Error("Remove zero length lines.");
      return new T.TubeGeometry(
        new T.CatmullRomCurve3(path),
        64,
        f.radius,
        48,
        false,
      );
    }
    case "Lofted Surface": {
      const circle = (r, x, y) =>
        Array.from(
          { length: 96 },
          (_, i) =>
            new V(
              x + r * Math.cos((i * Math.PI) / 48),
              y,
              r * Math.sin((i * Math.PI) / 48),
            ),
        );
      const a = f.sections ? loftRing(f.sections[0]) : circle(f.radius, 0, 0);
      const b = f.sections
        ? loftRing(f.sections[1])
        : circle(f.endRadius, f.shift, f.height);
      const shift = Math.round((f.twist * 96) / 360);
      for (let i = 0; i < 96; i++)
        quad(
          a[i],
          a[(i + 1) % 96],
          b[(i + 1 + shift + 96) % 96],
          b[(i + shift + 96) % 96],
        );
      return meshOf(points);
    }
    case "Trim Surface": {
      const src = triangles(build(f.source));
      const dist = (p) =>
        (p.getComponent(f.axis) - f.offset) * (f.reverse ? -1 : 1);
      for (let i = 0; i < src.length; i += 3) {
        const poly = [];
        for (let j = 0; j < 3; j++) {
          const a = src[i + j],
            b = src[i + ((j + 1) % 3)],
            u = dist(a),
            v = dist(b);
          if (u >= 0) poly.push(a);
          if (u * v < 0) poly.push(a.clone().lerp(b, u / (u - v)));
        }
        for (let j = 2; j < poly.length; j++)
          points.push(poly[0], poly[j - 1], poly[j]);
      }
      if (!points.length || src.every((p) => dist(p) >= 0))
        throw Error("Position the cutting plane inside the surface.");
      return meshOf(points);
    }
    case "Knit Surface": {
      const a = triangles(build(f.source)),
        b = triangles(build(f.other));
      // A cap may run opposite to the adjacent sheet. Match edge
      // directions before joining the two sets of triangles.
      let data;
      try {
        data = weld([...a, ...b]);
      } catch (error) {
        if (!(error instanceof WindingError)) throw error;
        data = weld([...a, ...b.reverse()]);
      }
      if (data.shared(a.length) === 0)
        throw Error(
          "Select two sheets sharing an edge with matching vertices.",
        );
      return meshOf(data.ids.map((i) => data.vertices[i]));
    }
    case "Offset Surface":
    case "Thicken": {
      const src = f.patch
        ? f.patch.map((p) => new V(...p))
        : triangles(build(f.source));
      const { vertices, normals, ids, edges } = weld(src);
      const h = f.distance * (f.reverse ? -1 : 1);
      const shifted = vertices.map((p, i) =>
        p.clone().addScaledVector(normals[i], h),
      );
      if (f.command === "Offset Surface")
        return meshOf(ids.map((i) => shifted[i]));
      if (!edges.length) throw Error("Select an open surface to thicken.");
      const [lo, hi] = h > 0 ? [vertices, shifted] : [shifted, vertices];
      for (let i = 0; i < ids.length; i += 3) {
        const a = ids[i],
          b = ids[i + 1],
          c = ids[i + 2];
        points.push(lo[a], lo[c], lo[b], hi[a], hi[b], hi[c]);
      }
      for (const [a, b] of edges) quad(lo[a], lo[b], hi[b], hi[a]);
      return meshOf(points);
    }
    default:
      throw Error("Unsupported surface operation.");
  }
}

// Weld only coordinates, so seams between triangles with duplicated UVs
// are not treated as open edges during thickening.
class WindingError extends Error {}
function weld(points) {
  const g = mergeVertices(new T.BufferGeometry().setFromPoints(points), 1e-5);
  const vertices = Array.from({ length: g.attributes.position.count }, (_, i) =>
    new V().fromBufferAttribute(g.attributes.position, i),
  );
  const normals = vertices.map(() => new V()),
    ids = Array.from(g.index.array),
    map = new Map(),
    joins = [];
  for (let i = 0; i < ids.length; i += 3) {
    const tri = ids.slice(i, i + 3);
    if (new Set(tri).size < 3) continue;
    const n = T.Triangle.getNormal(...tri.map((k) => vertices[k]), new V());
    for (let j = 0; j < 3; j++) {
      const a = tri[j],
        b = tri[(j + 1) % 3],
        c = tri[(j + 2) % 3];
      const angle = vertices[b]
        .clone()
        .sub(vertices[a])
        .angleTo(vertices[c].clone().sub(vertices[a]));
      normals[a].addScaledVector(n, angle);
      const key = Math.min(a, b) + ":" + Math.max(a, b);
      const prev = map.get(key);
      if (prev) {
        if (prev[0] === a)
          throw new WindingError(
            "Inconsistent surface directions. Check the adjoining faces.",
          );
        joins.push([prev[2], i]);
        map.delete(key);
      } else map.set(key, [a, b, i]);
    }
  }
  normals.forEach((n) => n.normalize());
  // Offset a sharp corner to the intersection of its displaced planes.
  // A unit bisector alone leaves e.g. a 90 degree wall too thin.
  const scale = vertices.map(() => 1);
  for (let i = 0; i < ids.length; i += 3) {
    const [a, b, c] = ids.slice(i, i + 3);
    const face = T.Triangle.getNormal(
      vertices[a],
      vertices[b],
      vertices[c],
      new V(),
    );
    if (!face.lengthSq()) continue;
    for (const id of [a, b, c]) {
      const projection = face.dot(normals[id]);
      if (projection < 0.05)
        throw Error("The surface folds back on itself. Use a simpler surface.");
      scale[id] = Math.max(scale[id], 1 / projection);
    }
  }
  normals.forEach((n, i) => n.multiplyScalar(scale[i]));
  return {
    vertices,
    normals,
    ids,
    edges: [...map.values()],
    shared: (split) => joins.filter(([a, b]) => a < split && b >= split).length,
  };
}
