import { xtToSTEP, parseSTEP, tessellateSTEP } from "@margoengine/brep";
import { Matrix4, Matrix3, Vector3 } from "three";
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

// XT and the reader's world transforms use metres. Model space uses mm.
// Keep one indexed feature per placed body, including repeated instances.
// Above this size a file gets a coarser display mesh, so that it opens in
// minutes and within a browser's memory. Above the second one (of the STEP
// text) OpenCascade cannot take the model in for a second try.
const LARGE_FILE = 20e6,
  LARGEST_RETRY = 40e6;

export function readParasolid(bytes, onProgress) {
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
  const large = bytes.length > LARGE_FILE;
  const quality = large
    ? { relativeDeflection: 0.001, angle: 0.35 }
    : { relativeDeflection: 0.0004, angle: 0.18 };
  // One body at a time, kept only while an instance still needs it.
  const uses = new Map(),
    meshes = new Map();
  for (const { body } of model.instances)
    uses.set(body, (uses.get(body) || 0) + 1);
  const meshOf = (body) => {
    const mesh =
      meshes.get(body) ||
      tessellateSTEP({ ...model, bodies: [model.bodies[body]] }, quality)[0];
    const left = uses.get(body) - 1;
    uses.set(body, left);
    if (left) meshes.set(body, mesh);
    else meshes.delete(body);
    return mesh;
  };
  const items = [];
  const warnings = [...conversionWarnings, ...model.warnings];
  if (large)
    warnings.push("This is a very large file, so curved faces are shown with a coarser mesh.");
  let missing = 0,
    expected = 0,
    done = 0;
  for (const { body, matrix } of model.instances) {
    onProgress?.(++done, model.instances.length);
    const mesh = meshOf(body);
    expected += model.bodies[body].faces.length;
    missing += mesh.failures.length;
    if (!mesh.indices.length) continue;
    const placement = new Matrix4().fromArray(matrix);
    const normalMatrix = new Matrix3().getNormalMatrix(placement);
    const positions = [],
      normals = [],
      indices = Array.from(mesh.indices);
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
    const color = model.bodies[body].color;
    const item = {
      type: "Imported",
      name: "Parasolid" + (items.length + 1),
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
    items.push(item);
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
