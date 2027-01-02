import * as T from "three";
import { profileFrame } from "./extrusion";
import { featureId, referenceKeys as keys, updateFeatures } from "./featureLinks";
import { axisFrame, facePatch, meshTriangles, outlines } from "../geometry/faces";
import { geometry } from "./model";
import { datumFrom } from "./datums";

// Sketch planes, end faces, mirror planes and axes remember the body they were
// picked on. When that body changes, the same face is found again on the part
// of its history that made it, and the dependents move with it.
const V = T.Vector3,
  M = T.Matrix4;
const matrix = (a) => new M().fromArray(a);
const pose = (f) => profileFrame({ ...f, support: null, plane: "Front", planeOffset: 0 });
export const LOST =
  "The face this feature was built on no longer exists. Edit its sketch plane or pick the reference again.";

// `where` is { matrix } of a picked face, edge axis or vertex in the model.
export function attach(doc, where, body, kind = "plane") {
  if (!body) return where;
  doc.lastRefId = (doc.lastRefId || 0) + 1;
  const ref = { ...where, rid: doc.lastRefId, body: featureId(doc, body) };
  if (kind !== "plane") ref.kind = kind;
  return ref;
}
export function attachPlane(doc, where, plane) {
  doc.lastRefId = (doc.lastRefId || 0) + 1;
  doc.lastPlaneId = plane.id ??= (doc.lastPlaneId || 0) + 1;
  return { ...where, rid: doc.lastRefId, planeId: plane.id };
}
// Every stored reference with the feature that owns it. `before` limits the
// search to earlier operations when a feature sits on its own body.
export function references(doc) {
  const out = [];
  const walk = (owner, home, before) => {
    for (const key of keys)
      if (owner[key]?.rid) out.push({ owner, key, ref: owner[key], home, before });
  };
  for (const f of doc.items) {
    walk(f, f, Infinity);
    f.ops?.forEach((op, k) => walk(op.item, f, k));
    for (const { ref } of f.faceLooks || [])
      if (ref.rid) out.push({ owner: f, key: "faceLooks", ref, home: null, before: Infinity });
  }
  for (const p of doc.planes || []) walk(p, null, Infinity);
  for (const d of doc.datums || []) walk(d, null, Infinity);
  for (const owner of doc.dimxpert?.features || [])
    if (owner.ref.rid) out.push({ owner, key: "ref", ref: owner.ref, home: null, before: Infinity });
  for (const owner of doc.mates || [])
    for (const [key, ref] of owner.refs.entries())
      if (ref.rid) out.push({ owner, key, ref, home: null, before: Infinity });
  return out;
}

// A body may have been merged into another one since it was picked.
function findBody(doc, id) {
  for (const f of doc.items) {
    if (f.cadId === id) return f;
    for (const op of f.ops || []) if (op.item.cadId === id) return op.item;
  }
}
const bare = (f) => ({ ...f, ops: [], edgeBlends: [], shell: 0 });
function components(f, before = Infinity, prefix = "") {
  const list = [];
  if (f.source && f.type === "Form")
    list.push(...components(f.source, Infinity, prefix + "s/"));
  else list.push({ key: prefix + "base", item: bare(f) });
  (f.ops || []).forEach((op, k) => {
    if (k >= before || op.suppressed || /Feature$/.test(op.item.type)) return;
    list.push({ key: prefix + (op.item.fid ?? "n" + op.item.name), item: bare(op.item) });
  });
  return list;
}
const built = new WeakMap();
const cleared = new Map();
export function solid(item) {
  const key = JSON.stringify(item);
  if (!cleared.has(key)) {
    if (cleared.size > 60) cleared.clear();
    let g = null;
    try {
      g = geometry(item);
    } catch {
      /* A failed component has no faces to follow. */
    }
    cleared.set(key, g);
  }
  return cleared.get(key);
}
const upTo = (f, before) =>
  before === Infinity
    ? f
    : {
        ...f,
        ops: (f.ops || []).slice(0, before),
        edgeBlends: (f.edgeBlends || []).filter((b) => b.after <= before),
      };

