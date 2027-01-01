// Save As: writes a document in the chosen format.
import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { PLYExporter } from "three/addons/exporters/PLYExporter.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { buildStandaloneSvg, SHEET_FORMATS } from "../drawing/drawing2d";
import { sheetDocs } from "../drawing/drawingSheets";
import { roundIntent } from "../geometry/roundFaces";
import { r4 } from "./cadNumbers";
import { exportDXF } from "./exportDxf";
import { exportIGES } from "./exportIges";
import { canvasToBMP, canvasToPDF, canvasToTIFF, exportEDrawingsHTML } from "./exportImages";
import { collectMeshData, disposeGroup } from "./meshData";
import {
  export3MF, exportAMF, exportCOLLADA, exportOFF, exportVRML, exportXYZ,
} from "./exportMeshFormats";
import { exportACISSAT } from "./exportSat";
import { exportSTEP } from "./exportStep";
import { convertXT, legacyXT, originalXT } from "./parasolid";
import { SAVE_FORMATS } from "./saveFormats";

// Serialize meshes separately to keep large assemblies below the browser's
// string limit. The on-disk document is still ordinary, backward-compatible JSON.
export function webProject(doc, name = doc.name, resolveMesh = null) {
  const { items = [], ...rest } = doc;
  const header = JSON.stringify({
    ...rest, name, docType: doc.docType || "Part",
    swFormat: "SOLIDWORKS 2014", formatExt: "scadweb", savedAt: new Date().toISOString(),
  });
  const replacer = (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v);
  const chunks = [header.slice(0, -1), ',"items":['];
  for (const item of items) {
    if (chunks.length > 2) chunks.push(",");
    let target = item;
    if (item?.meshRef && !item.positions && resolveMesh) {
      const rec = resolveMesh(item.meshRef);
      if (rec) {
        target = {
          ...item,
          positions: rec.positions,
          ...(rec.normals ? { normals: rec.normals } : {}),
          ...(rec.indices ? { indices: rec.indices } : {}),
          ...(rec.faceEnds ? { faceEnds: Array.from(rec.faceEnds) } : {}),
        };
      }
    }
    chunks.push(new Blob([JSON.stringify(target, replacer)]));
  }
  chunks.push("]}");
  return new Blob(chunks, { type: "application/json" });
}

