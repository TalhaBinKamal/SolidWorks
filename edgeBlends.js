import * as T from "three";
import { Brush, Evaluator, SUBTRACTION, ADDITION } from "three-bvh-csg";
import { meshTriangles, outlines } from "./faces";

const V = T.Vector3;
const delta = (a, b) => a.clone().sub(b);
const mean = (points) =>
  points.reduce((p, q) => p.add(q), new V()).divideScalar(points.length);
const direction = ({ a, b }) => delta(b, a).normalize();
const eps = 1e-5;
const requireFit = (ok) => {
  if (!ok)
    throw Error(
      "The selected edges cannot be trimmed at this size. Reduce it or change the selection.",
    );
};
const cache = new WeakMap();

// Use the two incident triangle numbers as a reference, independent of object
// rotation, translation and winding. Ignore diagonals and smooth tessellation.
export function blendTargets(g) {
  const triangles = meshTriangles(g);
  if (cache.has(triangles)) return cache.get(triangles);
  const indices = new Map(triangles.map((t, i) => [t, i]));
  const available = new Set(),
    adjacent = new Map(),
    targets = [],
    bySegment = new Map();
  for (const tri of triangles)
    for (const e of tri.edges) {
      const [a, b] = e.faces;
      if (e.faces.length !== 2 || a !== tri || a.normal.dot(b.normal) > 0.975)
        continue;
      available.add(e);
      for (const p of [e.a, e.b]) {
        if (!adjacent.has(p)) adjacent.set(p, []);
        adjacent.get(p).push(e);
      }
    }
  for (const first of available) {
    const segments = new Set([first]),
      points = new Set();
    for (const edge of segments) {
      available.delete(edge);
      for (const p of [edge.a, edge.b]) {
        points.add(p);
        for (const next of adjacent.get(p)) {
          if (!available.has(next)) continue;
          const alignment = Math.abs(direction(edge).dot(direction(next)));
          const ratio = edge.a.distanceTo(edge.b) / next.a.distanceTo(next.b);
          // A long straight side tangent to a sampled arc stays selectable.
          if (alignment < 0.999999 && (ratio < 0.5 || ratio > 2)) continue;
          if (
            alignment > 0.975 &&
            edge.faces.some((t) =>
              next.faces.some((u) => u.normal.dot(t.normal) > 0.99999),
            )
          )
            segments.add(next);
        }
      }
    }
    const line = direction(first);
    const pts = [...points].sort((a, b) => a.dot(line) - b.dot(line));
    const a = pts[0],
      b = pts.at(-1);
    const straight = pts.every(
      (p) => delta(p, a).cross(line).length() < eps * 4,
    );
    const id = [...segments]
      .map((e) => e.faces.map((t) => indices.get(t)).join("/"))
      .sort()[0];
    const target = { id, a, b, segments: [...segments], points: pts, straight };
    if (!straight && segments.size === points.size && points.size >= 16) {
      const flat = first.faces.find((t) =>
        pts.every((p) => Math.abs(delta(p, a).dot(t.normal)) < eps * 4),
      );
      if (flat) {
        const center = mean(pts),
          radius = center.distanceTo(a);
        if (pts.every((p) => Math.abs(center.distanceTo(p) - radius) < eps * 5))
          target.ring = { center, radius, normal: flat.normal };
      }
    }
    target.label =
      (target.ring ? "Circular edge" : "Edge") + (targets.length + 1);
    for (const e of segments) bySegment.set(e, target);
    targets.push(target);
  }
  const result = { targets, bySegment };
  cache.set(triangles, result);
  return result;
}

function mesh(triangles, blendFaces) {
  const g = new T.BufferGeometry().setFromPoints(triangles);
  g.setAttribute(
    "uv",
    new T.BufferAttribute(new Float32Array(triangles.length * 2), 2),
  );
  g.computeVertexNormals();
  g.userData.blendFaces = blendFaces;
  return g;
}

