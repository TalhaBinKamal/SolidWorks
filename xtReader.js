import { xtToSTEP, parseSTEP, tessellateSTEP } from "@margoengine/brep";
import { Matrix4, Matrix3, Vector3 } from "three";
import { normalizeParasolid } from "./xtNormalize.js";

// XT and the reader's world transforms use metres. Model space uses mm.
// Keep one indexed feature per placed body, including repeated instances.
export function readParasolid(bytes) {
  let step, conversionWarnings, model;
  try {
    ({ step, warnings: conversionWarnings } = xtToSTEP(bytes));
    model = parseSTEP(step);
    if (!model.instances.length) throw Error("No Parasolid bodies parsed directly");
  } catch (directError) {
    try {
      const normalized = normalizeParasolid(bytes);
      ({ step, warnings: conversionWarnings } = xtToSTEP(normalized));
      model = parseSTEP(step);
    } catch {
      throw directError;
    }
  }
  const meshes = tessellateSTEP(model, {
    relativeDeflection: 0.0004,
    angle: 0.18,
  });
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
  if (missing)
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
