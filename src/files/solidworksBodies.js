// The exact Parasolid bodies saved in a SOLIDWORKS part, per configuration.
// They show a part whose display mesh was not saved or is of another
// configuration.
import { explode, framedBlocks } from "./solidworksContainer.js";
import { readParasolid } from "./xtReader.js";

const latin = new TextDecoder("latin1");
const kindOf = (b) => latin.decode(b.subarray(0, 120));
const isBody = (b) =>
  /TRANSMIT FILE/.test(kindOf(b)) && !/\(deltas\)/.test(kindOf(b));

// Releases 2004 and older store a size, then imploded data.
function oldBlocks(data) {
  for (const start of [0, 1, 4, 5]) {
    const block = explode(data.subarray(start));
    if (block && isBody(block)) return [block];
  }
  return [];
}

// Each imported body is a framed block. The word 14 bytes before it is 1 for
// a body that a later feature replaced or that belongs to a suppressed one.
function importedBlocks(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  return framedBlocks(data, (at) => at < 14 || view.getUint32(at - 14, true) !== 1);
}

// { name, id, active } of every configuration, from the saved manifest.
export function configurationsOf(streams) {
  const stream = streams.find((s) => s.name === "swXmlContents/Features");
  const xml = new TextDecoder().decode(stream?.read() ?? new Uint8Array());
  return [...xml.matchAll(/<swConfiguration\s[^>]*>/g)].map(([tag]) => {
    const value = (key) =>
      (new RegExp(`\\s${key}="([^"]*)"`).exec(tag)?.[1] ?? "")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
    return {
      name: value("swName"),
      id: Number(value("swID")),
      active: value("swMostRecentConfiguration") === "YES",
      stale: value("swConfigurationNeedsUpdate") === "YES",
    };
  });
}

// SOLIDWORKS' own saved volume in mm3, when written with enough digits to use.
function savedVolume(streams, id) {
  const stream = streams.find((s) => s.name === "docProps/ISolidWorksInformation.xml");
  const text = new TextDecoder().decode(stream?.read() ?? new Uint8Array());
  const values = new RegExp(`"SW-MassProp-Config-${id}"[^>]*>\\s*<vt:lpstr>([^<]*)`)
    .exec(text)?.[1]
    .split(",");
  const volume = values?.[3]?.trim();
  const digits = volume?.split(".")[1]?.length ?? 0;
  return Number(volume) > 1000 * 10 ** -digits ? Number(volume) * 1e9 : null;
}

export function meshVolume({ positions: p, indices }) {
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3,
      b = indices[i + 1] * 3,
      c = indices[i + 2] * 3;
    sum +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return sum / 6;
}

// Reads the bodies of one configuration. Returns meshes in metres like the
// display meshes, { empty: true } for a part that has no body, or null when
// the file holds no readable bodies for it.
export function exactBodies(streams, id) {
  const named = (pattern) =>
    streams.filter((s) => pattern.test(s.name)).map((s) => s.read()).filter(Boolean);
  const blocks = [];
  let found = false,
    empty = false,
    failed = 0;
  for (const data of named(new RegExp(`(^|/)Config-${id}-Partition$`))) {
    found = true;
    const framed = framedBlocks(data).filter(isBody);
    blocks.push(...(framed.length ? framed.slice(0, 1) : oldBlocks(data)));
  }
  if (!blocks.length)
    for (const data of named(new RegExp(`(^|/)Config-${id}-Body$`))) {
      found = true;
      blocks.push(...oldBlocks(data));
    }
  for (const data of named(new RegExp(`(^|/)Config-${id}-FeatureBodies/LocalBodies$`)))
    blocks.push(...importedBlocks(data));
  if (!found && !blocks.length) return null;

  const meshes = [],
    retries = [];
  for (const block of blocks) {
    let result;
    try {
      result = readParasolid(block);
    } catch (error) {
      if (/no body with faces/i.test(error.message)) empty = true;
      else failed++;
      continue;
    }
    const added = result.items.map(({ positions, normals, indices, faceEnds, color }) => ({
      positions: Float32Array.from(positions, (v) => v / 1000),
      normals: Float32Array.from(normals),
      indices: Uint32Array.from(indices),
      faceEnds,
      exact: true,
      ...(color && { appearance: { color, transparency: 0 } }),
    }));
    meshes.push(...added);
    if (result.retry) retries.push({ ...result.retry, meshes: added });
  }
  if (!meshes.length && !retries.length)
    return !failed && empty ? { empty: true } : null;
  const expected = savedVolume(streams, id);
  const volume = meshes.reduce((sum, m) => sum + meshVolume(m), 0) * 1e9;
  return {
    meshes,
    retries,
    failed,
    doubtful:
      !retries.length && expected != null && Math.abs(volume / expected - 1) > 0.02,
  };
}
