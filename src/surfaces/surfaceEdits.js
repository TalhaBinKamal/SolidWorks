import * as T from "three";
import { Brush, Evaluator, HOLLOW_INTERSECTION, HOLLOW_SUBTRACTION } from "three-bvh-csg";
import { meshTriangles } from "../geometry/faces";
import { boundsOf, csg, moveFaces, pickedFace, trianglesIn } from "../geometry/solidOps";
import { fillLoop, meshOf, openLoops, sheetPrism, triangles, weld } from "./surfaces";
import { SUBTRACTION } from "three-bvh-csg";

// Freeform, Replace Face, Untrim Surface and trimming with a curved surface.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const areaOf = (pts) => {
  let n = 0;
  for (let i = 0; i < pts.length; i += 3) n += new T.Triangle(pts[i], pts[i + 1], pts[i + 2]).getArea();
  return n;
};

// --- Trim with a curved surface -----------------------------------------
export function trimCurved(f, build) {
  const src = triangles(build(f.source)), tool = triangles(build(f.tool));
  const reach = new T.Box3().setFromPoints([...src, ...tool]).getSize(new V()).length() * 2;
  const data = weld(tool), loops = openLoops(data);
  // A tube is closed at its ends, and any other sheet cuts with one side.
  if (loops.length > 1) for (const loop of loops) fillLoop(loop.reverse().map((i) => data.vertices[i]), tool);
  const solid = loops.length !== 1 ? meshOf(tool) : sheetPrism(tool, reach, false);
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  const keep = (mode) => {
    const g = ev.evaluate(new Brush(meshOf(src)), new Brush(solid), mode).geometry;
    return g.attributes.position.count ? triangles(g) : [];
  };
  const out = keep(f.reverse ? HOLLOW_INTERSECTION : HOLLOW_SUBTRACTION), all = areaOf(src), left = areaOf(out);
  need(left > all * 1e-6 && left < all * (1 - 1e-6), "The trim tool must cross the surface. Extend it first.");
  return meshOf(out);
}

// --- Untrim --------------------------------------------------------------
export const untrimEdges = ["All edges", "Internal edges", "External edges"];
export function untrim(f, build) {
  const src = triangles(build(f.source)), data = weld(src);
  const loops = openLoops(data).map((l) => l.map((i) => data.vertices[i]));
  need(loops.length, "This surface has no open edges to untrim.");
  const length = (l) => l.reduce((n, p, i) => n + p.distanceTo(l[(i + 1) % l.length]), 0);
  loops.sort((a, b) => length(b) - length(a));
  const n = new V();
  for (let i = 0; i < src.length; i += 3) n.add(src[i + 1].clone().sub(src[i]).cross(src[i + 2].clone().sub(src[i])));
  n.normalize();
  const flat = src.every((p) => Math.abs(p.clone().sub(src[0]).dot(n)) < 1e-4);
  const inner = f.edges !== 2, outer = f.edges !== 1;
  if (flat) {
    // The natural edge of a flat face is the rectangle around it.
    const [rim, ...holes] = loops;
    let u = rim[1].clone().sub(rim[0]), long = 0;
    rim.forEach((p, i) => {
      const d = rim[(i + 1) % rim.length].clone().sub(p);
      if (d.length() > long + 1e-6) [u, long] = [d, d.length()];
    });
    u.normalize();
    const v = n.clone().cross(u), at = (p) => new T.Vector2(p.clone().sub(rim[0]).dot(u), p.clone().sub(rim[0]).dot(v));
    let ring = rim.map(at);
    if (outer) {
      const box = new T.Box2().setFromPoints(ring), size = box.getSize(new T.Vector2()), k = (f.extend || 0) / 200;
      box.min.sub(size.clone().multiplyScalar(k));
      box.max.add(size.multiplyScalar(k));
      ring = [box.min, new T.Vector2(box.max.x, box.min.y), box.max, new T.Vector2(box.min.x, box.max.y)];
    }
    need(!(inner && !outer) || holes.length, "This surface has no internal edges.");
    const keep = inner ? [] : holes.map((h) => h.map(at)), all = [...ring, ...keep.flat()];
    const tris = T.ShapeUtils.triangulateShape(ring, keep), out = [];
    const world = (q) => rim[0].clone().addScaledVector(u, q.x).addScaledVector(v, q.y);
    for (const t of tris) {
      const p = t.map((i) => world(all[i]));
      if (new T.Triangle(...p).getNormal(new V()).dot(n) < 0) p.reverse();
      out.push(...p);
    }
    return meshOf(out);
  }
  let base = f.source;
  while (base.command === "Trim Surface") base = base.source;
  if (outer) {
    need(base !== f.source, "This surface already ends at its natural edges. Use Extend Surface to make it longer.");
    return build(base);
  }
  need(loops.length > 1, "This surface has no internal edges.");
  const out = src.slice();
  for (const loop of loops.slice(1)) fillLoop(loop.reverse(), out);
  return meshOf(out);
}

