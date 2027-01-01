import * as T from "three";

// WebGL reports one triangle per hit. Join triangles by their actual shared
// edges (extrusions duplicate vertices on seams), never by normal alone.
const topology = new WeakMap();
const V = T.Vector3;
function buildTopology(g) {
  const positions = g.attributes.position;
  const corners = [],
    weld = new Map(),
    edges = new Map(),
    triangles = [];
  const count = g.index?.count ?? positions.count;
  const ids = Array.from({ length: positions.count }, (_, i) => {
    const v = new V().fromBufferAttribute(positions, i);
    const key = [v.x, v.y, v.z].map((x) => Math.round(x * 1e5)).join(",");
    if (!weld.has(key)) {
      weld.set(key, corners.length);
      corners.push(v);
    }
    return weld.get(key);
  });
  const ends = g.userData.faceEnds;
  let source,
    group = 0;
  for (let i = 0; i < count; i += 3) {
    if (ends && (!source || i / 3 === ends[group - 1])) {
      source = [];
      group++;
    }
    const tri = [0, 1, 2].map(
      (k) => ids[g.index ? g.index.getX(i + k) : i + k],
    );
    const verts = tri.map((j) => corners[j]);
    const normal = T.Triangle.getNormal(...verts, new V());
    const face = { verts, normal, edges: [], patch: null };
    if (g.userData.blendFaces) face.blend = g.userData.blendFaces[i / 3] || 0;
    if (source) {
      face.source = source;
      source.push(face);
    }
    // Earlier Parasolid imports used distinct vertex indices on each
    // CAD face. Keep those for traversal, but weld the periodic seam
    // when computing the boundary of a complete cylinder.
    if (g.userData.legacyParasolid)
      face.indices = [0, 1, 2].map((k) => g.index.getX(i + k));
    triangles.push(face);
    if (!normal.lengthSq()) continue;
    for (let j = 0; j < 3; j++) {
      const a = tri[j],
        b = tri[(j + 1) % 3];
      const key = a < b ? a + ":" + b : b + ":" + a;
      if (!edges.has(key))
        edges.set(key, { a: corners[a], b: corners[b], faces: [] });
      const edge = edges.get(key);
      edge.faces.push(face);
      face.edges.push(edge);
    }
  }
  return triangles;
}

export function meshTriangles(g) {
  // A blend can validate its closed shell before the part is positioned.
  // A later placement must pick against the transformed vertices.
  const version = g.attributes.position.version;
  let cached = topology.get(g);
  if (!cached || cached.version !== version) {
    cached = { version, triangles: buildTopology(g) };
    topology.set(g, cached);
  }
  return cached.triangles;
}

export function facePatch(hit) {
  if (!hit?.object.isMesh) return null;
  const g = hit.object.geometry;
  const seed = meshTriangles(g)[hit.faceIndex];
  if (!seed) return null;
  if (seed.patch) return seed.patch;
  if (!seed.source) return meshPatch(seed);

  // A tangent join can be visually smooth yet separate two distinct faces.
  // Use the whole source face, including curved strips and trimmed holes.
  const region = new Set(seed.source);
  let largest = 0,
    normal = seed.normal;
  for (const t of region) {
    const area = new T.Triangle(...t.verts).getArea();
    if (area > largest) {
      largest = area;
      normal = t.normal;
    }
  }
  const curved = seed.source.some(
    (t) => t.normal.lengthSq() && t.normal.dot(normal) < 0.9999999,
  );
  return cachePatch(region, curved, normal);
}

function adjacent(t, n) {
  if (t.blend !== n.blend) return false;
  if (!t.indices) return true;
  return t.indices.filter((id) => n.indices.includes(id)).length >= 2;
}

function meshPatch(seed) {
  const flat = new Set([seed]);
  for (const t of flat)
    for (const edge of t.edges)
      for (const n of edge.faces) {
        if (n.normal.dot(seed.normal) > 0.9999999 && adjacent(t, n))
          flat.add(n);
      }
  // A cylindrical wall is made of narrow strips. Highlight the continuous
  // surface but don't offer its individual facets as planar sketch supports.
  const smooth = new Set(flat);
  for (const t of smooth)
    for (const edge of t.edges)
      for (const n of edge.faces) {
        if (n.normal.dot(t.normal) > 0.975 && adjacent(t, n)) smooth.add(n);
      }
  const curved =
    smooth.size > flat.size * 3 &&
    [...smooth].some((t) => t.normal.dot(seed.normal) < 0.94);
  return cachePatch(curved ? smooth : flat, curved, seed.normal);
}

