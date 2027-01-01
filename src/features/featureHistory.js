import { lostReference } from "./featureRefs";

// Edits to the features inside a body. A hole from the Hole Wizard can span
// several operations, so it is always handled as one feature.
export const span = (f, index) => f.ops[index].holeSpec?.count || 1;
const group = (f, index) => {
  for (let i = 0; i < f.ops.length; i += span(f, i))
    if (index < i + span(f, i)) return i;
  return -1;
};

// Edge treatments remember how many operations came before them.
export function removeOperation(f, index) {
  const start = group(f, index),
    count = span(f, start);
  f.ops.splice(start, count);
  for (const blend of f.edgeBlends || [])
    if (blend.after >= start + count) blend.after -= count;
    else if (blend.after > start) blend.after = start;
}
export function suppressOperation(f, index, on) {
  const start = group(f, index);
  for (const op of f.ops.slice(start, start + span(f, start)))
    if (on) op.suppressed = true;
    else delete op.suppressed;
}
// The index after a move, or -1 when the feature is already at that end.
export function moveOperation(f, index, step) {
  const from = group(f, index),
    count = span(f, from);
  const other = step < 0 ? (from ? group(f, from - 1) : -1) : from + count;
  if (other < 0 || other >= f.ops.length) return -1;
  const size = span(f, other);
  const [first, a, b] = step < 0 ? [other, size, count] : [from, count, size];
  f.ops.splice(first, a + b, ...f.ops.slice(first + a, first + a + b), ...f.ops.slice(first, first + a));
  for (const blend of f.edgeBlends || [])
    if (blend.after === first + a) blend.after = first + b;
  return step < 0 ? first : first + b;
}
// Delete, suppress or move one feature of a body. `kind` is op or blend.
export function editHistory(f, kind, index, action) {
  if (kind === "blend") {
    const blend = f.edgeBlends[index];
    if (action === "delete") f.edgeBlends.splice(index, 1);
    else if (action === "suppress") blend.suppressed = true;
    else if (action === "unsuppress") delete blend.suppressed;
    return;
  }
  if (action === "delete") removeOperation(f, index);
  else if (action === "suppress") suppressOperation(f, index, true);
  else if (action === "unsuppress") suppressOperation(f, index, false);
  else return moveOperation(f, index, action === "up" ? -1 : 1);
}
// Features that use this one. SOLIDWORKS deletes or warns about them.
export function dependents(f, index) {
  const ids = f.ops.slice(index, index + span(f, index)).map((op) => op.item.fid);
  return f.ops
    .filter((op) => op.item.seeds?.some((id) => id != null && ids.includes(id)))
    .map((op) => op.item.name);
}

// What's Wrong entries for one body. `issues` come from the rebuild.
export function featureIssues(f, issues = []) {
  const out = issues.map((i) => ({
    name: i.name || f.name,
    message: i.message,
    error: true,
    op: i.op,
    blend: i.blend,
  }));
  const lost = lostReference(f);
  if (lost) out.push({ name: f.name, message: lost });
  if (f.driveError) out.push({ name: f.name, message: f.driveError, error: true });
  f.ops?.forEach((op, k) => {
    const message = !op.suppressed && lostReference(op.item);
    if (message && !out.some((i) => i.op === k))
      out.push({ name: op.item.name || "Feature", message, op: k });
  });
  return out;
}
