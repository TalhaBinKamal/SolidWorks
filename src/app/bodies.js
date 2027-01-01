// Adds, removes, names and combines the bodies of the open document.
import * as T from "three";
import { geometry } from "../features/model";
import { change } from "./documents";
import { state } from "./state";

export function nextFeatureName(prefix) {
  const names = new Set();
  function collect(f) {
    names.add(f.name);
    names.add(f.sketchName);
    for (const op of f.ops || []) collect(op.item);
  }
  state.doc.items.forEach(collect);
  let i = 1;
  while (names.has(prefix + i)) i++;
  return prefix + i;
}

export const bounds = (f) =>
  new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
export const size = (f) => bounds(f).getSize(new T.Vector3());
export const move = (f, k, d) => {
  f[k] = (f[k] || 0) + d;
  f.ops?.forEach((o) => move(o.item, k, d));
};

export function add(f) {
  change(() => {
    state.rollbackIdx = null;
    state.sel = state.doc.items.push(f) - 1;
  }, true);
}

export function removeItem(index) {
  state.doc.items.splice(index, 1);
  for (const sensor of state.doc.measureSensors || []) {
    for (const ref of sensor.refs) {
      if (ref.index === index) ref.index = -1;
      if (ref.index > index) ref.index--;
    }
  }
  if (state.doc.sectionView) {
    state.doc.sectionView.excluded = state.doc.sectionView.excluded
      .filter(i => i !== index)
      .map(i => i > index ? i - 1 : i);
  }
}

export function combine(target, source, cut, profile = state.doc.items[source]) {
  change(() => {
    const f = state.doc.items[target];
    const item = typeof profile === "function" ? profile() : profile;
    (f.ops ??= []).push({ item, cut });
    removeItem(source);
    state.sel = state.doc.items.indexOf(f);
  }, true);
}
