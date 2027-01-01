import * as T from "three";
import {
  Brush,
  Evaluator,
  SUBTRACTION,
  INTERSECTION,
} from "three-bvh-csg";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { facePatch, meshTriangles } from "./faces";
import { shells, TopologyError } from "./solidTopology.js";
import { meshOf } from "../surfaces/surfaces";

const V = T.Vector3;
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
export const boundsOf = (g) =>
  new T.Box3().setFromBufferAttribute(g.attributes.position);

const unmatched = (g) =>
  meshTriangles(g).reduce(
    (n, t) => n + t.edges.filter((e) => e.faces.length !== 2).length,
    0,
  );
const stitched = (g) => {
  try {
    shells({ ...indexed(g), nested: true });
    return true;
  } catch {
    return false;
  }
};
function indexed(g) {
  const ids = new Map(),
    vertices = [];
  const triangles = meshTriangles(g)
    .filter((t) => t.normal.lengthSq())
    .map((t) =>
      t.verts.map((p) => {
        if (!ids.has(p)) ids.set(p, vertices.push(p.toArray()) - 1);
        return ids.get(p);
      }),
    );
  return { vertices, triangles };
}

// Fillets saved by older versions name their edges by triangle number. Bodies
// that hold them keep the meshes those numbers came from.
let raw = false;
export function withMesh(f, build) {
  const was = raw;
  raw = !!(f.edgeBlends?.length && !f.mesh);
  try {
    return build();
  } finally {
    raw = was;
  }
}