const flatFaces = (g) => {
  if (built.has(g)) return built.get(g);
  const list = meshTriangles(g).map((t, i) => ({
    i,
    n: t.normal,
    d: t.normal.dot(t.verts[0]),
    tri: new T.Triangle(...t.verts),
  }));
  built.set(g, list);
  return list;
};
function planeOf(m) {
  const n = new V().setFromMatrixColumn(m, 2).normalize(),
    o = new V().setFromMatrixPosition(m);
  return { n, o, d: n.dot(o) };
}
function nearest(g, { n, o, d }) {
  let best = null,
    limit = Infinity;
  const q = new V();
  for (const t of flatFaces(g)) {
    if (!t.n.lengthSq()) continue;
    const c = t.n.dot(n);
    if (Math.abs(c) < 0.99999 || Math.abs(t.d * Math.sign(c) - d) > 2e-3) continue;
    const r = t.tri.closestPointToPoint(o, q).distanceTo(o);
    if (r < limit - 1e-6) {
      limit = r;
      best = { ...t, sign: Math.sign(c) };
    }
  }
  return best && { ...best, away: limit };
}
// Parallel planes of one solid, ordered along the normal.
const levels = (g, n) => {
  const out = [];
  for (const t of flatFaces(g))
    if (t.n.lengthSq() && t.n.dot(n) > 0.99999 && !out.some((d) => Math.abs(d - t.d) < 1e-3))
      out.push(t.d);
  return out.sort((a, b) => a - b);
};
// Turn and slide onto the new plane. The origin keeps its place in the plane.
function ontoPlane(from, n, d) {
  const q = new T.Quaternion().setFromUnitVectors(from.n, n);
  const turn = new M()
    .makeTranslation(from.o.x, from.o.y, from.o.z)
    .multiply(new M().makeRotationFromQuaternion(q))
    .multiply(new M().makeTranslation(-from.o.x, -from.o.y, -from.o.z));
  const s = n.clone().multiplyScalar(d - n.dot(from.o));
  return new M().makeTranslation(s.x, s.y, s.z).multiply(turn);
}
// The motion that carries a face of `a` to the same face of `b`.
function faceMotion(a, b, plane, local) {
  const hit = nearest(a, plane);
  if (!hit) return null;
  const x = flatFaces(a),
    y = flatFaces(b);
  if (x.length === y.length) {
    const t = y[hit.i];
    if (t.n.lengthSq() && t.n.dot(hit.n) > -0.5)
      return ontoPlane(plane, t.n.clone().multiplyScalar(hit.sign), t.d * hit.sign);
  }
  // The outline changed. Use the matching level among parallel faces.
  const n = hit.n.clone().transformDirection(local);
  const before = levels(a, hit.n),
    after = levels(b, n);
  const rank = before.findIndex((d) => Math.abs(d - hit.d) < 1e-3);
  const same = after.find((d) => Math.abs(d - hit.d) < 1e-3);
  const d = before.length === after.length ? after[rank] : same;
  return d == null
    ? null
    : ontoPlane(plane, n.multiplyScalar(hit.sign), d * hit.sign);
}
const still = ({ x, y, z, rx, ry, rz, support, name, sketchName, hidden, color, appearance, sourceAppearance, transparent, faceLooks, ...rest }) =>
  JSON.stringify(rest);
const identity = new M();

