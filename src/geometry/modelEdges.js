import * as T from "three";

const silhouettes = new WeakMap();
const crease = Math.cos(T.MathUtils.degToRad(12));

// Old Parasolid imports have separate indexed vertex sets per face. Recover
// connected sets before welding coincident positions across their boundaries.
function legacyFaces(index, count) {
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = root(index.getX(i));
    parent[root(index.getX(i + 1))] = a;
    parent[root(index.getX(i + 2))] = a;
  }
  return root;
}

// Emit one line per CAD edge, even for tangent and coplanar face splits.
// Edges inside a tessellated face are only candidates for its silhouette.
// The outline of curved faces takes more memory than the edges themselves, and
// is found again for each view, so a very large model goes without it.
export function modelEdges(g, { outline = true } = {}) {
  const p = g.attributes.position,
    index = g.index;
  const ends = g.userData.faceEnds;
  const blends = g.userData.blendFaces;
  const legacy = g.userData.legacyParasolid && legacyFaces(index, p.count);
  const vertex = (i) => (index ? index.getX(i) : i);
  const weld = new Map(),
    pending = new Map(),
    lines = [],
    candidates = [];
  const ids = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)]
      .map((x) => Math.round(x * 1e5))
      .join(",");
    if (!weld.has(key)) weld.set(key, i);
    ids[i] = weld.get(key);
  }

  const u = new T.Vector3(),
    v = new T.Vector3();
  let face = 0;
  const slivers = new Map();
  for (let i = 0; i < (index?.count ?? p.count); i += 3) {
    if (ends && i / 3 === ends[face]) face++;
    if (legacy) face = legacy(vertex(i));
    if (blends) face = blends[i / 3] || 0;
    const tri = [ids[vertex(i)], ids[vertex(i + 1)], ids[vertex(i + 2)]];
    const origin = u.fromBufferAttribute(p, tri[0]);
    const normal = new T.Vector3()
      .fromBufferAttribute(p, tri[1])
      .sub(origin)
      .cross(v.fromBufferAttribute(p, tri[2]).sub(origin));
    const area = normal.length();
    if (!area || new Set(tri).size !== 3) continue;
    normal.divideScalar(area);
    // A boolean can leave a sliver whose normal is mostly rounding error.
    const long = Math.max(
      ...tri.map((a, j) =>
        u.fromBufferAttribute(p, a).distanceTo(v.fromBufferAttribute(p, tri[(j + 1) % 3])),
      ),
    );
    const sliver = !ends && !legacy && area < 1e-3 * long && { long };
    for (let j = 0; j < 3; j++) {
      const a = tri[j],
        b = tri[(j + 1) % 3];
      const key = Math.min(a, b) * p.count + Math.max(a, b);
      const other = pending.get(key);
      if (!other) {
        pending.set(key, { a, b, face, normal, area, sliver });
        continue;
      }
      pending.delete(key);
      const dot = normal.dot(other.normal);
      if (dot < crease && face === other.face && !sliver !== !other.sliver) {
        const id = sliver || other.sliver;
        const length = u.fromBufferAttribute(p, a).distanceTo(v.fromBufferAttribute(p, b));
        if (length > id.long / 2) {
          if (!slivers.has(id)) slivers.set(id, []);
          slivers.get(id).push({ a, b, normal: sliver ? other.normal : normal });
          continue;
        }
      }
      // Without CAD metadata, a long extruded flat meets a sampled arc
      // at a sudden change in strip width. The common edge is their base.
      const tangent =
        g.type === "ExtrudeGeometry" &&
        dot < 0.999999 &&
        Math.max(area, other.area) > 5 * Math.min(area, other.area);
      if (ends || legacy ? face !== other.face : face !== other.face || dot < crease || tangent)
        lines.push(a, b);
      else if (outline && dot < 1 - 1e-9)
        candidates.push(
          a,
          b,
          normal.x,
          normal.y,
          normal.z,
          other.normal.x,
          other.normal.y,
          other.normal.z,
        );
    }
  }
  for (const { a, b } of pending.values()) lines.push(a, b);
  // The faces on both sides of a sliver decide whether it lies on an edge.
  for (const [first, ...rest] of slivers.values())
    if (!rest.length || rest.some((e) => e.normal.dot(first.normal) < crease))
      lines.push(first.a, first.b);
  const result = new T.BufferGeometry();
  result.setAttribute("position", p.clone());
  const array = new Uint32Array(lines.length + candidates.length / 4);
  array.set(lines);
  result.setIndex(new T.BufferAttribute(array, 1));
  result.setDrawRange(0, lines.length);
  if (candidates.length) {
    result.index.setUsage(T.DynamicDrawUsage);
    silhouettes.set(result, {
      start: lines.length,
      pairs: new Float32Array(candidates),
      last: new T.Vector3(),
    });
  }
  return result;
}

// All model rotations are baked into geometry. With the orthographic camera,
// an outline lies where adjacent triangles change from front to back facing.
export function updateSilhouette(edges, camera) {
  const data = silhouettes.get(edges);
  if (!data) return;
  const { pairs, last, start } = data;
  const direction = camera.getWorldDirection(new T.Vector3());
  if (last.distanceToSquared(direction) < 1e-16) return;
  last.copy(direction);
  const front = (i) =>
    pairs[i] * last.x + pairs[i + 1] * last.y + pairs[i + 2] * last.z < -1e-7;
  const index = edges.index;
  let count = start;
  for (let i = 0; i < pairs.length; i += 8) {
    if (front(i + 2) === front(i + 5)) continue;
    index.array[count++] = pairs[i];
    index.array[count++] = pairs[i + 1];
  }
  if (count > start) {
    index.clearUpdateRanges();
    index.addUpdateRange(start, count - start);
    index.needsUpdate = true;
  }
  edges.setDrawRange(0, count);
}
