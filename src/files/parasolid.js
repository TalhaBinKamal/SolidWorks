import { Matrix4 } from "three";
import { internMeshFromItem } from "./diskStore.js";
import { missingFaces, repairFaces } from "./xtRepair.js";

// Whether a mesh encloses a volume: every edge has a partner that runs back.
function isClosed({ positions, indices }) {
  const names = new Map(), edges = new Map();
  const at = (i) => {
    const key = [0, 1, 2].map((k) => Math.round(positions[i * 3 + k] * 1e4)).join();
    if (!names.has(key)) names.set(key, names.size);
    return names.get(key);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [at(indices[i]), at(indices[i + 1]), at(indices[i + 2])];
    if (a === b || b === c || a === c) continue;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(p, q) + "," + Math.max(p, q);
      edges.set(key, (edges.get(key) || 0) + (p < q ? 1 : -1));
    }
  }
  return edges.size > 0 && [...edges.values()].every((n) => !n);
}
// How many faces are still missing in OpenCascade's version of a body, or null
// if it is no better. It can split a round face in two, so the number of faces
// only tells something while it is below the expected one.
export function facesMissing({ missing, expected, count }, { items, coveredFaces }) {
  if (items.length !== count) return null;
  if (items.every(isClosed)) return 0;
  return coveredFaces > expected - missing && coveredFaces <= expected ? expected - coveredFaces : null;
}

// Files above this size are read one body at a time, with at most this many
// triangles in all. A browser on a tablet reloads the page when it runs out of
// memory, long before one on a computer does. repairText is how much STEP text
// may wait for a repair, and repairTime how long all repairs may take.
const touch = () => typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;
const streaming = () =>
  touch() ? { size: 8e6, limit: 1.5e6, repairText: 40e6 } : { size: 20e6, limit: 5e6, repairText: 100e6 };

const REPAIR_TIME = 180e3,
  REPAIR_TIME_EACH = 20e3;

// Keep conversion off the UI thread. Terminating the worker also releases
// its schema, triangulation data and any abandoned import on cancellation.
export async function convertXT(request) {
  let worker = new Worker(new URL("./xtWorker.js", import.meta.url), {
    type: "module",
  });
  const progress = document.createElement("dialog");
  const status = document.createElement("span");
  status.textContent = request.bytes
    ? "Opening Parasolid model… "
    : "Writing Parasolid model… ";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append(status, cancel);
  document.body.append(progress);
  const streamed = [],
    repairs = [];
  const { size, ...limits } = streaming();
  if (request.bytes?.length > size) request = { ...request, ...limits };
  try {
    progress.showModal();
    const run = (input, transfer = []) =>
      new Promise((resolve, reject) => {
        cancel.onclick = progress.oncancel = () =>
          reject(new DOMException("Cancelled", "AbortError"));
        worker.onerror = () =>
          reject(
            Error(
              "Could not run the Parasolid converter. Reload the app and try again.",
            ),
          );
        worker.onmessage = ({ data }) => {
          if (data.item) {
            streamed.push(data.item);
            if (data.repair) repairs.push({ ...data.repair, item: data.item });
          } else if (data.progress)
            status.textContent = `Opening Parasolid model… body ${data.progress.done} of ${data.progress.total} `;
          else if (data.error) reject(Error(data.error));
          else resolve(data);
        };
        worker.postMessage(input, transfer);
      });
    const { result } = await run(
      request,
      request.bytes ? [request.bytes.buffer] : [],
    );
    if (result.causes) {
      worker.terminate();
      worker = null;
      const left = await repairFaces(
        repairs,
        async (step) => {
          worker ||= new Worker("./iges-worker.js");
          let timer;
          try {
            return await Promise.race([
              run({
                file: new File([step], "faces.step"),
                mesh: { linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.003, angularDeflection: 0.5 },
              }),
              new Promise((_, reject) => {
                timer = setTimeout(() => reject(Error("This body takes too long.")), REPAIR_TIME_EACH);
              }),
            ]);
          } catch (error) {
            // A kernel that stopped or still runs cannot take the next body.
            worker.terminate();
            worker = null;
            throw error;
          } finally {
            clearTimeout(timer);
          }
        },
        {
          until: Date.now() + REPAIR_TIME,
          onProgress: (done, total) => {
            status.textContent = `Repairing faces… body ${done} of ${total} `;
          },
        },
      );
      for (const [cause, n] of Object.entries(left))
        result.causes[cause] = (result.causes[cause] || 0) + n;
      const note = missingFaces(result.causes, result.expected);
      if (note) result.warnings.unshift(note);
      const items = streamed.filter((item) => item.indices.length);
      items.forEach((item, i) => (item.name = "Parasolid" + (i + 1)));
      return { items, warnings: result.warnings };
    }
    if (!result.retry) return result;
    const { step, missing, expected } = result.retry;
    worker.terminate();
    let omitted = missing;
    try {
      worker = new Worker("./iges-worker.js");
      const made = await run(new File([step], "preview.step"));
      const left = facesMissing(result.retry, made);
      if (left !== null) {
        result.items = made.items.map((item, i) => ({
          ...item,
          format: "Parasolid",
          name: "Parasolid" + (i + 1),
        }));
        omitted = left;
      }
    } catch (error) {
      if (error.name === "AbortError") throw error;
      // The original tessellation is still usable as a partial preview.
    }
    if (!result.items.length)
      throw Error("No displayable Parasolid faces were found.");
    if (omitted)
      result.warnings.unshift(
        `${omitted} of ${expected} faces could not be displayed.`,
      );
    return { items: result.items, warnings: result.warnings };
  } finally {
    worker?.terminate();
    progress.remove();
  }
}

// Keep the exact curves and topology for unedited Save As in this session.
// A project loaded from JSON cannot supply this cache or spoof a source file.
// Imported position/index/normal arrays are immutable in the feature model.
const sources = new WeakMap();
export function legacyXT(doc) {
  return sources.get(doc.items)?.legacy === true;
}

export function rememberXT(items, file, legacy) {
  for (const item of items) internMeshFromItem(item);
  sources.set(items, {
    legacy,
    file,
    snapshot: items.map((item) => ({ ...item })),
  });
}

export function originalXT(doc, meshes) {
  const source = sources.get(doc.items);
  if (
    !source ||
    source.snapshot.length !== doc.items.length ||
    meshes.length !== doc.items.length
  )
    return null;
  const identity = new Matrix4();
  for (const [i, item] of doc.items.entries()) {
    const snapshot = source.snapshot[i];
    if (
      Object.keys(item).length !== Object.keys(snapshot).length ||
      !Object.keys(snapshot).every((key) => item[key] === snapshot[key])
    )
      return null;
    meshes[i].updateMatrixWorld(true);
    if (!meshes[i].matrixWorld.equals(identity)) return null;
  }
  return source.file;
}
