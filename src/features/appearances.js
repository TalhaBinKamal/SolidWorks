// The appearance library (Appearances, Scenes, and Decals) and the look of a body.
import { getMaterial } from "./materials";

// Amounts run from 0 to 1, as in the Illumination group of the desktop version.
const PLAIN = {
  diffuse: 1, specular: 0.4, spread: 0.5, reflection: 0,
  transparency: 0, luminous: 0, pattern: "None", scale: 1, metal: false,
};
export const FINISH_KEYS = ["diffuse", "specular", "spread", "reflection", "transparency", "luminous", "pattern", "scale"];

// Surface finishes the viewport can draw. The order matches the shader.
export const PATTERNS = [
  "None", "Wood grain", "Brushed", "Speckled", "Marble", "Brick", "Woven", "Knurled",
  "Circular mesh", "Treadplate", "Cast", "Checker", "Dimpled", "Tile", "Diamond mesh", "Sandblasted",
];

const shiny = { specular: 0.8, spread: 0.2, reflection: 0.16 };
const medium = { specular: 0.45, spread: 0.45, reflection: 0.06 };
const low = { specular: 0.15, spread: 0.8 };
const clear = { specular: 1, spread: 0.1, reflection: 0.18, transparency: 0.7 };
const mirror = { metal: true, specular: 0.9, spread: 0.15, reflection: 0.9 };
const satin = { metal: true, specular: 0.5, spread: 0.55, reflection: 0.4 };
const brushed = { ...satin, pattern: "Brushed" };
const dull = { metal: true, specular: 0.2, spread: 0.8, reflection: 0.12 };
const cast = { ...dull, pattern: "Cast" };
const glow = { luminous: 0.85, diffuse: 0.6, specular: 0.2 };

const HUES = {
  white: "#f2f2f0", cream: "#eee3c4", "light grey": "#c3c6c9", grey: "#85898d", black: "#1d1e20",
  red: "#c4161c", orange: "#e8701a", yellow: "#f0c814", green: "#1c8a3c", blue: "#1b4fb0",
  purple: "#6a2c91", pink: "#e58aa8", brown: "#6e4427",
};
const GLASS = {
  "clear glass": "#dcebea", "blue glass": "#6fa8dc", "green glass": "#6fbf8f", "brown glass": "#8a5a2b",
  "red glass": "#cf3a3a", "yellow glass": "#e5cf55", "orange glass": "#e58a35", "grey glass": "#7d868c",
};
const hues = (suffix, finish, names = Object.keys(HUES)) =>
  names.map((name) => [name + " " + suffix, HUES[name], finish]);
const metal = (name, color, extra = []) => [
  ["polished " + name, color, mirror], ["satin finish " + name, color, satin],
  ["brushed " + name, color, brushed], ["matte " + name, color, dull], ...extra,
];
const wood = (name, color) => [
  ["polished " + name, color, { ...shiny, reflection: 0.07, pattern: "Wood grain" }],
  ["satin finish " + name, color, { ...medium, reflection: 0.02, pattern: "Wood grain" }],
  ["unfinished " + name, color, { ...low, pattern: "Wood grain" }],
];
const stone = (name, color, pattern, polish = shiny) => [name, color, { ...polish, pattern }];
const primary = ["white", "black", "grey", "red", "yellow", "green", "blue"];