// Booleans cut flat faces into slivers that do not meet edge to edge, which
// breaks picking and draws false edges. Triangulate each face again from its
// outline. The input comes back when the result would not be a closed solid.
function tidy(g) {
  if (meshTriangles(g).length > 60000) return g;
  for (const tolerance of [0, 1e-5, 2.5e-5, 1e-4, 5e-4]) {
    const solids = tolerance ? healed(g, tolerance) : planarFaces(g);
    const clean = solids && triangulated(solids);
    if (clean && unmatched(clean) < unmatched(g)) return clean;
    // Healing moves corners slightly. A mesh that closes does not need it.
    if (solids && !tolerance) return g;
  }
  return g;
}
// Faces of a mesh after its nearly coincident corners are joined.
function healed(g, tolerance) {
  const points = [],
    cells = new Map();
  const cell = (x) => Math.floor(x / tolerance);
  const id = (p) => {
    const at = p.toArray().map(cell);
    for (let i = -1; i < 2; i++)
      for (let j = -1; j < 2; j++)
        for (let k = -1; k < 2; k++)
          for (const q of cells.get([at[0] + i, at[1] + j, at[2] + k].join()) || [])
            if (p.distanceTo(points[q]) < tolerance) return q;
    const key = at.join();
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(points.length);
    return points.push(p) - 1;
  };
  const ids = new Map();
  const of = (p) => {
    if (!ids.has(p)) ids.set(p, id(p));
    return ids.get(p);
  };
  // Leave out slivers. Their corners lie on the edges of their neighbors,
  // which are split there instead.
  const faces = [];
  for (const t of meshTriangles(g)) {
    const ring = t.verts.map(of);
    if (new Set(ring).size < 3) continue;
    const [a, b, c] = ring.map((i) => points[i]);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const area2 = normal.length();
    const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    if (area2 / longest > tolerance)
      faces.push({ ring, area2, normal: normal.divideScalar(area2) });
  }
  const key = (a, b) => a + ":" + b;
  const open = new Map();
  const toggle = (a, b) => {
    const back = key(b, a),
      n = open.get(back);
    if (n) n > 1 ? open.set(back, n - 1) : open.delete(back);
    else open.set(key(a, b), (open.get(key(a, b)) || 0) + 1);
  };
  const sides = (ring) => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
  for (const f of faces) for (const [a, b] of sides(f.ring)) toggle(a, b);
  const loose = new Set([...open.keys()].flatMap((k) => k.split(":").map(Number)));
  const d = new V(),
    axis = new V();
  for (const f of faces)
    f.ring = sides(f.ring).flatMap(([a, b]) => {
      if (!open.has(key(a, b)) && !open.has(key(b, a))) return [a];
      const split = [];
      axis.subVectors(points[b], points[a]);
      const length = axis.length();
      axis.divideScalar(length);
      for (const i of loose) {
        if (f.ring.includes(i)) continue;
        d.subVectors(points[i], points[a]);
        const at = d.dot(axis);
        if (at > 0 && at < length && d.addScaledVector(axis, -at).length() < tolerance)
          split.push({ i, at });
      }
      return [a, ...split.sort((p, q) => p.at - q.at).map((p) => p.i)];
    });
  open.clear();
  const owners = new Map();
  for (const f of faces)
    for (const [a, b] of sides(f.ring)) {
      toggle(a, b);
      for (const k of [key(a, b), key(b, a)]) {
        if (!owners.has(k)) owners.set(k, []);
        owners.get(k).push(f);
      }
    }
  if (open.size) return null;
  // Join the triangles of each flat face and keep only its outline.
  const out = [];
  faces.sort((a, b) => b.area2 - a.area2);
  for (const seed of faces) {
    if (seed.used) continue;
    seed.used = true;
    const { normal } = seed,
      offset = normal.dot(points[seed.ring[0]]),
      patch = [seed];
    for (const f of patch)
      for (const [a, b] of sides(f.ring))
        for (const o of owners.get(key(a, b)))
          if (
            !o.used &&
            normal.dot(o.normal) > 0.5 &&
            o.ring.every((i) => Math.abs(normal.dot(points[i]) - offset) < tolerance)
          ) {
            o.used = true;
            patch.push(o);
          }
    for (const f of patch) for (const [a, b] of sides(f.ring)) toggle(a, b);
    const edges = [...open.keys()].map((k) => k.split(":").map(Number));
    const links = new Map(edges);
    const simple = links.size === edges.length && [...open.values()].every((n) => n === 1);
    open.clear();
    if (!simple) {
      for (const f of patch) out.push({ normal, rings: [f.ring] });
      continue;
    }
    const rings = [];
    while (links.size) {
      const ring = [];
      let a = links.keys().next().value,
        area = 0;
      while (links.has(a)) {
        const b = links.get(a);
        links.delete(a);
        ring.push(a);
        area += normal.dot(d.crossVectors(points[a], points[b]));
        a = b;
      }
      if (area > 0) rings.unshift(ring);
      else rings.push(ring);
    }
    out.push({ normal, rings });
  }
  // Coaxial cuts leave corners along straight edges that no face needs.
  const at = new Map();
  for (const f of out)
    for (const ring of f.rings)
      for (const i of ring) at.set(i, [...(at.get(i) || []), ring]);
  for (const [i, rings] of at) {
    if (rings.length !== 2 || rings.some((ring) => ring.length < 4)) continue;
    const ends = rings.map((ring) => {
      const k = ring.indexOf(i);
      return [ring.at(k - 1), ring[(k + 1) % ring.length]];
    });
    const [[a, b], [c, e]] = ends;
    if (a !== e || b !== c) continue;
    axis.subVectors(points[b], points[a]).normalize();
    d.subVectors(points[i], points[a]);
    if (d.addScaledVector(axis, -d.dot(axis)).length() > 2e-5) continue;
    for (const ring of rings) ring.splice(ring.indexOf(i), 1);
  }
  return [{ points, faces: out }];
}
function triangulated(solids) {
  const out = [];
  let before = 0,
    after = 0;
  for (const { points, faces } of solids)
    for (const { normal, rings } of faces) {
      const u = (Math.abs(normal.x) < 0.9 ? new V(1, 0, 0) : new V(0, 1, 0))
          .cross(normal)
          .normalize(),
        v = normal.clone().cross(u);
      const flat = rings.map((r) =>
        r.map((i) => new T.Vector2(points[i].dot(u), points[i].dot(v))),
      );
      const ids = rings.flat(),
        xy = flat.flat();
      const area = flat.reduce((n, r) => n + T.ShapeUtils.area(r), 0);
      const turn = (t) => {
        const [a, b, c] = t.map((k) => xy[k]);
        return (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      };
      const tris = T.ShapeUtils.triangulateShape(flat[0], flat.slice(1)).map(
        (t) => (turn(t) < 0 ? [t[0], t[2], t[1]] : t),
      );
      // The triangulation leaves out points on a straight side. Another face
      // ends there, so split the triangle that spans the point.
      const used = new Set(tris.flat());
      for (let k = 0; k < xy.length; k++) {
        if (used.has(k)) continue;
        const p = xy[k];
        for (const t of tris) {
          const e = [0, 1, 2].find((j) => {
            const a = xy[t[j]],
              b = xy[t[(j + 1) % 3]];
            const dx = b.x - a.x,
              dy = b.y - a.y,
              l2 = dx * dx + dy * dy;
            const s = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
            return (
              s > 0 &&
              s < 1 &&
              Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) < 1e-5 * Math.sqrt(l2)
            );
          });
          if (e == null) continue;
          const [a, b, c] = [t[e], t[(e + 1) % 3], t[(e + 2) % 3]];
          t.splice(0, 3, a, k, c);
          tris.push([k, b, c]);
          break;
        }
      }
      // A triangle without height hides such a point too. Give the point to
      // the neighbor across the long side and drop the empty triangle.
      for (let n = 0, i = 0; i < tris.length && n < 4 * xy.length; i++) {
        const t = tris[i];
        const length = (j) => xy[t[j]].distanceTo(xy[t[(j + 1) % 3]]);
        const j = [0, 1, 2].sort((p, q) => length(q) - length(p))[0];
        if (Math.abs(turn(t)) > 2e-6 * length(j)) continue;
        const a = t[j],
          b = t[(j + 1) % 3],
          p = t[(j + 2) % 3];
        const other = tris.find((o) => o !== t && o.some((q, m) => q === b && o[(m + 1) % 3] === a));
        if (!other) continue;
        const c = other.find((q) => q !== a && q !== b);
        tris.splice(i, 1);
        other.splice(0, 3, b, p, c);
        tris.push([p, a, c]);
        n++;
        i = Math.max(-1, i - 2);
      }
      let sum = 0;
      for (const t of tris) {
        sum += Math.abs(turn(t)) / 2;
        for (const k of t) out.push(points[ids[k]]);
      }
      before += area;
      after += Math.abs(sum - area);
    }
  if (out.length < 12 || after > Math.max(1e-3, before * 1e-5)) return null;
  return toCreasedNormals(meshOf(out), 0.22);
}

