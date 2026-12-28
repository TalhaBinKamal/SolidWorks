// A separate worker per import releases the CAD kernel's memory on completion.
self.onmessage = async ({ data: file }) => {
  try {
    importScripts("./iges/occt-import-js.js");
    const kernel = await occtimportjs({
      locateFile: (name) => new URL("./iges/" + name, self.location.href).href,
    });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = kernel.ReadIgesFile(bytes, { linearUnit: "millimeter" });
    const items = [];
    for (const mesh of result.meshes || []) {
      const positions = mesh.attributes.position.array;
      const indices = mesh.index.array;
      if (!positions.length || !indices.length) continue;
      const item = {
        type: "Imported",
        name: "Imported" + (items.length + 1),
        positions,
        indices,
      };
      if (mesh.attributes.normal) item.normals = mesh.attributes.normal.array;
      if (mesh.color)
        item.color =
          "#" +
          mesh.color
            .slice(0, 3)
            .map((v) =>
              Math.round(255 * v)
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
      items.push(item);
    }
    self.postMessage({ items });
  } catch {
    self.postMessage({
      error:
        "IGES import failed. Check your connection and try a valid IGES model.",
    });
  }
};