// Two corners on an edge carry the edge along when the body changes size.
const onLine = (g, axis) => {
  const { n, o } = planeOf(axis), list = [];
  meshTriangles(g).flatMap((t) => t.verts).forEach((p, i) => {
    const v = p.clone().sub(o), t = v.dot(n);
    if (v.addScaledVector(n, -t).length() < 1e-3) list.push({ i, t, p });
  });
  list.sort((x, y) => x.t - y.t);
  return list.length > 1 && list.at(-1).t - list[0].t > 1e-3 ? [list[0], list.at(-1)] : null;
};
function edgeMotion(g, h, axis) {
  const ends = onLine(g, axis);
  if (!ends) return null;
  const u = meshTriangles(g).length, v = meshTriangles(h).flatMap((t) => t.verts);
  if (u * 3 !== v.length) return null;
  const [a, b] = ends.map((e) => v[e.i]), d = b.clone().sub(a), { n, o } = planeOf(axis);
  if (d.length() < 1e-6) return null;
  const q = new T.Quaternion().setFromUnitVectors(n, d.normalize());
  const to = a.clone().addScaledVector(d, o.clone().sub(ends[0].p).dot(n));
  return new M().compose(to, q, new V(1, 1, 1)).multiply(new M().makeTranslation(-o.x, -o.y, -o.z));
}
function axisMotion(a, b, axis) {
  // Follow the circle the axis came from, otherwise the component itself.
  const frameA = profileFrame(a.item),
    frameB = profileFrame(b.item);
  const delta = frameB.clone().multiply(frameA.clone().invert());
  const p = new V().setFromMatrixPosition(axis).applyMatrix4(frameA.clone().invert());
  const i = (a.item.entities || []).findIndex(
    (e) => e.cx != null && Math.hypot(e.cx - p.x, e.cy - p.y) < 1e-3,
  );
  const e = a.item.entities?.[i],
    f = e && b.item.entities?.find((x) => x.id === e.id);
  if (f) {
    const s = new V(f.cx - e.cx, f.cy - e.cy, 0).applyMatrix4(
      new M().extractRotation(frameB),
    );
    return new M().makeTranslation(s.x, s.y, s.z).multiply(delta);
  }
  const g = solid(a.item), h = solid(b.item);
  return (g && h && edgeMotion(g, h, axis)) || delta;
}
function pointMotion(a, b, p) {
  const u = meshTriangles(a).flatMap((t) => t.verts),
    v = meshTriangles(b).flatMap((t) => t.verts);
  const i = u.findIndex((q) => q.distanceTo(p) < 1e-3);
  if (i < 0 || u.length !== v.length) return null;
  const s = v[i].clone().sub(u[i]);
  return new M().makeTranslation(s.x, s.y, s.z);
}

// A body that was only placed somewhere else carries all its faces along.
const unplaced = (f) => ({
  ...f,
  x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0,
  name: 0, sketchName: 0, hidden: 0, color: 0, appearance: 0, sourceAppearance: 0, transparent: 0, faceLooks: 0, fixed: 0, suppressed: 0,
  positions: f.positions?.length, normals: f.normals?.length, indices: f.indices?.length,
  faceEnds: f.faceEnds?.length,
  ops: f.ops?.map((op) => ({ ...op, item: unplaced(op.item) })),
});
function rigidMotion(a, b) {
  if (JSON.stringify(unplaced(a)) !== JSON.stringify(unplaced(b))) return null;
  const delta = pose(b).multiply(pose(a).invert());
  const same = (p, q) => {
    const d = pose(q).multiply(pose(p).invert());
    return d.elements.every((x, i) => Math.abs(x - delta.elements[i]) < (i > 11 ? 1e-4 : 1e-7)) &&
      (p.ops || []).every((op, k) => same(op.item, q.ops[k].item));
  };
  return same(a, b) ? delta : null;
}

