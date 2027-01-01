import * as T from "three";
import { Brush, Evaluator, INTERSECTION, SUBTRACTION } from "three-bvh-csg";
import { MeshBVH } from "three-mesh-bvh";
import { sliceMesh } from "../geometry/section";
import { triangles, meshOf } from "../surfaces/surfaces";
import { outerSheet, partingLines, toolingHalf } from "./moldParting";
import { boundsOf, csg } from "../geometry/solidOps";

const V = T.Vector3;
function centroid(g) {
  const pts = triangles(g), c = new V();
  let volume = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const v = pts[i].dot(pts[i + 1].clone().cross(pts[i + 2]));
    volume += v;
    c.addScaledVector(pts[i].clone().add(pts[i + 1]).add(pts[i + 2]), v / 4);
  }
  return Math.abs(volume) < 1e-9 ? new T.Box3().setFromPoints(pts).getCenter(c) : c.divideScalar(volume);
}
export function moldSection(g, f) {
  const bounds = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const center = bounds.getCenter(new V());
  const axis = new V().setComponent(f.axis, 1);
  const pivot = center.addScaledVector(axis, f.offset);
  const frame = new T.Matrix4()
    .makeRotationFromQuaternion(
      new T.Quaternion().setFromUnitVectors(new V(0, 0, 1), axis),
    )
    .setPosition(pivot);
  const { outlines, loops } = sliceMesh(new T.Mesh(g), frame);
  if (!loops.length)
    throw Error("Move the parting plane inside a closed solid.");
  return { frame, outlines, loops };
}

export function moldGeometry(f, build) {
  const g = build(f.source);
  if (f.command === "Core") return coreHalf(g, f, build);
  if (f.command === "Parting Surfaces" && f.line === 0) return meshOf(outerSheet(partingLines(g, f.axis), f.axis, f.margin).sheet);
  if (f.command === "Parting Surfaces") {
    const { frame, loops } = moldSection(g, f);
    const paths = loops.filter((l) => l.depth === 0).map((l) => l.loop);
    const box = new T.Box2()
      .setFromPoints(paths.flat())
      .expandByScalar(f.margin);
    const { min, max } = box,
      s = new T.Shape();
    s.moveTo(min.x, min.y);
    s.lineTo(max.x, min.y);
    s.lineTo(max.x, max.y);
    s.lineTo(min.x, max.y);
    s.closePath();
    s.holes = paths.map((path) => new T.Path(path));
    return new T.ShapeGeometry(s).applyMatrix4(frame);
  }
  const bounds = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const center = bounds.getCenter(new V());
  const k = f.factors || Array(3).fill(1 + (f.shrink || 0) / 100);
  if (k.some((x) => !(x > 0))) throw Error("Scale factors must be larger than zero.");
  const pivot = f.about === 1 ? new V() : f.factors ? centroid(g) : center;
  g.translate(-pivot.x, -pivot.y, -pivot.z)
    .scale(...k)
    .translate(pivot.x, pivot.y, pivot.z);
  if (new Set(k).size > 1) {
    g.deleteAttribute("normal");
    g.computeVertexNormals();
  }
  if (f.command === "Scale") return g;
  if (f.command === "Tooling Split" && f.line === 0) {
    const half = toolingHalf(g, f);
    return f.gap ? half.translate(...new V().setComponent(f.axis, ((f.upper ? 1 : -1) * f.gap) / 2).toArray()) : half;
  }
  const box = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const split =
    f.command === "Tooling Split" ? center.getComponent(f.axis) + f.offset : 0;
  if (
    f.command === "Tooling Split" &&
    (split <= box.min.getComponent(f.axis) ||
      split >= box.max.getComponent(f.axis))
  )
    throw Error("The split must intersect the part.");
  box.expandByScalar(f.margin);
  if (f.command === "Tooling Split") {
    // Block sizes run from the parting plane, as on the desktop.
    if (f.up) box.max.setComponent(f.axis, split + f.up);
    if (f.down) box.min.setComponent(f.axis, split - f.down);
    (f.upper ? box.min : box.max).setComponent(f.axis, split);
  }
  const size = box.getSize(new V()),
    mid = box.getCenter(new V());
  const stock = f.stock
    ? build(f.stock)
    : new T.BoxGeometry(...size.toArray()).translate(...mid.toArray());
  if (
    f.stock &&
    !new T.Box3()
      .setFromBufferAttribute(stock.attributes.position)
      .intersectsBox(new T.Box3().setFromBufferAttribute(g.attributes.position))
  )
    throw Error("The part and mold block do not intersect.");
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  const result = ev.evaluate(
    new Brush(stock),
    new Brush(g),
    SUBTRACTION,
  ).geometry;
  if (!result.attributes.position.count)
    throw Error("No stock remains after subtraction.");
  if (f.command === "Tooling Split" && f.gap) {
    const shift = new V().setComponent(
      f.axis,
      ((f.upper ? 1 : -1) * f.gap) / 2,
    );
    result.translate(...shift.toArray());
  }
  return result;
}

