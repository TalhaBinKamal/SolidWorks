// A drawing keeps its open sheet in place, and the other sheets in a list.
const named = ({ sheets, active, ...sheet }) => sheet;
export function sheetsOf(drw) {
  const at = drw.active || 0;
  return (drw.sheets || [null]).map((s, i) => (i === at ? named(drw) : s));
}
export const sheetName = (drw, i) => sheetsOf(drw)[i]?.name || "Sheet" + (i + 1);
export const allEntities = (drw) => sheetsOf(drw).flatMap((s) => s.entities || []);
function store(drw, list, at) {
  const now = list[at];
  for (const k of Object.keys(drw)) delete drw[k];
  Object.assign(drw, now);
  if (list.length > 1) Object.assign(drw, { sheets: list.map((s, i) => (i === at ? null : s)), active: at });
}
// Names are written down before the order changes, so that they stay.
const listed = (drw) => sheetsOf(drw).map((s, i) => ({ ...s, name: sheetName(drw, i) }));
export function openSheet(drw, i) {
  const list = listed(drw);
  if (list[i]) store(drw, list, i);
}
export function addSheet(drw, blank) {
  const list = listed(drw);
  let n = list.length + 1;
  while (list.some((s) => s.name === "Sheet" + n)) n++;
  store(drw, [...list, { ...blank, format: drw.format, scale: drw.scale, showGrid: drw.showGrid, name: "Sheet" + n }], list.length);
}
export function deleteSheet(drw, i) {
  const list = listed(drw), at = drw.active || 0;
  if (list.length < 2) throw Error("A drawing needs at least one sheet.");
  list.splice(i, 1);
  store(drw, list, Math.min(at > i ? at - 1 : at, list.length - 1));
}
export function renameSheet(drw, i, name) {
  const list = listed(drw);
  if (!name.trim() || list.some((s, k) => k !== i && s.name.toLowerCase() === name.trim().toLowerCase())) throw Error("Enter a sheet name that is not in use.");
  list[i].name = name.trim();
  store(drw, list, drw.active || 0);
}
export function moveSheet(drw, i, by) {
  const list = listed(drw), at = drw.active || 0, to = i + by;
  if (!list[to]) return;
  const open = list[at];
  [list[i], list[to]] = [list[to], list[i]];
  store(drw, list, list.indexOf(open));
}
export function copySheet(drw, i) {
  const list = listed(drw), made = structuredClone(list[i]);
  let n = 2;
  while (list.some((s) => s.name === `${list[i].name} (${n})`)) n++;
  made.name = `${list[i].name} (${n})`;
  list.splice(i + 1, 0, made);
  store(drw, list, i + 1);
}
// One document for each sheet, for printing and export.
export const sheetDocs = (doc) =>
  sheetsOf(doc.drawing).map((s, i, all) => ({ ...doc, drawing: { ...s, name: sheetName(doc.drawing, i), sheets: all, active: i } }));
