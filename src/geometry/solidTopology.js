import { Box3, Vector3 } from "three";
import { restoreRounds } from "./roundFaces.js";

export const edgeKey = (a, b) => (a < b ? a + ":" + b : b + ":" + a);
export class TopologyError extends Error {
  constructor(
    message = "Parasolid export needs closed solids. Check for missing, overlapping or non-manifold faces.",
  ) {
    super(message);
  }
}
export const next = (ring, i) => ring[(i + 1) % ring.length];

// Boolean cuts may leave a long edge opposite two or more shorter edges.
// Only split unmatched edges, and only at other boundary vertices.
function stitch(rings, points) {
  const use = new Map();
  for (const ring of rings)
    ring.forEach((a, i) => {
      const key = edgeKey(a, next(ring, i));
      use.set(key, (use.get(key) || 0) + 1);
    });
  const ends = new Set();
  for (const [key, n] of use) {
    if (n > 2) throw new TopologyError();
    if (n === 1) for (const id of key.split(":")) ends.add(+id);
  }
  if (!ends.size) return rings.map((ring) => ring.slice());
  const delta = new Vector3();
  return rings.map((ring) =>
    ring.flatMap((a, i) => {
      const b = next(ring, i);
      if (use.get(edgeKey(a, b)) === 2) return a;
      const axis = points[b].clone().sub(points[a]);
      const length = axis.length();
      axis.normalize();
      const split = [];
      for (const id of ends) {
        if (id === a || id === b) continue;
        delta.subVectors(points[id], points[a]);
        const d = delta.dot(axis);
        if (
          d > 0 &&
          d < length &&
          delta.addScaledVector(axis, -d).lengthSq() < 1e-10
        )
          split.push({ id, d });
      }
      return [a, ...split.sort((p, q) => p.d - q.d).map((p) => p.id)];
    }),
  );
}

// Pair half-edges and propagate winding through each connected shell.
export function shells({ vertices, triangles, intent, nested }) {
  const points = vertices.map((v) => new Vector3(...v));
  const edges = new Map();
  const faces = stitch(triangles, points).map((ring, source) => ({
    ring,
    source,
    neighbors: [],
  }));
  for (const face of faces)
    face.ring.forEach((a, i) => {
      const b = next(face.ring, i),
        key = edgeKey(a, b);
      const other = edges.get(key);
      if (!other) edges.set(key, { face, a });
      else {
        edges.delete(key);
        face.neighbors.push([other.face, other.a === a]);
        other.face.neighbors.push([face, other.a === a]);
      }
    });
  if (edges.size) throw new TopologyError();
  const result = [];
  for (const seed of faces) {
    if (seed.flip !== undefined) continue;
    const group = [seed];
    seed.flip = false;
    for (const f of group)
      for (const [other, same] of f.neighbors) {
        const flip = same !== f.flip;
        if (other.flip === undefined) {
          other.flip = flip;
          group.push(other);
        } else if (other.flip !== flip) throw new TopologyError();
      }
    const origin = points[seed.ring[0]];
    let volume6 = 0;
    for (const f of group) {
      if (f.flip) f.ring.reverse();
      const a = points[f.ring[0]];
      const n = new Vector3();
      for (let i = 1; i < f.ring.length - 1; i++) {
        const b = points[f.ring[i]],
          c = points[f.ring[i + 1]];
        n.add(b.clone().sub(a).cross(c.clone().sub(a)));
      }
      if (!n.lengthSq()) throw new TopologyError();
      volume6 += n.dot(a.clone().sub(origin));
      f.area2 = n.length();
      f.normal = n.normalize();
    }
    if (!Number.isFinite(volume6) || Math.abs(volume6) < 1e-12)
      throw new TopologyError();
    if (volume6 < 0)
      for (const f of group) {
        f.ring.reverse();
        f.normal.negate();
      }
    // A void inside the same mesh must never become a second filled solid.
    // Use signed solid angles only for shells with nested bounds.
    const bounds = new Box3();
    for (const f of group)
      for (const i of f.ring) bounds.expandByPoint(points[i]);
    for (const prior of result) {
      if (nested) break;
      if (
        (bounds.containsBox(prior.bounds) &&
          encloses(group, points, prior.origin)) ||
        (prior.bounds.containsBox(bounds) &&
          encloses(prior.group, points, origin))
      ) {
        throw new TopologyError(
          "This body has an enclosed cavity. Saving it as separate solids would fill the void. Keep a .scadweb copy.",
        );
      }
    }
    result.push({
      points,
      group,
      bounds,
      origin,
      faces: mergePlanes(group, points),
    });
  }
  return result.map(({ points, faces }) => ({
    points,
    faces: restoreRounds(faces, points, intent),
  }));
}

function encloses(faces, points, p) {
  let angle = 0;
  const unit = (i) => points[i].clone().sub(p).normalize();
  for (const { ring } of faces) {
    const a = unit(ring[0]);
    for (let i = 1; i < ring.length - 1; i++) {
      const b = unit(ring[i]),
        c = unit(ring[i + 1]);
      angle +=
        2 *
        Math.atan2(
          a.dot(b.clone().cross(c)),
          1 + a.dot(b) + b.dot(c) + c.dot(a),
        );
    }
  }
  return Math.abs(angle) > 2 * Math.PI;
}

// Cancel internal edges in each planar patch. A drilled face retains
// its inner loops. Keep triangles when boundaries meet at a single point.
function mergePlanes(group, points) {
  const out = [];
  // Cut faces include thin slivers whose normals amplify Float32 noise.
  // Use the best-conditioned triangle as the plane, checking every point.
  group.sort((a, b) => b.area2 - a.area2);
  for (const seed of group) {
    if (seed.used) continue;
    const patch = [seed],
      normal = seed.normal;
    const offset = normal.dot(points[seed.ring[0]]);
    seed.used = true;
    for (const f of patch)
      for (const [other] of f.neighbors) {
        if (
          !other.used &&
          normal.dot(other.normal) > 1 - 1e-5 &&
          other.ring.every(
            (i) => Math.abs(normal.dot(points[i]) - offset) < 6e-6,
          )
        ) {
          patch.push(other);
          other.used = true;
        }
      }
    const boundary = new Map();
    for (const { ring } of patch)
      ring.forEach((a, i) => {
        const b = next(ring, i),
          k = edgeKey(a, b);
        if (!boundary.delete(k)) boundary.set(k, [a, b]);
      });
    const links = new Map(boundary.values());
    if (!links.size || links.size !== boundary.size) {
      for (const f of patch)
        out.push({ normal: f.normal, rings: [f.ring], source: f.source });
      continue;
    }
    const rings = [];
    while (links.size) {
      const start = links.keys().next().value;
      let a = start,
        area = 0;
      const ring = [];
      do {
        const b = links.get(a);
        if (b === undefined) throw new TopologyError();
        area += normal.dot(points[a].clone().cross(points[b]));
        ring.push(a);
        links.delete(a);
        a = b;
      } while (a !== start);
      if (area > 0) rings.unshift(ring);
      else rings.push(ring);
    }
    out.push({ normal, rings, source: seed.source });
  }
  return out;
}