export async function exportDocument({
  formatId,
  fileName,
  doc,
  meshes,
  options = {},
  captureCanvas,
  massInfo,
}) {
  const fmt = SAVE_FORMATS.find((f) => f.id === formatId) || SAVE_FORMATS[0];
  const baseName =
    String(fileName || doc.name || "Part1")
      .trim()
      .replace(/\.[^./\\]+$/, "") || "Part1";
  const ext = fmt.ext;
  const fullFileName = `${baseName}.${ext}`;
  const unitKey = options.unit || "mm";
  const binary = options.binary !== false;

  // 1. Web Workspace Parametric Project (.scadweb JSON — preserves full sketches & feature tree here)
  if (formatId === "scadweb") {
    return {fileName: fullFileName, blob: webProject(doc, baseName)};
  }

  // 2. 2D CAD & Vector formats
  if (formatId === "dxf") {
    const dxf = exportDXF(doc, meshes, unitKey);
    return {
      fileName: fullFileName,
      blob: new Blob([dxf], { type: "application/dxf" }),
    };
  }
  if (formatId === "svg") {
    let svgText = "";
    if (doc.docType === "Drawing") {
      svgText = buildStandaloneSvg(doc);
    } else {
      // Build SVG from active/first sketch or projected edges
      const lines = [];
      for (const m of meshes) {
        if (!m.isMesh || !m.geometry?.attributes?.position) continue;
        m.updateMatrixWorld(true);
        const edges = new T.EdgesGeometry(m.geometry, 20);
        const pos = edges.attributes.position;
        const v1 = new T.Vector3();
        const v2 = new T.Vector3();
        for (let i = 0; i < pos.count; i += 2) {
          v1.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          v2.fromBufferAttribute(pos, i + 1).applyMatrix4(m.matrixWorld);
          lines.push(
            `<line x1="${r4(v1.x)}" y1="${r4(-v1.y)}" x2="${r4(v2.x)}" y2="${r4(-v2.y)}"/>`,
          );
        }
        edges.dispose();
      }
      svgText = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="-160 -120 320 240" width="320mm" height="240mm"><rect x="-160" y="-120" width="320" height="240" fill="#ffffff"/><g stroke="#14181f" stroke-width="0.4" fill="none">${lines.join("")}</g></svg>`;
    }
    return {
      fileName: fullFileName,
      blob: new Blob([svgText], { type: "image/svg+xml" }),
    };
  }

  // 3. Raster Images, PDF & HTML
  if (["pdf", "png", "jpg", "tif", "bmp", "html"].includes(formatId)) {
    const canvas = await captureCanvas(options.capture || "auto");
    if (!canvas) throw new Error("Unable to render graphics for export");
    if (formatId === "png") {
      const blob = await new Promise((res) => canvas.toBlob(res, "image/png"));
      return { fileName: fullFileName, blob };
    }
    if (formatId === "jpg") {
      const blob = await new Promise((res) =>
        canvas.toBlob(res, "image/jpeg", 0.95),
      );
      return { fileName: fullFileName, blob };
    }
    if (formatId === "bmp") {
      return {
        fileName: fullFileName,
        blob: new Blob([canvasToBMP(canvas)], { type: "image/bmp" }),
      };
    }
    if (formatId === "tif") {
      return {
        fileName: fullFileName,
        blob: new Blob([canvasToTIFF(canvas)], { type: "image/tiff" }),
      };
    }
    if (formatId === "pdf") {
      const pages = [];
      if (doc.docType === "Drawing")
        for (const sheet of sheetDocs(doc)) {
          const f = SHEET_FORMATS[sheet.drawing.format] || SHEET_FORMATS["A3 (ISO)"];
          pages.push({ canvas: await captureCanvas("auto", sheet), size: [f.w, f.h] });
        }
      else pages.push({ canvas, size: [420, 297] });
      const pdfBytes = canvasToPDF(pages, baseName);
      return {
        fileName: fullFileName,
        blob: new Blob([pdfBytes], { type: "application/pdf" }),
      };
    }
    if (formatId === "html") {
      const html = exportEDrawingsHTML(
        doc,
        canvas.toDataURL("image/png"),
        massInfo,
      );
      return {
        fileName: fullFileName,
        blob: new Blob([html], { type: "text/html" }),
      };
    }
  }

  // 4. All 3D CAD & Mesh Formats require at least one visible solid mesh
  const repair = legacyXT(doc) && options.restore === true;
  if (formatId === "x_t" && !repair) {
    const original = originalXT(doc, meshes);
    if (original) return { fileName: fullFileName, blob: original };
  }
  // Recover curves in model mm. STEP converts lengths only when writing them.
  const brep = ["x_t", "step", "step203"].includes(formatId);
  const data = collectMeshData(meshes, brep ? "mm" : unitKey);
  if (brep) {
    for (const body of data.bodies) {
      const item = doc.items[body.featureIndex];
      body.intent = roundIntent(item, repair && item?.format === "Parasolid");
    }
  }
  if (!data.triangles.length) {
    disposeGroup(data.group);
    throw new Error(
      `Create or show at least one 3D solid body before saving as ${fmt.label}`,
    );
  }

  try {
    if (formatId === "x_t") {
      if (data.bodies.length !== meshes.length)
        throw new Error("A body has no usable faces. Repair or hide it before exporting.");
      const text = await convertXT({ bodies: data.bodies });
      return { fileName: fullFileName, blob: new Blob([text], { type: "application/octet-stream" }) };
    }
    if (formatId === "step" || formatId === "step203") {
      const text = exportSTEP(
        data,
        baseName,
        formatId === "step203" ? "AP203" : "AP214",
        unitKey,
      );
      return {
        fileName: fullFileName,
        blob: new Blob([text], { type: "application/step" }),
      };
    }
    if (formatId === "iges") {
      const text = exportIGES(data, baseName, unitKey);
      return {
        fileName: fullFileName,
        blob: new Blob([text], { type: "model/iges" }),
      };
    }
    if (formatId === "sat") {
      const text = exportACISSAT(data, baseName, unitKey);
      return {
        fileName: fullFileName,
        blob: new Blob([text], { type: "text/plain" }),
      };
    }
    if (formatId === "stl") {
      const out = new STLExporter().parse(data.group, { binary });
      return {
        fileName: fullFileName,
        blob: new Blob([out], {
          type: binary ? "application/octet-stream" : "text/plain",
        }),
      };
    }
    if (formatId === "3mf") {
      const bytes = export3MF(data, baseName, unitKey);
      return {
        fileName: fullFileName,
        blob: new Blob([bytes], { type: "model/3mf" }),
      };
    }
    if (formatId === "amf") {
      const xml = exportAMF(data, baseName, unitKey);
      return {
        fileName: fullFileName,
        blob: new Blob([xml], { type: "application/x-amf" }),
      };
    }
    if (formatId === "wrl") {
      const wrl = exportVRML(data, baseName);
      return {
        fileName: fullFileName,
        blob: new Blob([wrl], { type: "model/vrml" }),
      };
    }
    if (formatId === "obj") {
      const objText = new OBJExporter().parse(data.group);
      return {
        fileName: fullFileName,
        blob: new Blob([objText], { type: "text/plain" }),
      };
    }
    if (formatId === "ply") {
      const plyOut = await new Promise((resolve) =>
        new PLYExporter().parse(data.group, resolve, { binary }),
      );
      return {
        fileName: fullFileName,
        blob: new Blob([plyOut], {
          type: binary ? "application/octet-stream" : "text/plain",
        }),
      };
    }
    if (formatId === "glb" || formatId === "gltf") {
      const isBin = formatId === "glb";
      const res = await new GLTFExporter().parseAsync(data.group, {
        binary: isBin,
      });
      return {
        fileName: fullFileName,
        blob: isBin
          ? new Blob([res], { type: "model/gltf-binary" })
          : new Blob([JSON.stringify(res, null, 2)], {
              type: "model/gltf+json",
            }),
      };
    }
    if (formatId === "dae") {
      const xml = exportCOLLADA(data, baseName, unitKey);
      return {
        fileName: fullFileName,
        blob: new Blob([xml], { type: "model/vnd.collada+xml" }),
      };
    }
    if (formatId === "usdz") {
      const bytes = await new USDZExporter().parseAsync(data.group);
      return {
        fileName: fullFileName,
        blob: new Blob([bytes], { type: "model/vnd.usdz+zip" }),
      };
    }
    if (formatId === "off") {
      return {
        fileName: fullFileName,
        blob: new Blob([exportOFF(data)], { type: "text/plain" }),
      };
    }
    if (formatId === "xyz") {
      return {
        fileName: fullFileName,
        blob: new Blob([exportXYZ(data)], { type: "text/plain" }),
      };
    }
    throw new Error(`Unsupported export format: ${formatId}`);
  } finally {
    disposeGroup(data.group);
  }
}
