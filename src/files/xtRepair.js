// Adds the faces that the Parasolid reader could not mesh, as OpenCascade
// reads them from a small STEP file for each body.
import { Box3, Matrix4, Vector3 } from "three";
import { DISK_MESH_THRESHOLD } from "./diskStore.js";

const join = (a, b, Kind) => {
  if (!Kind) return [...a, ...b];
  const both = new Kind(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
};

function volume(positions, indices) {
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    a.fromArray(positions, indices[i] * 3);
    b.fromArray(positions, indices[i + 1] * 3);
    c.fromArray(positions, indices[i + 2] * 3);
    sum += a.dot(b.cross(c));
  }
  return sum;
}

// Joins new faces, in the body's own millimetres, to a placed body. Returns
// false when they cannot belong to it.
function addFaces(item, meshes, matrix) {
  const placement = new Matrix4().fromArray(matrix);
  const origin = new Vector3().setFromMatrixPosition(placement).multiplyScalar(1000);
  placement.setPosition(origin);
  const positions = [],
    normals = [],
    indices = [],
    ends = [];
  const v = new Vector3();
  for (const mesh of meshes) {
    const from = positions.length / 3,
      first = indices.length / 3;
    if (mesh.normals?.length !== mesh.positions.length) return false;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      v.fromArray(mesh.positions, i).applyMatrix4(placement).toArray(positions, positions.length);
      v.fromArray(mesh.normals, i).transformDirection(placement).toArray(normals, normals.length);
    }
    for (const i of mesh.indices) indices.push(from + i);
    for (const end of mesh.faceEnds || [mesh.indices.length / 3]) ends.push(first + end);
  }
  if (!indices.length || !positions.every(Number.isFinite)) return false;
  // A surface that lost its edges runs far past the body.
  if (item.positions.length) {
    const body = new Box3().setFromArray(item.positions);
    body.expandByScalar(body.getSize(v).length());
    if (!body.containsBox(new Box3().setFromArray(positions))) return false;
  }
  // A solid whose only faces come from here must not be inside out.
  if (!item.indices.length && volume(positions, indices) < 0) {
    for (let i = 0; i < indices.length; i += 3)
      [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
    for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
  }
  const offset = item.positions.length / 3,
    triangles = item.indices.length / 3;
  const large = item.positions.length + positions.length > DISK_MESH_THRESHOLD;
  item.positions = join(item.positions, positions, large && Float32Array);
  item.normals = join(item.normals, normals, large && Float32Array);
  item.indices = join(item.indices, indices.map((i) => i + offset), large && Uint32Array);
  if (item.faceEnds || !triangles)
    item.faceEnds = [...(item.faceEnds || []), ...ends.map((end) => end + triangles)];
  return true;
}

// The faces in the text of a repair.
const LIST = /OPEN_SHELL\('',\(([#\d,]+)\)\)/;

// Works through the repairs, each { item, key, step, causes, matrix }. Copies of
// a body share a key, and only the first has the STEP text. readStep gives the
// meshes of a text, and is told which lane asks. Returns the causes of the faces that are still missing.
export async function repairFaces(repairs, readStep, { until = Infinity, lanes = 1, onProgress } = {}) {
  const left = {},
    bodies = new Map();
  for (const repair of repairs) {
    if (!bodies.has(repair.key)) bodies.set(repair.key, []);
    bodies.get(repair.key).push(repair);
  }
  const queue = [...bodies.values()].map((copies) => {
    const step = copies.find((repair) => repair.step)?.step;
    return { copies, step, causes: copies[0].causes, ids: LIST.exec(step || "")?.[1].split(",") };
  });
  let done = 0;
  const miss = (cause, n = 1) => (left[cause] = (left[cause] || 0) + n);
  const work = async (_, lane) => {
    for (let one; (one = queue.shift()); ) {
      const { copies, step, causes, ids } = one;
      onProgress?.(Math.min(++done, bodies.size), bodies.size);
      if (!step || Date.now() >= until) {
        miss(step ? "not repaired in time" : "too large to repair", causes.length * copies.length);
        continue;
      }
      let made;
      try {
        made = await readStep(step, lane);
      } catch {
        // Tried again in halves, or missing.
      }
      const added = copies.map(({ item, matrix }) => !!made?.items.length && addFaces(item, made.items, matrix));
      // One bad face must not take the others along. Try each half, after the
      // other bodies.
      if (!added.includes(true) && ids?.length === causes.length && ids.length > 1) {
        const half = ids.length >> 1;
        for (const range of [[0, half], [half]]) {
          const some = ids.slice(...range);
          queue.push({
            copies,
            step: step.replace(LIST, `OPEN_SHELL('',(${some.join(",")}))`),
            causes: causes.slice(...range),
            ids: some,
          });
        }
        continue;
      }
      for (const yes of added) for (const cause of causes.slice(yes ? made.coveredFaces : 0)) miss(cause);
    }
  };
  await Promise.all(Array.from({ length: lanes }, work));
  return left;
}

// What to tell the user about faces that are still missing, or nothing.
export function missingFaces(causes, expected) {
  const list = Object.entries(causes).sort((a, b) => b[1] - a[1]);
  const missing = list.reduce((n, [, count]) => n + count, 0);
  if (!missing) return "";
  return `${missing} of ${expected} faces could not be displayed (${list.map(([cause, n]) => `${cause}: ${n}`).join(", ")}).`;
}
