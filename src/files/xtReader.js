import { xtToSTEP, parseSTEP, tessellateSTEP } from "@margoengine/brep";
import { Matrix4, Matrix3, Vector3 } from "three";
import { DISK_MESH_THRESHOLD } from "./diskStore.js";
import { normalizeParasolid } from "./xtNormalize.js";

// The inner sheet of a self-crossing torus (a barrel shape) is valid STEP, but
// STEP readers mesh the outer sheet instead. Write the same surface as an exact
// rational spline: circles around the axis, and the tube's arc from pole to pole.
function barrelsAsSplines(step) {
  let next = 0;
  for (const [, id] of step.matchAll(/^#(\d+)\s*=/gm)) next = Math.max(next, +id);
  const entity = (ref) =>
    new RegExp(`^#${ref}\\s*=\\s*([^;]*);`, "m").exec(step)?.[1] ?? "";
  const refs = (text) => [...text.matchAll(/#(\d+)/g)].map((m) => m[1]);
  const numbers = (ref) =>
    /\(([^()]*)\)\s*\)\s*$/.exec(entity(ref))[1].split(",").map(Number);
  return step.replace(
    /^#(\d+)\s*=\s*DEGENERATE_TOROIDAL_SURFACE\('[^']*',\s*#(\d+),([^,]+),([^,]+),\s*\.F\.\s*\);/gm,
    (_, surface, placement, major, minor) => {
      const [c, zAxis, xAxis] = refs(entity(placement)).map(numbers);
      const z = new Vector3(...zAxis).normalize();
      const x = new Vector3(...xAxis).addScaledVector(z, -z.dot(new Vector3(...xAxis)));
      x.normalize();
      const y = new Vector3().crossVectors(z, x);
      const gap = Math.abs(Number(major)),
        radius = Number(minor);
      const pole = Math.acos(Math.min(1, gap / radius)),
        half = Math.cos(pole / 2);
      const arc = [-2, -1, 0, 1, 2].map((k) => {
        const weight = k % 2 ? half : 1,
          angle = (k * pole) / 2;
        return {
          weight,
          out: k % 2 || !k ? (radius / weight) * Math.cos(angle) - gap : 0,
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
          "B_SPLINE_SURFACE_WITH_KNOTS((3,2,2,2,3),(3,2,3),(0.,0.25,0.5,0.75,1.),(0.,0.5,1.),.UNSPECIFIED.)" +
          `GEOMETRIC_REPRESENTATION_ITEM()RATIONAL_B_SPLINE_SURFACE(${grid(weights)})` +
          "REPRESENTATION_ITEM('')SURFACE());",
      );
      return lines.join("\n");
    },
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

// From fine to coarse. The first is the usual display mesh. perFace is about
// how many triangles a face of a large model takes at each one.
const QUALITY = [
  { perFace: 330, relativeDeflection: 0.0004, angle: 0.18 },
  { perFace: 80, relativeDeflection: 0.001, angle: 0.35, maxFaceVertices: 10000 },
  { perFace: 30, relativeDeflection: 0.003, angle: 0.6, maxFaceVertices: 2000 },
  { perFace: 18, relativeDeflection: 0.01, angle: 0.8, maxFaceVertices: 1000 },
];

// For faces that fail at the detail of the rest. A thin ring, for example, can
// have an inner edge that crosses the outer one when both are drawn coarsely.
const SECOND_TRIES = [
  { relativeDeflection: 0.001, angle: 0.35, maxFaceVertices: 1000 },
  { relativeDeflection: 0.0004, angle: 0.18, maxFaceVertices: 1000 },
  { relativeDeflection: 0.0001, angle: 0.08, maxFaceVertices: 1000 },
];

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

// Meshes one body. Returns its mesh with the faces that still fail.
function meshBody(model, crossed, quality) {
  const mesh = meshSafely(model, crossed, quality)[0];
  for (const finer of SECOND_TRIES) {
    if (!mesh.failures.length) break;
    if (finer.angle > quality.angle) continue;
    const faces = mesh.failures.map((f) => f.id);
    const more = meshSafely(
      { ...model, bodies: [{ ...model.bodies[0], faces }] },
      crossed,
      finer,
    )[0];
    if (!more.indices.length) continue;
    const offset = mesh.positions.length / 3,
      first = mesh.indices.length;
    const join = (a, b) => {
      const both = new a.constructor(a.length + b.length);
      both.set(a);
      both.set(b, a.length);
      return both;
    };
    mesh.positions = join(mesh.positions, more.positions);
    mesh.normals = join(mesh.normals, more.normals);
    mesh.indices = join(mesh.indices, more.indices.map((i) => i + offset));
    mesh.faces = [...mesh.faces, ...more.faces.map((f) => ({ ...f, first: f.first + first }))];
    mesh.failures = more.failures;
  }
  return mesh;
}

// A STEP file with only the given faces of a body, for OpenCascade to try.
function stepOfFaces(step, ids) {
  const lines = new Map();
  for (const line of step.split("\n")) {
    const id = /^#(\d+)=/.exec(line)?.[1];
    if (id) lines.set(+id, line);
  }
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
  if (/crosses itself/.test(reason)) return "unsupported shapes";
  if (/cross/.test(reason)) return "crossing edges";
  if (/never defined|no bounds/.test(reason)) return "unreadable edges";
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

// Opens a large file, given its index, one body at a time, so that only the finished meshes stay
// in memory. Each goes to onItem at once. The mesh gets coarser as the number
// of triangles comes near the limit.
export function streamParasolid({ faces, placements, bodyFile }, { limit, onItem, onProgress }) {
  if (!placements.length) throw Error("No Parasolid bodies were found.");
  const uses = new Map(),
    kept = new Map(),
    warnings = [],
    causes = {};
  for (const { body } of placements) uses.set(body, (uses.get(body) || 0) + 1);
  const fail = (cause, n) => {
    causes[cause] = (causes[cause] || 0) + n;
  };
  let triangles = 0,
    count = 0,
    expected = 0,
    level = QUALITY.findIndex((q) => q.perFace * faces <= limit),
    coarsest = 0;
  if (level < 0) level = QUALITY.length - 1;
  const finest = level;
  const read = (body) => {
    const { text, faces: all } = bodyFile(body);
    const entry = { all, lost: 0, parts: [] };
    if (!all) return entry;
    let model, step, notes;
    try {
      ({ step, warnings: notes } = xtToSTEP(text));
      step = barrelsAsSplines(step);
      model = parseSTEP(step);
    } catch (error) {
      // One bad body must not hide the good ones.
      if (warnings.length < 20) warnings.push(error.message);
      return { ...entry, lost: all };
    }
    for (const note of [...notes, ...model.warnings])
      if (warnings.length < 20) warnings.push(note);
    const crossed = crossedFaces(step);
    const damaged = notes.some((note) => /left out|not built/.test(note));
    entry.lost = Math.max(0, all - model.bodies.reduce((n, b) => n + b.faces.length, 0));
    for (const [i, { body: part, matrix }] of model.instances.entries()) {
      const solid = model.bodies[part],
        one = { ...model, bodies: [solid] };
      // The share of the triangles still free that this body may take.
      const left = Math.max(solid.faces.length, faces - expected);
      const share = Math.max(2000, (3 * Math.max(0, limit - triangles) * solid.faces.length) / left);
      let mesh;
      for (let at = level; ; at++) {
        mesh = meshBody(one, crossed, QUALITY[at]);
        if (at === QUALITY.length - 1 || (mesh.indices.length / 3) * uses.get(body) <= share) {
          coarsest = Math.max(coarsest, at);
          break;
        }
      }
      // Without all of its edges a face would come out in the wrong shape.
      const again = mesh.failures.filter(
        ({ reason }) => !/never defined|knots do not/.test(reason) && !(damaged && /no bounds/.test(reason)),
      );
      entry.parts.push({
        mesh,
        color: solid.color,
        matrix: new Matrix4().fromArray(matrix),
        repair: again.length && {
          key: body + "/" + i,
          step: stepOfFaces(step, again.map((f) => f.id)),
          causes: again.map((f) => causeOf(f.reason)),
        },
        others: mesh.failures.filter((f) => !again.includes(f)).map((f) => causeOf(f.reason)),
      });
    }
    return entry;
  };
  for (const [done, { body, transforms }] of placements.entries()) {
    onProgress?.(done + 1, placements.length);
    const entry = kept.get(body) || read(body);
    const left = uses.get(body) - 1;
    uses.set(body, left);
    if (left) kept.set(body, entry);
    else kept.delete(body);
    expected += entry.all;
    if (entry.lost) fail("unsupported shapes", entry.lost);
    const world = placementOf(transforms);
    for (const { mesh, color, matrix, repair, others } of entry.parts) {
      for (const cause of others) fail(cause, 1);
      if (!mesh.indices.length && !repair) continue;
      triangles += mesh.indices.length / 3;
      const placement = world.clone().multiply(matrix);
      onItem(
        bodyItem(mesh, placement, color, ++count),
        repair ? { ...repair, matrix: placement.toArray() } : undefined,
      );
    }
    // Start the next body at the detail that keeps the whole within the limit.
    const used = triangles / limit,
      seen = expected / Math.max(faces, expected);
    if (seen > 0.02 && used > seen && level < QUALITY.length - 1) level++;
    else if (used < seen / 2 && level > finest) level--;
  }
  if (!count) throw Error("No displayable Parasolid solids or sheets. " + (warnings[0] || ""));
  if (coarsest)
    warnings.push("This is a very large file, so curved faces are shown with a coarser mesh.");
  return { items: [], warnings, causes, expected };
}

// Keep one indexed feature per placed body, including repeated instances.
export function readParasolid(bytes) {
  let step, conversionWarnings, model;
  try {
    ({ step, warnings: conversionWarnings } = xtToSTEP(bytes));
    step = barrelsAsSplines(step);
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
    step = barrelsAsSplines(step);
    model = parseSTEP(step);
  }
  let meshes = meshSafely(model, crossedFaces(step), QUALITY[0]);
  const failed = (list) => list.reduce((n, mesh) => n + mesh.failures.length, 0);
  if (failed(meshes)) {
    // The normalizer also prepares edges that the converter leaves out.
    try {
      const other = xtToSTEP(normalizeParasolid(bytes));
      const otherStep = barrelsAsSplines(other.step),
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
