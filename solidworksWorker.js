import { readSolidWorks } from "./solidworksReader.js";

self.onmessage = async ({ data: files }) => {
  try {
    if (files.reduce((sum, f) => sum + f.size, 0) > 512 * 1024 * 1024)
      throw Error(
        "Selection exceeds 512 MiB. Try the top-level assembly alone.",
      );
    const inputs = [];
    for (const file of files)
      inputs.push({
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    const result = readSolidWorks(inputs);
    const transfers = new Set();
    for (const { mesh } of result.items) {
      for (const array of [mesh.positions, mesh.normals, mesh.indices])
        transfers.add(array.buffer);
    }
    self.postMessage({ result }, [...transfers]);
  } catch (error) {
    self.postMessage({
      error:
        error.message ||
        "Could not open the saved SOLIDWORKS display geometry. Try a STEP export.",
    });
  }
};