// Returns the motion of one reference between two states, or null if lost.
function motion(ref, where, oldBody, newBody, before) {
  if (!newBody || newBody.suppressed) return null;
  const a = upTo(oldBody, before),
    b = upTo(newBody, before);
  if (still(a) === still(b) && JSON.stringify(a.support) === JSON.stringify(b.support) &&
      JSON.stringify(pose(a)) === JSON.stringify(pose(b)))
    return identity;
  const whole = rigidMotion(a, b);
  if (whole) return whole;
  // Mates read slots, cams and paths again from the edited component.
  if (["slot", "cam", "path"].includes(ref.kind)) return pose(b).multiply(pose(a).invert());
  const plane = planeOf(where);
  const list = components(a),
    next = new Map(components(b).map((c) => [c.key, c]));
  let owner = null,
    limit = Infinity;
  for (const c of list) {
    if (ref.kind === "axis") {
      const g = solid(c.item);
      if (!g) continue;
      const box = new T.Box3()
        .setFromBufferAttribute(g.attributes.position)
        .expandByScalar(1e-3);
      if (onLine(g, where)) {
        owner = c;
        break;
      }
      const ray = new T.Line3(
        plane.o.clone().addScaledVector(plane.n, -1e4),
        plane.o.clone().addScaledVector(plane.n, 1e4),
      );
      const center = box.getCenter(new V());
      const away = ray
        .closestPointToPoint(center, false, new V())
        .distanceTo(center);
      if (away < limit - 1e-6) [owner, limit] = [c, away];
      continue;
    }
    const g = solid(c.item);
    if (!g) continue;
    if (ref.kind === "point") {
      if (meshTriangles(g).some((t) => t.verts.some((q) => q.distanceTo(plane.o) < 1e-3))) {
        owner = c;
        break;
      }
      continue;
    }
    const hit = nearest(g, plane);
    if (hit && hit.away < limit - 1e-6) [owner, limit] = [c, hit.away];
  }
  if (owner) {
    const to = next.get(owner.key);
    if (!to) return null;
    const frameA = profileFrame(owner.item),
      frameB = profileFrame(to.item);
    const delta = frameB.clone().multiply(frameA.clone().invert());
    if (still(owner.item) === still(to.item)) return delta;
    if (ref.kind === "axis") return axisMotion(owner, to, where);
    const g = solid(owner.item),
      h = solid(to.item);
    if (!g || !h) return null;
    return ref.kind === "point"
      ? pointMotion(g, h, plane.o)
      : faceMotion(g, h, plane, delta);
  }
  // Blends, shells, patterns and imported faces belong to the whole body.
  const g = solid(a),
    h = solid(b);
  if (!g || !h) return null;
  if (ref.kind === "axis") return identity;
  return ref.kind === "point"
    ? pointMotion(g, h, plane.o)
    : faceMotion(g, h, plane, identity);
}

// Refresh the outline used for snapping after the supporting face changed.
function refreshLoops(ref, where, body, before) {
  const g = solid(upTo(body, before));
  const hit = g && nearest(g, planeOf(where));
  if (!hit || hit.away > 1e3) return;
  const patch = facePatch({ object: new T.Mesh(g), faceIndex: hit.i });
  if (!patch || patch.curved) return;
  const local = where.clone().invert();
  ref.loops = outlines(patch.boundary, (v) => {
    const p = v.clone().applyMatrix4(local);
    return [+p.x.toFixed(6), +p.y.toFixed(6)];
  });
  const box = new T.Box2().setFromPoints(
    ref.loops.flat().map((p) => new T.Vector2(...p)),
  );
  if (!box.isEmpty()) ref.size = box.getSize(new T.Vector2()).toArray();
}

export const planeFrame = (p) =>
  profileFrame({ plane: p.base, planeOffset: p.offset, support: p.support });

// One pass over every reference. `before` is the document before the edit.
// Each pass starts from the old positions, so repeating it is safe.
function followReferences(doc, before, edited) {
  const old = new Map(references(before).map((r) => [r.ref.rid, r]));
  let moved = false;
  for (const { owner, key, ref, home, before: limit } of references(doc)) {
    const was = old.get(ref.rid);
    if (!was || edited.has(ref.rid)) continue;
    const from = pose(was.owner);
    const at = (m) => from.clone().multiply(matrix(m));
    const where = at(was.ref.face || was.ref.matrix);
    let delta, body;
    if (ref.planeId) {
      const a = before.planes?.find((p) => p.id === ref.planeId),
        b = doc.planes?.find((p) => p.id === ref.planeId);
      delta = a && b ? planeFrame(b).multiply(planeFrame(a).invert()) : null;
    } else {
      const a = findBody(before, ref.body);
      body = findBody(doc, ref.body);
      // A reference to the feature's own body sees only earlier operations.
      const own = home && body === home ? limit : Infinity;
      delta = a && motion(ref, where, a, body, own);
      if (delta && ref.loops?.length && delta !== identity) {
        refreshLoops(ref, delta.clone().multiply(where), body, own);
      }
    }
    const lost = !delta;
    if (lost !== !!ref.lost) {
      moved = true;
      if (lost) ref.lost = true;
      else delete ref.lost;
    }
    if (lost) continue;
    const back = pose(owner).invert();
    for (const k of ["matrix", "face"]) {
      if (!was.ref[k]) continue;
      const m = back.clone().multiply(delta).multiply(at(was.ref[k])).toArray();
      if (m.some((x, i) => Math.abs(x - ref[k][i]) > 1e-9)) {
        ref[k] = m.map((x) => (Math.abs(x) < 1e-12 ? 0 : x));
        moved = true;
      }
    }
    if (key !== "faceLooks") resolve(owner, key);
  }
  return moved;
}

