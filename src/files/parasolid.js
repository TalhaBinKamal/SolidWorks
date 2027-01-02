import { Matrix4 } from "three";
import { internMeshFromItem } from "./diskStore.js";
import { missingFaces, repairFaces } from "./xtRepair.js";
import { streamParasolid } from "./xtStream.js";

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
// memory, long before one on a computer does, so it also gets fewer workers.
// room is how much Parasolid text they may hold together, and repairText how
// much STEP text may wait for a repair.
const touch = () => typeof navigator !== "undefined" && navigator.maxTouchPoints > 1;
const streaming = () => {
  const cores = (navigator.hardwareConcurrency || 4) - 1;
  return touch()
    ? { size: 8e6, limit: 1.5e6, lanes: Math.min(3, cores), room: 12e6, repairText: 40e6, repairLanes: 2 }
    : { size: 20e6, limit: 5e6, lanes: Math.min(6, cores), room: 60e6, repairText: 100e6, repairLanes: 3 };
};
// How long all repairs together may take, and one of them.
const REPAIR_TIME = 90e3,
  REPAIR_TIME_EACH = 10e3;

const newReader = () => new Worker(new URL("./xtWorker.js", import.meta.url), { type: "module" });
const newKernel = () => new Worker("./iges-worker.js");

// Asks a worker for one answer.
const ask = (worker, input, transfer = []) =>
  new Promise((resolve, reject) => {
    worker.onerror = () =>
      reject(Error("Could not run the Parasolid converter. Reload the app and try again."));
    worker.onmessage = ({ data }) => (data.error ? reject(Error(data.error)) : resolve(data));
    worker.postMessage(input, transfer);
  });

// Reads a large file with one worker that holds it and several that mesh its
// bodies, and then repairs faces with OpenCascade.
async function convertLarge(source, index, { start, stop, show }) {
  const { lanes, repairLanes, repairText, limit, room } = streaming();
  const streamed = [],
    repairs = [],
    sent = new Set(),
    idle = Array.from({ length: Math.max(1, lanes) }, () => start(newReader()));
  const readers = [...idle];
  let waiting = Promise.resolve(),
    space = repairText;
  // The worker with the file answers one question at a time.
  const bodyFile = (body, fixes) => {
    const answer = waiting.then(() => ask(source, { job: "bodyFile", body, fixes }));
    waiting = answer.catch(() => {});
    return answer;
  };
  const read = async (file, how) => {
    const reader = idle.pop();
    try {
      return await ask(reader, { job: "read", file, how }, [file.text.buffer]);
    } finally {
      idle.push(reader);
    }
  };
  const { causes, expected, warnings } = await streamParasolid(
    { ...index, bodyFile },
    {
      limit,
      read,
      room,
      lanes: readers.length,
      onItem(item, repair, place) {
        streamed.push({ item, place });
        if (!repair) return;
        // Copies of a body share its failed faces, so keep them once.
        const keep = !sent.has(repair.key) && repair.step.length <= space;
        if (keep) {
          space -= repair.step.length;
          sent.add(repair.key);
        } else delete repair.step;
        repairs.push({ ...repair, item });
      },
      onProgress: (done, total) => show(`Opening Parasolid model… body ${done} of ${total} `),
    },
  );
  for (const worker of [source, ...readers]) stop(worker);
  const kernels = Array(repairLanes).fill(null);
  const left = await repairFaces(
    repairs,
    async (step, lane) => {
      const kernel = (kernels[lane] ||= start(newKernel()));
      let timer;
      try {
        return await Promise.race([
          ask(kernel, {
            file: new File([step], "faces.step"),
            mesh: { linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.003, angularDeflection: 0.5 },
          }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error("This body takes too long.")), REPAIR_TIME_EACH);
          }),
        ]);
      } catch (error) {
        // A kernel that stopped or still runs cannot take the next body.
        stop(kernel);
        kernels[lane] = null;
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    {
      lanes: repairLanes,
      until: Date.now() + REPAIR_TIME,
      onProgress: (done, total) => show(`Repairing faces… body ${done} of ${total} `),
    },
  );
  for (const [cause, n] of Object.entries(left)) causes[cause] = (causes[cause] || 0) + n;
  const note = missingFaces(causes, expected);
  if (note) warnings.unshift([note, ...warnings.filter((text) => text.startsWith("Details:"))].join(" "));
  const items = streamed
    .filter(({ item }) => item.indices.length)
    .sort((a, b) => a.place - b.place)
    .map(({ item }) => item);
  items.forEach((item, i) => (item.name = "Parasolid" + (i + 1)));
  return { items, warnings };
}

// Keep conversion off the UI thread. Terminating the workers also releases
// their schema, triangulation data and any abandoned import on cancellation.
export async function convertXT(request) {
  const workers = new Set();
  const start = (worker) => {
    workers.add(worker);
    return worker;
  };
  const stop = (worker) => {
    worker.terminate();
    workers.delete(worker);
  };
  const progress = document.createElement("dialog");
  const status = document.createElement("span");
  status.textContent = request.bytes ? "Opening Parasolid model… " : "Writing Parasolid model… ";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append(status, cancel);
  document.body.append(progress);
  const cancelled = new Promise((_, reject) => {
    cancel.onclick = progress.oncancel = () => reject(new DOMException("Cancelled", "AbortError"));
  });
  const convert = async () => {
    const { bytes, bodies } = request;
    const reader = start(newReader());
    if (!bytes) return (await ask(reader, { job: "write", bodies })).result;
    const { result, index } = await ask(
      reader,
      { job: "open", bytes, large: bytes.length > streaming().size },
      [bytes.buffer],
    );
    if (index)
      return convertLarge(reader, index, { start, stop, show: (text) => (status.textContent = text) });
    if (!result.retry) return result;
    const { step, missing, expected } = result.retry;
    stop(reader);
    let omitted = missing;
    try {
      const made = await ask(start(newKernel()), new File([step], "preview.step"));
      const left = facesMissing(result.retry, made);
      if (left !== null) {
        result.items = made.items.map((item, i) => ({
          ...item,
          format: "Parasolid",
          name: "Parasolid" + (i + 1),
        }));
        omitted = left;
      }
    } catch {
      // The original tessellation is still usable as a partial preview.
    }
    if (!result.items.length) throw Error("No displayable Parasolid faces were found.");
    if (omitted) result.warnings.unshift(`${omitted} of ${expected} faces could not be displayed.`);
    return { items: result.items, warnings: result.warnings };
  };
  try {
    progress.showModal();
    return await Promise.race([convert(), cancelled]);
  } finally {
    for (const worker of workers) worker.terminate();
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