export function csg(a, b, mode) {
  const g = combine(a, b, mode);
  return raw || !g.attributes.position.count || !unmatched(g) ? g : tidy(g);
}

// The constrained splitter keeps neighbors matched, but it can drop or keep a
// whole region when a cut runs symmetrically across a triangle. An open result
// reveals that. The older splitter then decides.
function combine(a, b, mode) {
  for (const g of [a, b])
    if (!g.attributes.uv)
      g.setAttribute(
        "uv",
        new T.BufferAttribute(
          new Float32Array(g.attributes.position.count * 2),
          2,
        ),
      );
  const run = (cdt) => {
    const ev = new Evaluator();
    ev.useCDTClipping = cdt;
    ev.useGroups = false;
    return ev.evaluate(new Brush(a), new Brush(b), mode).geometry;
  };
  const result = run(true);
  const size = (g) => (g.index?.count ?? g.attributes.position.count) / 3;
  if (
    !size(result) ||
    size(result) > 60000 ||
    !unmatched(result) ||
    unmatched(a) ||
    unmatched(b) ||
    stitched(result)
  )
    return result;
  const other = run(false);
  return size(other) && stitched(other) ? other : result;
}

// Symmetric 3x3 eigen decomposition by Jacobi rotations.
function eigen(m) {
  const a = m.map((r) => r.slice()),
    v = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
  for (let sweep = 0; sweep < 24; sweep++) {
    if (Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]) < 1e-15)
      break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ]) {
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t =
        (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta ** 2 + 1));
      const c = 1 / Math.sqrt(t * t + 1),
        s = t * c;
      for (let k = 0; k < 3; k++) {
        const x = a[k][p],
          y = a[k][q];
        a[k][p] = c * x - s * y;
        a[k][q] = s * x + c * y;
      }
      for (let k = 0; k < 3; k++) {
        const x = a[p][k],
          y = a[q][k];
        a[p][k] = c * x - s * y;
        a[q][k] = s * x + c * y;
        const u = v[k][p],
          w = v[k][q];
        v[k][p] = c * u - s * w;
        v[k][q] = s * u + c * w;
      }
    }
  }
  return [0, 1, 2].map((i) => ({
    value: a[i][i],
    axis: new V(v[0][i], v[1][i], v[2][i]),
  }));
}

