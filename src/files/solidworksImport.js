// Opens native SOLIDWORKS files: parts, assemblies, drawings and templates.
import { Euler, Matrix4, MathUtils } from "three";
import { facesMissing } from "./parasolid.js";

// OpenCascade shapes the faces that the first reader could not. The arrays are
// replaced in place, because several components can share one mesh.
async function completeBodies(result, run) {
  for (const retry of result.retries) {
    const { step, missing, expected, count, meshes } = retry;
    let omitted = missing;
    try {
      const body = await run(new File([step], "body.step")), { items } = body;
      const left = facesMissing(retry, body);
      if (left !== null && (meshes.length === count || !result.assembly)) {
        omitted = left;
        const made = items.map((item) => ({
          positions: Float32Array.from(item.positions, (v) => v / 1000),
          normals: Float32Array.from(item.normals || []),
          indices: Uint32Array.from(item.indices),
          faceEnds: item.faceEnds,
          exact: true,
        }));
        if (meshes.length === count) meshes.forEach((mesh, i) => Object.assign(mesh, made[i]));
        else {
          result.items = result.items.filter((item) => !meshes.includes(item.mesh));
          made.forEach((mesh, i) => result.items.push({ name: `${result.name}-${i + 1}`, mesh }));
        }
      }
    } catch (error) {
      if (error.name === "AbortError") throw error;
      // What the first reader made is still shown, with the warning below.
    }
    if (omitted) result.warnings.unshift(`${omitted} of ${expected} faces of a body could not be shown. The shape is incomplete.`);
  }
  if (!result.items.length && result.retries.length) throw Error("No displayable faces were found in this file. Save it as STEP (.step) in SOLIDWORKS.");
  return result;
}

function runReader(files, top) {
  const progress = document.createElement("dialog");
  const cancel = document.createElement("button");
  cancel.textContent = "Cancel";
  progress.append("Reading SOLIDWORKS file… ", cancel);
  let worker = new Worker(new URL("./solidworksWorker.js", import.meta.url), {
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
            "Opening this file took too long. Try a smaller subassembly or a STEP export.",
          ),
        ),
      180000,
    );
    const run = (input) =>
      new Promise((done, fail) => {
        worker.onerror = () =>
          fail(Error("Cannot start the SOLIDWORKS reader. Reload and try again."));
        worker.onmessage = ({ data }) => (data.error ? fail(Error(data.error)) : done(data));
        worker.postMessage(input);
      });
    run({ files: files.map((file) => ({ file, name: file.path || file.webkitRelativePath || file.name })), top })
      .then(async ({ result }) => {
        if (!result.retries.length) return result;
        worker.terminate();
        worker = new Worker("./iges-worker.js");
        return completeBodies(result, run);
      })
      .then(resolve, reject);
  }).finally(() => {
    clearTimeout(timer);
    progress.remove();
    worker.terminate();
  });
}

// Store positions in local millimeters and retain each occurrence's pose so
// Move Component, explode, measure and project save use the normal model path.
export function solidWorksDocument({ name, assembly, items, warnings, drawing, sheets, views, empty, missing }) {
  if (drawing)
    return {
      kind: "document",
      format: "SOLIDWORKS",
      doc: { docType: "Drawing", name, items: [], drawing, customProps: { Description: "Imported SOLIDWORKS drawing", PartNo: name } },
      summary: `Opened ${name} · ${sheets} sheet${sheets === 1 ? "" : "s"} · ${views} view${views === 1 ? "" : "s"}`,
      warning: warnings.join(" "),
    };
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
  const exact = items.length && items.every(({ mesh }) => mesh.exact);
  const count = `${features.length} ${assembly ? "component" : "bod"}${features.length === 1 ? (assembly ? "" : "y") : assembly ? "s" : "ies"}`;
  const summary = empty && !features.length
    ? `Opened ${name} · This ${assembly ? "assembly has no components" : "part has no solid or surface bodies"}`
    : `Opened ${name} · ${count} · ${exact ? "Shape from the exact bodies" : "Approximate measurements"}`;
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
    warning: warnings.join(" "),
    missing: missing || [],
  };
}

export const isNative = (name) => /\.(sld(prt|asm|drw|lfp)|(prt|asm|drw)dot)$/i.test(name);

// With top, files[0] is opened and the others only supply its parts.
export async function openSolidWorks(files, { top = false } = {}) {
  return solidWorksDocument(await runReader(files, top));
}