// Re-triangulate a planar cap when a rim moves. Keeping the old triangles
// can invert narrow slivers between a growing bore and the outer boundary.
function rebuildCap(seed, replacements, incident, visited, out) {
  const patch = new Set([seed]),
    { normal } = seed;
  for (const tri of patch) {
    visited.add(tri);
    for (const p of tri.verts)
      for (const face of incident.get(p))
        if (face.normal.dot(normal) > 0.9999999) patch.add(face);
  }
  const boundary = [];
  for (const tri of patch)
    for (const edge of tri.edges)
      if (edge.faces.some((t) => !patch.has(t))) boundary.push(edge);
  const u = direction(boundary[0]),
    v = normal.clone().cross(u);
  const project = (p) => new T.Vector2(p.dot(u), p.dot(v));
  const loops = outlines(boundary, (p) => p);
  requireFit(loops.length && loops.flat().length === boundary.length);
  const area = (loop) => Math.abs(T.ShapeUtils.area(loop.map(project)));
  loops.sort((a, b) => area(b) - area(a));
  const updated = loops.map((loop) =>
    loop.map((p) => replacements.get(p)?.points[0] || p),
  );
  const [outer, ...holes] = updated.map((loop) => loop.map(project));
  const pts = updated.flat(),
    expected =
      area(updated[0]) - updated.slice(1).reduce((sum, h) => sum + area(h), 0);
  const faces = T.ShapeUtils.triangulateShape(outer, holes);
  requireFit(faces.length === pts.length + 2 * holes.length - 2);
  let actual = 0;
  for (const indices of faces) {
    const xyz = indices.map((i) => pts[i]);
    actual += area(xyz);
    out.push(...xyz);
  }
  requireFit(Math.abs(expected - actual) < Math.max(eps, expected * 1e-6));
}

// Split each rim into the two tangent circles and bridge them with a revolved
// quarter section. The other end of the cylinder stays exactly where it was.
function roundRims(triangles, rings, size, round) {
  const replacements = new Map(),
    out = [],
    blendFaces = [];
  let faceId = triangles.reduce((n, t) => Math.max(n, t.blend || 0), 0);
  for (const {
    segments,
    ring: { center, normal, radius },
  } of rings) {
    faceId++;
    const side = segments[0].faces.find((t) => t.normal.dot(normal) < 0.99);
    if (!side || Math.abs(side.normal.dot(normal)) > 0.001)
      throw Error("Select the rim of a straight cylinder.");
    const sign = Math.sign(delta(segments[0].a, center).dot(side.normal));
    requireFit(sign < 0 || radius > size + eps);
    const steps = round ? 16 : 1;
    function band(p) {
      if (replacements.has(p)) return replacements.get(p).points;
      const radial = delta(p, center).normalize().multiplyScalar(sign);
      const points = Array.from({ length: steps + 1 }, (_, k) => {
        const theta = (k * Math.PI) / (2 * steps);
        return p
          .clone()
          .addScaledVector(radial, size * (Math.sin(theta) - 1))
          .addScaledVector(normal, size * (Math.cos(theta) - 1));
      });
      replacements.set(p, { points, normal });
      return points;
    }
    for (const { a, b } of segments) {
      const u = band(a),
        v = band(b);
      for (let k = 0; k < steps; k++) {
        const tri = [u[k], v[k], u[k + 1], v[k], v[k + 1], u[k + 1]];
        if (T.Triangle.getNormal(...tri.slice(0, 3), new V()).dot(normal) < 0)
          tri.reverse();
        out.push(...tri);
        blendFaces.push(faceId, faceId);
      }
    }
  }
  // A cap with a bore can have a long triangle edge opposite two shorter
  // collinear edges. Walk vertex neighbors across those internal seams.
  const visited = new Set(),
    incident = new Map();
  for (const tri of triangles)
    for (const p of tri.verts) {
      if (!incident.has(p)) incident.set(p, []);
      incident.get(p).push(tri);
    }
  for (const tri of triangles) {
    const { verts, normal } = tri;
    if (!normal.lengthSq() || visited.has(tri)) continue;
    if (
      verts.some((p) => replacements.get(p)?.normal.dot(normal) > 0.9999999) ||
      (tri.edges.some((e) => e.faces.length === 1) &&
        rings.some((e) => Math.abs(e.ring.normal.dot(normal)) > 0.9999999))
    ) {
      rebuildCap(tri, replacements, incident, visited, out);
    }
  }
  for (const tri of triangles) {
    const { verts, normal } = tri;
    if (!normal.lengthSq() || visited.has(tri)) continue;
    const face = verts.map((p) => {
      const change = replacements.get(p);
      if (!change) return p;
      const dot = normal.dot(change.normal);
      if (dot < 0.999 && Math.abs(dot) > 0.001)
        throw Error("This rim meets a tapered or curved face.");
      return change.points.at(dot > 0.999 ? 0 : -1);
    });
    requireFit(T.Triangle.getNormal(...face, new V()).dot(normal) > 0);
    if (tri.blend) blendFaces[out.length / 3] = tri.blend;
    out.push(...face);
  }
  return mesh(out, blendFaces);
}

