import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { extractSketchShapes } from "../sketch/sketcher";
import { profileFrame } from "../features/extrusion";
import { SUBTRACTION } from "three-bvh-csg";
import { meshTriangles } from "../geometry/faces";
import { trace } from "../sketch/sketchCurves";
import { csg, pickedFace, planeCut, trianglesIn } from "../geometry/solidOps";

import { freeform, replaceFace, trimCurved, untrim } from "./surfaceEdits";
import { shutOffs } from "../molds/moldParting";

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
// Every drawn curve as points, in the sketch plane. Construction lines only
// serve as axes.
const construction = (e) => e.kind === "centerline" || e.construction;
function runs(sk) {
  return (sk?.entities || [])
    .filter((e) => e.kind !== "point" && !construction(e))
    .map((e) => trace(e).map(([x, y]) => new V(x, y, 0)));
}
// Join curves end to end, in whatever order they were drawn.
function chain(list, text = "Draw the profile as one connected chain.") {
  const left = list.slice(), path = left.shift().slice();
  while (left.length) {
    const meets = (p) => left.findIndex((l) => l[0].distanceTo(p) < 1e-4 || l.at(-1).distanceTo(p) < 1e-4);
    let k = meets(path.at(-1));
    if (k < 0) {
      path.reverse();
      k = meets(path.at(-1));
    }
    if (k < 0) throw Error(text);
    const [next] = left.splice(k, 1);
    if (next[0].distanceTo(path.at(-1)) > 1e-4) next.reverse();
    path.push(...next.slice(1));
  }
  return path;
}
export const sketchAxis = (sk) => {
  const c = sk?.entities.find((e) => construction(e) && "x1" in e);
  return c ? { a: new V(c.x1, c.y1, 0), d: new V(c.x2 - c.x1, c.y2 - c.y1, 0).normalize() } : null;
};
const isClosed = (path) => path.length > 3 && path[0].distanceTo(path.at(-1)) < 1e-4;
function resample(path, n) {
  const at = [0];
  path.forEach((p, i) => i && at.push(at[i - 1] + p.distanceTo(path[i - 1])));
  const total = at.at(-1);
  return Array.from({ length: n + 1 }, (_, i) => {
    const d = (total * i) / n;
    let k = at.findIndex((x) => x >= d - 1e-9);
    if (k < 1) k = 1;
    return path[k - 1].clone().lerp(path[k], T.MathUtils.clamp((d - at[k - 1]) / (at[k] - at[k - 1] || 1), 0, 1));
  });
}
// Carry an open or closed section along a path, mitered at its corners.
function sweepSheet(section, path, points) {
  const dirs = path.slice(1).map((p, i) => p.clone().sub(path[i]).normalize());
  let ring = section.map((p) => p.clone());
  const turn = new T.Quaternion();
  const local = section.map((p) => p.clone().sub(path[0])).map((p) => p.addScaledVector(dirs[0], -p.dot(dirs[0])));
  for (let i = 0; i < dirs.length; i++) {
    const last = i === dirs.length - 1;
    const plane = last ? dirs[i] : dirs[i].clone().add(dirs[i + 1]).normalize();
    if (!last && dirs[i].dot(dirs[i + 1]) < -0.98) throw Error("The path doubles back on itself.");
    const next = local.map((p) => {
      const q = p.clone().applyQuaternion(turn);
      return q.addScaledVector(dirs[i], -q.dot(plane) / dirs[i].dot(plane)).add(path[i + 1]);
    });
    for (let j = 0; j < ring.length; j++) {
      if (next[j].clone().sub(ring[j]).dot(dirs[i]) < -1e-6)
        throw Error("The profile folds over itself on a tight bend. Use a smaller profile or a larger bend radius.");
      if (j) points.push(ring[j - 1], ring[j], next[j], ring[j - 1], next[j], next[j - 1]);
    }
    ring = next;
    if (!last) turn.premultiply(new T.Quaternion().setFromUnitVectors(dirs[i], dirs[i + 1]));
  }
}
function loftRing(sk) {
  const frame = profileFrame(sk);
  const path = chain(runs(sk), "Each loft sketch needs one connected contour.");
  const closed = isClosed(path);
  const flat = path.map((p) => new V2(p.x, p.y));
  if (closed) {
    flat.pop();
    if (T.ShapeUtils.isClockWise(flat)) path.reverse();
  }
  return { closed, pts: resample(path, 96).map((p) => p.applyMatrix4(frame)) };
}
const boundsOf = (pts) => new T.Box3().setFromPoints(pts);
// The plane a trim or cut uses: an axis, a reference plane or a flat surface.
function cuttingPlane(f, build) {
  if (f.toolFrame) {
    const e = f.toolFrame;
    return { n: new V(e[8], e[9], e[10]), o: new V(e[12], e[13], e[14]) };
  }
  if (!f.tool) return { n: new V().setComponent(f.axis, 1), o: new V().setComponent(f.axis, f.offset) };
  const pts = triangles(build(f.tool));
  let n = new V();
  for (let i = 0; i < pts.length; i += 3) n.add(new T.Triangle(pts[i], pts[i + 1], pts[i + 2]).getNormal(new V()));
  n.normalize();
  return pts.every((p) => Math.abs(p.clone().sub(pts[0]).dot(n)) < 1e-4) ? { n, o: pts[0] } : null;
}
// A thick block on one side of a curved sheet, so that solids can be cut by it.
export function sheetPrism(pts, reach, reverse) {
  const { vertices, ids, edges } = weld(pts);
  const n = new V();
  for (let i = 0; i < ids.length; i += 3)
    n.add(new V().crossVectors(
      vertices[ids[i + 1]].clone().sub(vertices[ids[i]]), vertices[ids[i + 2]].clone().sub(vertices[ids[i]])));
  if (n.lengthSq() < 1e-9 || !edges.length) throw Error("The cutting surface must be open and pass through the whole body.");
  n.normalize();
  for (let i = 0; i < ids.length; i += 3) {
    const face = T.Triangle.getNormal(vertices[ids[i]], vertices[ids[i + 1]], vertices[ids[i + 2]], new V());
    if (face.lengthSq() && face.dot(n) < 1e-3) throw Error("The cutting surface folds back on itself.");
  }
  const far = vertices.map((p) => p.clone().addScaledVector(n, reverse ? -reach : reach));
  const [lo, hi] = reverse ? [far, vertices] : [vertices, far];
  const out = [];
  for (let i = 0; i < ids.length; i += 3) {
    const [a, b, c] = ids.slice(i, i + 3);
    out.push(lo[a], lo[c], lo[b], hi[a], hi[b], hi[c]);
  }
  for (const [a, b] of edges) out.push(lo[a], lo[b], hi[b], lo[a], hi[b], hi[a]);
  return meshOf(out);
}
// Open edges joined into loops, in the direction their triangles run.
export function openLoops({ edges }) {
  const next = new Map(edges.map(([a, b]) => [a, b]));
  const loops = [];
  while (next.size) {
    const loop = [next.keys().next().value];
    for (let b = next.get(loop[0]); next.delete(loop.at(-1)) && b !== loop[0] && b != null; b = next.get(b)) loop.push(b);
    loops.push(loop);
  }
  return loops;
}
// Patch a loop. A flat loop gets a flat face, and any other a smooth one that
// meets its boundary.
export function fillLoop(loop, out) {
  const n = new V(), c = new V();
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length];
    n.x += (p.y - q.y) * (p.z + q.z);
    n.y += (p.z - q.z) * (p.x + q.x);
    n.z += (p.x - q.x) * (p.y + q.y);
    c.add(p);
  });
  c.divideScalar(loop.length);
  if (n.length() < 1e-9) throw Error("The boundary does not enclose an area.");
  n.normalize();
  const turn = new T.Quaternion().setFromUnitVectors(n, new V(0, 0, 1));
  const flat = loop.map((p) => p.clone().sub(c).applyQuaternion(turn));
  const back = turn.clone().invert();
  const world = (p) => p.clone().applyQuaternion(back).add(c);
  const size = boundsOf(flat).getSize(new V()).length();
  if (flat.every((p) => Math.abs(p.z) < size * 1e-5)) {
    for (const t of T.ShapeUtils.triangulateShape(flat.map((p) => new V2(p.x, p.y)), [])) out.push(...t.map((i) => loop[i]));
    return;
  }
  const K = 12, m = flat.length;
  const rings = Array.from({ length: K }, (_, k) => flat.map((p) => new V(p.x * (1 - k / K), p.y * (1 - k / K), p.z * (1 - k / K))));
  for (let i = 0; i < m; i++) {
    const a = flat[i], b = flat[(i + 1) % m];
    if (a.x * b.y - a.y * b.x <= 0) throw Error("This opening is too irregular to fill with one patch.");
  }
  // Relax the heights until every point is the average of its neighbours.
  let mid = flat.reduce((s, p) => s + p.z, 0) / m;
  for (let pass = 0; pass < 400; pass++) {
    for (let k = 1; k < K; k++) {
      const rho = 1 - k / K, h = 1 / K, t = (2 * Math.PI) / m;
      const wr = 1 / (h * h), wt = 1 / (rho * rho * t * t), e = 1 / (2 * rho * h);
      for (let i = 0; i < m; i++) {
        const up = rings[k - 1][i].z, down = k + 1 < K ? rings[k + 1][i].z : mid;
        const l = rings[k][(i + m - 1) % m].z, q = rings[k][(i + 1) % m].z;
        rings[k][i].z = ((wr + e) * up + (wr - e) * down + wt * (l + q)) / (2 * wr + 2 * wt);
      }
    }
    mid = rings[K - 1].reduce((s, p) => s + p.z, 0) / m;
  }
  const at = rings.map((r, k) => (k ? r.map(world) : loop));
  const hub = world(new V(0, 0, mid));
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    for (let k = 1; k < K; k++) out.push(at[k - 1][i], at[k - 1][j], at[k][j], at[k - 1][i], at[k][j], at[k][i]);
    out.push(at[K - 1][i], at[K - 1][j], hub);
  }
}
const same = (a, b) => a.distanceTo(b) < 1e-3;
const picks = (f) => (f.edges || []).map((e) => e.map((p) => new V(...p)));
// Boundary edges to work on: those picked, or all of them.
function boundary(f, data) {
  const list = picks(f);
  if (!list.length) return data.edges;
  const on = (p, a, b) => new T.Line3(a, b).closestPointToPoint(p, true, new V()).distanceTo(p) < 1e-3;
  const out = data.edges.filter(([a, b]) => list.some(([u, v]) => on(data.vertices[a], u, v) && on(data.vertices[b], u, v)));
  if (!out.length) throw Error("A selected edge is no longer on the boundary. Pick it again.");
  return out;
}

