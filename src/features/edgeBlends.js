import * as T from "three";
import { SUBTRACTION, ADDITION } from "three-bvh-csg";
import { meshTriangles, outlines } from "../geometry/faces";
import { csg } from "../geometry/solidOps";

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

// Edges that continue smoothly from the picked one, for tangent propagation.
export function tangentChain(targets, first) {
  const chain = new Set([first]);
  const near = (p, q) => p.distanceTo(q) < 1e-4;
  const ends = (t) => {
    if (t.ring) return [];
    const out = [];
    for (const s of t.segments)
      for (const [p, q] of [[s.a, s.b], [s.b, s.a]])
        if (!t.segments.some((o) => o !== s && (near(o.a, p) || near(o.b, p))))
          out.push({ p, dir: delta(p, q).normalize() });
    return out;
  };
  const all = new Map(targets.map((t) => [t, ends(t)]));
  for (const t of chain)
    for (const e of all.get(t) || [])
      for (const [u, list] of all)
        if (!chain.has(u) && list.some((o) => near(o.p, e.p) && o.dir.dot(e.dir) < -0.99))
          chain.add(u);
  return [...chain];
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
    loop.flatMap((p, i) => {
      const change = replacements.get(p);
      if (!change) return [p];
      if (change.normal.dot(normal) > 0.9999999) return [change.points[0]];
      if (!(change.side?.dot(normal) > 0.9999999)) return [change.points.at(-1)];
      // The blend ends at this face, so its section becomes the corner.
      const next = loop[(i + 1) % loop.length];
      const down = delta(next, p).normalize().dot(change.normal) < -0.5;
      return down ? change.points : change.points.slice().reverse();
    }),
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
function roundRims(triangles, rings, size, round, other = size) {
  const replacements = new Map(),
    out = [],
    blendFaces = [];
  let faceId = triangles.reduce((n, t) => Math.max(n, t.blend || 0), 0);
  for (const {
    segments,
    outward,
    ends,
    ring: { center, normal, radius } = {},
    normal: capNormal,
  } of rings) {
    faceId++;
    if (outward) {
      addBand(segments, capNormal, (p) => outward.get(p), ends);
      continue;
    }
    const side = segments[0].faces.find((t) => t.normal.dot(normal) < 0.99);
    if (!side || Math.abs(side.normal.dot(normal)) > 0.001)
      throw Error("Select the rim of a straight cylinder.");
    const sign = Math.sign(delta(segments[0].a, center).dot(side.normal));
    requireFit(sign < 0 || radius > size + eps);
    addBand(segments, normal, (p) =>
      delta(p, center).normalize().multiplyScalar(sign),
    );
  }
  function addBand(segments, normal, away, ends) {
    const steps = round ? 16 : 1;
    function band(p) {
      if (replacements.has(p)) return replacements.get(p).points;
      const radial = away(p);
      const points = Array.from({ length: steps + 1 }, (_, k) => {
        const theta = (k * Math.PI) / (2 * steps);
        return p
          .clone()
          .addScaledVector(radial, size * (Math.sin(theta) - 1))
          .addScaledVector(normal, other * (Math.cos(theta) - 1));
      });
      replacements.set(p, { points, normal, side: ends?.get(p) });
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
      verts.some((p) => {
        const change = replacements.get(p);
        return change?.normal.dot(normal) > 0.9999999 || change?.side?.dot(normal) > 0.9999999;
      }) ||
      (tri.edges.some((e) => e.faces.length === 1) &&
        rings.some((e) => Math.abs((e.ring?.normal || e.normal).dot(normal)) > 0.9999999))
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

// Tangent points and section of one straight edge. `size` is the radius of a
// fillet or the setback on the first face. `other` is the second setback.
function edgeSection(target, size, round, other = size) {
  const { a, b, segments } = target;
  const [left, right] = segments[0].faces;
  const n = left.normal,
    m = right.normal;
  const dot = T.MathUtils.clamp(n.dot(m), -1, 1),
    phi = Math.acos(dot);
  const third = (t) =>
    t.verts.find((p) => p !== segments[0].a && p !== segments[0].b);
  const sign = delta(third(left), a).dot(m) < 0 ? 1 : -1;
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
  if (!round && Math.abs(other - size) > eps) {
    const line = direction(target);
    const into = (t) => {
      const d = delta(third(t), a);
      return d.addScaledVector(line, -d.dot(line)).normalize();
    };
    arc[1] = a.clone().addScaledVector(into(right), other);
  }
  return { a, b, n, m, axis, arc, sign, trim: Math.max(trim, round ? 0 : other) };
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
    g = csg(g, cutter, sign > 0 ? SUBTRACTION : ADDITION);
    cutter.dispose();
    requireFit(g.attributes.position.count);
  }
  return g;
}

// Skin a cutter between the sections at both ends of an edge.
function variableBlend(g, first, last) {
  const { a, b, n, m, sign } = first;
  const z = delta(b, a),
    length = z.length();
  z.normalize();
  const pad = 0.01,
    grow = pad / length;
  const ring = (s, at) => {
    const edge = at.clone();
    const rim = Math.min(s.trim * 0.05, 0.01);
    return [
      ...s.arc.map((p) => p.clone().sub(s.a).add(at)),
      edge
        .clone()
        .add(delta(s.arc.at(-1), s.a))
        .addScaledVector(m, sign * rim),
      edge.clone().addScaledVector(n.clone().add(m), sign * rim),
      edge.clone().add(delta(s.arc[0], s.a)).addScaledVector(n, sign * rim),
    ];
  };
  const x = ring(first, a),
    y = ring(last, b);
  const low = x.map((p, i) => p.clone().lerp(y[i], -grow)),
    high = x.map((p, i) => p.clone().lerp(y[i], 1 + grow));
  const u = n,
    v = z.clone().cross(n).normalize();
  const project = (p) => new T.Vector2(p.dot(u), p.dot(v));
  // Both ends run counterclockwise about the edge, so every side faces out.
  if (T.ShapeUtils.isClockWise(low.map(project))) {
    low.reverse();
    high.reverse();
  }
  const out = [];
  for (let i = 0; i < low.length; i++) {
    const j = (i + 1) % low.length;
    out.push(low[i], low[j], high[j], low[i], high[j], high[i]);
  }
  const cap = (ring, top) => {
    for (const t of T.ShapeUtils.triangulateShape(ring.map(project), [])) {
      const [p, q, r] = t.map((i) => ring[i]);
      const up = delta(q, p).cross(delta(r, p)).dot(z) > 0;
      out.push(p, ...(up === top ? [q, r] : [r, q]));
    }
  };
  cap(low, false);
  cap(high, true);
  return csg(g, mesh(out, []), sign > 0 ? SUBTRACTION : ADDITION);
}

// Corner cut set by a distance along each of the three edges that meet there.
function cornerChamfer(g, selected, sizes) {
  const corner = [selected[0].a, selected[0].b].find((p) =>
    selected.every((e) => e.a === p || e.b === p),
  );
  if (selected.length !== 3 || !corner || selected.some((e) => !e.straight))
    throw Error("Select the three straight edges that meet at one corner.");
  const dirs = selected.map((e) =>
    delta(e.a === corner ? e.b : e.a, corner).normalize(),
  );
  selected.forEach((e, i) => requireFit(e.a.distanceTo(e.b) > sizes[i] + eps));
  const pts = dirs.map((d, i) => corner.clone().addScaledVector(d, sizes[i]));
  const c = mean(pts);
  const apex = corner.clone().add(delta(corner, c).multiplyScalar(0.2));
  // Every side of the tool clears the faces. Only its base touches the part.
  const base = pts.map((p) => c.clone().add(delta(p, c).multiplyScalar(3)));
  const k = Math.max(...pts.map((p) => p.distanceTo(c)));
  apex.addScaledVector(delta(corner, c).normalize(), 6 * k);
  const tool = new T.BufferGeometry();
  const tri = [];
  const face = (p, q, r) => {
    const n = T.Triangle.getNormal(p, q, r, new V());
    const inside = mean([...base, apex]);
    tri.push(...(n.dot(delta(inside, p)) > 0 ? [p, r, q] : [p, q, r]));
  };
  face(...base);
  for (let i = 0; i < 3; i++) face(base[i], base[(i + 1) % 3], apex);
  tool.setFromPoints(tri);
  tool.computeVertexNormals();
  return csg(g, tool, SUBTRACTION);
}

// Match loops to the vertices of a mesh that an earlier rim rebuilt.
function relocate(g, loops) {
  const verts = new Map();
  const key = (p) => p.toArray().map((x) => Math.round(x * 1e4)).join();
  const edges = new Map();
  for (const t of meshTriangles(g)) {
    for (const p of t.verts) verts.set(key(p), p);
    for (const e of t.edges) edges.set(key(e.a) + "|" + key(e.b), e);
  }
  return loops.map((l) => ({
    ...l,
    segments: l.segments.map((s) => {
      const e =
        edges.get(key(s.a) + "|" + key(s.b)) ||
        edges.get(key(s.b) + "|" + key(s.a));
      requireFit(e);
      return e;
    }),
    outward: new Map([...l.outward].map(([p, v]) => [verts.get(key(p)), v])),
    ends: l.ends && new Map([...l.ends].map(([p, v]) => [verts.get(key(p)), v])),
  }));
}

// A tangent chain along part of a cap. Each end stops at the wall that the
// outline turns into, so the blend runs out through that wall.
function openChain(first, normal, left, at, triangles) {
  const isCap = (t) => t.normal.dot(normal) > 0.9999999;
  const wall = (s) => {
    const c = s.faces.find(isCap),
      w = s.faces.find((t) => t !== c);
    return c && w && Math.abs(w.normal.dot(normal)) < 1e-3 ? w.normal : null;
  };
  if (!wall(first)) return null;
  const segments = new Set([first]);
  const points = new Map([[first.a, [first]], [first.b, [first]]]);
  for (const s of segments)
    for (const p of [s.a, s.b])
      for (const next of at.get(p)) {
        if (segments.has(next) || !left.has(next) || !wall(next)) continue;
        segments.add(next);
        for (const q of [next.a, next.b]) points.set(q, [...(points.get(q) || []), next]);
      }
  const outward = new Map(),
    ends = new Map();
  for (const [p, list] of points) {
    if (list.length > 2) return null;
    const u = wall(list[0]);
    let v = list[1] && wall(list[1]);
    if (!v) {
      const edge = triangles
        .filter((t) => isCap(t) && t.verts.includes(p))
        .flatMap((t) => t.edges)
        .find((e) => !segments.has(e) && (e.a === p || e.b === p) && wall(e));
      v = edge && wall(edge);
      // A smooth end has no face to stop at.
      if (!v || Math.abs(u.dot(v)) > 0.975) return null;
      ends.set(p, v);
      outward.set(p, u.clone().addScaledVector(v, -u.dot(v)).divideScalar(1 - u.dot(v) ** 2));
    } else outward.set(p, u.clone().add(v).divideScalar(1 + u.dot(v)));
  }
  return { segments: [...segments], normal: normal.clone(), outward, ends };
}

// A closed outline of a flat cap whose walls are square to it. This covers
// rounded plates, slots and spline profiles, where edges blend as one chain.
function capLoops(selected, triangles) {
  const owners = new Map();
  for (const target of selected)
    for (const s of target.segments) owners.set(s, target);
  const left = new Set(owners.keys()),
    loops = [];
  const at = new Map();
  for (const s of left)
    for (const p of [s.a, s.b]) {
      if (!at.has(p)) at.set(p, []);
      at.get(p).push(s);
    }
  for (const first of left) {
    for (const cap of first.faces) {
      const normal = cap.normal;
      const wall = (s) => {
        const c = s.faces.find((t) => t.normal.dot(normal) > 0.9999999);
        const w = s.faces.find((t) => t !== c);
        return c && w && Math.abs(w.normal.dot(normal)) < 1e-3 ? w.normal : null;
      };
      const chain = [first],
        points = [first.a];
      let p = first.b,
        ok = !!wall(first);
      while (ok && p !== first.a) {
        const next = at
          .get(p)
          .find((s) => left.has(s) && !chain.includes(s) && wall(s));
        if (!next || chain.length > 5000) ok = false;
        else {
          points.push(p);
          chain.push(next);
          p = next.a === p ? next.b : next.a;
        }
      }
      if (!ok || chain.length < 3) continue;
      const outward = new Map();
      points.forEach((q, i) => {
        const u = wall(chain.at(i - 1)),
          v = wall(chain[i]);
        outward.set(
          q,
          u.clone().add(v).divideScalar(1 + u.dot(v)),
        );
      });
      loops.push({ segments: chain, normal, outward });
      chain.forEach((s) => left.delete(s));
      break;
    }
  }
  // What remains can still run from one sharp corner of the cap to another.
  for (const first of left) {
    if (owners.get(first).straight) continue;
    for (const cap of first.faces) {
      const chain = openChain(first, cap.normal, left, at, triangles);
      if (!chain) continue;
      loops.push(chain);
      chain.segments.forEach((s) => left.delete(s));
      break;
    }
  }
  const used = new Set(loops.flatMap((l) => l.segments.map((s) => owners.get(s))));
  // A target is handled only when all of its segments belong to a loop.
  for (const s of left) if (used.has(owners.get(s))) return { loops: [], used: new Set() };
  return { loops, used };
}

export function applyBlend(g, op) {
  const { targets } = blendTargets(g);
  const ids = new Set(op.edges);
  const selected = targets.filter((e) => ids.has(e.id));
  if (!selected.length || selected.length !== op.edges.length)
    throw Error("The original edges have changed. Select the edges again.");
  if (op.corner) return cornerChamfer(g, selected, op.corner);
  const sizeOf = (e) => op.sizes?.[e.id] ?? op.size;
  const second = (size) =>
    op.size2 == null ? size : (op.size2 * size) / op.size;
  if (op.full) {
    const [e, f] = selected;
    if (selected.length !== 2 || !e.straight || !f.straight)
      throw Error("Pick a flat strip between two parallel edges.");
    const line = direction(e);
    const gap = delta(f.a, e.a);
    gap.addScaledVector(line, -gap.dot(line));
    if (Math.abs(line.dot(direction(f))) < 0.99999)
      throw Error("Pick a flat strip between two parallel edges.");
    op = { ...op, size: (gap.length() / 2) * (1 - 1e-5), sizes: null };
  }
  const plain = selected.filter((e) => !e.straight || op.sizes == null);
  let chained = { loops: [], used: new Set() };
  if (selected.some((e) => !e.straight && !e.ring)) {
    chained = capLoops(plain.filter((e) => !e.ring), meshTriangles(g));
    if (selected.some((e) => !e.straight && !e.ring && !chained.used.has(e)))
      throw Error(
        "Choose straight edges, complete rims, or edges that run along a flat face to a sharp corner. Tangent propagation selects them.",
      );
  }
  if (op.variable) {
    if (selected.some((e) => !e.straight))
      throw Error("A variable radius needs straight edges.");
    const ends = selected.map((e) => [e.a.clone(), e.b.clone()]);
    return selected.reduce((result, e, i) => {
      requireFit(ends[i][0].distanceTo(ends[i][1]) > eps);
      return variableBlend(
        result,
        edgeSection(e, op.size, true),
        edgeSection(e, op.size2, true),
      );
    }, g);
  }
  const rings = selected.filter((e) => e.ring);
  const sections = selected
    .filter((e) => e.straight && !chained.used.has(e))
    .map((e) => edgeSection(e, sizeOf(e), op.round, second(sizeOf(e))));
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
  for (const size of new Set(rings.map(sizeOf))) {
    const list = rings.filter((e) => sizeOf(e) === size);
    // Blending a rim rebuilds the mesh, so find the next group by position.
    const current = blendTargets(g).targets;
    const same = list.map(
      (e) =>
        current.find(
          (t) =>
            t.ring &&
            t.ring.center.distanceTo(e.ring.center) < 1e-4 &&
            Math.abs(t.ring.radius - e.ring.radius) < 1e-4,
        ) || e,
    );
    g = roundRims(meshTriangles(g), same, size, op.round, second(size));
  }
  if (chained.loops.length) {
    requireFit(!rings.length || !sections.length);
    g = roundRims(
      meshTriangles(g),
      rings.length ? relocate(g, chained.loops) : chained.loops,
      op.size,
      op.round,
      second(op.size),
    );
  }
  if (!sections.length) return g;
  const tris = meshTriangles(g);
  const convex = op.size2 == null && sections.every(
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
