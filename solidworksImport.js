import { Euler, Matrix4, MathUtils } from "three";

function runReader(files) {
  const progress = document.createElement("dialog");
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append("Reading SOLIDWORKS components… ", cancel);
  const worker = new Worker(new URL("./solidworksWorker.js", import.meta.url), {
    type: "module",
  });
  document.body.append(progress);
  let timer;
  return new Promise((resolve, reject) => {
    progress.showModal();
    cancel.onclick = progress.oncancel = () =>
      reject(new DOMException("Cancelled", "AbortError"));
    timer = setTimeout(
      () =>
        reject(
          Error(
            "Assembly import timed out. Try a smaller subassembly or a STEP export.",
          ),
        ),
      120000,
    );
    worker.onerror = () =>
      reject(
        Error("Cannot start the SOLIDWORKS reader. Reload and try again."),
      );
    worker.onmessage = ({ data }) =>
      data.error ? reject(Error(data.error)) : resolve(data.result);
    worker.postMessage(files);
  }).finally(() => {
    clearTimeout(timer);
    progress.remove();
    worker.terminate();
  });
}

// Store positions in local millimeters and retain each occurrence's pose so
// Move Component, explode, measure and project save use the normal model path.
export function solidWorksDocument({ name, assembly, items, warnings }) {
  const cache = new Map();
  const format = assembly ? "SLDASM" : "SLDPRT";
  const features = items.map(({ name, mesh, style, sourceMatrix, hidden }) => {
    const m = sourceMatrix
      ? new Matrix4().fromArray(sourceMatrix)
      : new Matrix4();
    const mirror = m.determinant() < 0;
    if (mirror) m.scale({ x: -1, y: 1, z: 1 });
    const rotation = new Euler().setFromRotationMatrix(m, "ZYX");
    const key = cache.get(mesh) || {};
    if (!key[mirror]) {
      const { positions, normals, indices } = mesh;
      const scale = (v, i) => (mirror && i % 3 === 0 ? -v : v);
      const large = positions.length > 3000;
      const posArr = large
        ? new Float32Array(positions.length)
        : new Array(positions.length);
      for (let i = 0; i < positions.length; i++)
        posArr[i] = scale(positions[i], i) * 1000;
      const normArr = large
        ? new Float32Array(normals.length)
        : new Array(normals.length);
      for (let i = 0; i < normals.length; i++)
        normArr[i] = scale(normals[i], i);
      const idxArr = large ? new Uint32Array(indices) : Array.from(indices);
      if (mirror) {
        for (let i = 0; i < idxArr.length; i += 3) {
          const tmp = idxArr[i];
          idxArr[i] = idxArr[i + 1];
          idxArr[i + 1] = tmp;
        }
      }
      key[mirror] = { positions: posArr, normals: normArr, indices: idxArr };
      cache.set(mesh, key);
    }
    const [rx, ry, rz] = rotation.toArray().slice(0, 3).map(MathUtils.radToDeg);
    const [x, y, z] = m.elements.slice(12);
    return {
      type: "Imported",
      name,
      format,
      ...key[mirror],
      faceEnds: mesh.faceEnds,
      ...(style && {
        color: style.color,
        sourceAppearance: style,
        transparent: style.transparency > 0,
      }),
      x,
      y,
      z,
      rx,
      ry,
      rz,
      hidden,
    };
  });
  const summary =
    "Opened " +
    name +
    " with " +
    features.length +
    " cached mesh" +
    (features.length === 1 ? "" : "es") +
    ".";
  return {
    kind: "document",
    format: "SOLIDWORKS",
    doc: {
      docType: assembly ? "Assembly" : "Part",
      name,
      items: features,
      material: "Unspecified",
      customProps: {
        Description: "Imported SOLIDWORKS display geometry",
        PartNo: name,
      },
    },
    summary,
    warning: [
      summary,
      ...warnings,
      "Physical material is unspecified. Assign a material before relying on mass estimates. This preview uses saved display triangles. Measurements are approximate. Native features and mates are unavailable. Verify the model before use.",
    ].join(" "),
  };
}

export async function openSolidWorks(files) {
  return solidWorksDocument(await runReader(files));
}