function cachePatch(region, curved, normal) {
  const boundary = [],
    vertices = [];
  let area = 0;
  for (const t of region) {
    vertices.push(...t.verts);
    area += new T.Triangle(...t.verts).getArea();
    for (const e of t.edges)
      if (e.faces.filter((f) => region.has(f)).length === 1) boundary.push(e);
  }
  const patch = { vertices, boundary, area, curved, normal };
  for (const t of region) t.patch = patch;
  return patch;
}

export function outlines(edges, local) {
  const adjacent = new Map(),
    left = new Set(edges),
    loops = [];
  for (const e of edges)
    for (const v of [e.a, e.b]) {
      if (!adjacent.has(v)) adjacent.set(v, []);
      adjacent.get(v).push(e);
    }
  for (const first of left) {
    const pts = [];
    let a = first.a,
      edge = first;
    while (edge) {
      pts.push(local(a));
      left.delete(edge);
      a = edge.a === a ? edge.b : edge.a;
      if (a === first.a) break;
      edge = adjacent.get(a).find((e) => left.has(e));
    }
    if (a === first.a && pts.length >= 3) loops.push(pts);
  }
  return loops;
}

export function supportFromHit(hit, patch) {
  if (!patch || patch.curved) return null;
  const z = patch.normal.clone().transformDirection(hit.object.matrixWorld);
  if (z.dot(hit.rayDirection) > 0) z.negate();
  const up =
    Math.abs(z.y) > 0.99999 ? new V(0, 0, -Math.sign(z.y)) : new V(0, 1, 0);
  const x = up.cross(z).normalize(),
    y = z.clone().cross(x);
  const frame = new T.Matrix4().makeBasis(x, y, z);
  const local = frame.clone().invert().multiply(hit.object.matrixWorld);
  const box = new T.Box3();
  for (const vertex of patch.vertices)
    box.expandByPoint(vertex.clone().applyMatrix4(local));
  const midpoint = box.getCenter(new V());
  const origin = midpoint.clone().applyMatrix4(frame);
  frame.setPosition(origin);
  const loops = outlines(patch.boundary, (v) => {
    const p = v.clone().applyMatrix4(local).sub(midpoint);
    return [+p.x.toFixed(6), +p.y.toFixed(6)];
  });
  return {
    matrix: frame.toArray(),
    size: box.getSize(new V()).toArray(),
    loops,
  };
}

export function faceOverlay(hit, patch, selected, clippingPlanes) {
  const group = new T.Group();
  const color = selected ? 0x2684ff : 0xff8c16;
  const fill = new T.Mesh(
    new T.BufferGeometry().setFromPoints(patch.vertices),
    new T.MeshBasicMaterial({
      color,
      side: T.DoubleSide,
      transparent: true,
      opacity: selected ? 0.49 : 0.17,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      clippingPlanes,
    }),
  );
  const outline = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(
      patch.boundary.flatMap((e) => [e.a, e.b]),
    ),
    new T.LineBasicMaterial({
      color: selected ? 0x004acf : 0xff6800,
      clippingPlanes,
      transparent: true,
      depthWrite: false,
    }),
  );
  fill.renderOrder = 4;
  outline.renderOrder = 5;
  group.add(fill, outline);
  group.applyMatrix4(hit.object.matrixWorld);
  return group;
}

export function sketchFrame(f) {
  if (f.support) return new T.Matrix4().fromArray(f.support.matrix);
  const m = new T.Matrix4();
  if (f.plane === "Top") m.makeRotationX(-Math.PI / 2);
  if (f.plane === "Right") m.makeRotationY(Math.PI / 2);
  return m.multiply(new T.Matrix4().makeTranslation(0, 0, f.planeOffset || 0));
}

export function profileFromLoop(loop) {
  const box = new T.Box2().setFromPoints(loop.map((p) => new T.Vector2(...p)));
  const { x: cx, y: cy } = box.getCenter(new T.Vector2());
  const { x: w, y: h } = box.getSize(new T.Vector2());
  if (
    loop.length >= 12 &&
    loop.every(
      ([x, y]) => Math.abs(Math.hypot(x - cx, y - cy) - w / 2) < w * 0.0001,
    )
  )
    return { kind: "circle", cx, cy, r: w / 2 };
  if (
    loop.length === 4 &&
    loop.every(
      ([x, y]) => Math.abs(x - cx) === w / 2 && Math.abs(y - cy) === h / 2,
    )
  )
    return {
      kind: "rect",
      x1: cx - w / 2,
      y1: cy - h / 2,
      x2: cx + w / 2,
      y2: cy + h / 2,
      fillets: [0, 0, 0, 0],
    };
  return { kind: "polygon", points: structuredClone(loop) };
}