function edgeSection(target, size, round) {
  const { a, b, segments } = target;
  const [left, right] = segments[0].faces;
  const n = left.normal,
    m = right.normal;
  const dot = T.MathUtils.clamp(n.dot(m), -1, 1),
    phi = Math.acos(dot);
  const inside = left.verts.find(
    (p) => p !== segments[0].a && p !== segments[0].b,
  );
  const sign = delta(inside, a).dot(m) < 0 ? 1 : -1;
  const trim = round ? size * Math.tan(phi / 2) : size;
  const radius = trim / Math.tan(phi / 2);
  requireFit(dot > -0.99999 && trim > eps);
  const center = a
    .clone()
    .addScaledVector(n.clone().add(m), (-sign * radius) / (1 + dot));
  const axis = n.clone().cross(m).normalize();
  const steps = round ? Math.max(4, Math.ceil((16 * phi) / (Math.PI / 2))) : 1;
  const arc = Array.from({ length: steps + 1 }, (_, i) =>
    center
      .clone()
      .addScaledVector(
        n.clone().applyAxisAngle(axis, (i * phi) / steps),
        sign * radius,
      ),
  );
  return { a, b, n, m, axis, arc, sign, trim };
}

// Clip supporting edges with the planes of the sampled circular section.
// Each new face is capped before the next clip, including at shared corners.
function clip(polygons, normal, origin, blend) {
  const result = [],
    cap = new Map();
  let removed = false;
  const offset = normal.dot(origin);
  const dist = (p) => normal.dot(p) - offset;
  for (const face of polygons) {
    if (face.every((p) => dist(p) < -1e-8)) {
      result.push(face);
      continue;
    }
    const next = [];
    for (let i = 0; i < face.length; i++) {
      const a = face[i],
        b = face[(i + 1) % face.length],
        x = dist(a),
        y = dist(b);
      if (x <= 1e-8) next.push(a);
      else removed = true;
      if ((x > 1e-8 && y < -1e-8) || (x < -1e-8 && y > 1e-8))
        next.push(a.clone().lerp(b, x / (x - y)));
    }
    next.blend = face.blend;
    if (next.length >= 3) result.push(next);
    for (const p of next)
      if (Math.abs(dist(p)) < 1e-8)
        cap.set(
          p
            .toArray()
            .map((v) => Math.round(v * 1e7))
            .join(","),
          p,
        );
  }
  if (removed && cap.size >= 3) {
    const points = [...cap.values()],
      c = mean(points);
    const u = delta(points[0], c).normalize(),
      v = normal.clone().cross(u);
    const angle = (p) => Math.atan2(delta(p, c).dot(v), delta(p, c).dot(u));
    points.blend = blend;
    result.push(points.sort((p, q) => angle(p) - angle(q)));
  }
  return result;
}

function clipSolid(triangles, sections) {
  let faceId = triangles.reduce((n, t) => Math.max(n, t.blend || 0), 0);
  let faces = triangles
    .filter((t) => t.normal.lengthSq())
    .map((t) => Object.assign(t.verts.slice(), { blend: t.blend }));
  for (const { arc, axis } of sections) {
    faceId++;
    for (let i = 1; i < arc.length; i++) {
      const n = delta(arc[i], arc[i - 1])
        .cross(axis)
        .normalize();
      faces = clip(faces, n, arc[i], faceId);
    }
  }
  const out = [],
    blendFaces = [];
  for (const face of faces) {
    const start = out.length / 3;
    if (face.length === 3) out.push(...face);
    else {
      const c = mean(face);
      face.forEach((a, i) => out.push(a, face[(i + 1) % face.length], c));
    }
    for (let i = start; i < out.length / 3; i++)
      blendFaces.push(face.blend || 0);
  }
  requireFit(out.length > 0);
  return mesh(out, blendFaces);
}

