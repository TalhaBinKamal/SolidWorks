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
export function streamParasolid({ faces, placements, bodyText }, { limit, onItem, onProgress }) {
  if (!placements.length) throw Error("No Parasolid bodies were found.");
  const uses = new Map(),
    kept = new Map(),
    warnings = [];
  for (const { body } of placements) uses.set(body, (uses.get(body) || 0) + 1);
  const bodyFaces = faces / uses.size;
  let triangles = 0,
    count = 0,
    missing = 0,
    expected = 0,
    level = QUALITY.findIndex((q) => q.perFace * faces <= limit),
    coarsest = 0;
  if (level < 0) level = QUALITY.length - 1;
  const finest = level;
  const read = (body) => {
    const { step, warnings: notes } = xtToSTEP(bodyText(body));
    const model = parseSTEP(barrelsAsSplines(step));
    const parts = model.instances.map(({ body: part, matrix }) => ({
      model: { ...model, bodies: [model.bodies[part]] },
      color: model.bodies[part].color,
      faces: model.bodies[part].faces.length,
      matrix: new Matrix4().fromArray(matrix),
    }));
    for (const note of [...notes, ...model.warnings])
      if (warnings.length < 20) warnings.push(note);
    for (const part of parts) {
      // The share of the triangles still free that this body may take.
      const left = Math.max(part.faces, faces - expected);
      const share = Math.max(2000, (3 * Math.max(0, limit - triangles) * part.faces) / left);
      const copies = uses.get(body);
      for (let at = level; ; at++) {
        part.mesh = tessellateSTEP(part.model, QUALITY[at])[0];
        if (at === QUALITY.length - 1 || (part.mesh.indices.length / 3) * copies <= share) {
          coarsest = Math.max(coarsest, at);
          break;
        }
      }
      delete part.model;
    }
    return parts;
  };
  for (const [done, { body, transforms }] of placements.entries()) {
    onProgress?.(done + 1, placements.length);
    let parts = kept.get(body);
    if (!parts) {
      try {
        parts = read(body);
      } catch (error) {
        parts = [];
        // A body of wires has no faces to show. Any other bad body must not
        // hide the good ones.
        if (!/no body with faces/.test(error.message)) {
          missing += Math.max(1, Math.round(bodyFaces));
          expected += Math.max(1, Math.round(bodyFaces));
          warnings.push(error.message);
        }
      }
    }
    const left = uses.get(body) - 1;
    uses.set(body, left);
    if (left) kept.set(body, parts);
    else kept.delete(body);
    const world = placementOf(transforms);
    for (const { mesh, color, faces: own, matrix } of parts) {
      expected += own;
      missing += mesh.failures.length;
      if (!mesh.indices.length) continue;
      triangles += mesh.indices.length / 3;
      onItem(bodyItem(mesh, world.clone().multiply(matrix), color, ++count));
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
  if (missing)
    warnings.unshift(`${missing} of ${expected} faces could not be displayed.`);
  return { items: [], warnings };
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
  const meshes = tessellateSTEP(model, QUALITY[0]);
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