// folder > subfolder > [name, color, finish]
const LIBRARY = {
  Plastic: {
    "High Gloss": hues("high gloss plastic", shiny),
    "Medium Gloss": hues("medium gloss plastic", medium),
    "Low Gloss": hues("low gloss plastic", low),
    Textured: [
      ...hues("sandblasted plastic", { ...low, pattern: "Sandblasted" }, primary),
      ["knurled plastic", "#3a3c40", { ...low, pattern: "Knurled" }],
      ["dimpled plastic", "#d9dadb", { ...medium, pattern: "Dimpled" }],
      ["treadplate plastic", "#55585c", { ...medium, pattern: "Treadplate" }],
    ],
    "Clear Plastic": [
      ["clear plastic", "#e8eef0", clear],
      ...hues("clear plastic", { ...clear, transparency: 0.55 }, ["red", "orange", "yellow", "green", "blue", "purple", "brown"]),
      ["translucent plastic", "#eef0f0", { ...low, transparency: 0.35 }],
    ],
    Mesh: [
      ["circular mesh plastic", "#2f3236", { ...low, pattern: "Circular mesh" }],
      ["diamond mesh plastic", "#2f3236", { ...low, pattern: "Diamond mesh" }],
    ],
    EDM: [
      ["light EDM plastic", "#c9ccce", { ...low, pattern: "Sandblasted" }],
      ["heavy EDM plastic", "#a5a9ac", { ...low, pattern: "Cast" }],
    ],
    Composite: [
      ["carbon fiber", "#3a3d41", { ...shiny, pattern: "Woven" }],
      ["carbon fiber epoxy", "#2b2d30", { ...shiny, reflection: 0.25, pattern: "Woven" }],
      ["fiberglass", "#d9dfc9", { ...medium, pattern: "Woven" }],
      ["kevlar", "#c9a63c", { ...medium, pattern: "Woven" }],
    ],
  },
  Metal: {
    Steel: metal("steel", "#c3c8cd", [
      ["plain carbon steel", "#bfc7d0", satin], ["stainless steel", "#cfd6de", { ...satin, reflection: 0.55 }],
      ["cast carbon steel", "#9ba5b0", cast], ["cast stainless steel", "#b4bac0", cast],
      ["machined steel", "#b9bfc5", { ...brushed, scale: 1.6 }], ["sandblasted steel", "#a9aeb3", { ...dull, pattern: "Sandblasted" }],
      ["knurled steel", "#adb2b7", { ...satin, pattern: "Knurled" }], ["treadplate steel", "#b6bbc0", { ...satin, pattern: "Treadplate" }],
      ["circular mesh steel", "#a8adb2", { ...satin, pattern: "Circular mesh" }], ["diamond mesh steel", "#a8adb2", { ...satin, pattern: "Diamond mesh" }],
    ]),
    Chrome: [["chromium plate", "#e6eaee", { ...mirror, reflection: 1 }], ["black chrome", "#4a4e54", mirror], ["satin chrome", "#cdd2d7", satin]],
    Aluminum: metal("aluminum", "#d6dde5", [
      ["cast aluminum", "#bcc2c8", cast], ["sandblasted aluminum", "#c6cbd0", { ...dull, pattern: "Sandblasted" }],
      ["treadplate aluminum", "#cdd3d9", { ...satin, pattern: "Treadplate" }],
      ...[["black", "#26282b"], ["blue", "#2a58a8"], ["red", "#b3262b"], ["gold", "#caa24a"], ["green", "#2f8454"]]
        .map(([n, c]) => [n + " anodized aluminum", c, satin]),
    ]),
    Bronze: metal("bronze", "#b0803f", [["cast bronze", "#94703f", cast]]),
    Brass: metal("brass", "#d6b359", [["cast brass", "#b6994f", cast]]),
    Copper: metal("copper", "#c97c57", [["oxidized copper", "#5f9c86", { ...low, pattern: "Cast" }]]),
    Nickel: metal("nickel", "#c9c4b8"),
    Zinc: metal("zinc", "#b9c0c6", [["cast zinc", "#a3a9ae", cast]]),
    Galvanized: [["galvanized steel", "#b4bcc2", { ...dull, reflection: 0.25, pattern: "Speckled" }]],
    Magnesium: metal("magnesium", "#b8b9b8", [["cast magnesium", "#a2a3a2", cast]]),
    Iron: [["cast iron", "#6b6f73", cast], ["wrought iron", "#3f4245", cast], ["matte iron", "#7b7f83", dull], ["rusted iron", "#8a4a25", { ...low, pattern: "Cast" }]],
    Titanium: metal("titanium", "#adb4bc"),
    Tungsten: metal("tungsten", "#8f9498"),
    Lead: metal("lead", "#777c82"),
    Gold: metal("gold", "#e3b341"),
    Silver: metal("silver", "#e4e5e6"),
    Platinum: metal("platinum", "#d9d8d3"),
  },
  Painted: {
    Car: [["white", "#f2f2f0"], ["black", "#141517"], ["candy apple red", "#9c0f16"], ["metallic silver", "#b5babf"], ["metallic gray", "#5d6268"], ["metallic blue", "#1d3f7c"], ["metallic green", "#1f5a3d"], ["metallic gold", "#a98b4e"], ["sunburst yellow", "#eab30f"]]
      .map(([n, c]) => [n + " car paint", c, { ...shiny, specular: 1, reflection: 0.24 }]),
    Sprayed: hues("sprayed paint", medium),
    "Powder Coat": [["aluminum", "#a9aeb3"], ["dark", "#34373b"], ["white", "#eceded"], ["red", "#b21f24"], ["yellow", "#dfb81c"], ["blue", "#234f96"], ["green", "#2a7443"]]
      .map(([n, c]) => [n + " powder coat", c, { ...low, specular: 0.3, pattern: "Sandblasted" }]),
  },
  Rubber: {
    Matte: [["matte rubber", "#3e434a", low], ["red matte rubber", "#a32a2a", low], ["blue matte rubber", "#2c4a86", low], ["grey matte rubber", "#85898d", low]],
    Gloss: [["gloss rubber", "#26282b", medium], ["red gloss rubber", "#b02323", medium], ["blue gloss rubber", "#254c9a", medium]],
    Texture: [["tire tread rubber", "#2b2d30", { ...low, pattern: "Treadplate" }], ["knurled rubber", "#2b2d30", { ...low, pattern: "Knurled" }], ["dimpled rubber", "#33363a", { ...low, pattern: "Dimpled" }]],
  },
  Glass: {
    Gloss: [
      ...Object.entries(GLASS).map(([n, c]) => [n, c, { ...clear, transparency: n === "clear glass" ? 0.78 : 0.6 }]),
      ["reflective clear glass", "#dcebea", { ...clear, reflection: 0.45, transparency: 0.6 }],
      ["mirror", "#e9eef1", { ...mirror, reflection: 1 }],
    ],
    Textured: [
      ["frosted glass", "#e3ecec", { ...low, transparency: 0.4 }],
      ["wavy glass", "#d5e6e4", { ...clear, transparency: 0.6, pattern: "Marble" }],
      ["dimpled glass", "#d5e6e4", { ...clear, transparency: 0.55, pattern: "Dimpled" }],
    ],
    "Thick Gloss": Object.entries(GLASS).map(([n, c]) => [n.replace("glass", "thick glass"), c, { ...clear, transparency: 0.42 }]),
  },
  Lights: {
    "Neon Tube": ["white", "red", "orange", "yellow", "green", "blue", "pink"].map((n) => [n + " neon tube", HUES[n], glow]),
    LED: ["white", "red", "yellow", "green", "blue"].map((n) => [n + " LED", HUES[n], { ...glow, ...medium, transparency: 0.15 }]),
    "Area Light": [["area light", "#ffffff", { ...glow, luminous: 1 }], ["backlit LCD", "#cfe2ff", glow], ["incandescent light", "#ffe0a0", glow], ["halogen light", "#fff6df", glow], ["fluorescent light", "#eefaff", glow]],
  },
  Fabric: {
    Cotton: [["white", "#ecebe6"], ["beige", "#cdbb97"], ["blue", "#3d5d91"], ["red", "#a13237"], ["black", "#2a2b2d"]].map(([n, c]) => [n + " cotton", c, { ...low, specular: 0, pattern: "Woven" }]),
    Burlap: [["burlap", "#a98d5f", { ...low, specular: 0, pattern: "Woven", scale: 1.8 }]],
    Carpet: [["beige", "#b9a98a"], ["grey", "#7f8285"], ["blue", "#3c5078"], ["red", "#842b30"]].map(([n, c]) => [n + " carpet", c, { ...low, specular: 0, pattern: "Cast" }]),
  },
  Organic: {
    Wood: Object.entries({ ash: "#d3b98e", balsa: "#e0cba0", beech: "#cfa071", birch: "#dcc093", cedar: "#b06f43", cherry: "#9c5632", mahogany: "#6f3420", maple: "#d8b27c", oak: "#b88a52", pine: "#dcb673", rosewood: "#5a2a1d", satinwood: "#cf9b4a", spruce: "#dcc08c", teak: "#98693a", walnut: "#5f4027" })
      .flatMap(([n, c]) => wood(n, c)),
    Water: [["water", "#8fc4dc", { ...clear, transparency: 0.68 }], ["rippled water", "#6fb0cf", { ...clear, pattern: "Marble" }]],
    Miscellaneous: [["leather", "#6b4226", { ...medium, pattern: "Cast" }], ["cork", "#b98d5b", { ...low, pattern: "Speckled" }], ["paper", "#f4f1e8", { ...low, specular: 0 }], ["cardboard", "#b08a58", { ...low, specular: 0 }], ["grass", "#4f7d34", { ...low, pattern: "Cast" }], ["sand", "#d3bd8c", { ...low, pattern: "Sandblasted" }], ["skin", "#dca988", medium]],
  },
  Stone: {
    Architectural: [
      stone("polished granite", "#8d8a88", "Speckled"), stone("honed granite", "#9a9794", "Speckled", low), stone("black granite", "#35363a", "Speckled"), stone("pink granite", "#b98a80", "Speckled"),
      stone("white marble", "#e9e7e2", "Marble"), stone("green marble", "#3d6a56", "Marble"), stone("beige marble", "#d8c6a4", "Marble"), stone("black marble", "#2b2c2f", "Marble"),
      stone("sandstone", "#c6a679", "Sandblasted", low), stone("limestone", "#cfc8b6", "Cast", low), stone("slate", "#4d555c", "Cast", low), stone("concrete", "#a3a39f", "Cast", low), stone("stucco", "#ddd5c3", "Cast", low),
      stone("porcelain", "#f1f0ec", "None"), stone("terracotta", "#b5603c", "None", low),
    ],
    Brick: [stone("red brick", "#9c4a35", "Brick", low), stone("brown brick", "#7a523a", "Brick", low), stone("white brick", "#d9d5cb", "Brick", low), stone("fire brick", "#c89b62", "Brick", low)],
    Paving: [stone("paving stone", "#98948c", "Tile", low), stone("cobblestone", "#77757a", "Dimpled", low), stone("asphalt", "#3d3e40", "Speckled", low), stone("ceramic tile", "#dfe3e2", "Tile")],
  },
  Miscellaneous: {
    "Studio Materials": [["white matte", "#f4f4f4", low], ["grey matte", "#8c8c8c", low], ["black matte", "#202020", low], ["shadow catcher white", "#ffffff", { ...low, specular: 0 }]],
    Pattern: [["checker pattern", "#d0d0d0", { ...low, pattern: "Checker" }], ["tile pattern", "#cfd3d6", { ...low, pattern: "Tile" }], ["circular mesh", "#8f9498", { ...medium, pattern: "Circular mesh" }], ["diamond mesh", "#8f9498", { ...medium, pattern: "Diamond mesh" }]],
    "No Appearance": [["color", "#cad1ee", medium]],
  },
};