// Restrict the tool to the selected span for re-entrant corners or parts
// with other lobes beyond the adjacent faces.
function localBlend(g, sections) {
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  if (!g.attributes.uv)
    g.setAttribute(
      "uv",
      new T.BufferAttribute(
        new Float32Array(g.attributes.position.count * 2),
        2,
      ),
    );
  for (const { a, b, arc, n, m, sign, trim } of sections) {
    const z = delta(b, a).normalize(),
      x = n,
      y = z.clone().cross(x).normalize();
    const pad = Math.min(trim * 0.05, 0.01);
    const points = [
      ...arc,
      arc
        .at(-1)
        .clone()
        .addScaledVector(m, sign * pad),
      a.clone().addScaledVector(n.clone().add(m), sign * pad),
      arc[0].clone().addScaledVector(n, sign * pad),
    ];
    const shape = new T.Shape(
      points.map((p) => new T.Vector2(delta(p, a).dot(x), delta(p, a).dot(y))),
    );
    const cutter = new T.ExtrudeGeometry(shape, {
      depth: a.distanceTo(b) + 2 * pad,
      bevelEnabled: false,
    }).applyMatrix4(
      new T.Matrix4()
        .makeBasis(x, y, z)
        .setPosition(a.clone().addScaledVector(z, -pad)),
    );
    g = ev.evaluate(
      new Brush(g),
      new Brush(cutter),
      sign > 0 ? SUBTRACTION : ADDITION,
    ).geometry;
    cutter.dispose();
    requireFit(g.attributes.position.count);
  }
  return g;
}

export function applyBlend(g, op) {
  const { targets } = blendTargets(g);
  const ids = new Set(op.edges);
  const selected = targets.filter((e) => ids.has(e.id));
  if (!selected.length || selected.length !== op.edges.length)
    throw Error("The original edges have changed. Select the edges again.");
  if (selected.some((e) => !e.straight && !e.ring))
    throw Error("Choose straight edges or complete circular rims.");
  const rings = selected.filter((e) => e.ring);
  const sections = selected
    .filter((e) => e.straight)
    .map((e) => edgeSection(e, op.size, op.round));
  const trims = new Map();
  for (const { a, b, axis, trim } of sections) {
    for (const e of targets) {
      if (!e.straight) continue;
      const start =
        e.a === a || e.a === b ? e.a : e.b === a || e.b === b ? e.b : null;
      if (!start) continue;
      const tangent = direction(e).cross(axis).length();
      if (tangent < eps) continue;
      if (!trims.has(e)) trims.set(e, new Map());
      const ends = trims.get(e);
      ends.set(start, Math.max(ends.get(start) || 0, trim / tangent));
      requireFit(
        e.a.distanceTo(e.b) > (ends.get(e.a) || 0) + (ends.get(e.b) || 0) + eps,
      );
    }
  }
  if (rings.length) g = roundRims(meshTriangles(g), rings, op.size, op.round);
  if (!sections.length) return g;
  const tris = meshTriangles(g);
  const convex = sections.every(
    ({ a, n, m, sign }) =>
      sign > 0 &&
      tris.every((t) =>
        t.verts.every(
          (p) => p.dot(n) - a.dot(n) < eps && p.dot(m) - a.dot(m) < eps,
        ),
      ),
  );
  if (!convex) return localBlend(g, sections);
  const result = clipSolid(tris, sections);
  // An adjacent bore may enter the cut partway along its length, even
  // when both ends have adequate room. Do not commit an open shell.
  const closed = (faces) =>
    faces.every((t) => t.edges.every((e) => e.faces.length === 2));
  if (closed(tris)) requireFit(closed(meshTriangles(result)));
  return result;
}