// Smallest displacement that meets every face displacement at a vertex. Flat
// neighbors agree exactly, and a sampled wall reproduces its mitered offset.
function displacement(constraints) {
  const m = [0, 1, 2].map(() => [0, 0, 0]),
    rhs = new V();
  for (const { n, d } of constraints) {
    const a = n.toArray();
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) m[i][j] += a[i] * a[j];
    rhs.addScaledVector(n, d);
  }
  const axes = eigen(m),
    limit = Math.max(...axes.map((e) => e.value)) * 1e-5;
  const out = new V();
  for (const { value, axis } of axes)
    if (value > limit) out.addScaledVector(axis, axis.dot(rhs) / value);
  return out;
}

// Planar faces with their outlines, or null when the mesh is not closed.
function planarFaces(g) {
  const list = meshTriangles(g).filter((t) => t.normal.lengthSq());
  const ids = new Map(),
    points = [];
  const id = (p) => {
    if (!ids.has(p)) ids.set(p, points.push(p) - 1);
    return ids.get(p);
  };
  const triangles = list.map((t) => t.verts.map(id));
  try {
    return shells({
      vertices: points.map((p) => p.toArray()),
      triangles,
      nested: true,
    }).map(({ points, faces }) => ({
      points,
      faces: faces.map((f) => ({ ...f, seed: list[f.source] })),
    }));
  } catch (error) {
    if (error instanceof TopologyError) return null;
    throw error;
  }
}

// Move faces of a closed mesh along their normals. `rule` returns the distance
// of a face at a vertex, or null when the face has no say.
export function moveFaces(g, rule, message, fixed = []) {
  const solids = planarFaces(g);
  need(
    solids,
    "This body has open or overlapping faces. Run Check Geometry before using this feature.",
  );
  const out = [];
  for (const { points, faces } of solids) {
    const constraints = points.map(() => fixed.map((n) => ({ n, d: 0 })));
    for (const { normal, rings, seed } of faces)
      for (const i of new Set(rings.flat())) {
        const d = rule(seed, points[i]);
        if (d != null)
          constraints[i].push(d.n ? d : { n: normal, d });
      }
    const moved = points.map((p, i) =>
      constraints[i].length > fixed.length
        ? p.clone().add(displacement(constraints[i]))
        : p,
    );
    for (const { normal, rings } of faces) {
      const n = new V();
      for (const ring of rings)
        ring.forEach((a, i) => {
          const b = ring[(i + 1) % ring.length];
          const was = points[b].clone().sub(points[a]),
            now = moved[b].clone().sub(moved[a]);
          need(now.length() < 1e-5 || was.dot(now) > 0, message);
          n.add(moved[a].clone().sub(moved[rings[0][0]]).cross(
            moved[b].clone().sub(moved[rings[0][0]]),
          ));
        });
      const area = n.length() / 2;
      if (area < 1e-9) continue;
      n.normalize();
      need(n.dot(normal) > 0, message);
      const u = (Math.abs(n.x) < 0.9 ? new V(1, 0, 0) : new V(0, 1, 0))
          .cross(n)
          .normalize(),
        v = n.clone().cross(u);
      const loops = rings.map((ring) => ring.map((i) => moved[i]));
      const all = loops.flat();
      let sum = 0;
      const flat = loops.map((l) =>
        l.map((p) => new T.Vector2(p.dot(u), p.dot(v))),
      );
      for (const tri of T.ShapeUtils.triangulateShape(flat[0], flat.slice(1))) {
        const t = new T.Triangle(...tri.map((i) => all[i]));
        const turn = t.getNormal(new V()).dot(n),
          flip = turn < 0;
        sum += t.getArea() * Math.abs(turn);
        out.push(t.a, ...(flip ? [t.c, t.b] : [t.b, t.c]));
      }
      need(Math.abs(sum - area) < Math.max(1e-4, area * 1e-4), message);
    }
  }
  need(out.length >= 12, message);
  return meshOf(out);
}