export function faceSnaps(face) {
  const snaps = [];
  for (const loop of face?.loops || []) {
    const profile = profileFromLoop(loop);
    if (profile.kind === "circle") {
      const { cx, cy, r } = profile;
      snaps.push({ kind: "center", pt: [cx, cy] });
      for (const [dx, dy] of [
        [r, 0],
        [-r, 0],
        [0, r],
        [0, -r],
      ])
        snaps.push({ kind: "quadrant", pt: [cx + dx, cy + dy] });
      continue;
    }
    loop.forEach((pt, i) => {
      const next = loop[(i + 1) % loop.length];
      snaps.push(
        { kind: "endpoint", pt },
        { kind: "midpoint", pt: pt.map((v, k) => (v + next[k]) / 2) },
      );
    });
  }
  return snaps;
}

// Axis of a cylindrical face, or null for other curved faces.
export function cylinderAxis(patch) {
  if (!patch?.curved) return null;
  const normals = patch.boundary
    .flatMap((e) => e.faces.filter((t) => t.patch === patch))
    .map((t) => t.normal);
  const a = normals[0],
    b = normals.find((n) => Math.abs(n.dot(a)) < 0.8);
  if (!b) return null;
  const axis = a.clone().cross(b).normalize();
  if (normals.some((n) => Math.abs(n.dot(axis)) > 1e-3)) return null;
  const u = a.clone(),
    v = axis.clone().cross(u);
  const pts = patch.vertices.map((p) => new T.Vector2(p.dot(u), p.dot(v)));
  const far = (p) =>
    pts.reduce((q, r) => (r.distanceTo(p) > q.distanceTo(p) ? r : q), pts[0]);
  const p = pts[0],
    q = far(p),
    side = (r) => Math.abs(q.clone().sub(p).cross(r.clone().sub(p)));
  const r = pts.reduce((m, x) => (side(x) > side(m) ? x : m), pts[0]);
  let c = circumcenter(p, q, r),
    radius = c?.distanceTo(p);
  if (!c || pts.some((x) => Math.abs(x.distanceTo(c) - radius) > radius * 1e-3)) {
    // Cutting a body leaves points halfway along the straight pieces of a
    // round edge. Fit the circle to the outer points and allow those inside.
    c = fitCircle(pts);
    if (!c) return null;
    for (let i = 0; i < 3; i++) {
      const reach = Math.max(...pts.map((x) => x.distanceTo(c)));
      c = fitCircle(pts.filter((x) => x.distanceTo(c) > reach * (1 - 6e-4))) || c;
    }
    radius = Math.max(...pts.map((x) => x.distanceTo(c)));
    const on = pts.filter((x) => x.distanceTo(c) > radius * (1 - 1e-4));
    if (on.length < pts.length / 4 || pts.some((x) => x.distanceTo(c) < radius * (1 - 3e-3))) return null;
  }
  const level = patch.vertices.map((x) => x.dot(axis));
  const mid = (Math.min(...level) + Math.max(...level)) / 2;
  return {
    axis,
    radius,
    center: axis
      .clone()
      .multiplyScalar(mid)
      .addScaledVector(u, c.x)
      .addScaledVector(v, c.y),
  };
}
// The least squares circle through the points.
function fitCircle(pts) {
  const n = pts.length;
  if (n < 3) return null;
  const mx = pts.reduce((t, p) => t + p.x, 0) / n, my = pts.reduce((t, p) => t + p.y, 0) / n;
  let uu = 0, vv = 0, uv = 0, a = 0, b = 0;
  for (const p of pts) {
    const u = p.x - mx, v = p.y - my, w = u * u + v * v;
    uu += u * u; vv += v * v; uv += u * v; a += (u * w) / 2; b += (v * w) / 2;
  }
  const d = uu * vv - uv * uv;
  return d > 1e-12 ? new T.Vector2(mx + (a * vv - b * uv) / d, my + (b * uu - a * uv) / d) : null;
}
function circumcenter(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-9) return null;
  const [p, q, r] = [a, b, c].map((v) => v.lengthSq());
  return new T.Vector2(
    (p * (b.y - c.y) + q * (c.y - a.y) + r * (a.y - b.y)) / d,
    (p * (c.x - b.x) + q * (a.x - c.x) + r * (b.x - a.x)) / d,
  );
}
// A frame whose Z axis runs along a direction.
export function axisFrame(direction, origin) {
  const z = direction.clone().normalize();
  const x = (Math.abs(z.y) > 0.99999 ? new V(0, 0, 1) : new V(0, 1, 0)).cross(z).normalize();
  return new T.Matrix4().makeBasis(x, z.clone().cross(x), z).setPosition(origin);
}
