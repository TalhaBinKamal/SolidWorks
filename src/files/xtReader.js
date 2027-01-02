import { xtToSTEP, parseSTEP, tessellateSTEP } from "@margoengine/brep";
import { Matrix4, Matrix3, Vector3 } from "three";
import { DISK_MESH_THRESHOLD } from "./diskStore.js";
import { normalizeParasolid } from "./xtNormalize.js";
import { QUALITY } from "./xtStream.js";

// A torus that crosses itself has an inner sheet (a barrel) and an outer one (an
// apple). STEP readers mesh the outer sheet for both, and can show more of it than
// the face has. Write either as an exact rational spline: circles around the axis,
// and the tube's arc from pole to pole. An apple with an edge through its pole
// stays, because such a face would come out as the rest of the apple.
function barrelsAsSplines(step) {
  let next = 0;
  for (const [, id] of step.matchAll(/^#(\d+)\s*=/gm)) next = Math.max(next, +id);
  const entity = (ref) =>
    new RegExp(`^#${ref}\\s*=\\s*([^;]*);`, "m").exec(step)?.[1] ?? "";
  const refs = (text) => [...text.matchAll(/#(\d+)/g)].map((m) => m[1]);
  const numbers = (ref) =>
    /\(([^()]*)\)\s*\)\s*$/.exec(entity(ref))[1].split(",").map(Number);
  let corners;
  const touches = (centre, axis, height) => {
    corners ||= Array.from(step.matchAll(/^#\d+=VERTEX_POINT\('',#(\d+)\)/gm), (m) => new Vector3(...numbers(m[1])));
    return [-height, height].some((h) => {
      const pole = centre.clone().addScaledVector(axis, h);
      return corners.some((corner) => corner.distanceTo(pole) < 1e-3 * Math.abs(height) + 1e-7);
    });
  };
  return step.replace(
    /^#(\d+)\s*=\s*DEGENERATE_TOROIDAL_SURFACE\('[^']*',\s*#(\d+),([^,]+),([^,]+),\s*\.([TF])\.\s*\);/gm,
    (text, surface, placement, major, minor, outer) => {
      const [c, zAxis, xAxis] = refs(entity(placement)).map(numbers);
      const z = new Vector3(...zAxis).normalize();
      const x = new Vector3(...xAxis).addScaledVector(z, -z.dot(new Vector3(...xAxis)));
      x.normalize();
      const y = new Vector3().crossVectors(z, x);
      const gap = Math.abs(Number(major)),
        radius = Number(minor);
      const inner = Math.acos(Math.min(1, gap / radius)),
        pole = outer === "T" ? Math.PI - inner : inner,
        shift = outer === "T" ? gap : -gap,
        half = Math.cos(pole / 4);
      if (outer === "T" && touches(new Vector3(...c), z, radius * Math.sin(pole))) return text;
      const arc = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => {
        const weight = k % 2 ? half : 1,
          angle = (k * pole) / 4;
        return {
          weight,
          out: Math.abs(k) < 4 ? (radius / weight) * Math.cos(angle) + shift : 0,
          up: (radius / weight) * Math.sin(angle),
        };
      });
      const lines = [];
      const points = [],
        weights = [];
      for (let k = 0; k <= 8; k++) {
        const corner = k % 2 ? Math.SQRT1_2 : 1,
          angle = ((k % 8) * Math.PI) / 4;
        points.push(
          arc.map(({ out, up }) => {
            const p = new Vector3(...c)
              .addScaledVector(x, (out / corner) * Math.cos(angle))
              .addScaledVector(y, (out / corner) * Math.sin(angle))
              .addScaledVector(z, up);
            const text = p.toArray().map((v) => v.toExponential(15).toUpperCase());
            lines.push(`#${++next}=CARTESIAN_POINT('',(${text.join(",")}));`);
            return "#" + next;
          }),
        );
        weights.push(arc.map((a) => (a.weight * corner).toFixed(16)));
      }
      const grid = (rows) => "(" + rows.map((row) => `(${row.join(",")})`).join(",") + ")";
      lines.push(
        `#${surface}=(BOUNDED_SURFACE()B_SPLINE_SURFACE(2,2,${grid(points)},.UNSPECIFIED.,.T.,.F.,.F.)` +
          "B_SPLINE_SURFACE_WITH_KNOTS((3,2,2,2,3),(3,2,2,2,3),(0.,0.25,0.5,0.75,1.),(0.,0.25,0.5,0.75,1.),.UNSPECIFIED.)" +
          `GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_SURFACE(${grid(weights)})` +
          "REPRESENTATION_ITEM('')SURFACE());",
      );
      return lines.join("\n");
    },
  );
}

// The converter calls every spline open. A reader sees for itself that one closes
// when its end knots are repeated, but not when the spline is periodic: the
// first points then come again at the end. An edge round such a surface can
// only be followed across its seam when the surface is known to close.
export function markClosed(step) {
  let points;
  const same = (a, b) => {
    points ||= new Map(
      Array.from(step.matchAll(/^#(\d+)=CARTESIAN_POINT\('',\(([^)]*)\)\);$/gm), (m) => [
        m[1],
        m[2].split(",").map(Number),
      ]),
    );
    const [p, q] = [points.get(a.slice(1)), points.get(b.slice(1))];
    return p && q && p.every((x, k) => Math.abs(x - q[k]) < 1e-9);
  };
  const closes = (rows, degree, mults) => {
    mults = mults.split(",").map(Number);
    if (mults[0] > degree) return false;
    // The knot where the range starts, and how many rows of points go round.
    let i = 0;
    for (let sum = mults[0]; sum <= degree; sum += mults[i]) i++;
    const again = Math.max(1, degree + 1 - mults[i]),
      from = rows.length - again;
    if (from < again) return false;
    for (let k = 0; k < again; k++)
      if (!rows[k].every((point, j) => same(point, rows[from + k][j]))) return false;
    return true;
  };
  const flag = (yes) => (yes ? ".T." : ".F.");
  return step
    .replace(
      /B_SPLINE_SURFACE(?:_WITH_KNOTS\('',|\()(\d+),(\d+),\(\((#[^.]*)\)\),\.UNSPECIFIED\.,\.F\.,\.F\.,\.F\.(?:,|\)B_SPLINE_SURFACE_WITH_KNOTS\()\(([\d,]*)\),\(([\d,]*)\)/g,
      (text, u, v, grid, uMults, vMults) => {
        const rows = grid.split("),(").map((row) => row.split(","));
        const uCloses = closes(rows, +u, uMults),
          vCloses = closes(rows[0].map((_, j) => rows.map((row) => row[j])), +v, vMults);
        return uCloses || vCloses
          ? text.replace(".F.,.F.,.F.", `${flag(uCloses)},${flag(vCloses)},.F.`)
          : text;
      },
    )
    .replace(
      /B_SPLINE_CURVE(?:_WITH_KNOTS\('',|\()(\d+),\((#[^.]*)\),\.UNSPECIFIED\.,\.F\.,\.F\.(?:,|\)B_SPLINE_CURVE_WITH_KNOTS\()\(([\d,]*)\)/g,
      (text, degree, list, mults) =>
        closes(list.split(",").map((point) => [point]), +degree, mults)
          ? text.replace(".F.,.F.", ".T.,.F.")
          : text,
    );
}

// Above this size (of the STEP text) OpenCascade cannot take a model in for a
// second try.
const LARGEST_RETRY = 40e6;

// A placed body as an imported feature. XT and the reader's world transforms
// use metres. Model space uses mm.
function bodyItem(mesh, placement, color, number) {
  const normalMatrix = new Matrix3().getNormalMatrix(placement);
  // Small meshes are saved as plain JSON, large ones as binary data.
  const large = mesh.positions.length > DISK_MESH_THRESHOLD;
  const positions = large ? new Float32Array(mesh.positions.length) : [],
    normals = large ? new Float32Array(mesh.normals.length) : [],
    indices = large ? new Uint32Array(mesh.indices) : Array.from(mesh.indices);
  const v = new Vector3();
  for (let i = 0; i < mesh.positions.length; i += 3) {
    v.fromArray(mesh.positions, i)
      .multiplyScalar(mesh.unit)
      .applyMatrix4(placement)
      .multiplyScalar(1000);
    if (!Number.isFinite(v.lengthSq()))
      throw Error("Invalid Parasolid vertex coordinates.");
    v.toArray(positions, i);
    v.fromArray(mesh.normals, i)
      .applyNormalMatrix(normalMatrix)
      .toArray(normals, i);
  }
  if (placement.determinant() < 0) {
    for (let i = 0; i < indices.length; i += 3)
      [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
  }
  const item = {
    type: "Imported",
    name: "Parasolid" + number,
    format: "Parasolid",
    positions,
    indices,
    normals,
  };
  // Margo counts index entries. Store exclusive triangle ends so the
  // original CAD faces survive project saves and viewport transforms.
  const ranges = mesh.faces.filter((f) => f.count > 0);
  if (
    ranges.every(
      (f, i) =>
        f.first === (i ? ranges[i - 1].first + ranges[i - 1].count : 0),
    )
  )
    item.faceEnds = ranges.map((f) => (f.first + f.count) / 3);
  if (color)
    item.color =
      "#" +
      color
        .slice(0, 3)
        .map((c) =>
          Math.round(255 * c)
            .toString(16)
            .padStart(2, "0"),
        )
        .join("");
  return item;
}


// For faces that fail at the detail of the rest. A thin ring, for example, can
// have an inner edge that crosses the outer one when both are drawn coarsely.
const SECOND_TRIES = [
  { relativeDeflection: 0.001, angle: 0.35, maxFaceVertices: 1000 },
  { relativeDeflection: 0.0004, angle: 0.18, maxFaceVertices: 1000 },
  { relativeDeflection: 0.0001, angle: 0.08, maxFaceVertices: 1000 },
];

// Takes out the faces that refer to something the converter could not make, such
// as the curve of an edge. Looking for it again for every such face would take
// minutes in a large body. Returns what each of them lacks: "edge" or "surface".
const LISTS =
  /^(CLOSED_SHELL|OPEN_SHELL|ADVANCED_BREP_SHAPE_REPRESENTATION|MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION)\(/;
export function dropBrokenFaces(step) {
  const known = new Set(Array.from(step.matchAll(/^#(\d+)=/gm), (m) => m[1]));
  const users = new Map(),
    broken = [];
  const lines = step.split("\n");
  let missing = false;
  for (const [, to] of step.matchAll(/#(\d+)/g))
    if (!known.has(to)) {
      missing = true;
      break;
    }
  if (!missing) return { step, broken };
  const at = new Map(),
    gone = new Map();
  for (const [i, line] of lines.entries()) {
    const own = /^#(\d+)=/.exec(line)?.[1];
    if (!own) continue;
    at.set(own, i);
    for (const [, to] of line.slice(own.length + 2).matchAll(/#(\d+)/g)) {
      if (!users.has(to)) users.set(to, []);
      users.get(to).push(own);
      if (!known.has(to)) gone.set(to, "");
    }
  }
  const pending = [...gone.keys()];
  const trim = new Set();
  while (pending.length) {
    const id = pending.pop();
    for (const user of users.get(id) || []) {
      if (gone.has(user)) continue;
      const text = lines[at.get(user)].slice(user.length + 2);
      if (LISTS.test(text)) {
        trim.add(user);
        continue;
      }
      if (text.startsWith("ADVANCED_FACE("))
        broken.push(known.has(id) ? "edge" : "surface");
      gone.set(user, "");
      pending.push(user);
    }
    // A list whose last part went away goes too.
    if (!pending.length)
      for (const list of trim) {
        if (gone.has(list)) continue;
        const text = lines[at.get(list)].slice(list.length + 2);
        const parts = Array.from(text.slice(0, text.indexOf(")")).matchAll(/#(\d+)/g), (m) => m[1]);
        // A representation also lists its axes.
        const left = parts.filter((part) => !gone.has(part)).length;
        if (left > (text.startsWith("ADVANCED_BREP") ? 1 : 0)) continue;
        gone.set(list, "");
        pending.push(list);
      }
  }
  for (const id of gone.keys()) if (at.has(id)) lines[at.get(id)] = "";
  for (const id of trim)
    if (!gone.has(id))
      lines[at.get(id)] = lines[at.get(id)].replace(/\(((?:#\d+,?)+)\)/, (_, list) =>
        `(${list.split(",").filter((ref) => !gone.has(ref.slice(1))).join(",")})`,
      );
  return { step: lines.filter(Boolean).join("\n") + "\n", broken };
}

// Faces on a torus that crosses itself, near a sphere, can be meshed with far
// more of the surface than they have. Leave them for OpenCascade.
function crossedFaces(step) {
  const surfaces = new Set(
    Array.from(step.matchAll(/^#(\d+)=DEGENERATE_TOROIDAL_SURFACE\(/gm), (m) => m[1]),
  );
  const faces = new Set();
  if (surfaces.size)
    for (const [, face, surface] of step.matchAll(/^#(\d+)=ADVANCED_FACE\('[^']*',\([^)]*\),#(\d+),/gm))
      if (surfaces.has(surface)) faces.add(+face);
  return faces;
}
function meshSafely(model, crossed, quality) {
  const bodies = model.bodies.map((body) => ({
    ...body,
    faces: body.faces.filter((face) => !crossed.has(face)),
  }));
  const meshes = tessellateSTEP({ ...model, bodies }, quality);
  for (const [i, { faces }] of model.bodies.entries())
    for (const id of faces)
      if (crossed.has(id)) meshes[i].failures.push({ id, reason: "a surface that crosses itself" });
  return meshes;
}

const joined = (a, b) => {
  const both = new a.constructor(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
};
function addMesh(mesh, more) {
  const offset = mesh.positions.length / 3,
    first = mesh.indices.length;
  mesh.positions = joined(mesh.positions, more.positions);
  mesh.normals = joined(mesh.normals, more.normals);
  mesh.indices = joined(mesh.indices, more.indices.map((i) => i + offset));
  mesh.faces = [...mesh.faces, ...more.faces.map((f) => ({ ...f, first: f.first + first }))];
}

// Meshes one body. Returns its mesh with the faces that still fail.
function meshBody(model, crossed, quality) {
  const mesh = meshSafely(model, crossed, quality)[0];
  // Finer tries of a hard face can take long. OpenCascade gets it after this.
  const until = Date.now() + 1500;
  for (const finer of SECOND_TRIES) {
    if (!mesh.failures.length || Date.now() > until) break;
    if (finer.angle > quality.angle) continue;
    const faces = mesh.failures.map((f) => f.id);
    const more = meshSafely(
      { ...model, bodies: [{ ...model.bodies[0], faces }] },
      crossed,
      finer,
    )[0];
    if (!more.indices.length) continue;
    addMesh(mesh, more);
    mesh.failures = more.failures;
  }
  // The detail follows the size of what is meshed, so a tiny face of a large body
  // can come down to a line. Mesh such faces one by one.
  const still = [];
  for (const failure of mesh.failures) {
    const one =
      /distinct point/.test(failure.reason) &&
      meshSafely({ ...model, bodies: [{ ...model.bodies[0], faces: [failure.id] }] }, crossed, SECOND_TRIES[1])[0];
    if (one && one.indices.length) addMesh(mesh, one);
    else still.push(failure);
  }
  mesh.failures = still;
  return mesh;
}

function linesOf(step) {
  const lines = new Map();
  for (const line of step.split("\n")) {
    const id = /^#(\d+)=/.exec(line)?.[1];
    if (id) lines.set(+id, line);
  }
  return lines;
}
// A STEP file with only the given faces of a body, for OpenCascade to try.
function stepOfFaces(step, lines, ids) {
  const keep = new Set(),
    pending = [...ids];
  // The converter writes the units and the product in these first entities.
  for (let id = 1; id < 15; id++) pending.push(id);
  while (pending.length) {
    const id = pending.pop();
    if (keep.has(id) || !lines.has(id)) continue;
    keep.add(id);
    const line = lines.get(id);
    for (const [, to] of line.slice(line.indexOf("=")).matchAll(/#(\d+)/g)) pending.push(+to);
  }
  let next = 0;
  for (const id of lines.keys()) next = Math.max(next, id + 1);
  return [
    step.slice(0, step.indexOf("DATA;")) + "DATA;",
    ...[...keep].sort((a, b) => a - b).map((id) => lines.get(id)),
    `#${next}=OPEN_SHELL('',(${ids.map((id) => "#" + id)}));`,
    `#${next + 1}=SHELL_BASED_SURFACE_MODEL('',(#${next}));`,
    `#${next + 2}=MANIFOLD_SURFACE_SHAPE_REPRESENTATION('',(#${next + 1},#12),#10);`,
    `#${next + 3}=SHAPE_REPRESENTATION_RELATIONSHIP('','',#13,#${next + 2});`,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

// Why a face failed, in the words shown to the user.
function causeOf(reason) {
  if (/crosses itself/.test(reason)) return "surfaces that cross themselves";
  if (/cross/.test(reason)) return "crossing edges";
  if (/no bounds/.test(reason)) return "faces without edges";
  if (/no point|NaN|finite/.test(reason)) return "points that cannot be calculated";
  if (/wraps round/.test(reason)) return "edges that do not close";
  return "unsupported shapes";
}

// The matrix of a chain of Parasolid transforms, in metres.
function placementOf(transforms) {
  const matrix = new Matrix4();
  for (const { rotation_matrix: r, translation_vector: t, scale } of transforms) {
    const z = new Vector3(r[2], r[5], r[8]).normalize(),
      x = new Vector3(r[0], r[3], r[6]);
    x.addScaledVector(z, -x.dot(z)).normalize();
    const local = new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z);
    if (t) local.setPosition(new Vector3(...t).multiplyScalar(scale || 1));
    matrix.multiply(local);
  }
  return matrix;
}

// What the converter says about the edges and surfaces it left out, without
// their numbers, so that equal notes can be counted.
const kindOf = (note) =>
  note
    .replace(/^.*?#\d+: /, "")
    .replace(/; export (it|the part) again.*$/, "")
    .replace(/it passes [^)]*/, (list) => list.split("; ")[0])
    .replace(/#?-?\d+(\.\d+)?(e-?\d+)?/gi, "N")
    .slice(0, 120);

// What the notes say that a second try can mend. See prepareBody.
function fixesIn(notes) {
  const fixes = { gaps: [], fillets: [], edges: [] };
  for (const note of notes) {
    const [, number, what] = /#(\d+): (tolerant edge not built|tolerant edge whose fins|rolling-ball blend)/.exec(note) || [];
    if (!number) continue;
    if (what === "rolling-ball blend") fixes.fillets.push(+number);
    else if (what === "tolerant edge whose fins") fixes.edges.push(+number);
    else {
      const gap = Math.min(...Array.from(note.matchAll(/passes ([\d.e+-]+) m from/g), (m) => +m[1]));
      if (gap < Infinity) fixes.gaps.push([+number, gap * 1.01]);
    }
  }
  return fixes;
}

// Meshes the file of one body. Coarser levels of detail follow while it takes
// more than its share of triangles. Returns the placed copies of each part.
export function readBody({ text, faces, notes = [] }, { level, share, copies }) {
  const entry = { lost: {}, notes: {}, warnings: [], fixes: undefined, level, triangles: 0, parts: [] };
  const lose = (cause, n = 1) => {
    if (n > 0) entry.lost[cause] = (entry.lost[cause] || 0) + n * copies.length;
  };
  if (!faces) return entry;
  const note = (text, n = 1) => (entry.notes[kindOf(text)] = (entry.notes[kindOf(text)] || 0) + n);
  notes.forEach((text) => note(text));
  let model, step, lines, damaged;
  try {
    const made = xtToSTEP(text);
    entry.fixes = fixesIn(made.warnings);
    damaged = made.warnings.some((note) => /left out|not built/.test(note));
    const { step: whole, broken } = dropBrokenFaces(made.step);
    step = markClosed(barrelsAsSplines(whole));
    for (const what of broken) lose(what === "edge" ? "unreadable edges" : "unreadable surfaces");
    made.warnings.forEach((text) => note(text));
    faces -= broken.length;
    model = parseSTEP(step);
    entry.warnings.push(...model.warnings.slice(0, 20));
  } catch (error) {
    // One bad body must not hide the good ones.
    entry.warnings.push(error.message);
    // Count its faces, so that the cause of many missing ones comes first.
    note("body not read: " + error.message, faces);
    lose("in bodies that cannot be read", faces);
    return entry;
  }
  const crossed = crossedFaces(step);
  lose("left out by the converter", faces - model.bodies.reduce((n, b) => n + b.faces.length, 0));
  for (const [i, { body, matrix }] of model.instances.entries()) {
    const solid = model.bodies[body],
      one = { ...model, bodies: [solid] };
    const most = Math.max(2000, (share * solid.faces.length) / faces);
    let mesh;
    for (let at = level; ; at++) {
      mesh = meshBody(one, crossed, QUALITY[at]);
      if (at === QUALITY.length - 1 || (mesh.indices.length / 3) * copies.length <= most) {
        entry.level = Math.max(entry.level, at);
        break;
      }
    }
    // Without all of its edges a face would come out in the wrong shape.
    const again = mesh.failures.filter(
      ({ reason }) => !/knots do not/.test(reason) && !(damaged && /no bounds/.test(reason)),
    );
    for (const { reason } of mesh.failures)
      if (causeOf(reason) === "unsupported shapes") note("face not drawn: " + reason);
    for (const { id, reason } of mesh.failures)
      if (!again.some((f) => f.id === id)) lose(causeOf(reason));
    if (!mesh.indices.length && !again.length) continue;
    entry.triangles += (mesh.indices.length / 3) * copies.length;
    if (again.length) lines ||= linesOf(step);
    const local = new Matrix4().fromArray(matrix);
    const repair = again.length && {
      part: i,
      step: stepOfFaces(step, lines, again.map((f) => f.id)),
      causes: again.map((f) => causeOf(f.reason)),
    };
    for (const { place, transforms } of copies) {
      const placement = placementOf(transforms).multiply(local);
      entry.parts.push({
        place,
        item: bodyItem(mesh, placement, solid.color, ""),
        repair: repair ? { ...repair, matrix: placement.toArray() } : undefined,
      });
    }
  }
  return entry;
}

// Keep one indexed feature per placed body, including repeated instances.
export function readParasolid(bytes) {
  let step, conversionWarnings, model;
  try {
    ({ step, warnings: conversionWarnings } = xtToSTEP(bytes));
    step = markClosed(barrelsAsSplines(step));
    model = parseSTEP(step);
    if (!model.instances.length) throw Error("No Parasolid bodies parsed directly");
  } catch (directError) {
    let normalized;
    try {
      normalized = normalizeParasolid(bytes);
    } catch {
      throw directError;
    }
    // The file itself was read, so an error from here on is the useful one.
    ({ step, warnings: conversionWarnings } = xtToSTEP(normalized));
    step = markClosed(barrelsAsSplines(step));
    model = parseSTEP(step);
  }
  let meshes = meshSafely(model, crossedFaces(step), QUALITY[0]);
  const failed = (list) => list.reduce((n, mesh) => n + mesh.failures.length, 0);
  if (failed(meshes)) {
    // The normalizer also prepares edges that the converter leaves out.
    try {
      const other = xtToSTEP(normalizeParasolid(bytes));
      const otherStep = markClosed(barrelsAsSplines(other.step)),
        otherModel = parseSTEP(otherStep);
      const otherMeshes = meshSafely(otherModel, crossedFaces(otherStep), QUALITY[0]);
      if (otherModel.instances.length === model.instances.length && failed(otherMeshes) < failed(meshes)) {
        meshes = otherMeshes;
        model = otherModel;
        step = otherStep;
        conversionWarnings = other.warnings;
      }
    } catch {
      // Keep the first reading.
    }
  }
  const items = [];
  const warnings = [...conversionWarnings, ...model.warnings];
  let missing = 0,
    expected = 0;
  for (const { body, matrix } of model.instances) {
    const mesh = meshes[body];
    expected += model.bodies[body].faces.length;
    missing += mesh.failures.length;
    if (!mesh.indices.length) continue;
    const placement = new Matrix4().fromArray(matrix);
    items.push(bodyItem(mesh, placement, model.bodies[body].color, items.length + 1));
  }
  // Retry crossed trimming boundaries with the independent OCCT mesher.
  if (missing && step.length > LARGEST_RETRY && items.length)
    warnings.unshift(
      `${missing} of ${expected} faces could not be displayed.`,
    );
  else if (missing)
    return {
      items,
      warnings,
      retry: { step, missing, expected, count: model.instances.length },
    };
  if (!items.length)
    throw Error(
      "No displayable Parasolid solids or sheets. " +
        (warnings[0] || "Check that the file contains a complete 3D model."),
    );
  return { items, warnings };
}