// Values that a feature derives from its references.
export function resolve(f, key) {
  const ref = f[key];
  if (!ref) return; // Mates read their references directly.
  const m = matrix(ref.matrix);
  const axis = new V().setFromMatrixColumn(m, 2).normalize(),
    origin = new V().setFromMatrixPosition(m);
  if (key === "startRef" || key === "endRef") Object.assign(f, extrudeEnds(f));
  if (key === "planeRef") {
    if (f.type === "Form") f.trimPlane = { matrix: ref.matrix };
    else f.plane = ref.matrix;
  }
  if (f.datum) {
    try {
      const made = datumFrom(f.datum, [f.ref1, f.ref2].filter(Boolean));
      f.center = made.center.toArray();
      if (made.direction) f.direction = made.direction.toArray();
    } catch {
      /* The picks no longer meet, so the reference stays where it was. */
    }
    return;
  }
  if (f.how) {
    f.support = { ...f.support, matrix: planeFrom(f) };
    return;
  }
  if (key === "ref1") f.dir1 = axis.toArray();
  if (key === "ref2") f.dir2 = axis.toArray();
  if (key === "axisRef") {
    f.axis = axis.toArray();
    f.center = origin.toArray();
  }
  if (key === "support" && f.center && !f.type) {
    f.center = origin.toArray();
    if (f.direction) f.direction = axis.toArray();
  }
}

// A reference plane built from up to three picked faces, edges and points.
export const planeKinds = [
  "Offset",
  "Parallel through point",
  "At angle through edge",
  "Three points",
  "Normal to edge",
  "Mid plane",
];
export function planeFrom({ how, ref1, ref2, ref3, offset = 0, angle = 0 }) {
  const need = (ok, text) => {
    if (!ok) throw Error(text);
  };
  need(ref1, "Pick the first reference.");
  const first = matrix(ref1.matrix);
  const at = (ref) => new V().setFromMatrixPosition(matrix(ref.matrix));
  const along = (ref) => new V().setFromMatrixColumn(matrix(ref.matrix), 2).normalize();
  const slide = (m) => m.multiply(new M().makeTranslation(0, 0, offset)).toArray();
  if (how === "Offset") return slide(first);
  if (how === "Normal to edge")
    return slide(axisFrame(along(ref1), ref2 ? at(ref2) : at(ref1)));
  need(ref2, "Pick the second reference.");
  if (how === "Parallel through point")
    return slide(first.setPosition(at(ref2)));
  if (how === "At angle through edge") {
    const axis = along(ref2);
    need(Math.abs(axis.dot(along(ref1))) < 0.01, "Pick an edge that is parallel to the plane.");
    const turn = new M().makeRotationAxis(axis, T.MathUtils.degToRad(angle));
    return slide(turn.multiply(new M().extractRotation(first)).setPosition(at(ref2)));
  }
  if (how === "Three points") {
    need(ref3, "Pick the third point.");
    const o = at(ref1),
      n = at(ref2).sub(o).cross(at(ref3).sub(o));
    need(n.length() > 1e-6, "Pick three points that are not on one line.");
    return slide(axisFrame(n, o));
  }
  // Halfway between parallel planes, or the bisector of tilted ones.
  const n = along(ref1),
    m = along(ref2);
  const o = at(ref1),
    p = at(ref2);
  if (Math.abs(n.dot(m)) > 0.99999)
    return slide(axisFrame(n, o.clone().addScaledVector(n, p.sub(o).dot(n) / 2)));
  const line = n.clone().cross(m);
  const meet = line
    .clone()
    .cross(m)
    .multiplyScalar(-n.dot(o))
    .add(line.clone().cross(n).multiplyScalar(m.dot(p)))
    .divideScalar(line.lengthSq());
  return slide(axisFrame(n.clone().sub(m), meet));
}

