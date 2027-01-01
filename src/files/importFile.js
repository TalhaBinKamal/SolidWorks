// Open: reads any supported file into a document.
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { AMFLoader } from "three/addons/loaders/AMFLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import { XYZLoader } from "three/addons/loaders/XYZLoader.js";
import { disposeGroup } from "./meshData";
import {
  importACISSAT, importIGES, importOFF, importSTEP, importVDAFS, importVRMLFallback, legacyFacets,
} from "./importCad";
import { fitDrawingEntitiesToSheet, importDXF, importSVG, mkEntId } from "./importDrawing";
import { extractPositionsFromObject, geometryToPositions } from "./importGeometry";
import { convertXT, rememberXT } from "./parasolid";
import { openSolidWorks } from "./solidworksImport";

export async function importFile(file, files = [file]) {
  const name = file.name || "Imported";
  const baseName = name.includes(".")
    ? name.replace(/\.[^./\\]+$/, "") || "Imported"
    : name || "Imported";
  let ext = name.includes(".") ? (name.split(".").pop() || "").toLowerCase() : "";
  // Only a text project can use the old web-document reader. Native
  // SOLIDWORKS files can start with arbitrary bytes, including a literal "{".
  let nativeError;
  if (ext === "zip") return openSolidWorks([file]);
  if (ext === "sldasm" || ext === "sldprt") {
    const head = new Uint8Array(await file.slice(0, 512).arrayBuffer());
    const isProject = !head.includes(0) && new TextDecoder().decode(head).trimStart().startsWith("{");
    if (!isProject) {
      try {
        return await openSolidWorks(files);
      } catch (error) {
        if (error.name === "AbortError" || head[0] !== 0xd0 || head[1] !== 0xcf) throw error;
        // Preserve the old OLE fallback for uncompressed Parasolid streams.
        nativeError = error;
      }
    }
  }
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);

  // Detect Windows OLE2 Compound File Binary Format (proprietary Windows SolidWorks .SLDPRT/.SLDASM/.SLDDRW)
  const isOLE2 =
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1;

  if (isOLE2) {
    // Check if an uncompressed ASCII Parasolid stream exists inside the compound file
    const latin = new TextDecoder("latin1").decode(bytes);
    const psIdx = latin.indexOf("**ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    if (psIdx >= 0) {
      try {
        const positions = legacyFacets(latin.slice(psIdx));
        return {
          kind: "mesh",
          name: baseName,
          format: (ext || "SLDPRT").toUpperCase(),
          positions,
          summary: `Imported ${Math.round(positions.length / 9)} triangles from ${name}`,
        };
      } catch {
        // Fall through to helpful diagnostic below
      }
    }
    if (nativeError) throw nativeError;
    throw new Error(
      `Binary Windows SOLIDWORKS file (${name}) uses proprietary compressed Parasolid OLE2 streams. In Windows SOLIDWORKS, use File → Save As → STEP (.step), IGES (.igs), STL (.stl), 3MF (.3mf), OBJ (.obj), or DXF (.dxf) to open it here with full geometry.`,
    );
  }

  if (nativeError) throw nativeError;

  // Content-based sniffing when filename has no known CAD extension
  const knownExts = new Set([
    "sldprt", "sldasm", "slddrw", "prtdot", "asmdot", "drwdot", "sldlfp",
    "scadweb", "json", "step", "stp", "igs", "iges", "x_t", "xmt_txt",
    "x_b", "xmt_bin", "sat", "vda", "stl", "3mf", "amf", "wrl", "vrml",
    "obj", "ply", "glb", "gltf", "dae", "usdz", "fbx", "off", "xyz",
    "dxf", "svg",
  ]);
  if (!knownExts.has(ext)) {
    const head = new TextDecoder("utf-8", { fatal: false })
      .decode(bytes.subarray(0, 512))
      .trimStart();
    if (head.startsWith("{")) ext = "scadweb";
    else if (head.startsWith("ISO-10303-21")) ext = "step";
    else if (head.startsWith("**ABCDEFGHIJKLMNOPQRSTUVWXYZ") || /^T\d+ : TRANSMIT FILE/.test(head)) ext = "x_t";
    else if (head.startsWith("#VRML")) ext = "wrl";
    else if (head.startsWith("ply")) ext = "ply";
    else if (head.startsWith("OFF")) ext = "off";
    else if (head.startsWith("solid ")) ext = "stl";
    else if (head.includes("SECTION") && head.includes("ENTITIES")) ext = "dxf";
    else if (head.includes("<svg")) ext = "svg";
    else if (head.includes("<COLLADA")) ext = "dae";
    else if (head.includes("<amf")) ext = "amf";
    else if (
      bytes.length >= 4 &&
      bytes[0] === 0x67 &&
      bytes[1] === 0x6c &&
      bytes[2] === 0x54 &&
      bytes[3] === 0x46
    )
      ext = "glb";
  }

  // 1. Native SOLIDWORKS Web / JSON formats
  if (
    [
      "sldprt",
      "sldasm",
      "slddrw",
      "prtdot",
      "asmdot",
      "drwdot",
      "sldlfp",
      "scadweb",
      "json",
    ].includes(ext)
  ) {
    let parsed;
    try {
      const text = new TextDecoder("utf-8", {fatal:true}).decode(bytes);
      if (!text.trimStart().startsWith("{")) throw Error();
      parsed = JSON.parse(text);
    } catch {
      throw Error("This file is not a readable web project. Open a .scadweb project, a supported .SLDASM or .SLDPRT, or export a drawing as DXF.");
    }
    if (!parsed || (!Array.isArray(parsed.items) && !parsed.drawing)) {
      throw new Error(`Invalid SOLIDWORKS document structure in ${name}`);
    }
    return {
      kind: "document",
      doc: {
        ...parsed,
        name: parsed.name || baseName,
        docType:
          parsed.docType ||
          (ext === "sldasm" || ext === "asmdot"
            ? "Assembly"
            : ext === "slddrw" || ext === "drwdot"
              ? "Drawing"
              : "Part"),
      },
      summary: `Opened SOLIDWORKS ${ext.toUpperCase()} document "${parsed.name || baseName}"`,
    };
  }

  // 2. Neutral 3D CAD Formats
  if (ext === "step" || ext === "stp") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const positions = importSTEP(text);
    return {
      kind: "mesh",
      name: baseName,
      format: "STEP",
      positions,
      summary: `Imported STEP solid "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} faces)`,
    };
  }
  if (ext === "igs" || ext === "iges") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const res = importIGES(text);
    if (res.kind === "sketch") {
      return {
        kind: "2d",
        name: baseName,
        format: "IGES",
        sketchEnts: res.entities.map((e) => ({ id: mkEntId(), ...e })),
        drawingEnts: fitDrawingEntitiesToSheet(res.entities),
        summary: `Imported IGES 2D geometry "${baseName}" (${res.entities.length} entities)`,
      };
    }
    return {
      kind: "mesh",
      name: baseName,
      format: "IGES",
      positions: res.positions,
      summary: `Imported IGES surfaces "${baseName}" (${Math.round(res.positions.length / 9).toLocaleString()} faces)`,
    };
  }
  if (["x_t", "xmt_txt", "x_b", "xmt_bin"].includes(ext)) {
    const head = new TextDecoder().decode(bytes.subarray(0, 1024)).replace(/^\uFEFF/, "");
    // Older project fixtures stored a line-oriented triangle list.
    if (!head.startsWith("**") && !/^T\d+ /.test(head) && /^ *POINT +\d+ /m.test(head)) {
      const positions = legacyFacets(new TextDecoder().decode(bytes));
      return { kind: "mesh", name: baseName, format: "Facets", positions,
        summary: `Imported ${positions.length / 9} legacy facets` };
    }
    // The worker accepts neutral binary as well. Only reuse a text source
    // for Save As, even when a file has been given the wrong extension.
    const header = new TextDecoder().decode(bytes.subarray(0, 65536)).replace(/^\uFEFF/, "");
    const textStream = /^(?:\*\*END_OF_HEADER[^\r\n]*[\r\n]+)?T\d+ /m.test(header);
    const { items, warnings } = await convertXT({ bytes });
    if (textStream) rememberXT(items, file, /^APPL=SolidWorks Web;\r?$/m.test(header) && !warnings.length);
    return {
      kind: "document",
      format: "Parasolid",
      doc: {
        name: baseName, docType: "Part", items,
        customProps: { Description: "Imported Parasolid", PartNo: baseName },
      },
      warning: warnings.length ? `The preview may be incomplete. ${warnings[0]} Check the geometry before measuring or exporting changes.` : "",
      summary: `Opened ${name} · Parasolid · ${items.length} ${items.length === 1 ? "body" : "bodies"}`,
    };
  }
  if (ext === "sat") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const positions = importACISSAT(text);
    return {
      kind: "mesh",
      name: baseName,
      format: "ACIS",
      positions,
      summary: `Imported ACIS SAT "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} faces)`,
    };
  }
  if (ext === "vda") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const positions = importVDAFS(text);
    return {
      kind: "mesh",
      name: baseName,
      format: "VDAFS",
      positions,
      summary: `Imported VDAFS "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} faces)`,
    };
  }

  // 3. 3D Printing, Mesh & Visualization Formats
  if (ext === "stl") {
    const geom = new STLLoader().parse(buf);
    const positions = geometryToPositions(geom);
    geom.dispose();
    return {
      kind: "mesh",
      name: baseName,
      format: "STL",
      positions,
      summary: `Imported STL mesh "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "3mf") {
    const obj = new ThreeMFLoader().parse(buf);
    const positions = extractPositionsFromObject(obj);
    disposeGroup(obj);
    if (!positions?.length) throw new Error("Empty 3MF archive");
    return {
      kind: "mesh",
      name: baseName,
      format: "3MF",
      positions,
      summary: `Imported 3MF model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "amf") {
    const obj = new AMFLoader().parse(buf);
    const positions = extractPositionsFromObject(obj);
    disposeGroup(obj);
    if (!positions?.length) throw new Error("Empty AMF file");
    return {
      kind: "mesh",
      name: baseName,
      format: "AMF",
      positions,
      summary: `Imported AMF model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "wrl" || ext === "vrml") {
    const text = new TextDecoder("utf-8").decode(bytes);
    let positions = null;
    try {
      const obj = new VRMLLoader().parse(text, "");
      positions = extractPositionsFromObject(obj);
      disposeGroup(obj);
    } catch {
      positions = null;
    }
    if (!positions?.length) positions = importVRMLFallback(text);
    if (!positions?.length) throw new Error("No geometry found in VRML file");
    return {
      kind: "mesh",
      name: baseName,
      format: "VRML",
      positions,
      summary: `Imported VRML model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "obj") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const obj = new OBJLoader().parse(text);
    const positions = extractPositionsFromObject(obj);
    disposeGroup(obj);
    if (!positions?.length) throw new Error("No meshes found in OBJ file");
    return {
      kind: "mesh",
      name: baseName,
      format: "OBJ",
      positions,
      summary: `Imported OBJ mesh "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "ply") {
    const geom = new PLYLoader().parse(buf);
    const positions = geometryToPositions(geom);
    geom.dispose();
    return {
      kind: "mesh",
      name: baseName,
      format: "PLY",
      positions,
      summary: `Imported PLY mesh "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "glb" || ext === "gltf") {
    const gltf = await new GLTFLoader().parseAsync(
      ext === "glb" ? buf : new TextDecoder("utf-8").decode(bytes),
      "",
    );
    const positions = extractPositionsFromObject(gltf.scene);
    disposeGroup(gltf.scene);
    if (!positions?.length) throw new Error("No meshes found in glTF file");
    return {
      kind: "mesh",
      name: baseName,
      format: ext.toUpperCase(),
      positions,
      summary: `Imported ${ext.toUpperCase()} model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "dae") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const dae = new ColladaLoader().parse(text, "");
    const positions = extractPositionsFromObject(dae.scene);
    disposeGroup(dae.scene);
    if (!positions?.length) throw new Error("No meshes found in COLLADA file");
    return {
      kind: "mesh",
      name: baseName,
      format: "COLLADA",
      positions,
      summary: `Imported COLLADA model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "usdz") {
    const obj = new USDLoader().parse(buf);
    const positions = extractPositionsFromObject(obj);
    disposeGroup(obj);
    if (!positions?.length) throw new Error("No meshes found in USDZ archive");
    return {
      kind: "mesh",
      name: baseName,
      format: "USDZ",
      positions,
      summary: `Imported USDZ model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "fbx") {
    const obj = new FBXLoader().parse(buf, "");
    const positions = extractPositionsFromObject(obj);
    disposeGroup(obj);
    if (!positions?.length) throw new Error("No meshes found in FBX file");
    return {
      kind: "mesh",
      name: baseName,
      format: "FBX",
      positions,
      summary: `Imported FBX model "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "off") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const positions = importOFF(text);
    return {
      kind: "mesh",
      name: baseName,
      format: "OFF",
      positions,
      summary: `Imported OFF mesh "${baseName}" (${Math.round(positions.length / 9).toLocaleString()} triangles)`,
    };
  }
  if (ext === "xyz") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const geom = new XYZLoader().parse(text);
    const pos = geom.attributes.position;
    // Build small tetrahedra around point cloud vertices so points render as a solid/selectable body
    const positions = [];
    const s = 0.6;
    for (let i = 0; i < Math.min(pos.count, 3000); i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      positions.push(
        x, y + s, z, x - s, y - s, z + s, x + s, y - s, z + s,
        x, y + s, z, x + s, y - s, z + s, x, y - s, z - s,
        x, y + s, z, x, y - s, z - s, x - s, y - s, z + s,
      );
    }
    geom.dispose();
    if (!positions.length) throw new Error("No points found in XYZ cloud");
    return {
      kind: "mesh",
      name: baseName,
      format: "XYZ",
      positions,
      summary: `Imported ScanTo3D XYZ cloud "${baseName}" (${pos.count.toLocaleString()} points)`,
    };
  }

  // 4. 2D CAD & Vector Formats
  if (ext === "dxf") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const res = importDXF(text);
    if (res.kind === "mesh") {
      return {
        kind: "mesh",
        name: baseName,
        format: "DXF",
        positions: res.positions,
        summary: `Imported 3D DXF mesh "${baseName}" (${Math.round(res.positions.length / 9).toLocaleString()} faces)`,
      };
    }
    return {
      kind: "2d",
      name: baseName,
      format: "DXF",
      sketchEnts: res.sketchEnts,
      drawingEnts: fitDrawingEntitiesToSheet(res.drawingEnts),
      summary: `Imported DXF "${baseName}" (${res.sketchEnts.length} sketch / ${res.drawingEnts.length} drawing entities)`,
    };
  }
  if (ext === "svg") {
    const text = new TextDecoder("utf-8").decode(bytes);
    const res = importSVG(text);
    return {
      kind: "2d",
      name: baseName,
      format: "SVG",
      sketchEnts: res.sketchEnts,
      drawingEnts: fitDrawingEntitiesToSheet(res.drawingEnts),
      summary: `Imported SVG "${baseName}" (${res.sketchEnts.length} vector segments)`,
    };
  }

  throw new Error(
    `Unsupported file extension ".${ext}". Supported formats: SLDPRT, SLDASM, SLDDRW, STEP, IGES, X_T, SAT, VDA, STL, 3MF, AMF, WRL, OBJ, PLY, GLB, GLTF, DAE, USDZ, FBX, OFF, XYZ, DXF, SVG.`,
  );
}
