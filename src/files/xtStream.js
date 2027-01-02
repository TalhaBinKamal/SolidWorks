// From fine to coarse. The first is the usual display mesh. perFace is about
// how many triangles a face of a large model takes at each one.
export const QUALITY = [
  { perFace: 330, relativeDeflection: 0.0004, angle: 0.18 },
  { perFace: 80, relativeDeflection: 0.001, angle: 0.35, maxFaceVertices: 10000 },
  { perFace: 30, relativeDeflection: 0.003, angle: 0.6, maxFaceVertices: 2000 },
  { perFace: 18, relativeDeflection: 0.01, angle: 0.8, maxFaceVertices: 1000 },
];

// Opens a large file, given its index, one body at a time, so that only the
// finished meshes stay in memory. bodyFile and read, which
// meshes one file, may work elsewhere, on as
// many bodies at once as there are lanes, while the texts of those bodies stay
// under room. Each finished mesh goes to onItem. The mesh gets coarser as the
// number of triangles comes near the limit.
// How many faces of a body a reading did not show.
const missed = ({ lost, parts }) =>
  Object.values(lost).reduce((a, b) => a + b, 0) +
  parts.reduce((n, { repair }) => n + (repair?.causes.length || 0), 0);

export async function streamParasolid(
  { faces, placements, bodyFile },
  { limit, onItem, onProgress, read, lanes = 1, room = Infinity },
) {
  if (!placements.length) throw Error("No Parasolid bodies were found.");
  const copies = new Map(),
    warnings = [],
    causes = {},
    notes = {};
  for (const [place, { body, transforms }] of placements.entries()) {
    if (!copies.has(body)) copies.set(body, []);
    copies.get(body).push({ place, transforms });
  }
  let triangles = 0,
    count = 0,
    done = 0,
    expected = 0,
    begun = 0,
    busy = 0,
    level = QUALITY.findIndex((q) => q.perFace * faces <= limit),
    coarsest = 0;
  if (level < 0) level = QUALITY.length - 1;
  const finest = level;
  const add = (to, from) => {
    for (const [key, n] of Object.entries(from)) to[key] = (to[key] || 0) + n;
  };
  const open = async (body, uses) => {
    let file = await bodyFile(body);
    const size = file.text.length;
    while (busy && busy + size > room) await new Promise((resolve) => waiting.push(resolve));
    busy += size;
    try {
      const all = file.faces * uses.length;
      // The share of the triangles still free that this body may take.
      const left = Math.max(all, faces - begun);
      begun += all;
      const how = {
        level,
        share: (3 * Math.max(0, limit - triangles) * all) / Math.max(1, left),
        copies: uses,
      };
      let entry = await read(file, how),
        best = entry;
      // The converter says what it could not follow. Try those another way, as
      // long as that is something new.
      const fixes = { gaps: [], fillets: [], edges: [] };
      const seen = new Set();
      const ways = file.fillets ? ["ball", "tube"] : [];
      for (let tries = 0; tries < 7 && entry.fixes; tries++) {
        const before = seen.size;
        for (const [kind, list] of Object.entries(entry.fixes))
          for (const fix of list) {
            const key = kind + [fix].flat()[0];
            if (!seen.has(key)) seen.add(key), fixes[kind].push(fix);
          }
        // With nothing new, make every fillet of the body another way.
        if (seen.size === before || tries > 4) {
          if (!missed(best) || !ways.length) break;
          fixes.all = ways.shift();
        }
        file = await bodyFile(body, fixes);
        entry = await read(file, how);
        // A later try can also do worse, and even fail as a whole.
        if (missed(entry) < missed(best) || (fixes.all !== "tube" && missed(entry) === missed(best))) best = entry;
        else for (const [note, n] of Object.entries(entry.notes)) best.notes[note] ||= n;
      }
      // Only what explains a missing face is worth telling.
      if (!missed(best)) best.notes = {};
      return { ...best, all };
    } finally {
      busy -= size;
      for (const resolve of waiting.splice(0)) resolve();
    }
  };
  const waiting = [];
  const queue = [...copies];
  const lane = async () => {
    for (let next; (next = queue.shift()); ) {
      const [body, uses] = next;
      const entry = await open(body, uses);
      expected += entry.all;
      triangles += entry.triangles;
      coarsest = Math.max(coarsest, entry.level);
      add(causes, entry.lost);
      add(notes, entry.notes);
      for (const note of entry.warnings) if (warnings.length < 20) warnings.push(note);
      for (const { place, item, repair } of entry.parts) {
        count++;
        onItem(item, repair && { ...repair, key: body + "/" + repair.part }, place);
      }
      done += uses.length;
      onProgress?.(done, placements.length);
      // Start the next body at the detail that keeps the whole within the limit.
      const used = triangles / limit,
        seen = expected / Math.max(faces, expected);
      if (seen > 0.02 && used > seen && level < QUALITY.length - 1) level++;
      else if (used < seen / 2 && level > finest) level--;
    }
  };
  await Promise.all(Array.from({ length: lanes }, lane));
  if (!count) throw Error("No displayable Parasolid solids or sheets. " + (warnings[0] || Object.keys(notes)[0] || ""));
  if (coarsest)
    warnings.push("This is a very large file, so curved faces are shown with a coarser mesh.");
  const list = Object.entries(notes).sort((a, b) => b[1] - a[1]);
  if (list.length)
    warnings.unshift("Details: " + list.slice(0, 10).map(([note, n]) => `${n} × ${note}`).join("; ") + ".");
  return { warnings, causes, expected };
}
