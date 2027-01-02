import * as T from "three";
import { sheetDrives, rederive } from "../sheetMetal/sheetLinks";

// Assign document-local identifiers only to new dependencies. Names, item
// indices and visibility can all change independently of feature history.
export function featureId(doc, item) {
  if (!item.cadId) {
    doc.lastFeatureId =
      Math.max(
        doc.lastFeatureId || 0,
        ...doc.items.map((f) => Number(f.cadId) || 0),
      ) + 1;
    item.cadId = doc.lastFeatureId;
  }
  return item.cadId;
}
export const referenceKeys = [
  "support", "startRef", "endRef", "planeRef", "ref1", "ref2", "ref3", "axisRef",
];
// Copies keep their geometry but stop following the faces of the original.
function dropReferences(f) {
  for (const key of referenceKeys) {
    if (!f[key]?.rid) continue;
    if (key === "support") {
      const { rid, body, planeId, face, lost, kind, ...rest } = f.support;
      f.support = rest;
    } else delete f[key];
  }
  // Colored faces stay on the copy, which gets references of its own later.
  for (const { ref } of f.faceLooks || []) {
    delete ref.rid;
    delete ref.body;
  }
  for (const op of f.ops || []) dropReferences(op.item);
}
export function independentCopy(f) {
  delete f.cadId;
  delete f.instance;
  dropReferences(f);
  return f;
}
const pose = (f) =>
  new T.Matrix4()
    .makeRotationFromEuler(
      new T.Euler(
        ...["rx", "ry", "rz"].map((k) => T.MathUtils.degToRad(f[k] || 0)),
        "ZYX",
      ),
    )
    .setPosition(f.x || 0, f.y || 0, f.z || 0);

export function place(f, delta) {
  const m = delta.clone().multiply(pose(f));
  const r = new T.Euler().setFromRotationMatrix(m, "ZYX");
  [f.rx, f.ry, f.rz] = [r.x, r.y, r.z].map(T.MathUtils.radToDeg);
  [f.x, f.y, f.z] = new T.Vector3().setFromMatrixPosition(m).toArray();
  for (const op of f.ops || []) place(op.item, delta);
}

// How a body sits in the model, including the reflection of a mirrored one.
const reflection = (axis) => {
  const s = [1, 1, 1];
  if (typeof axis === "number") s[axis] = -1;
  return new T.Matrix4().makeScale(...s);
};
// Repeat what turned `seed` into `copy` on another body of the same component.
export function copyAlong(seed, copy, other) {
  const from = reflection(seed.flip).multiply(pose(seed));
  const to = reflection(copy.flip).multiply(pose(copy));
  const now = reflection(other.flip).multiply(pose(other));
  const next = to.multiply(from.invert()).multiply(now);
  const out = structuredClone(other);
  if (next.determinant() < 0) next.premultiply(reflection((out.flip = 0)));
  else delete out.flip;
  place(out, next.multiply(pose(other).invert()));
  return out;
}

export function linkInstance(doc, seed, copy, command) {
  independentCopy(copy);
  const parent = featureId(doc, seed);
  featureId(doc, copy);
  copy.instance = {
    parent,
    command,
    delta: pose(copy).multiply(pose(seed).invert()).toArray(),
    flip: copy.flip,
  };
}

function parameters(body) {
  const {
    cadId,
    instance,
    name,
    hidden,
    color,
    physicalMaterial,
    displayStyle,
    transparent,
    appearance,
    sourceAppearance,
    faceLooks,
    analysis,
    part,
    fixed,
    ...shape
  } = body;
  return JSON.stringify(shape);
}

// Every new parent precedes its dependents in doc.items. Use snapshots in
// exported projects and preserve the last resolved shape if a link is removed.
// `synced` lists copies already rebuilt from their seed during this edit.
export function updateFeatures(doc, before, synced = new Set()) {
  if (!doc.items.some((f) => f.cadId || f.type === "Form")) return [];
  const old = new Map(
    JSON.parse(before)
      .items.filter((f) => f.cadId)
      .map((f) => [f.cadId, f]),
  );
  const parents = new Map(),
    changed = [];
  for (const body of doc.items) {
    if (body.cadId && parents.has(body.cadId)) independentCopy(body);
    const original = old.get(body.cadId);
    if (body.instance) {
      const seed = parents.get(body.instance.parent);
      if (
        !seed ||
        (original &&
          !synced.has(body.cadId) &&
          parameters(original) !== parameters(body))
      ) {
        // A direct modeling operation on one instance makes it independent.
        delete body.instance;
      } else if (
        original &&
        parameters(old.get(seed.cadId) || {}) !== parameters(seed)
      ) {
        const next = independentCopy(structuredClone(seed));
        place(next, new T.Matrix4().fromArray(body.instance.delta));
        const {
          cadId,
          instance,
          name,
          hidden,
          color,
          physicalMaterial,
          displayStyle,
          transparent,
          appearance,
          sourceAppearance,
          faceLooks,
          analysis,
          part,
        } = body;
        delete next.fixed;
        for (const key of Object.keys(body)) delete body[key];
        Object.assign(body, next, {
          cadId,
          instance,
          name,
          hidden,
          color,
          physicalMaterial,
          displayStyle,
          transparent,
          appearance,
          sourceAppearance,
          faceLooks,
          analysis,
          part,
          flip: instance.flip,
        });
        synced.add(body.cadId);
        changed.push(body);
      }
    }
    if (!body.instance) {
      const sync = (object, key) => {
        const id = object[key]?.cadId;
        if (!id) return;
        const source =
          parents.get(id) ||
          // A bend line is drawn after the sheet that it bends.
          (["until", "sketch"].includes(key) && doc.items.find((f) => f.cadId === id));
        if (!source) {
          delete object[key].cadId;
          return;
        }
        if (
          parameters(object[key]) !== parameters(source) ||
          object[key].name !== source.name
        ) {
          object[key] = structuredClone(source);
          changed.push(body);
        }
      };
      for (const f of [body, ...(body.ops || []).map((op) => op.item)]) {
        for (const key of ["source", "other", "profile", "path", "guide", "until", "tool", "stock", "section"])
          if (f[key]?.cadId !== body.cadId) sync(f, key);
        for (const list of [f.sections, f.guides, f.others])
          list?.forEach((_, i) => sync(list, i));
      }
      if (body.type === "SheetMetal") {
        const held = sheetDrives(body).map((d) => [d, d.sketch]);
        for (const [d] of held) sync(d, "sketch");
        if (held.some(([d, was]) => d.sketch !== was)) rederive(body);
      }
    }
    if (body.cadId) parents.set(body.cadId, body);
  }
  return [...new Set(changed)];
}

export function inputSketches(part, items) {
  if (part?.type !== "Form" && !part?.curve) return [];
  const refs = [part.path, part.profile, part.guide, ...(part.sections || []), ...(part.guides || [])];
  return refs
    .filter((r) => r?.cadId)
    .map((r) =>
      items.findIndex(
        (p) =>
          p.cadId === r.cadId && p.type === "Sketch" && !p.depth && !p.revolve,
      ),
    )
    .filter((i) => i >= 0);
}
