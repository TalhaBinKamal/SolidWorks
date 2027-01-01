import { Matrix4 } from "three";
import { internMeshFromItem } from "./diskStore.js";

// Keep conversion off the UI thread. Terminating the worker also releases
// its schema, triangulation data and any abandoned import on cancellation.
export async function convertXT(request) {
  let worker = new Worker(new URL("./xtWorker.js", import.meta.url), {
    type: "module",
  });
  const progress = document.createElement("dialog");
  progress.textContent = request.bytes
    ? "Opening Parasolid model… "
    : "Writing Parasolid model… ";
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append(cancel);
  document.body.append(progress);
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
        worker.onmessage = ({ data }) =>
          data.error ? reject(Error(data.error)) : resolve(data);
        worker.postMessage(input, transfer);
      });
    const { result } = await run(
      request,
      request.bytes ? [request.bytes.buffer] : [],
    );
    if (!result.retry) return result;
    const { step, missing, expected, count } = result.retry;
    worker.terminate();
    let omitted = missing;
    try {
      worker = new Worker("./iges-worker.js");
      const { items, coveredFaces } = await run(
        new File([step], "preview.step"),
      );
      if (
        items.length === count &&
        coveredFaces > expected - missing &&
        coveredFaces <= expected
      ) {
        result.items = items.map((item, i) => ({
          ...item,
          format: "Parasolid",
          name: "Parasolid" + (i + 1),
        }));
        omitted = expected - coveredFaces;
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
    worker.terminate();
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