// A core pulled out of a mold half along a sketch, and the half without it.
function coreHalf(g, f, build) {
  const reach = boundsOf(g).getSize(new V()).length() * 2;
  const tool = build({ ...f.profile, hidden: false, depth: f.through ? reach : f.depth, depth2: f.away, reverse: f.reverse, draft: f.draft || 0, draftOut: !!f.draftOut });
  const out = csg(g, tool, f.piece === "core" ? INTERSECTION : SUBTRACTION);
  if (!out.attributes.position.count) throw Error(f.piece === "core" ? "The core does not meet the mold half. Reverse the direction or make it deeper." : "The core takes up the whole mold half.");
  return out;
}

// Display-only inspection. Keep the part's material, face IDs and export
// geometry untouched, including when the inspection is saved and reopened.
export function inspection(g, f) {
  if (f.command === "Parting Lines" && f.line === 0) {
    const { outer, holes } = partingLines(g, f.axis), loops = [outer, ...holes];
    const geom = new T.BufferGeometry().setFromPoints(loops.flatMap((l) => l.flatMap((p, i) => [p, l[(i + 1) % l.length]])));
    const lines = new T.LineSegments(geom, new T.LineBasicMaterial({ color: 0xff5600, depthTest: false, depthWrite: false }));
    lines.renderOrder = 5;
    const length = outer.reduce((n, p, i) => n + p.distanceTo(outer[(i + 1) % outer.length]), 0);
    return { overlay: lines, summary: "Parting line " + length.toFixed(2) + " mm" + (holes.length ? " · " + holes.length + " hole(s) to shut off" : "") };
  }
  if (f.command === "Parting Lines") {
    const { frame, outlines, loops } = moldSection(g, f);
    const geom = new T.BufferGeometry()
      .setAttribute("position", new T.Float32BufferAttribute(outlines, 3))
      .applyMatrix4(frame);
    const lines = new T.LineSegments(
      geom,
      new T.LineBasicMaterial({
        color: 0xff5600,
        depthTest: false,
        depthWrite: false,
      }),
    );
    lines.renderOrder = 5;
    return { overlay: lines, summary: loops.length + " closed contour(s)" };
  }
  if (f.command === "Thickness Analysis") return thickness(g, f);
  if (f.command === "Symmetry Check") return symmetry(g, f);
  const pts = triangles(g),
    colors = [],
    totals = [0, 0, 0];
  const undercut = f.command === "Undercut Analysis";
  const palette = (undercut ? [0x29ac55, 0xea5348, 0x9aa4b0] : [0x29ac55, 0xea5348, 0xf8cc35]).map((c) => new T.Color(c));
  // An undercut faces one mold half while the part itself is in the way.
  const body = undercut && new T.Mesh(g, new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const ray = new T.Raycaster();
  if (undercut) body.geometry.boundsTree ??= new MeshBVH(g.clone());
  const normal = new V();
  const limit = Math.sin(T.MathUtils.degToRad(f.angle));
  for (let i = 0; i < pts.length; i += 3) {
    const tri = new T.Triangle(pts[i], pts[i + 1], pts[i + 2]);
    const dot =
      tri.getNormal(normal).getComponent(f.axis) * (f.reverse ? -1 : 1);
    let idx = dot > limit ? 0 : dot < -limit ? 1 : 2;
    if (undercut) {
      const way = new V().setComponent(f.axis, (f.reverse ? -1 : 1) * (dot < 0 ? -1 : 1));
      const mid = pts[i].clone().add(pts[i + 1]).add(pts[i + 2]).divideScalar(3).addScaledVector(normal, 1e-3);
      ray.set(mid, way);
      idx = Math.abs(dot) < 1e-4 ? 2 : body.geometry.boundsTree.raycastFirst(ray.ray, T.DoubleSide) ? 1 : 0;
    }
    totals[idx] += tri.getArea();
    for (let j = 0; j < 3; j++) colors.push(...palette[idx].toArray());
  }
  const geom = meshOf(pts);
  geom.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const overlay = new T.Mesh(
    geom,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const area = totals.reduce((a, b) => a + b, 0);
  return {
    overlay,
    summary: totals
      .map(
        (t, i) =>
          (undercut ? ["No undercut", "Undercut", "Parallel to pull"] : ["Positive", "Negative", "Needs draft"])[i] +
          " " +
          ((t * 100) / area).toFixed(1) +
          "%",
      )
      .join(" · "),
  };
}

function painted(pts, colors, summary) {
  const geom = meshOf(pts);
  geom.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  return {
    summary,
    overlay: new T.Mesh(geom, new T.MeshBasicMaterial({
      vertexColors: true, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    })),
  };
}
// Wall thickness under each triangle, measured straight into the part.
// Large faces are split first so that the map shows where a wall gets thin.
function thickness(g, f) {
  const bvh = new MeshBVH(g.clone());
  const size = new T.Box3().setFromBufferAttribute(g.attributes.position).getSize(new V()).length();
  let pts = triangles(g);
  for (let pass = 0; pass < 6 && pts.length < 60000; pass++) {
    const next = [];
    for (let i = 0; i < pts.length; i += 3) {
      const t = pts.slice(i, i + 3);
      const side = [0, 1, 2].map((k) => t[k].distanceTo(t[(k + 1) % 3]));
      const k = side.indexOf(Math.max(...side));
      if (side[k] < size / 12) next.push(...t);
      else {
        const a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3], m = a.clone().lerp(b, 0.5);
        next.push(a, m, c, m.clone(), b, c);
      }
    }
    if (next.length === pts.length) break;
    pts = next;
  }
  const colors = [], n = new V(), ray = new T.Ray();
  const red = new T.Color(0xea5348), green = new T.Color(0x29ac55);
  let thin = 0, area = 0, least = Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const tri = new T.Triangle(pts[i], pts[i + 1], pts[i + 2]);
    const a = tri.getArea();
    tri.getNormal(n);
    ray.set(tri.getMidpoint(new V()).addScaledVector(n, -1e-3), n.clone().negate());
    const d = bvh.raycastFirst(ray, T.DoubleSide)?.distance ?? Infinity;
    if (a > 1e-9) least = Math.min(least, d);
    area += a;
    if (d + 1e-3 < f.limit) thin += a;
    for (let j = 0; j < 3; j++) colors.push(...(d + 1e-3 < f.limit ? red : green).toArray());
  }
  return painted(pts, colors, ((thin * 100) / area).toFixed(1) + "% of the area is thinner than the target · Minimum " + (least + 1e-3).toFixed(2) + " mm");
}
function symmetry(g, f) {
  const pts = triangles(g), k = f.axis;
  const mid = f.about === 1 ? 0 : new T.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new V()).getComponent(k);
  const bvh = new MeshBVH(g.clone());
  const colors = [], green = new T.Color(0x29ac55), red = new T.Color(0xea5348), hit = {};
  let bad = 0, area = 0;
  for (let i = 0; i < pts.length; i += 3) {
    const tri = new T.Triangle(pts[i], pts[i + 1], pts[i + 2]);
    const test = [...pts.slice(i, i + 3), tri.getMidpoint(new V())].every((p) => {
      const q = p.clone().setComponent(k, 2 * mid - p.getComponent(k));
      return bvh.closestPointToPoint(q, hit).distance < 0.02;
    });
    const a = tri.getArea();
    area += a;
    if (!test) bad += a;
    for (let j = 0; j < 3; j++) colors.push(...(test ? green : red).toArray());
  }
  return painted(pts, colors, bad ? "Not symmetric · " + ((bad * 100) / area).toFixed(1) + "% of the area differs" : "Symmetric about this plane");
}
// Smallest distance between two meshes, exact for triangles that do not cross.
export function clearance(a, b) {
  const bvh = new MeshBVH(a.index ? a.toNonIndexed() : a.clone());
  const other = b.index ? b.toNonIndexed() : b.clone();
  other.boundsTree = new MeshBVH(other);
  return bvh.closestPointToGeometry(other, new T.Matrix4())?.distance ?? Infinity;
}