// A face picked on the input solid. The triangle number survives size changes.
// The stored normal rejects a different face after the topology changes.
export function pickedFace(g, ref) {
  const mesh = new T.Mesh(g);
  const patch =
    ref &&
    meshTriangles(g)[ref.tri] &&
    facePatch({ object: mesh, faceIndex: ref.tri });
  need(
    patch && patch.normal.dot(new V(...ref.normal)) > 0.5,
    "A selected face no longer exists. Edit the feature and pick it again.",
  );
  return patch;
}
export function faceRef(g, hit) {
  const t = meshTriangles(g)[hit];
  return { tri: hit, normal: t.normal.toArray() };
}

export function shellSolid(g, { thickness, faces = [], outward, walls = [] }) {
  const removed = new Set(),
    special = new Map();
  for (const ref of faces)
    for (const t of trianglesIn(g, pickedFace(g, ref))) removed.add(t);
  for (const { ref, thickness } of walls)
    for (const t of trianglesIn(g, pickedFace(g, ref)))
      special.set(t, thickness);
  const size = boundsOf(g).getSize(new V()).length();
  const wall = (t) => special.get(t) ?? thickness;
  const message =
    "The wall is too thick for this body. Reduce it below the smallest radius and half the narrowest section.";
  const pad = Math.max(0.5, size * 0.01);
  if (outward) {
    const outer = moveFaces(g, (t) => (removed.has(t) ? 0 : wall(t)), message);
    if (!faces.length) return csg(outer, g, SUBTRACTION);
    // Extend only the opening so the original body cuts cleanly through it.
    const inner = moveFaces(g, (t) => (removed.has(t) ? pad : 0), message);
    return csg(outer, inner, SUBTRACTION);
  }
  const inner = moveFaces(g, (t) => (removed.has(t) ? pad : -wall(t)), message);
  const result = csg(g, inner, SUBTRACTION);
  need(result.attributes.position.count, message);
  return result;
}

// facePatch labels every triangle of the region it returns.
export const trianglesIn = (g, patch) =>
  meshTriangles(g).filter((t) => t.patch === patch);

// Tilt walls about their intersection with the neutral plane. `select` limits
// the drafted triangles. Every other wall keeps its plane.
export function draftWalls(g, { origin, pull, angle, select }) {
  const k = Math.tan(T.MathUtils.degToRad(Math.abs(angle))) * Math.sign(angle);
  const rule = (t, p) => {
    const along = t.normal.dot(pull);
    const flat = t.normal.clone().addScaledVector(pull, -along);
    if (flat.length() < 1e-4) return null;
    flat.normalize();
    const draft = Math.abs(along) < 0.02 && (!select || select.has(t));
    const h = p.clone().sub(origin).dot(pull);
    return { n: flat, d: draft ? -Math.abs(h) * k : 0 };
  };
  return moveFaces(
    g,
    rule,
    "Reduce the draft angle. Opposite walls meet before the end of the feature.",
    [pull],
  );
}

