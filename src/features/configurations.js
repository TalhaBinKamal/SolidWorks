// Each configuration keeps its own suppression states and dimensions.
// Features added later start suppressed in the other configurations.
const clone = (x) => structuredClone(x);
const heavy = ["positions", "normals", "indices", "faceEnds", "faceColors"];
const light = (f) => {
  const copy = {};
  for (const [k, v] of Object.entries(f)) if (!heavy.includes(k) && k !== "name") copy[k] = v;
  return clone(copy);
};
export const configList = (doc) => doc.configurations?.list || [{ name: "Default" }];
export const activeConfiguration = (doc) => doc.configurations?.active || "Default";
function store(doc) {
  const c = (doc.configurations ??= { active: "Default", list: [{ name: "Default" }] });
  return c;
}
function save(doc, id) {
  const c = store(doc);
  const now = c.list.find((x) => x.name === c.active);
  now.items = Object.fromEntries(doc.items.map((f) => [id(f), light(f)]));
  // Each configuration has its own DimXpert scheme.
  now.dimxpert = doc.dimxpert ? clone(doc.dimxpert) : null;
}
function load(doc, entry, id) {
  if (!entry.items) return;
  for (const f of doc.items) {
    const saved = entry.items[id(f)];
    if (!saved) {
      f.suppressed = f.hidden = true;
      continue;
    }
    for (const k of Object.keys(f)) if (!heavy.includes(k) && k !== "name") delete f[k];
    Object.assign(f, clone(saved));
  }
}
export function switchConfiguration(doc, name, id) {
  const c = store(doc);
  if (name === c.active) return;
  save(doc, id);
  c.active = name;
  const entry = c.list.find((x) => x.name === name);
  load(doc, entry, id);
  // Files from earlier versions hold one scheme for all configurations.
  if (entry.dimxpert) doc.dimxpert = clone(entry.dimxpert);
  else if (entry.dimxpert === null) delete doc.dimxpert;
  delete entry.items;
  delete entry.dimxpert;
}
export function addConfiguration(doc, name, description, id) {
  const c = store(doc);
  if (!name) throw Error("Enter a name for the configuration.");
  if (c.list.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw Error("A configuration with this name already exists.");
  save(doc, id);
  c.list.push({ name, ...(description ? { description } : {}) });
  c.active = name;
  delete doc.dimxpert;
}
export function renameConfiguration(doc, from, to) {
  const c = store(doc);
  if (!to || c.list.some((x) => x.name !== from && x.name.toLowerCase() === to.toLowerCase())) throw Error("Enter a name that is not in use.");
  c.list.find((x) => x.name === from).name = to;
  if (c.active === from) c.active = to;
}
export function deleteConfiguration(doc, name) {
  const c = store(doc);
  if (name === c.active) throw Error("Activate another configuration before deleting this one.");
  c.list = c.list.filter((x) => x.name !== name);
}
