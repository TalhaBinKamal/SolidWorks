// The material library, and the material of a whole document.
export const MATERIALS = [
  {
    name: "Plain Carbon Steel",
    category: "Steel",
    density: 7.8,
    color: "#bfc7d0",
    specular: 0x626b75,
    shininess: 46,
  },
  {
    name: "AISI 304",
    category: "Steel",
    density: 8.0,
    color: "#cfd6de",
    specular: 0x85909e,
    shininess: 72,
  },
  {
    name: "Cast Carbon Steel",
    category: "Steel",
    density: 7.8,
    color: "#9ba5b0",
    specular: 0x3b424a,
    shininess: 22,
  },
  {
    name: "6061 Alloy",
    category: "Aluminum Alloys",
    density: 2.7,
    color: "#d6dde5",
    specular: 0x909aa6,
    shininess: 68,
  },
  {
    name: "Brass",
    category: "Copper Alloys",
    density: 8.5,
    color: "#d6b359",
    specular: 0x967c35,
    shininess: 78,
  },
  {
    name: "Copper",
    category: "Copper Alloys",
    density: 8.9,
    color: "#c97c57",
    specular: 0x8f563a,
    shininess: 64,
  },
  {
    name: "Titanium",
    category: "Other Metals",
    density: 4.5,
    color: "#adb4bc",
    specular: 0x6d747d,
    shininess: 54,
  },
  {
    name: "ABS",
    category: "Plastics",
    density: 1.02,
    color: "#e6e8eb",
    specular: 0x454545,
    shininess: 35,
  },
  {
    name: "Acrylic (Medium-high impact)",
    category: "Plastics",
    density: 1.2,
    color: "#5b92cc",
    specular: 0x7098c4,
    shininess: 85,
  },
  {
    name: "Matte Rubber",
    category: "Rubber",
    density: 1.15,
    color: "#3e434a",
    specular: 0x1a1c1f,
    shininess: 8,
  },
];

export const getMaterial = (name) =>
  MATERIALS.find((m) => m.name === name) || MATERIALS[0];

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