// Separate a boolean result into its connected solids.
export function pieces(g) {
  const list = meshTriangles(g).filter((t) => t.normal.lengthSq());
  const parent = new Map();
  const root = (p) => {
    while (parent.get(p) !== p) {
      parent.set(p, parent.get(parent.get(p)));
      p = parent.get(p);
    }
    return p;
  };
  for (const { verts } of list) {
    for (const p of verts) if (!parent.has(p)) parent.set(p, p);
    parent.set(root(verts[0]), root(verts[1]));
    parent.set(root(verts[1]), root(verts[2]));
  }
  const groups = new Map();
  for (const { verts } of list) {
    const key = root(verts[0]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(...verts);
  }
  return [...groups.values()];
}

// Keep the part of a long tool between its start and the first surface of
// `body`. A cut starts inside the material and keeps the common volume.
export function untilBody(tool, body, { frame, start, reach, inside }) {
  need(
    boundsOf(tool).intersectsBox(boundsOf(body)),
    "No surface lies in this direction. Reverse the feature or change its end condition.",
  );
  const rest = csg(tool, body, inside ? INTERSECTION : SUBTRACTION);
  const inverse = frame.clone().invert(),
    p = new V();
  const kept = pieces(rest).filter((points) =>
    points.some(
      (v) => Math.abs(p.copy(v).applyMatrix4(inverse).z - start) < 1e-3,
    ),
  );
  need(kept.length, "No surface lies in this direction. Reverse the feature.");
  need(
    !kept.some((points) =>
      points.some(
        (v) =>
          Math.abs(p.copy(v).applyMatrix4(inverse).z - start) > reach - 1e-2,
      ),
    ),
    "The profile extends past the end surface. Reduce the sketch or choose another end condition.",
  );
  return meshOf(kept.flat());
}

// Boolean with repeated tools. Tools that stay apart share one evaluation.
export function applyTools(g, tools, mode) {
  const left = tools.map((tool) => ({
    tool,
    box: boundsOf(tool).expandByScalar(1e-3),
  }));
  while (left.length) {
    const batch = [];
    for (let i = 0; i < left.length; i++)
      if (!batch.some((b) => b.box.intersectsBox(left[i].box)))
        batch.push(...left.splice(i--, 1));
    const flat = batch.map(({ tool }) => {
      const t = tool.index ? tool.toNonIndexed() : tool;
      const bare = new T.BufferGeometry();
      for (const k of ["position", "normal"])
        bare.setAttribute(k, t.attributes[k]);
      return bare;
    });
    g = csg(g, flat.length > 1 ? mergeGeometries(flat) : flat[0], mode);
  }
  return g;
}

export function halfSpace(g, normal, origin) {
  const box = boundsOf(g),
    size = box.getSize(new V()).length() + 10;
  const c = box.getCenter(new V());
  c.addScaledVector(normal, -c.clone().sub(origin).dot(normal));
  const q = new T.Quaternion().setFromUnitVectors(new V(0, 0, 1), normal);
  return new T.BoxGeometry(2 * size, 2 * size, 2 * size)
    .translate(0, 0, size)
    .applyQuaternion(q)
    .translate(...c.toArray());
}
export function planeCut(g, normal, origin, keepFront) {
  const box = boundsOf(g);
  const d = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    new V(
      box[i & 1 ? "max" : "min"].x,
      box[i & 2 ? "max" : "min"].y,
      box[i & 4 ? "max" : "min"].z,
    )
      .sub(origin)
      .dot(normal),
  );
  need(
    Math.min(...d) < -1e-5 && Math.max(...d) > 1e-5,
    "Move the trim plane so it crosses the body.",
  );
  const result = csg(g, halfSpace(g, normal, origin), keepFront ? INTERSECTION : SUBTRACTION);
  need(
    result.attributes.position.count,
    "Move the trim plane so it crosses the body.",
  );
  return result;
}
