// Appearances of single faces. Each one is kept on its body with a reference
// to the face, in the frame of the body, that follows edits like the
// references of sketches do.
import * as T from "three";
import { bodyFeatures, sameFace } from "../evaluate/dimxpert";
import { axisFrame, cylinderAxis, facePatch, meshTriangles } from "../geometry/faces";
import { lookOf } from "./appearances";
import { profileFrame } from "./extrusion";

const V = T.Vector3, M = T.Matrix4;
// From the frame of a body to the model, with the reflection of a mirrored one.
function frameOf(f) {
  const m = profileFrame({ ...f, support: null, plane: "Front", planeOffset: 0 });
  if (typeof f.flip !== "number") return m;
  const s = [1, 1, 1];
  s[f.flip] = -1;
  return new M().makeScale(...s).multiply(m);
}
const patchAt = (g, i) => facePatch({ object: { isMesh: true, geometry: g }, faceIndex: i });
const cylinders = new WeakMap();
function roundFaces(g) {
  if (!cylinders.has(g)) cylinders.set(g, bodyFeatures({ isMesh: true, geometry: g }).filter((x) => x.kind === "axis"));
  return cylinders.get(g);
}

// What is needed to find the face again: a plane, an axis or a point on it.
function describe(f, g, patch) {
  const back = frameOf(f).invert();
  const own = meshTriangles(g).filter((t) => t.patch === patch && t.normal.lengthSq());
  const local = (m) => back.clone().multiply(m).toArray();
  if (patch.curved && cylinderAxis(patch)) {
    const c = roundFaces(g).find((x) => x.patch === patch);
    if (c) {
      // The X axis points at the face, which tells the halves of a split
      // cylinder apart.
      const x = own[0].normal.clone().addScaledVector(c.d, -own[0].normal.dot(c.d)).normalize();
      const m = new M().makeBasis(x, c.d.clone().cross(x), c.d).setPosition(c.o);
      return { ref: { matrix: local(m), kind: "axis" }, r: c.r, hole: c.hole };
    }
  }
  if (patch.curved) {
    const rim = new Set(patch.boundary.flatMap((e) => [e.a, e.b]));
    const t = own.find((t) => t.verts.some((p) => !rim.has(p))) || own[0];
    const p = t.verts.find((p) => !rim.has(p)) || t.verts[0];
    return { ref: { matrix: local(axisFrame(t.normal, p)), kind: "point" } };
  }
  const area = (t) => new T.Triangle(...t.verts).getArea();
  const t = own.reduce((a, b) => (area(b) > area(a) ? b : a));
  const middle = new T.Triangle(...t.verts).getMidpoint(new V());
  return { ref: { matrix: local(axisFrame(t.normal, middle)) } };
}

// The face of the body as it is now, or null if an edit removed it.
function findFace(f, g, entry) {
  const m = frameOf(f).multiply(new M().fromArray(entry.ref.matrix));
  const [x, , d] = [0, 1, 2].map((k) => new V().setFromMatrixColumn(m, k).normalize());
  const o = new V().setFromMatrixPosition(m), triangles = meshTriangles(g);
  const kind = entry.ref.kind;
  let best = null, limit = Infinity;
  if (kind === "axis") {
    for (const c of roundFaces(g)) {
      if (c.hole !== entry.hole || !sameFace({ kind, d, o }, c)) continue;
      const turn = Math.max(...triangles.filter((t) => t.patch === c.patch).map((t) => t.normal.dot(x)));
      const cost = Math.abs(c.r - entry.r) + c.o.distanceTo(o) + (1 - turn) * c.r;
      if (cost < limit - 1e-6) [best, limit] = [c.patch, cost];
    }
    return best;
  }
  const q = new V();
  triangles.forEach((t, i) => {
    if (!t.normal.lengthSq()) return;
    const facing = t.normal.dot(d);
    if (!kind && (facing < 0.99999 || Math.abs(t.verts[0].clone().sub(o).dot(d)) > 2e-3)) return;
    const away = new T.Triangle(...t.verts).closestPointToPoint(o, q).distanceTo(o);
    if (kind && away > 2e-3) return;
    const cost = kind ? 1 - facing : away;
    if (cost < limit - 1e-6) [best, limit] = [i, cost];
  });
  const patch = best == null ? null : patchAt(g, best);
  return patch && patch.curved === !!kind ? patch : null;
}

// The colored faces of a body, each with its patch and its look.
export function faceLooks(f, g, doc) {
  const out = new Map();
  for (const entry of f.faceLooks || []) {
    const patch = findFace(f, g, entry);
    if (patch) out.set(patch, { patch, entry, look: lookOf({ ...entry, physicalMaterial: f.physicalMaterial }, doc) });
  }
  return [...out.values()];
}

// Gives a face `own`, a { color, appearance, transparent } like that of a
// body, or takes its appearance off when `own` is null.
export function setFaceLook(f, g, patch, own) {
  const rest = (f.faceLooks || []).filter((entry) => findFace(f, g, entry) !== patch);
  if (own) rest.push({ ...describe(f, g, patch), ...own });
  if (rest.length) f.faceLooks = rest;
  else delete f.faceLooks;
}