// Depth and direction of an extrusion that starts or ends at a reference.
export function extrudeEnds(f) {
  const frame = profileFrame(f),
    inverse = frame.clone().invert();
  // References of a moved body carry its pose, as the sketch does.
  const world = (ref) => pose(f).multiply(matrix(ref.matrix));
  const out = {};
  const start = f.startRef
    ? new V().setFromMatrixPosition(inverse.clone().multiply(world(f.startRef))).z +
      (f.startGap || 0)
    : f.faceOffset || 0;
  if (f.startRef) out.faceOffset = start;
  const end = f.endRef;
  if (!end) return out;
  const local = inverse.clone().multiply(world(end));
  const o = new V().setFromMatrixPosition(local),
    n = new V().setFromMatrixColumn(local, 2).normalize();
  const gap = f.endCondition === "Offset from Surface" ? f.clearance || 0 : 0;
  if (end.kind === "point" || end.kind === "axis" || Math.abs(n.z) > 0.999999) {
    const z = o.z;
    return {
      ...out,
      endZ: z,
      endPlane: undefined,
      reverse: z < start,
      depth: Math.abs(z - start) - gap,
    };
  }
  // A tilted end face trims a longer extrusion. Measure it over the profile.
  if (Math.abs(n.z) < 0.02)
    throw Error("The end face is parallel to the extrusion direction.");
  const pts = profileBounds(f);
  const heights = pts.map(
    ([x, y]) => o.z - (n.x * (x - o.x) + n.y * (y - o.y)) / n.z,
  );
  const mid = heights.reduce((a, b) => a + b, 0) / heights.length;
  const reverse = mid < start;
  const sign = reverse ? -1 : 1;
  const shift = (-sign * gap) / Math.abs(n.z);
  const far = Math.max(...heights.map((h) => sign * (h + shift - start)));
  return {
    ...out,
    endZ: mid,
    reverse,
    depth: far + 1,
    endPlane: {
      normal: n.toArray(),
      origin: [o.x, o.y, o.z + shift - start],
    },
  };
}
function profileBounds(f) {
  const g = geometry({
    type: "Sketch",
    entities: f.entities,
    closed: f.closed,
    points: f.points,
    kind: f.kind,
  });
  const b = new T.Box3().setFromBufferAttribute(g.attributes.position);
  g.dispose();
  return [
    [b.min.x, b.min.y],
    [b.max.x, b.min.y],
    [b.min.x, b.max.y],
    [b.max.x, b.max.y],
  ];
}

// Messages for a feature whose reference is gone.
export const lostReference = (f) =>
  keys.some((key) => f[key]?.lost) ? LOST : null;

// Rebuild everything that depends on an edit: picked faces, linked copies and
// feature inputs. Each can move the next, so repeat until nothing changes.
export function propagate(doc, beforeText, settle) {
  const before = JSON.parse(beforeText),
    edited = new Set(),
    changed = new Set(),
    synced = new Set();
  const old = new Map(references(before).map((r) => [r.ref.rid, r.ref]));
  for (const { ref } of references(doc)) {
    const was = old.get(ref.rid);
    if (was && JSON.stringify(was.matrix) !== JSON.stringify(ref.matrix))
      edited.add(ref.rid);
  }
  for (let pass = 0; pass < 12; pass++) {
    for (const f of updateFeatures(doc, beforeText, synced)) changed.add(f);
    const moved = followReferences(doc, before, edited);
    // Mates place components once every picked face is up to date.
    if (!settle?.(doc) && !moved) break;
  }
  return [...changed];
}
// Operations need a stable number before another feature can refer to them.
export function numberOperations(doc) {
  for (const f of doc.items)
    for (const op of f.ops || [])
      op.item.fid ??= doc.lastOpId = (doc.lastOpId || 0) + 1;
  // New colored faces, and those of a copy, start to follow their body.
  for (const f of doc.items)
    for (const { ref } of f.faceLooks || [])
      if (!ref.rid) Object.assign(ref, { rid: (doc.lastRefId = (doc.lastRefId || 0) + 1), body: featureId(doc, f) });
}
