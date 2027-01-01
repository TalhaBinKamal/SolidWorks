// Sketch profiles have no physical material until they become bodies.
export function modelMaterial(doc) {
  let name;
  for (const item of doc.items || []) {
    if (item.type === "Sketch" && !item.depth && !item.revolve) continue;
    const current = item.physicalMaterial || doc.material;
    if (name && current !== name) return "Mixed materials";
    name = current;
  }
  return name || doc.material;
}
