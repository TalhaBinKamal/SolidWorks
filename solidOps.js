import * as T from "three";
import {
  Brush,
  Evaluator,
  SUBTRACTION,
  INTERSECTION,
} from "three-bvh-csg";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { facePatch, meshTriangles } from "./faces";
import { shells, TopologyError } from "./solidTopology.js";
import { meshOf } from "./surfaces";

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

// The constrained splitter keeps neighbors matched, but it can drop or keep a
// whole region when a cut runs symmetrically across a triangle. An open result
// reveals that. The older splitter then decides.
export function csg(a, b, mode) {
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
