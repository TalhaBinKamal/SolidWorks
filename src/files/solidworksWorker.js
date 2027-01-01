import { readSolidWorks } from "./solidworksReader.js";

// files: [{ name, file }], with the one to open first when top is set.
self.onmessage = async ({ data: { files, top } }) => {
  try {
    if (files.reduce((sum, f) => sum + f.file.size, 0) > 512 * 1024 * 1024)
      throw Error(
        "Selection exceeds 512 MiB. Try the top-level assembly alone.",
      );
    const inputs = [];
    for (const { name, file } of files)
      inputs.push({ name, bytes: new Uint8Array(await file.arrayBuffer()) });
    const result = readSolidWorks(inputs, { top });
    const transfers = new Set();
    for (const mesh of [
      ...result.items.map((item) => item.mesh),
      ...result.retries.flatMap((retry) => retry.meshes),
    ])
      for (const array of [mesh.positions, mesh.normals, mesh.indices])
        transfers.add(array.buffer);
    self.postMessage({ result }, [...transfers]);
  } catch (error) {
    self.postMessage({
      error:
        error.message ||
        "Could not open this SOLIDWORKS file. Try a STEP export.",
    });
  }
};