export function surfaceGeometry(f, build) {
  const points = [];
  const quad = (a, b, c, d) => points.push(a, b, c, a, c, d);
  switch (f.command) {
    case "Untrim Surface":
      return untrim(f, build);
    case "Replace Face":
      return replaceFace(f, build);
    case "Freeform":
      return freeform(f, build);
    case "Shut-off Surfaces":
      if (f.source) return meshOf(shutOffs(build(f.source), f.axis));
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
      const back = (f.both ? f.height2 : 0) * (f.reverse ? 1 : -1);
      const [z0, z1] = f.mid ? [-h / 2, h / 2] : [back, h];
      const edge = (a, b) => quad(new V(a.x, a.y, z0), new V(b.x, b.y, z0), new V(b.x, b.y, z1), new V(a.x, a.y, z1));
      if (f.profile) {
        for (const run of runs(f.profile)) run.forEach((p, i) => i && edge(run[i - 1], p));
        if (!points.length) throw Error("Draw a profile in the sketch first.");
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
      if (f.profile) {
        // A centerline in the sketch is the axis, as on the desktop.
        const path = chain(runs(f.profile));
        const axis = sketchAxis(f.profile) || { a: new V(f.axisX, 0, 0), d: new V(0, 1, 0) };
        const side = new V(axis.d.y, -axis.d.x, 0);
        const off = path.map((p) => p.clone().sub(axis.a).dot(side));
        if (Math.min(...off) < -1e-6 && Math.max(...off) > 1e-6)
          throw Error("The profile crosses the axis of revolution.");
        const n = Math.max(4, Math.ceil((96 * f.angle) / 360));
        const at = (k) => {
          const q = new T.Quaternion().setFromAxisAngle(axis.d, rad((f.angle * (k % (f.angle === 360 ? n : n + 1))) / n) * (f.reverse ? -1 : 1));
          return path.map((p) => p.clone().sub(axis.a).applyQuaternion(q).add(axis.a));
        };
        for (let k = 0, a = at(0); k < n; k++) {
          const b = at(k + 1);
          for (let i = 1; i < a.length; i++) {
            if (!same(a[i - 1], b[i - 1]) || !same(a[i], b[i])) {
              if (same(a[i - 1], b[i - 1])) points.push(a[i - 1], a[i], b[i]);
              else if (same(a[i], b[i])) points.push(a[i - 1], a[i], b[i - 1]);
              else quad(a[i - 1], a[i], b[i], b[i - 1]);
            }
          }
          a = b;
        }
        return meshOf(points).applyMatrix4(placement(f));
      }
      return new T.LatheGeometry([new V2(f.radius, 0), new V2(f.endRadius, f.height)], 96, 0, rad(f.angle))
        .translate(f.axisX, 0, 0);
    }
    case "Swept Surface": {
      if (f.profile) {
        const path = chain(runs(f.profile), "Draw the path as one connected chain.").map((p) => p.applyMatrix4(placement(f)))
          .filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-6);
        let section;
        if (f.section) {
          const frame = profileFrame(f.section);
          section = chain(runs(f.section)).map((p) => p.applyMatrix4(frame));
          const n = new V().setFromMatrixColumn(frame, 2);
          // Start at the end of the path that lies nearer the profile plane.
          const o = new V().setFromMatrixPosition(frame);
          const off = (p) => Math.abs(p.clone().sub(o).dot(n));
          if (off(path.at(-1)) < off(path[0])) path.reverse();
          if (off(path[0]) > 1e-3) throw Error("Start the path on the plane of the profile.");
          const d = path[1].clone().sub(path[0]).normalize();
          if (Math.abs(d.dot(n)) < 0.02) throw Error("The path must leave the plane of the profile.");
        } else {
          const d = path[1].clone().sub(path[0]).normalize();
          const q = new T.Quaternion().setFromUnitVectors(new V(0, 0, 1), d);
          section = Array.from({ length: 49 }, (_, i) => {
            const t = (2 * Math.PI * (i % 48)) / 48;
            return new V(f.radius * Math.cos(t), f.radius * Math.sin(t), 0).applyQuaternion(q).add(path[0]);
          });
        }
        sweepSheet(section, path, points);
        return meshOf(points);
      }
      const path = [
        new V(),
        new V(f.span * 0.2, f.height * 0.7, 0),
        new V(f.span * 0.65, f.height, f.run * 0.5),
        new V(f.span, f.height, f.run),
      ];
      return new T.TubeGeometry(
        new T.CatmullRomCurve3(path),
        64,
        f.radius,
        48,
        false,
      );
    }
    case "Boundary Surface":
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
      if (f.sections) {
        const rings = f.sections.map(loftRing);
        if (rings.some((x) => x.closed !== rings[0].closed)) throw Error("Use profiles that are all open or all closed.");
        rings.forEach(({ closed, pts }, k) => {
          const from = rings[k - 1]?.pts;
          if (!from) return;
          const gap = (list) => list.reduce((n, p, i) => n + p.distanceToSquared(from[i]), 0);
          if (!closed) {
            if (gap(pts.slice().reverse()) < gap(pts)) pts.reverse();
            return;
          }
          // Start each closed contour beside the last one to avoid twisting.
          pts.pop();
          const body = from.slice(0, 96);
          const list = [0, 1].flatMap((flip) => Array.from({ length: 96 }, (_, s) => {
            const r = Array.from({ length: 96 }, (_, i) => pts[(flip ? 96 - i + s : i + s) % 96]);
            return { r, d: r.reduce((n, p, i) => n + p.distanceToSquared(body[i]), 0) };
          }));
          const best = list.reduce((a, b) => (b.d < a.d ? b : a)).r;
          const turn = Math.round((f.twist * 96) / 360);
          pts.splice(0, 96, ...best.map((_, i) => best[(i + turn + 96) % 96]));
          pts.push(pts[0]);
        });
        // Three or more profiles join smoothly, and two join straight.
        const rows = rings.map((x) => x.pts);
        const steps = rows.length > 2 ? 12 : 1;
        const curves = rows[0].map((_, i) => new T.CatmullRomCurve3(rows.map((r) => r[i])));
        const levels = [];
        for (let k = 0; k < rows.length - 1; k++)
          for (let j = 0; j < steps; j++)
            levels.push(j ? curves.map((c) => c.getPoint((k + j / steps) / (rows.length - 1))) : rows[k]);
        levels.push(rows.at(-1));
        for (let k = 1; k < levels.length; k++)
          for (let i = 1; i < levels[k].length; i++)
            quad(levels[k - 1][i - 1], levels[k - 1][i], levels[k][i], levels[k][i - 1]);
        return meshOf(points);
      }
      const a = circle(f.radius, 0, 0);
      const b = circle(f.endRadius, f.shift, f.height);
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
      const cut = cuttingPlane(f, build);
      if (!cut) return trimCurved(f, build);
      const dist = (p) => p.clone().sub(cut.o).dot(cut.n) * (f.reverse ? -1 : 1);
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
      // Add one sheet at a time, turning it over when its edges run the
      // same way as the sheets already joined.
      const near = f.gap || 0;
      const left = [f.other, ...(f.others || [])].map((o) => triangles(build(o)));
      let joined = triangles(build(f.source));
      while (left.length) {
        const k = left.findIndex((b) => {
          const list = near > 0 ? close(joined, b, near) : b;
          let data;
          try {
            data = weld([...joined, ...list]);
          } catch (error) {
            if (!(error instanceof WindingError)) throw error;
            data = weld([...joined, ...list.slice().reverse()]);
          }
          if (!data.shared(joined.length)) return false;
          joined = data.ids.map((i) => data.vertices[i]);
          return true;
        });
        if (k < 0) throw Error("Select sheets that share an edge with matching vertices.");
        left.splice(k, 1);
      }
      if (!f.solid) return meshOf(joined);
      if (weld(joined).edges.length) throw Error("The surfaces do not enclose a volume. Clear Create solid to knit them as a surface.");
      let volume = 0;
      for (let i = 0; i < joined.length; i += 3) volume += joined[i].dot(joined[i + 1].clone().cross(joined[i + 2]));
      return meshOf(volume < 0 ? joined.reverse() : joined);
    }
    case "Filled Surface": {
      if (f.profile) {
        const frame = placement(f);
        const path = chain(runs(f.profile), "Draw one closed contour.");
        if (!isClosed(path)) throw Error("Close the contour to fill it.");
        path.pop();
        fillLoop(path.map((p) => p.applyMatrix4(frame)), points);
        return meshOf(points);
      }
      const src = triangles(build(f.source)), data = weld(src);
      let loops = openLoops(data).map((l) => l.map((i) => data.vertices[i]));
      const list = picks(f);
      if (list.length) loops = loops.filter((l) => list.some(([a]) => l.some((p, i) =>
        new T.Line3(p, l[(i + 1) % l.length]).closestPointToPoint(a, true, new V()).distanceTo(a) < 1e-3)));
      if (!loops.length) throw Error("Select a surface with an open edge.");
      for (const loop of loops) fillLoop(loop.reverse(), points);
      return meshOf(f.merge ? [...src, ...points] : points);
    }
    case "Extend Surface":
    case "Ruled Surface": {
      const src = triangles(build(f.source)), data = weld(src);
      const list = boundary(f, data);
      const third = new Map();
      for (let i = 0; i < data.ids.length; i += 3)
        for (let j = 0; j < 3; j++) third.set(data.ids[i + j] + ":" + data.ids[i + ((j + 1) % 3)], data.ids.slice(i, i + 3));
      const ways = new Map();
      for (const [a, b] of list) {
        const face = T.Triangle.getNormal(...third.get(a + ":" + b).map((i) => data.vertices[i]), new V());
        const out = data.vertices[b].clone().sub(data.vertices[a]).cross(face).normalize();
        const way = f.command === "Extend Surface" || f.ruled === 0 ? out
          : f.ruled === 1 ? face : new V().setComponent(f.axis, 1);
        for (const i of [a, b]) ways.set(i, [...(ways.get(i) || []), way]);
      }
      const h = f.distance * (f.reverse ? -1 : 1);
      const moved = new Map();
      for (const [i, w] of ways) {
        const d = w.reduce((s, x) => s.add(x), new V()).normalize();
        moved.set(i, data.vertices[i].clone().addScaledVector(d, h / Math.max(0.2, d.dot(w[0]))));
      }
      for (const [a, b] of list) quad(data.vertices[b], data.vertices[a], moved.get(a), moved.get(b));
      return meshOf(f.command === "Extend Surface" ? [...src, ...points] : points);
    }
    case "Delete Face": {
      const g = build(f.source);
      const gone = new Set();
      for (const ref of f.faces) for (const t of trianglesIn(g, pickedFace(g, ref))) gone.add(t);
      const kept = meshTriangles(g).filter((t) => !gone.has(t)).flatMap((t) => t.verts.map((p) => p.clone()));
      if (!kept.length) throw Error("Leave at least one face.");
      if (!f.fill) return meshOf(kept);
      const data = weld(kept);
      for (const loop of openLoops(data)) fillLoop(loop.reverse().map((i) => data.vertices[i]), kept);
      return meshOf(kept);
    }
    case "Cut With Surface": {
      const g = build(f.source);
      const cut = cuttingPlane(f, build);
      if (cut) return planeCut(g, cut.n, cut.o, !f.reverse);
      const reach = boundsOf(triangles(g)).getSize(new V()).length() * 2;
      const result = csg(g, sheetPrism(triangles(build(f.tool)), reach, !f.reverse), SUBTRACTION);
      if (!result.attributes.position.count) throw Error("The cut removes the whole body. Flip the cut side.");
      return result;
    }
    case "Offset Surface":
    case "Thickened Cut":
    case "Thicken": {
      if (f.command === "Thickened Cut") {
        const tool = surfaceGeometry({ ...f, command: "Thicken", source: f.tool }, build);
        const result = csg(build(f.source), tool, SUBTRACTION);
        if (!result.attributes.position.count) throw Error("The cut removes the whole body.");
        return result;
      }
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
      const other = f.both ? vertices.map((p, i) => p.clone().addScaledVector(normals[i], -h)) : vertices;
      const [lo, hi] = h > 0 ? [other, shifted] : [shifted, other];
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
// Snap the corners of one sheet to those of another within a gap.
function close(a, b, gap) {
  return b.map((p) => {
    let best = p, d = gap;
    for (const q of a) if (p.distanceTo(q) < d) [best, d] = [q, p.distanceTo(q)];
    return best;
  });
}
class WindingError extends Error {}
export function weld(points) {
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
