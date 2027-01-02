// A separate worker per import releases the CAD kernel's memory on completion.
let loading;
function loadKernel() {
  importScripts("./iges/occt-import-js.js");
  return occtimportjs({
    locateFile: (name) => new URL("./iges/" + name, self.location.href).href,
  });
}
self.onmessage = async ({ data }) => {
  try {
    const { file, mesh = {} } = data instanceof Blob ? { file: data } : data;
    const kernel = await (loading ||= loadKernel());
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = String(file.name || "").toLowerCase();
    const result = /\.st(?:ep|p)$/i.test(name)
      ? kernel.ReadStepFile(bytes, { linearUnit: "millimeter", ...mesh })
      : /\.br(?:ep|p)$/i.test(name)
        ? kernel.ReadBrepFile(bytes, { linearUnit: "millimeter" })
        : kernel.ReadIgesFile(bytes, { linearUnit: "millimeter" });
    const items = [];
    for (const mesh of result.meshes || []) {
      const positions = mesh.attributes.position.array;
      const indices = mesh.index.array;
      if (!positions.length || !indices.length) continue;
      const item = {
        type: "Imported",
        name: mesh.name || "Imported" + (items.length + 1),
        positions,
        indices,
      };
      // OpenCascade supplies inclusive triangle ranges for each CAD face.
      const faces = (mesh.brep_faces || []).filter((f) => f.last >= f.first);
      if (faces.every((f, i) => f.first === (i ? faces[i - 1].last + 1 : 0)))
        item.faceEnds = faces.map((f) => f.last + 1);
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
    const coveredFaces = (result.meshes || []).reduce(
      (sum, mesh) =>
        sum +
        (mesh.brep_faces || []).filter((face) => face.last >= face.first)
          .length,
      0,
    );
    self.postMessage({ items, coveredFaces });
  } catch {
    self.postMessage({
      error:
        "OpenCascade CAD import failed. Check your connection and try a valid STEP, IGES, or BREP model.",
    });
  }
};