// --- Replace Face ---------------------------------------------------------
export function replaceFace(f, build) {
  const g = build(f.source), patch = pickedFace(g, f.face), picked = new Set(trianglesIn(g, patch));
  const list = [...picked], n = list[0].normal.clone(), o = list[0].verts[0];
  need(list.every((t) => t.normal.dot(n) > 0.99999), "Replace a flat face.");
  const height = (p) => p.clone().sub(o).dot(n);
  need(Math.max(...meshTriangles(g).flatMap((t) => t.verts.map(height))) < 1e-3, "Nothing on the body may stand above the face that is replaced.");
  const tool = triangles(build(f.tool)), high = Math.max(...tool.map(height));
  const grow = Math.max(0, high) + (high > -1e-6 ? 1 : 0);
  const body = grow ? moveFaces(g, (t) => (picked.has(t) ? grow : 0), "The walls next to this face meet before they reach the new surface.") : g;
  const way = new V();
  for (let i = 0; i < tool.length; i += 3) way.add(tool[i + 1].clone().sub(tool[i]).cross(tool[i + 2].clone().sub(tool[i])));
  need(Math.abs(way.normalize().dot(n)) > 0.1, "The new surface must lie across the walls next to the face.");
  const reach = boundsOf(body).getSize(new V()).length() * 2 + Math.abs(high) * 2;
  const out = csg(body, sheetPrism(tool, reach, way.dot(n) < 0), SUBTRACTION);
  need(out.attributes.position.count, "The new surface lies below the whole body.");
  need(Math.max(...triangles(out).map(height)) < high + 1e-3, "The new surface must reach past every edge of the face.");
  return out;
}

// --- Freeform -------------------------------------------------------------
export const freeformEdges = ["Contact", "Tangent"];
// A cubic spline through evenly spaced heights that is zero at both ends.
function spline(inside, level) {
  const y = [0, ...inside, 0], n = y.length - 1, h = 1 / n;
  const a = Array(n + 1).fill(h), b = Array(n + 1).fill(4 * h), c = Array(n + 1).fill(h), d = Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) d[i] = (6 * (y[i + 1] - 2 * y[i] + y[i - 1])) / h;
  if (level) {
    b[0] = b[n] = 2 * h;
    d[0] = (6 * (y[1] - y[0])) / h;
    d[n] = (-6 * (y[n] - y[n - 1])) / h;
  } else {
    b[0] = b[n] = 1;
    c[0] = a[n] = 0;
  }
  for (let i = 1; i <= n; i++) {
    const m = a[i] / b[i - 1];
    b[i] -= m * c[i - 1];
    d[i] -= m * d[i - 1];
  }
  const s = Array(n + 1);
  s[n] = d[n] / b[n];
  for (let i = n - 1; i >= 0; i--) s[i] = (d[i] - c[i] * s[i + 1]) / b[i];
  return (t) => {
    const i = Math.min(n - 1, Math.floor(t * n)), p = t - i * h, q = h - p;
    return (s[i] * q ** 3 + s[i + 1] * p ** 3) / (6 * h) + (y[i] / h - (s[i] * h) / 6) * q + (y[i + 1] / h - (s[i + 1] * h) / 6) * p;
  };
}
// The four corners and the boundary points between them of a flat face.
export function fourSides(g, face) {
  const patch = pickedFace(g, face), list = trianglesIn(g, patch), n = list[0].normal;
  need(list.every((t) => t.normal.dot(n) > 0.99999), "Freeform needs a flat face.");
  const data = weld(list.flatMap((t) => t.verts.map((p) => p.clone()))), loops = openLoops(data);
  const text = "Freeform needs a face with four sides and no holes.";
  need(loops.length === 1, text);
  const ring = loops[0].map((i) => data.vertices[i]);
  const corner = ring.map((p, i) => {
    const a = p.clone().sub(ring.at(i - 1)).normalize(), b = ring[(i + 1) % ring.length].clone().sub(p).normalize();
    return a.dot(b) < 0.9999;
  });
  need(corner.filter(Boolean).length === 4, text);
  const first = corner.indexOf(true), sides = [];
  for (let k = 0; k < ring.length; k++) {
    const i = (first + k) % ring.length;
    if (corner[i]) sides.push([]);
    sides.at(-1).push(ring[i]);
  }
  sides.forEach((s, i) => s.push(sides[(i + 1) % 4][0]));
  return { list, n: n.clone(), sides, corners: sides.map((s) => s[0]) };
}
export const onFace = ([a, b, c, d], u, v) =>
  a.clone().multiplyScalar((1 - u) * (1 - v)).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v).addScaledVector(d, (1 - u) * v);