export const APPEARANCES = Object.entries(LIBRARY).flatMap(([folder, groups]) =>
  Object.entries(groups).flatMap(([group, rows]) =>
    rows.map(([name, color, finish]) => ({ ...PLAIN, ...finish, name, folder, group, color }))));
const byName = new Map(APPEARANCES.map((a) => [a.name, a]));
export const getAppearance = (name) => byName.get(name) || byName.get("plain carbon steel");

// The look its material gives a body, before any appearance of its own.
export function materialLook(body, doc) {
  const material = getMaterial(body.physicalMaterial || doc.material);
  const base = getAppearance(material.appearance);
  return { ...base, color: material.color || base.color };
}

// What a body looks like: its own color and appearance win over its material.
export function lookOf(body, doc) {
  const own = body.appearance, source = !own && body.sourceAppearance;
  const look = own?.name && byName.has(own.name) ? { ...byName.get(own.name) } : materialLook(body, doc);
  if (source)
    Object.assign(look, {
      metal: false, reflection: 0, pattern: "None",
      specular: +Math.min(1, source.specular * 0.3).toFixed(3),
      spread: +(1 - Math.sqrt(Math.min(1, Math.max(0, source.shininess * 0.64)))).toFixed(3),
      transparency: source.transparency || 0,
    });
  if (own?.metal != null) look.metal = own.metal;
  for (const key of FINISH_KEYS) if (own?.[key] != null) look[key] = own[key];
  if (body.color) look.color = body.color;
  // The Transparency button of the Display Pane switches it on or off.
  if (body.transparent === false) look.transparency = 0;
  else if (body.transparent && !look.transparency) look.transparency = 0.52;
  return look;
}

// Takes off a body's own look, so that its material shows again.
export function clearLook(body) {
  for (const key of ["color", "appearance", "sourceAppearance", "transparent"]) delete body[key];
}

// Color swatches of the Color group.
const shade = (h, s, l) => {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return "#" + f(0) + f(8) + f(4);
};
const wheel = (s, levels) => levels.flatMap((l) => Array.from({ length: 12 }, (_, i) => shade(i * 30, s, l)));
export const SWATCHES = {
  Standard: [...wheel(1, [0.5, 0.35, 0.75]), ...Array.from({ length: 12 }, (_, i) => shade(0, 0, i / 11))],
  Pastel: wheel(0.7, [0.9, 0.84, 0.78]),
  Light: wheel(0.85, [0.8, 0.7, 0.6]),
  Dull: wheel(0.25, [0.7, 0.55, 0.4]),
  Dark: wheel(0.8, [0.3, 0.22, 0.14]),
  Grayscale: Array.from({ length: 24 }, (_, i) => shade(0, 0, i / 23)),
};