// Adds evenly spaced points along one side, also to the walls below it.
function splitRim(side, walls, n) {
  const from = side[0], d = side.at(-1).clone().sub(from), part = (p) => p.clone().sub(from).dot(d) / d.lengthSq();
  const same = (p, q) => p.distanceTo(q) < 1e-4, rim = [from];
  for (let k = 1; k < side.length; k++) {
    const a = side[k - 1], b = side[k], s = part(a), e = part(b), mid = [];
    for (let i = 1; i < n; i++)
      if (i / n > s + 0.2 / n && i / n < e - 0.2 / n) mid.push(a.clone().lerp(b, (i / n - s) / (e - s)));
    const at = mid.length ? walls.findIndex((t) => [0, 1, 2].some((i) => same(t[i], b) && same(t[(i + 1) % 3], a))) : -1;
    if (at >= 0) {
      const t = walls[at], i = [0, 1, 2].find((i) => same(t[i], b) && same(t[(i + 1) % 3], a)), top = t[(i + 2) % 3];
      const line = [t[i], ...mid.slice().reverse(), t[(i + 1) % 3]];
      walls.splice(at, 1, ...line.slice(1).map((q, j) => [line[j].clone(), q.clone(), top.clone()]));
      rim.push(...mid);
    }
    rim.push(b);
  }
  return rim;
}
export function freeform(f, build) {
  const g = build(f.source), { list, n, sides, corners } = fourSides(g, f.face), gone = new Set(list);
  const walls = meshTriangles(g).filter((t) => !gone.has(t)).map((t) => t.verts.map((p) => p.clone()));
  const along = f.heights.map((row) => spline(row, f.edges === 1)), N = 28;
  const at = Array.from({ length: N + 1 }, (_, j) => {
    const across = spline(along.map((s) => s(j / N)), f.edges === 1);
    return Array.from({ length: N + 1 }, (_, i) => onFace(corners, i / N, j / N).addScaledVector(n, across(i / N)));
  });
  const rims = sides.map((side) => splitRim(side, walls, N)), out = walls.flat();
  for (let j = 1; j < N - 1; j++)
    for (let i = 1; i < N - 1; i++)
      out.push(at[j][i], at[j][i + 1], at[j + 1][i + 1], at[j][i], at[j + 1][i + 1], at[j + 1][i]);
  // Join the sides, whose points belong to the faces next to this one.
  const line = (k) => Array.from({ length: N - 1 }, (_, i) => i + 1);
  const inner = [line().map((i) => at[1][i]), line().map((i) => at[i][N - 1]), line().map((i) => at[N - 1][N - i]), line().map((i) => at[N - i][1])];
  rims.forEach((rim, k) => {
    const row = inner[k], from = rim[0], d = rim.at(-1).clone().sub(from), part = (p) => p.clone().sub(from).dot(d) / d.lengthSq();
    for (let i = 0, j = 0; i < rim.length - 1 || j < row.length - 1; ) {
      const edge = i < rim.length - 1 && (j === row.length - 1 || part(rim[i + 1]) <= part(row[j + 1]));
      if (edge) out.push(rim[i], rim[++i], row[j]);
      else out.push(rim[i], row[j + 1], row[j++]);
    }
  });
  return meshOf(out);
}
