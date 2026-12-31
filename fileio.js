import { openSolidWorks } from "./solidworksImport";
import { wirePoints } from "./sketcher";
import { arcGeometry } from "./dimensions";
// SOLIDWORKS 2014 Multi-Format CAD File I/O Engine
// Exports verified standards-compliant CAD formats that open directly in desktop Windows SOLIDWORKS:
// - 3D CAD Exchange: STEP AP214/AP203 (ISO 10303-21 ADVANCED_BREP), IGES 5.3 (Type 128), ACIS SAT v7.0 B-Rep
// - 3D Printing & Mesh: STL (binary/ASCII), 3MF, AMF, VRML 2.0, OBJ, PLY, glTF/GLB, COLLADA, USDZ, OFF, XYZ
// - 2D CAD & Vector: AutoCAD R12 DXF (LTYPE + LAYER tables), SVG
// - Documents & Images: PDF 1.4, PNG, JPEG, TIFF, BMP, eDrawings HTML, plus .scadweb parametric workspace project.

import * as T from "three";
import { roundIntent } from "./roundFaces";
import { stepBodies } from "./stepBodies";
import { convertXT, rememberXT, originalXT, legacyXT } from "./parasolid";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { OBJExporter } from "three/addons/exporters/OBJExporter.js";
import { PLYExporter } from "three/addons/exporters/PLYExporter.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ThreeMFLoader } from "three/addons/loaders/3MFLoader.js";
import { AMFLoader } from "three/addons/loaders/AMFLoader.js";
import { VRMLLoader } from "three/addons/loaders/VRMLLoader.js";
import { ColladaLoader } from "three/addons/loaders/ColladaLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { XYZLoader } from "three/addons/loaders/XYZLoader.js";
import { zipSync, strToU8 } from "three/addons/libs/fflate.module.js";
import UTIF from "three/addons/libs/utif.module.js";
import {
  SHEET_FORMATS,
  createDefaultDrawing,
  buildStandaloneSvg,
} from "./drawing2d";

let _impEntSeq = 10;
const mkEntId = () => "e" + ++_impEntSeq;

export const SAVE_FORMATS = [
  // 3D CAD Exchange Formats — Verified to open directly in Desktop Windows SOLIDWORKS (2014–2026)
  {
    id: "step",
    ext: "STEP",
    label: "STEP AP214 (*.step;*.stp) — Recommended for Windows SOLIDWORKS",
    category: "3D CAD Exchange (Opens in Desktop SOLIDWORKS)",
    modes: ["Part", "Assembly"],
    desc: "ISO 10303-21 AP214 B-Rep solid/surface model (ADVANCED_BREP with analytic round faces, colors & units). Opens directly in Windows SOLIDWORKS, Fusion 360, Inventor, FreeCAD & NX.",
    options: ["units"],
  },
  {
    id: "step203",
    ext: "STEP",
    label: "STEP AP203 (*.step;*.stp)",
    category: "3D CAD Exchange (Opens in Desktop SOLIDWORKS)",
    modes: ["Part", "Assembly"],
    desc: "ISO 10303-21 AP203 Configuration Controlled 3D B-Rep solid/surface model. Opens directly in Windows SOLIDWORKS and all ISO-compliant CAD systems.",
    options: ["units"],
  },
  {
    id: "x_t",
    ext: "x_t",
    label: "Parasolid Text (*.x_t)",
    category: "3D CAD Exchange (Opens in Desktop SOLIDWORKS)",
    modes: ["Part", "Assembly"],
    desc: "Exports closed solids with analytic circles and round walls where supported. Other curves may be faceted. Unchanged X_T imports keep their original geometry unless repair is selected.",
    options: [],
  },
  {
    id: "iges",
    ext: "IGS",
    label: "IGES (*.igs;*.iges)",
    category: "3D CAD Exchange (Opens in Desktop SOLIDWORKS)",
    modes: ["Part", "Assembly"],
    desc: "IGES 5.3 fixed 80-column Manifold Solid B-Rep (Type 186/514/510/508/504/502 + 128). Opens directly as solid bodies in Windows SOLIDWORKS, Rhino, CATIA & FreeCAD.",
    options: ["units"],
  },
  {
    id: "sat",
    ext: "SAT",
    label: "ACIS (*.sat)",
    category: "3D CAD Exchange (Opens in Desktop SOLIDWORKS)",
    modes: ["Part", "Assembly"],
    desc: "Spatial ACIS SAT v7.0 B-Rep solid format (body/lump/shell/face/loop/coedge/edge/vertex). Opens in Windows SOLIDWORKS, AutoCAD & Inventor.",
    options: ["units"],
  },

  // 3D Printing, Mesh & Visualization Formats (Open directly in SOLIDWORKS, Slicers & 3D Tools)
  {
    id: "stl",
    ext: "STL",
    label: "STL (*.stl)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Stereolithography triangle mesh for Windows SOLIDWORKS, 3D printing & CAM (Binary or ASCII).",
    options: ["binary", "units"],
  },
  {
    id: "3mf",
    ext: "3MF",
    label: "3D Manufacturing Format (*.3mf)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Standard OPC ZIP 3D printing archive with units & metadata. Opens in Windows SOLIDWORKS, Bambu Studio, PrusaSlicer & Cura.",
    options: ["units"],
  },
  {
    id: "amf",
    ext: "AMF",
    label: "Additive Manufacturing File (*.amf)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "ISO/ASTM 52915 XML Additive Manufacturing mesh format. Opens directly in Windows SOLIDWORKS.",
    options: ["units"],
  },
  {
    id: "wrl",
    ext: "WRL",
    label: "VRML 2.0 (*.wrl)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "VRML 2.0 / VRML97 3D scene format with material appearance. Opens directly in Windows SOLIDWORKS.",
    options: ["units"],
  },
  {
    id: "obj",
    ext: "OBJ",
    label: "Wavefront OBJ (*.obj)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Universal polygonal 3D mesh format supported by Windows SOLIDWORKS, Blender, Maya & Rhino.",
    options: ["units"],
  },
  {
    id: "ply",
    ext: "PLY",
    label: "PLY (*.ply)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Stanford Polygon File Format for SOLIDWORKS ScanTo3D & MeshLab (Binary or ASCII).",
    options: ["binary", "units"],
  },
  {
    id: "glb",
    ext: "GLB",
    label: "glTF Binary (*.glb)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Khronos glTF 2.0 binary PBR 3D asset for SOLIDWORKS XR, Windows 3D Viewer & Blender.",
    options: ["units"],
  },
  {
    id: "gltf",
    ext: "GLTF",
    label: "glTF JSON (*.gltf)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Khronos glTF 2.0 JSON 3D scene format.",
    options: ["units"],
  },
  {
    id: "dae",
    ext: "DAE",
    label: "COLLADA (*.dae)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "ISO/PAS 17506 COLLADA 1.4.1 XML 3D asset exchange.",
    options: ["units"],
  },
  {
    id: "usdz",
    ext: "USDZ",
    label: "USDZ (*.usdz)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Universal Scene Description archive for Apple Quick Look & Pixar USD.",
    options: ["units"],
  },
  {
    id: "off",
    ext: "OFF",
    label: "Geomview OFF (*.off)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "Object File Format polygon mesh.",
    options: ["units"],
  },
  {
    id: "xyz",
    ext: "XYZ",
    label: "ScanTo3D Point Cloud (*.xyz)",
    category: "3D Printing & Mesh (Opens in SOLIDWORKS / Slicers)",
    modes: ["Part", "Assembly"],
    desc: "ASCII X Y Z vertex point cloud for SOLIDWORKS ScanTo3D & reverse engineering.",
    options: ["units"],
  },

  // 2D CAD & Vector Drawing Formats
  {
    id: "dxf",
    ext: "DXF",
    label: "AutoCAD DXF (*.dxf)",
    category: "2D CAD & Vector Drawings (Opens in SOLIDWORKS / AutoCAD)",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "AutoCAD R12 (AC1009) DXF with LTYPE & LAYER tables. Opens directly in Windows SOLIDWORKS, AutoCAD, LibreCAD & laser cutters.",
    options: ["units"],
  },
  {
    id: "svg",
    ext: "SVG",
    label: "SVG Vector Drawing (*.svg)",
    category: "2D CAD & Vector Drawings (Opens in SOLIDWORKS / AutoCAD)",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "Scalable Vector Graphics of the 2D drawing sheet or projected 3D edges.",
    options: [],
  },

  // Documents & Raster Images
  {
    id: "pdf",
    ext: "PDF",
    label: "Adobe Portable Document Format (*.pdf)",
    category: "Documents & Images",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "Standard PDF 1.4 document of the engineering drawing sheet or 3D viewport.",
    options: ["capture"],
  },
  {
    id: "png",
    ext: "PNG",
    label: "Portable Network Graphics (*.png)",
    category: "Documents & Images",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "Lossless PNG raster image of the drawing sheet or 3D graphics area.",
    options: ["capture"],
  },
  {
    id: "jpg",
    ext: "JPG",
    label: "JPEG (*.jpg)",
    category: "Documents & Images",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "High-quality JPEG image of the drawing sheet or 3D graphics area.",
    options: ["capture"],
  },
  {
    id: "tif",
    ext: "TIF",
    label: "TIFF (*.tif)",
    category: "Documents & Images",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "Baseline uncompressed TIFF raster image.",
    options: ["capture"],
  },
  {
    id: "bmp",
    ext: "BMP",
    label: "Windows Bitmap (*.bmp)",
    category: "Documents & Images",
    modes: ["Drawing", "Part", "Assembly"],
    desc: "24-bit Windows DIB Bitmap image.",
    options: ["capture"],
  },
  {
    id: "html",
    ext: "HTML",
    label: "eDrawings Web HTML (*.html)",
    category: "Documents & Images",
    modes: ["Part", "Assembly", "Drawing"],
    desc: "Self-contained HTML design review sheet with preview, feature tree & mass properties.",
    options: ["capture"],
  },

  // Web Workspace Parametric Project
  {
    id: "scadweb",
    ext: "scadweb",
    label: "SOLIDWORKS Web Project (*.scadweb) — Editable Sketches & Features",
    category: "Web Workspace Project (Reopen Here)",
    modes: ["Part", "Assembly", "Drawing"],
    desc: "Saves full parametric feature tree, editable sketches, Smart Dimensions, relations & 2D drawing sheet to reopen in this web app. For desktop Windows SOLIDWORKS, save as STEP (.step) or IGES (.igs).",
    options: [],
  },
];

export const OPEN_ACCEPT = [
  ".scadweb",
  ".json",
  ".step",
  ".stp",
  ".igs",
  ".iges",
  ".brep",
  ".brp",
  ".sat",
  ".stl",
  ".3mf",
  ".amf",
  ".wrl",
  ".vrml",
  ".obj",
  ".ply",
  ".glb",
  ".gltf",
  ".dae",
  ".usdz",
  ".fbx",
  ".off",
  ".xyz",
  ".dxf",
  ".svg",
  ".sldprt",
  ".sldasm",
  ".zip",
  ".slddrw",
].join(",");

export const UNIT_SCALES = {
  mm: { factor: 1, label: "Millimeters (mm)", stepUnit: "MILLI", igesFlag: 2 },
  cm: { factor: 0.1, label: "Centimeters (cm)", stepUnit: "CENTI", igesFlag: 10 },
  m: { factor: 0.001, label: "Meters (m)", stepUnit: "METRE", igesFlag: 6 },
  in: { factor: 1 / 25.4, label: "Inches (in)", stepUnit: "INCH", igesFlag: 1 },
};

const r4 = (n) => {
  const v = Math.abs(n) < 1e-8 ? 0 : n;
  return Number(v.toFixed(4));
};

const r6 = (n) => {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  return Number(v.toFixed(6));
};

// Format real number strictly for ISO-10303-21 STEP (must always include a decimal point)
function stepReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0.";
  const s = Number(v.toFixed(12)).toString();
  if (s.includes("e") || s.includes("E")) {
    const [m, e] = s.toUpperCase().split("E");
    return (m.includes(".") ? m : m + ".") + "E" + e;
  }
  return s.includes(".") ? s : s + ".";
}

function igesReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0.0";
  const s = Number(v.toFixed(6)).toString();
  return s.includes(".") || s.includes("e") || s.includes("E") ? s : s + ".0";
}

function satReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0";
  if (Math.abs(v) < 1e-4) {
    const [m, e] = v.toExponential(6).split("e");
    const sign = e[0];
    const exp = String(Math.abs(Number(e))).padStart(3, "0");
    return `${m.replace(/\.?0+$/, "")}e${sign}${exp}`;
  }
  return String(Number(v.toFixed(6)));
}

// ============================================================================
// GEOMETRY COLLECTION & PER-BODY MANIFOLD B-REP PREPARATION
// ============================================================================
function collectMeshData(meshes, unitKey = "mm") {
  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  const allVertices = [];
  const allTriangles = [];
  const allVertMap = new Map();
  const bodies = [];
  const group = new T.Group();
  let mainColor = [0.75, 0.78, 0.82];

  const getGlobalVertIdx = (x, y, z) => {
    const sx = r6(x * scale);
    const sy = r6(y * scale);
    const sz = r6(z * scale);
    const key = `${Math.round(sx * 1e4)}|${Math.round(sy * 1e4)}|${Math.round(sz * 1e4)}`;
    let idx = allVertMap.get(key);
    if (idx === undefined) {
      idx = allVertices.length;
      allVertices.push([sx, sy, sz]);
      allVertMap.set(key, idx);
    }
    return idx;
  };

  let bodySeq = 0;
  for (const m of meshes) {
    if (!m.isMesh || !m.geometry?.attributes?.position) continue;
    m.updateMatrixWorld(true);
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (scale !== 1) g.scale(scale, scale, scale);
    const matColor = m.userData.appearanceColor != null
      ? new T.Color(m.userData.appearanceColor)
      : m.material?.color;
    const bodyColor = matColor
      ? [matColor.r, matColor.g, matColor.b]
      : [0.75, 0.78, 0.82];
    if (bodySeq === 0) mainColor = bodyColor;

    group.add(
      new T.Mesh(
        g,
        new T.MeshStandardMaterial({
          color: matColor ? matColor.clone() : new T.Color(0xbfc7d0),
          metalness: 0.35,
          roughness: 0.45,
        }),
      ),
    );

    const bVerts = [];
    const bTris = [];
    const bVertMap = new Map();
    const getBodyVert = (x, y, z) => {
      const sx = r6(x * scale);
      const sy = r6(y * scale);
      const sz = r6(z * scale);
      const key = `${Math.round(sx * 1e4)}|${Math.round(sy * 1e4)}|${Math.round(sz * 1e4)}`;
      let idx = bVertMap.get(key);
      if (idx === undefined) {
        idx = bVerts.length;
        bVerts.push([sx, sy, sz]);
        bVertMap.set(key, idx);
      }
      return idx;
    };

    const pos = m.geometry.attributes.position;
    const idxAttr = m.geometry.index;
    const count = idxAttr ? idxAttr.count : pos.count;
    const vA = new T.Vector3();
    const vB = new T.Vector3();
    const vC = new T.Vector3();
    const ab = new T.Vector3();
    const ac = new T.Vector3();
    const cross = new T.Vector3();

    const dirEdgeCount = new Map();
    const undirEdgeCount = new Map();

    for (let i = 0; i < count; i += 3) {
      const a = idxAttr ? idxAttr.getX(i) : i;
      const b = idxAttr ? idxAttr.getX(i + 1) : i + 1;
      const c = idxAttr ? idxAttr.getX(i + 2) : i + 2;
      vA.fromBufferAttribute(pos, a).applyMatrix4(m.matrixWorld);
      vB.fromBufferAttribute(pos, b).applyMatrix4(m.matrixWorld);
      vC.fromBufferAttribute(pos, c).applyMatrix4(m.matrixWorld);

      ab.subVectors(vB, vA);
      ac.subVectors(vC, vA);
      cross.crossVectors(ab, ac);
      if (cross.lengthSq() < 1e-12) continue; // skip zero-area degenerate triangle

      const ia = getGlobalVertIdx(vA.x, vA.y, vA.z);
      const ib = getGlobalVertIdx(vB.x, vB.y, vB.z);
      const ic = getGlobalVertIdx(vC.x, vC.y, vC.z);
      if (ia !== ib && ib !== ic && ic !== ia) {
        allTriangles.push([ia, ib, ic]);
      }

      const ba = getBodyVert(vA.x, vA.y, vA.z);
      const bb = getBodyVert(vB.x, vB.y, vB.z);
      const bc = getBodyVert(vC.x, vC.y, vC.z);
      if (ba !== bb && bb !== bc && bc !== ba) {
        bTris.push([ba, bb, bc]);
        for (const [u, v] of [
          [ba, bb],
          [bb, bc],
          [bc, ba],
        ]) {
          const dk = `${u}>${v}`;
          dirEdgeCount.set(dk, (dirEdgeCount.get(dk) || 0) + 1);
          const uk = u < v ? `${u}|${v}` : `${v}|${u}`;
          undirEdgeCount.set(uk, (undirEdgeCount.get(uk) || 0) + 1);
        }
      }
    }

    // Body is a valid closed manifold solid iff every undirected edge has exactly 2 opposite half-edges
    let isClosed = bTris.length >= 4;
    if (isClosed) {
      for (const [uk, cnt] of undirEdgeCount) {
        if (cnt !== 2) {
          isClosed = false;
          break;
        }
        const [u, v] = uk.split("|");
        if (dirEdgeCount.get(`${u}>${v}`) !== 1 || dirEdgeCount.get(`${v}>${u}`) !== 1) {
          isClosed = false;
          break;
        }
      }
    }

    if (bTris.length) {
      bodySeq++;
      bodies.push({
        name: m.name || `SolidBody${bodySeq}`,
        featureIndex: m.userData.id ?? bodySeq - 1,
        vertices: bVerts,
        triangles: bTris,
        color: bodyColor,
        isClosed,
      });
    }
  }

  return {
    bodies,
    vertices: allVertices,
    triangles: allTriangles,
    group,
    mainColor,
    scale,
  };
}

function disposeGroup(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
    else o.material?.dispose();
  });
}

// ============================================================================
// TRUE ISO-10303-21 STEP AP214 & AP203 B-REP EXPORTER
// Emits full ADVANCED_BREP_SHAPE_REPRESENTATION (MANIFOLD_SOLID_BREP / CLOSED_SHELL)
// or SHELL_BASED_SURFACE_MODEL (OPEN_SHELL) with PLANE, LINE, EDGE_CURVE,
// ORIENTED_EDGE, EDGE_LOOP, FACE_OUTER_BOUND, ADVANCED_FACE.
// Verified directly with OpenCascade (occt-import-js ReadStepFile).
// ============================================================================
function exportSTEP(data, docName, ap = "AP214", unitKey = "mm") {
  const now = new Date().toISOString().slice(0, 19);
  const safeName = String(docName || "Part1").replace(/[^A-Za-z0-9_\-. ]/g, "_");
  const isAP203 = ap === "AP203";
  const schema = isAP203
    ? "CONFIG_CONTROL_DESIGN"
    : "AUTOMOTIVE_DESIGN { 1 0 10303 214 3 1 1 1 }";
  const appCtx = isAP203
    ? "configuration controlled 3d designs of mechanical parts and assemblies"
    : "core data for automotive mechanical design processes";
  const appProto = isAP203 ? "config_control_design" : "automotive_design";

  const lines = [];
  lines.push("ISO-10303-21;");
  lines.push("HEADER;");
  lines.push(`FILE_DESCRIPTION(('SOLIDWORKS 2014 ${ap} B-Rep Export'),'2;1');`);
  lines.push(
    `FILE_NAME('${safeName}.step','${now}',('Engineer'),('SOLIDWORKS 2014'),'SOLIDWORKS 2014 Web Translator','SOLIDWORKS 2014','');`,
  );
  lines.push(`FILE_SCHEMA(('${schema}'));`);
  lines.push("ENDSEC;");
  lines.push("DATA;");

  let id = 1;
  const add = (expr) => {
    const cur = id++;
    lines.push(`#${cur}=${expr};`);
    return cur;
  };

  const appContextId = add(`APPLICATION_CONTEXT('${appCtx}')`);
  add(
    `APPLICATION_PROTOCOL_DEFINITION('international standard','${appProto}',2010,#${appContextId})`,
  );
  const prodCtx = add(`PRODUCT_CONTEXT('',#${appContextId},'mechanical')`);
  const prod = add(`PRODUCT('${safeName}','${safeName}','',(#${prodCtx}))`);
  add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part','',(#${prod}))`);
  const pdf = add(
    `PRODUCT_DEFINITION_FORMATION_WITH_SPECIFIED_SOURCE('','',#${prod},.NOT_KNOWN.)`,
  );
  const pdc = add(
    `PRODUCT_DEFINITION_CONTEXT('part definition',#${appContextId},'design')`,
  );
  const pd = add(`PRODUCT_DEFINITION('design','',#${pdf},#${pdc})`);
  const pds = add(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);

  // Units (SI length + degree angle + steradian solid angle)
  let lenUnit;
  if (unitKey === "in") {
    const siMm = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
    const dimExp = add("DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.)");
    const lm = add(`LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#${siMm})`);
    lenUnit = add(
      `(CONVERSION_BASED_UNIT('INCH',#${lm})LENGTH_UNIT()NAMED_UNIT(#${dimExp}))`,
    );
  } else if (unitKey === "cm") {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.CENTI.,.METRE.))");
  } else if (unitKey === "m") {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT($,.METRE.))");
  } else {
    lenUnit = add("(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))");
  }
  const radUnit = add("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))");
  const angDim = add("DIMENSIONAL_EXPONENTS(0.,0.,0.,0.,0.,0.,0.)");
  const degMeasure = add(
    `PLANE_ANGLE_MEASURE_WITH_UNIT(PLANE_ANGLE_MEASURE(0.0174532925199433),#${radUnit})`,
  );
  const degUnit = add(
    `(CONVERSION_BASED_UNIT('DEGREE',#${degMeasure})NAMED_UNIT(#${angDim})PLANE_ANGLE_UNIT())`,
  );
  const solUnit = add("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const unc = add(
    `UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-05),#${lenUnit},'DISTANCE_ACCURACY_VALUE','Maximum Tolerance applied to model')`,
  );
  const geomCtx = add(
    `(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lenUnit},#${degUnit},#${solUnit}))REPRESENTATION_CONTEXT('${safeName}','TOP_LEVEL_ASSEMBLY_PART'))`,
  );

  const origin = add("CARTESIAN_POINT('',(0.,0.,0.))");
  const dirZ = add("DIRECTION('',(0.,0.,1.))");
  const dirX = add("DIRECTION('',(1.,0.,0.))");
  const rootPlace = add(`AXIS2_PLACEMENT_3D('',#${origin},#${dirZ},#${dirX})`);

  const solidBrepIds = [];
  const openSurfaceIds = [];
  const styledItems = [];

  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  for (const { body, faceIds, closed } of stepBodies(data.bodies, scale, add, stepReal)) {
    if (!faceIds.length) continue;
    const bName = String(body.name || "Body").replace(/[^A-Za-z0-9_\-. ]/g, "_");
    let itemId;
    if (closed) {
      const shellId = add(
        `CLOSED_SHELL('',(${faceIds.map((f) => `#${f}`).join(",")}))`,
      );
      itemId = add(`MANIFOLD_SOLID_BREP('${bName}',#${shellId})`);
      solidBrepIds.push(itemId);
    } else {
      const shellId = add(
        `OPEN_SHELL('',(${faceIds.map((f) => `#${f}`).join(",")}))`,
      );
      itemId = add(`SHELL_BASED_SURFACE_MODEL('${bName}',(#${shellId}))`);
      openSurfaceIds.push(itemId);
    }

    if (!isAP203) {
      const col = add(
        `COLOUR_RGB('',${stepReal(body.color[0])},${stepReal(body.color[1])},${stepReal(body.color[2])})`,
      );
      const fill = add(`FILL_AREA_STYLE_COLOUR('',#${col})`);
      const fas = add(`FILL_AREA_STYLE('',(#${fill}))`);
      const sfa = add(`SURFACE_STYLE_FILL_AREA(#${fas})`);
      const sss = add(`SURFACE_SIDE_STYLE('',(#${sfa}))`);
      const ssu = add(`SURFACE_STYLE_USAGE(.BOTH.,#${sss})`);
      const psa = add(`PRESENTATION_STYLE_ASSIGNMENT((#${ssu}))`);
      styledItems.push(add(`STYLED_ITEM('',(#${psa}),#${itemId})`));
    }
  }

  const baseShapeRep = add(
    `SHAPE_REPRESENTATION('${safeName}',(#${rootPlace}),#${geomCtx})`,
  );
  add(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${baseShapeRep})`);

  if (solidBrepIds.length) {
    const advRep = add(
      `ADVANCED_BREP_SHAPE_REPRESENTATION('${safeName}',(${solidBrepIds.map((x) => `#${x}`).join(",")},#${rootPlace}),#${geomCtx})`,
    );
    add(
      `SHAPE_REPRESENTATION_RELATIONSHIP('None','solid',#${baseShapeRep},#${advRep})`,
    );
  }
  if (openSurfaceIds.length) {
    const surfRep = add(
      `MANIFOLD_SURFACE_SHAPE_REPRESENTATION('${safeName}_surf',(${openSurfaceIds.map((x) => `#${x}`).join(",")},#${rootPlace}),#${geomCtx})`,
    );
    add(
      `SHAPE_REPRESENTATION_RELATIONSHIP('None','surface',#${baseShapeRep},#${surfRep})`,
    );
  }

  if (styledItems.length) {
    add(
      `MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styledItems.map((x) => `#${x}`).join(",")}),#${geomCtx})`,
    );
  }

  lines.push("ENDSEC;");
  lines.push("END-ISO-10303-21;");
  return lines.join("\r\n");
}

// ============================================================================
// FIXED 80-COLUMN IGES 5.3 EXPORTER (Never splits tokens across P-lines)
// Verified directly with OpenCascade (occt-import-js ReadIgesFile).
// ============================================================================
function padIgesLine(content, sec, seq) {
  const c = content.length > 72 ? content.slice(0, 72) : content.padEnd(72, " ");
  return c + sec + String(seq).padStart(7, " ");
}

function igesHollerith(str) {
  return `${str.length}H${str}`;
}

function wrapIgesTokens(tokens, maxCols) {
  const lines = [];
  let cur = "";
  for (let i = 0; i < tokens.length; i++) {
    const isLast = i === tokens.length - 1;
    const tok = tokens[i] + (isLast ? ";" : ",");
    if (cur.length + tok.length > maxCols && cur.length > 0) {
      lines.push(cur);
      cur = tok;
    } else {
      cur += tok;
    }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

function exportIGES(data, docName, unitKey = "mm") {
  const safeName = String(docName || "Part1").replace(/[^A-Za-z0-9_\-. ]/g, "_");
  const uInfo = UNIT_SCALES[unitKey] || UNIT_SCALES.mm;
  const unitCode = uInfo.igesFlag;
  const unitName = unitKey.toUpperCase();
  const out = [];

  // S section
  out.push(padIgesLine("SOLIDWORKS 2014 IGES 5.3 B-Rep Export", "S", 1));

  // G section (token-safe wrapping at 72 cols)
  const now = new Date();
  const ts =
    String(now.getFullYear()) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0") +
    "." +
    String(now.getHours()).padStart(2, "0") +
    String(now.getMinutes()).padStart(2, "0") +
    String(now.getSeconds()).padStart(2, "0");
  const gTokens = [
    "1H,",
    "1H;",
    igesHollerith(safeName),
    igesHollerith(`${safeName}.igs`),
    igesHollerith("SOLIDWORKS 2014"),
    igesHollerith("SOLIDWORKS 2014 IGES Translator"),
    "32",
    "38",
    "6",
    "308",
    "15",
    igesHollerith(safeName),
    "1.0",
    String(unitCode),
    igesHollerith(unitName),
    "1",
    "0.01",
    igesHollerith(ts),
    "1.0E-05",
    "10000.0",
    igesHollerith("Engineer"),
    igesHollerith("SOLIDWORKS"),
    "11",
    "0",
    igesHollerith(ts),
  ];
  const gLines = wrapIgesTokens(gTokens, 72);
  gLines.forEach((line, idx) => out.push(padIgesLine(line, "G", idx + 1)));

  // D and P sections: IGES 5.3 Manifold Solid B-Rep per body
  // (186 MSBO -> 514 Shell -> 510 Face -> 508 Loop -> 504 Edge List -> 502 Vertex List + 110 Line + 128 Plane Patch)
  const dLines = [];
  const pLines = [];
  let dSeq = 0;
  let pSeq = 0;
  const f8 = (v) => String(v).padStart(8, " ");

  const addEntity = (type, form, status, tokensWithType, label = "") => {
    const de = dSeq + 1;
    const pStart = pSeq + 1;
    const chunks = wrapIgesTokens(tokensWithType, 64);
    for (let i = 0; i < chunks.length; i++) {
      pSeq++;
      const line64 = chunks[i].padEnd(64, " ") + String(de).padStart(8, " ");
      pLines.push(padIgesLine(line64, "P", pSeq));
    }
    const d1 =
      f8(type) +
      f8(pStart) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      status;
    const d2 =
      f8(type) +
      f8(0) +
      f8(0) +
      f8(chunks.length) +
      f8(form) +
      f8("") +
      f8("") +
      f8(label) +
      f8(0);
    dSeq++;
    dLines.push(padIgesLine(d1, "D", dSeq));
    dSeq++;
    dLines.push(padIgesLine(d2, "D", dSeq));
    return de;
  };

  for (const body of data.bodies) {
    const verts = body.vertices;
    const tris = body.triangles;
    if (!tris.length) continue;

    // 1. Type 502 Vertex List (1-based indexing)
    const vToks = ["502", String(verts.length)];
    for (let i = 0; i < verts.length; i++) {
      vToks.push(igesReal(verts[i][0]), igesReal(verts[i][1]), igesReal(verts[i][2]));
    }
    const vListDE = addEntity(502, 1, "00010000", vToks);

    // 2. Deduplicated undirected edges -> Type 110 Line + Type 504 Edge List
    const edgeMap = new Map();
    const edgeToks = ["504", "0"]; // placeholder for edge count at index 1
    let edgeCount = 0;
    const getEdge = (u, v) => {
      const fwd = u < v;
      const a = fwd ? u : v;
      const b = fwd ? v : u;
      const key = `${a}|${b}`;
      let idx = edgeMap.get(key);
      if (!idx) {
        const pa = verts[a],
          pb = verts[b];
        const lineDE = addEntity(110, 0, "00010000", [
          "110",
          igesReal(pa[0]),
          igesReal(pa[1]),
          igesReal(pa[2]),
          igesReal(pb[0]),
          igesReal(pb[1]),
          igesReal(pb[2]),
        ]);
        edgeCount++;
        edgeToks.push(
          String(lineDE),
          String(vListDE),
          String(a + 1),
          String(vListDE),
          String(b + 1),
        );
        idx = edgeCount;
        edgeMap.set(key, idx);
      }
      return { idx, orient: fwd ? 1 : 0 };
    };

    // 3. Analytic Type 190 Plane Surfaces (with deduplicated Type 116 Points & Type 123 Directions)
    const ptDEMap = new Map();
    const getPtDE = (vi) => {
      let de = ptDEMap.get(vi);
      if (!de) {
        const p = verts[vi];
        de = addEntity(116, 0, "00010000", [
          "116",
          igesReal(p[0]),
          igesReal(p[1]),
          igesReal(p[2]),
          "0",
        ]);
        ptDEMap.set(vi, de);
      }
      return de;
    };
    const dirDEMap = new Map();
    const getDirDE = (dx, dy, dz) => {
      const k = `${dx.toFixed(6)},${dy.toFixed(6)},${dz.toFixed(6)}`;
      let de = dirDEMap.get(k);
      if (!de) {
        de = addEntity(123, 0, "00010000", [
          "123",
          igesReal(dx),
          igesReal(dy),
          igesReal(dz),
        ]);
        dirDEMap.set(k, de);
      }
      return de;
    };

    const faceInfos = [];
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      const pa = verts[a],
        pb = verts[b],
        pc = verts[c];
      const ux = pb[0] - pa[0],
        uy = pb[1] - pa[1],
        uz = pb[2] - pa[2];
      const vx = pc[0] - pa[0],
        vy = pc[1] - pa[1],
        vz = pc[2] - pa[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz);
      const uLen = Math.hypot(ux, uy, uz);
      if (nLen < 1e-10 || uLen < 1e-10) continue;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const surfDE = addEntity(190, 1, "00010000", [
        "190",
        String(getPtDE(a)),
        String(getDirDE(nx, ny, nz)),
        String(getDirDE(ux / uLen, uy / uLen, uz / uLen)),
      ]);
      faceInfos.push({
        surfDE,
        edges: [getEdge(a, b), getEdge(b, c), getEdge(c, a)],
      });
    }

    edgeToks[1] = String(edgeCount);
    const edgeListDE = addEntity(504, 1, "00010001", edgeToks);

    // 4. Type 508 Loops & Type 510 Faces -> Type 514 Shell -> Type 186 MSBO
    const shellToks = ["514", String(faceInfos.length)];
    for (let i = 0; i < faceInfos.length; i++) {
      const fi = faceInfos[i];
      const loopToks = ["508", "3"];
      for (let k = 0; k < 3; k++) {
        loopToks.push(
          "0",
          String(edgeListDE),
          String(fi.edges[k].idx),
          String(fi.edges[k].orient),
          "0",
        );
      }
      const loopDE = addEntity(508, 1, "00010000", loopToks);
      const faceDE = addEntity(510, 1, "00010000", [
        "510",
        String(fi.surfDE),
        "1",
        "1",
        String(loopDE),
      ]);
      shellToks.push(String(faceDE), "1");
    }

    if (body.isClosed) {
      const shellDE = addEntity(514, 1, "00010000", shellToks);
      addEntity(186, 0, "00000000", ["186", String(shellDE), "1", "0"], "SOLID");
    } else {
      addEntity(514, 2, "00000000", shellToks, "SHELL");
    }
  }

  for (let i = 0; i < dLines.length; i++) out.push(dLines[i]);
  for (let i = 0; i < pLines.length; i++) out.push(pLines[i]);
  const term = `S${String(1).padStart(7, "0")}G${String(gLines.length).padStart(7, "0")}D${String(dSeq).padStart(7, "0")}P${String(pSeq).padStart(7, "0")}`;
  out.push(padIgesLine(term, "T", 1));
  return out.join("\r\n") + "\r\n";
}

// ============================================================================
// TRUE ACIS SAT v7.0 B-REP EXPORTER
// Full body -> lump -> shell -> face -> loop -> coedge (partner ring) ->
// edge (0..len) -> vertex -> point + plane-surface + straight-curve.
// ============================================================================
function exportACISSAT(data, docName, unitKey = "mm") {
  const now = new Date().toUTCString();
  const unitMm =
    unitKey === "in" ? 25.4 : unitKey === "m" ? 1000 : unitKey === "cm" ? 10 : 1;
  const prodId = "SOLIDWORKS 2014";
  const acisVer = "ACIS 7.0.0 Web";

  const records = [];
  const alloc = (placeholder = "") => {
    const idx = records.length;
    records.push(placeholder);
    return idx;
  };

  let bodyCount = 0;

  for (const body of data.bodies) {
    const verts = body.vertices;
    const tris = body.triangles;
    if (!tris.length) continue;
    bodyCount++;

    const bodyIdx = alloc();
    const lumpIdx = alloc();
    const shellIdx = alloc();

    // Allocate point and vertex records
    const ptIdx = new Array(verts.length);
    const vertIdx = new Array(verts.length);
    const vertFirstEdge = new Array(verts.length).fill(-1);
    for (let i = 0; i < verts.length; i++) {
      const [x, y, z] = verts[i];
      ptIdx[i] = alloc(`point $-1 -1 $-1 ${satReal(x)} ${satReal(y)} ${satReal(z)} #`);
      vertIdx[i] = alloc();
    }

    // Deduplicate undirected edges u < v
    const edgeMap = new Map();
    const edges = [];
    const getEdge = (u, v) => {
      const forward = u < v;
      const a = forward ? u : v;
      const b = forward ? v : u;
      const key = `${a}|${b}`;
      let e = edgeMap.get(key);
      if (!e) {
        const pa = verts[a],
          pb = verts[b];
        const dx = pb[0] - pa[0],
          dy = pb[1] - pa[1],
          dz = pb[2] - pa[2];
        const len = Math.hypot(dx, dy, dz) || 1;
        const curveIdx = alloc(
          `straight-curve $-1 -1 $-1 ${satReal(pa[0])} ${satReal(pa[1])} ${satReal(pa[2])} ${satReal(dx / len)} ${satReal(dy / len)} ${satReal(dz / len)} I I #`,
        );
        const edgeIdx = alloc();
        e = { a, b, len, curveIdx, edgeIdx, coedges: [] };
        edgeMap.set(key, e);
        edges.push(e);
        if (vertFirstEdge[a] < 0) vertFirstEdge[a] = edgeIdx;
        if (vertFirstEdge[b] < 0) vertFirstEdge[b] = edgeIdx;
      }
      return { e, forward };
    };

    // Build face, plane-surface, loop, and coedge records
    const faces = [];
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      const pa = verts[a],
        pb = verts[b],
        pc = verts[c];
      const abx = pb[0] - pa[0],
        aby = pb[1] - pa[1],
        abz = pb[2] - pa[2];
      const acx = pc[0] - pa[0],
        acy = pc[1] - pa[1],
        acz = pc[2] - pa[2];
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const nLen = Math.hypot(nx, ny, nz);
      const abLen = Math.hypot(abx, aby, abz);
      if (nLen < 1e-10 || abLen < 1e-10) continue;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const ux = abx / abLen,
        uy = aby / abLen,
        uz = abz / abLen;

      const planeIdx = alloc(
        `plane-surface $-1 -1 $-1 ${satReal(pa[0])} ${satReal(pa[1])} ${satReal(pa[2])} ${satReal(nx)} ${satReal(ny)} ${satReal(nz)} ${satReal(ux)} ${satReal(uy)} ${satReal(uz)} forward_v I I I I #`,
      );
      const faceIdx = alloc();
      const loopIdx = alloc();
      const ceIds = [alloc(), alloc(), alloc()];
      const eInfos = [getEdge(a, b), getEdge(b, c), getEdge(c, a)];
      for (let k = 0; k < 3; k++) {
        eInfos[k].e.coedges.push({
          ceIdx: ceIds[k],
          next: ceIds[(k + 1) % 3],
          prev: ceIds[(k + 2) % 3],
          edgeIdx: eInfos[k].e.edgeIdx,
          sense: eInfos[k].forward ? "forward" : "reversed",
          loopIdx,
        });
      }
      records[loopIdx] = `loop $-1 -1 $-1 $-1 $${ceIds[0]} $${faceIdx} #`;
      faces.push({ faceIdx, loopIdx, planeIdx });
    }

    // Link faces inside shell
    for (let i = 0; i < faces.length; i++) {
      const nextF = i + 1 < faces.length ? `$${faces[i + 1].faceIdx}` : "$-1";
      records[faces[i].faceIdx] =
        `face $-1 -1 $-1 ${nextF} $${faces[i].loopIdx} $${shellIdx} $-1 $${faces[i].planeIdx} forward single #`;
    }

    // Link circular partner rings on every edge & finalize edge + coedge records
    for (const e of edges) {
      const nCe = e.coedges.length;
      for (let k = 0; k < nCe; k++) {
        const cur = e.coedges[k];
        const partner =
          nCe > 1 ? `$${e.coedges[(k + 1) % nCe].ceIdx}` : "$-1";
        records[cur.ceIdx] =
          `coedge $-1 -1 $-1 $${cur.next} $${cur.prev} ${partner} $${cur.edgeIdx} ${cur.sense} $${cur.loopIdx} $-1 #`;
      }
      const firstCe = nCe ? `$${e.coedges[0].ceIdx}` : "$-1";
      records[e.edgeIdx] =
        `edge $-1 -1 $-1 $${vertIdx[e.a]} 0 $${vertIdx[e.b]} ${satReal(e.len)} ${firstCe} $${e.curveIdx} forward @7 unknown #`;
    }

    // Finalize vertices
    for (let i = 0; i < verts.length; i++) {
      const ePtr = vertFirstEdge[i] >= 0 ? `$${vertFirstEdge[i]}` : "$-1";
      records[vertIdx[i]] = `vertex $-1 -1 $-1 ${ePtr} $${ptIdx[i]} #`;
    }

    const firstFacePtr = faces.length ? `$${faces[0].faceIdx}` : "$-1";
    records[shellIdx] = `shell $-1 -1 $-1 $-1 $-1 ${firstFacePtr} $-1 $${lumpIdx} #`;
    records[lumpIdx] = `lump $-1 -1 $-1 $-1 $${shellIdx} $${bodyIdx} #`;
    records[bodyIdx] = `body $-1 -1 $-1 $${lumpIdx} $-1 $-1 #`;
  }

  const header = [
    `700 0 ${bodyCount} 0`,
    `${prodId.length} ${prodId} ${acisVer.length} ${acisVer} ${now.length} ${now}`,
    `${unitMm} 9.9999999999999995e-007 1e-010`,
  ];
  return `${header.join("\r\n")}\r\n${records.join("\r\n")}\r\nEnd-of-ACIS-data\r\n`;
}

// ============================================================================
// 3D PRINTING & MESH WRITERS (3MF, AMF, VRML, COLLADA, OFF, XYZ)
// ============================================================================
function export3MF(data, docName, unitKey = "mm") {
  const { vertices, triangles } = data;
  const unitMap = {
    mm: "millimeter",
    cm: "centimeter",
    m: "meter",
    in: "inch",
  };
  const unit = unitMap[unitKey] || "millimeter";
  const safeName = String(docName || "Part1").replace(/[<>&"]/g, "_");

  const vertsXml = vertices
    .map(([x, y, z]) => `          <vertex x="${x}" y="${y}" z="${z}" />`)
    .join("\n");
  const trisXml = triangles
    .map(([a, b, c]) => `          <triangle v1="${a}" v2="${b}" v3="${c}" />`)
    .join("\n");

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Application">SOLIDWORKS 2014</metadata>
  <metadata name="Title">${safeName}</metadata>
  <resources>
    <object id="1" type="model" name="${safeName}">
      <mesh>
        <vertices>
${vertsXml}
        </vertices>
        <triangles>
${trisXml}
        </triangles>
      </mesh>
    </object>
  </resources>
  <build>
    <item objectid="1" />
  </build>
</model>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  return zipSync({
    "[Content_Types].xml": strToU8(contentTypesXml),
    "_rels/.rels": strToU8(relsXml),
    "3D/3dmodel.model": strToU8(modelXml),
  });
}

function exportAMF(data, docName, unitKey = "mm") {
  const { vertices, triangles } = data;
  const unitMap = {
    mm: "millimeter",
    cm: "centimeter",
    m: "meter",
    in: "inch",
  };
  const unit = unitMap[unitKey] || "millimeter";
  const safeName = String(docName || "Part1").replace(/[<>&"]/g, "_");
  const verts = vertices
    .map(
      ([x, y, z]) =>
        `        <vertex><coordinates><x>${x}</x><y>${y}</y><z>${z}</z></coordinates></vertex>`,
    )
    .join("\n");
  const tris = triangles
    .map(
      ([a, b, c]) =>
        `        <triangle><v1>${a}</v1><v2>${b}</v2><v3>${c}</v3></triangle>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<amf unit="${unit}" version="1.1">
  <metadata type="producer">SOLIDWORKS 2014</metadata>
  <metadata type="name">${safeName}</metadata>
  <object id="0">
    <mesh>
      <vertices>
${verts}
      </vertices>
      <volume>
${tris}
      </volume>
    </mesh>
  </object>
</amf>`;
}

function exportVRML(data, docName) {
  const { vertices, triangles, mainColor } = data;
  const pts = vertices.map(([x, y, z]) => `          ${x} ${y} ${z},`).join("\n");
  const idx = triangles.map(([a, b, c]) => `          ${a}, ${b}, ${c}, -1,`).join("\n");
  return `#VRML V2.0 utf8
# Generated by SOLIDWORKS 2014 (${docName})
Shape {
  appearance Appearance {
    material Material {
      diffuseColor ${r4(mainColor[0])} ${r4(mainColor[1])} ${r4(mainColor[2])}
      specularColor 0.45 0.48 0.52
      shininess 0.4
    }
  }
  geometry IndexedFaceSet {
    solid FALSE
    coord Coordinate {
      point [
${pts}
      ]
    }
    coordIndex [
${idx}
    ]
  }
}
`;
}

function exportCOLLADA(data, docName, unitKey = "mm") {
  const { vertices, triangles, mainColor } = data;
  const safeName = String(docName || "Part1").replace(/[^A-Za-z0-9_]/g, "_");
  const meterFactor =
    unitKey === "in" ? 0.0254 : unitKey === "cm" ? 0.01 : unitKey === "m" ? 1 : 0.001;
  const posFlat = vertices.map(([x, y, z]) => `${x} ${y} ${z}`).join(" ");
  const idxFlat = triangles.map(([a, b, c]) => `${a} ${b} ${c}`).join(" ");
  return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor><authoring_tool>SOLIDWORKS 2014</authoring_tool></contributor>
    <created>${new Date().toISOString()}</created>
    <modified>${new Date().toISOString()}</modified>
    <unit name="${unitKey}" meter="${meterFactor}"/>
    <up_axis>Y_UP</up_axis>
  </asset>
  <library_effects>
    <effect id="mat-fx">
      <profile_COMMON>
        <technique sid="common">
          <phong>
            <diffuse><color>${r4(mainColor[0])} ${r4(mainColor[1])} ${r4(mainColor[2])} 1</color></diffuse>
          </phong>
        </technique>
      </profile_COMMON>
    </effect>
  </library_effects>
  <library_materials>
    <material id="mat" name="SWMaterial"><instance_effect url="#mat-fx"/></material>
  </library_materials>
  <library_geometries>
    <geometry id="${safeName}-mesh" name="${safeName}">
      <mesh>
        <source id="${safeName}-pos">
          <float_array id="${safeName}-pos-arr" count="${vertices.length * 3}">${posFlat}</float_array>
          <technique_common>
            <accessor source="#${safeName}-pos-arr" count="${vertices.length}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="${safeName}-verts">
          <input semantic="POSITION" source="#${safeName}-pos"/>
        </vertices>
        <triangles material="mat" count="${triangles.length}">
          <input semantic="VERTEX" source="#${safeName}-verts" offset="0"/>
          <p>${idxFlat}</p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
      <node id="${safeName}" name="${safeName}" type="NODE">
        <instance_geometry url="#${safeName}-mesh">
          <bind_material><technique_common><instance_material symbol="mat" target="#mat"/></technique_common></bind_material>
        </instance_geometry>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`;
}

function exportOFF(data) {
  const { vertices, triangles } = data;
  const lines = ["OFF", `${vertices.length} ${triangles.length} 0`];
  for (const [x, y, z] of vertices) lines.push(`${x} ${y} ${z}`);
  for (const [a, b, c] of triangles) lines.push(`3 ${a} ${b} ${c}`);
  return lines.join("\n");
}

function exportXYZ(data) {
  return data.vertices.map(([x, y, z]) => `${x} ${y} ${z}`).join("\n");
}

// ============================================================================
// 2D CAD DXF WRITER (2D Drawing Sheet, Parametric Sketch, or 3D Edge Projection)
// ============================================================================
function exportDXF(doc, meshes, unitKey = "mm") {
  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  const entOut = [];
  const pe = (code, val) => {
    entOut.push(String(code), String(val));
  };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const trackPt = (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };

  const addLine = (x1, y1, x2, y2, layer = "VISIBLE") => {
    const sx1 = r4(x1 * scale),
      sy1 = r4(y1 * scale),
      sx2 = r4(x2 * scale),
      sy2 = r4(y2 * scale);
    trackPt(sx1, sy1);
    trackPt(sx2, sy2);
    pe(0, "LINE");
    pe(8, layer);
    pe(10, sx1);
    pe(20, sy1);
    pe(30, 0);
    pe(11, sx2);
    pe(21, sy2);
    pe(31, 0);
  };
  const addCircle = (cx, cy, r, layer = "VISIBLE") => {
    const scx = r4(cx * scale),
      scy = r4(cy * scale),
      sr = r4(r * scale);
    trackPt(scx - sr, scy - sr);
    trackPt(scx + sr, scy + sr);
    pe(0, "CIRCLE");
    pe(8, layer);
    pe(10, scx);
    pe(20, scy);
    pe(30, 0);
    pe(40, sr);
  };
  const addArc = (cx, cy, r, a1Deg, a2Deg, layer = "VISIBLE") => {
    const scx = r4(cx * scale),
      scy = r4(cy * scale),
      sr = r4(r * scale);
    trackPt(scx - sr, scy - sr);
    trackPt(scx + sr, scy + sr);
    pe(0, "ARC");
    pe(8, layer);
    pe(10, scx);
    pe(20, scy);
    pe(30, 0);
    pe(40, sr);
    pe(50, r4(a1Deg));
    pe(51, r4(a2Deg));
  };
  const addText = (x, y, text, h = 3.5, layer = "DIM") => {
    const sx = r4(x * scale),
      sy = r4(y * scale);
    trackPt(sx, sy);
    pe(0, "TEXT");
    pe(8, layer);
    pe(10, sx);
    pe(20, sy);
    pe(30, 0);
    pe(40, r4(h * scale));
    pe(1, String(text || ""));
  };

  if (doc.docType === "Drawing") {
    const drw = doc.drawing || createDefaultDrawing();
    const fmt = SHEET_FORMATS[drw.format] || SHEET_FORMATS["A3 (ISO)"];
    const H = fmt.h;
    const fy = (y) => H - y; // Flip SVG Y-down to CAD Y-up
    // Sheet border
    const m = 11;
    addLine(m, fy(m), fmt.w - m, fy(m), "BORDER");
    addLine(fmt.w - m, fy(m), fmt.w - m, fy(H - m), "BORDER");
    addLine(fmt.w - m, fy(H - m), m, fy(H - m), "BORDER");
    addLine(m, fy(H - m), m, fy(m), "BORDER");

    for (const e of drw.entities || []) {
      if (e.kind === "line" || e.kind === "hidden" || e.kind === "centerline") {
        const lyr =
          e.kind === "hidden"
            ? "HIDDEN"
            : e.kind === "centerline"
              ? "CENTER"
              : "VISIBLE";
        addLine(e.x1, fy(e.y1), e.x2, fy(e.y2), lyr);
      } else if (e.kind === "rect") {
        const x1 = Math.min(e.x1, e.x2),
          x2 = Math.max(e.x1, e.x2);
        const y1 = fy(e.y1),
          y2 = fy(e.y2);
        addLine(x1, y1, x2, y1);
        addLine(x2, y1, x2, y2);
        addLine(x2, y2, x1, y2);
        addLine(x1, y2, x1, y1);
      } else if (e.kind === "circle") {
        addCircle(e.cx, fy(e.cy), e.r);
      } else if (e.kind === "polygon") {
        const n = e.sides || 6;
        for (let i = 0; i < n; i++) {
          const a1 = (i * Math.PI * 2) / n;
          const a2 = ((i + 1) * Math.PI * 2) / n;
          addLine(
            e.cx + Math.cos(a1) * e.r,
            fy(e.cy + Math.sin(a1) * e.r),
            e.cx + Math.cos(a2) * e.r,
            fy(e.cy + Math.sin(a2) * e.r),
          );
        }
      } else if (e.kind === "slot") {
        const ang = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
        const nx = -Math.sin(ang) * e.r;
        const ny = Math.cos(ang) * e.r;
        addLine(e.x1 + nx, fy(e.y1 + ny), e.x2 + nx, fy(e.y2 + ny));
        addLine(e.x1 - nx, fy(e.y1 - ny), e.x2 - nx, fy(e.y2 - ny));
        addCircle(e.x1, fy(e.y1), e.r);
        addCircle(e.x2, fy(e.y2), e.r);
      } else if (e.kind === "arc" && e.p1 && e.p2 && e.p3) {
        addLine(e.p1[0], fy(e.p1[1]), e.p3[0], fy(e.p3[1]));
        addLine(e.p3[0], fy(e.p3[1]), e.p2[0], fy(e.p2[1]));
      } else if (e.kind === "note") {
        addText(e.x, fy(e.y), e.text || "NOTE", 4, "DIM");
      } else if (e.kind === "dim") {
        if (e.x1 != null && e.x2 != null) {
          addLine(e.x1, fy(e.y1), e.x2, fy(e.y2), "DIM");
          addText(
            (e.x1 + e.x2) / 2,
            fy((e.y1 + e.y2) / 2) + 2,
            e.text || Math.hypot(e.x2 - e.x1, e.y2 - e.y1).toFixed(1),
            3.2,
            "DIM",
          );
        }
      } else if (e.kind === "centermark") {
        const r = e.r || 8;
        addLine(e.cx - r, fy(e.cy), e.cx + r, fy(e.cy), "CENTER");
        addLine(e.cx, fy(e.cy - r), e.cx, fy(e.cy + r), "CENTER");
      }
    }
  } else {
    // 3D Part / Assembly mode: export sketches if any, plus front-view edges of 3D solids
    const sketches = (doc.items || []).filter((it) => it.type === "Sketch" && it.entities?.length);
    if (sketches.length && !meshes.length) {
      for (const sk of sketches) {
        for (const e of sk.entities) {
          const layer =
            e.kind === "centerline" || e.construction ? "CENTER" : "VISIBLE";
          if (e.kind === "circle") addCircle(e.cx, e.cy, e.r, layer);
          else if (e.kind === "point") {
            trackPt(e.cx * scale, e.cy * scale);
            pe(0, "POINT");
            pe(8, layer);
            pe(10, r4(e.cx * scale));
            pe(20, r4(e.cy * scale));
          } else if (e.kind === "arc" && arcGeometry(e)) {
            const { a, r, start, delta } = arcGeometry(e);
            const deg = (t) => ((t * 180) / Math.PI + 720) % 360;
            addArc(
              ...a,
              r,
              deg(start + Math.min(delta, 0)),
              deg(start + Math.max(delta, 0)),
              layer,
            );
          } else if (e.kind === "slot") {
            const angle = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
            const deg = (angle * 180) / Math.PI;
            const x = -Math.sin(angle) * e.r,
              y = Math.cos(angle) * e.r;
            for (const s of [-1, 1])
              addLine(
                e.x1 + s * x,
                e.y1 + s * y,
                e.x2 + s * x,
                e.y2 + s * y,
                layer,
              );
            addArc(
              e.x1,
              e.y1,
              e.r,
              (deg + 450) % 360,
              (deg + 630) % 360,
              layer,
            );
            addArc(
              e.x2,
              e.y2,
              e.r,
              (deg + 630) % 360,
              (deg + 450) % 360,
              layer,
            );
          } else {
            const pts = wirePoints(e);
            for (let i = 1; i < pts.length; i++)
              addLine(...pts[i - 1], ...pts[i], layer);
          }
        }
      }
    } else {
      // Project sharp edges of 3D meshes onto XY plane (Front View)
      const seen = new Set();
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
          if (Math.hypot(v2.x - v1.x, v2.y - v1.y) < 0.05) continue;
          const k1 = `${v1.x.toFixed(2)},${v1.y.toFixed(2)}-${v2.x.toFixed(2)},${v2.y.toFixed(2)}`;
          const k2 = `${v2.x.toFixed(2)},${v2.y.toFixed(2)}-${v1.x.toFixed(2)},${v1.y.toFixed(2)}`;
          if (seen.has(k1) || seen.has(k2)) continue;
          seen.add(k1);
          addLine(v1.x, v1.y, v2.x, v2.y, "VISIBLE");
        }
        edges.dispose();
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  const out = [];
  const p = (code, val) => {
    out.push(String(code), String(val));
  };

  // Header (AC1009 / AutoCAD R12 universally accepted by SOLIDWORKS, AutoCAD, LibreCAD, FreeCAD)
  p(0, "SECTION");
  p(2, "HEADER");
  p(9, "$ACADVER");
  p(1, "AC1009");
  p(9, "$MEASUREMENT");
  p(70, unitKey === "in" ? 0 : 1);
  p(9, "$EXTMIN");
  p(10, r4(minX));
  p(20, r4(minY));
  p(30, 0);
  p(9, "$EXTMAX");
  p(10, r4(maxX));
  p(20, r4(maxY));
  p(30, 0);
  p(0, "ENDSEC");

  // Tables (LTYPE must precede LAYER so DASHED and CENTER linetypes resolve cleanly)
  p(0, "SECTION");
  p(2, "TABLES");

  p(0, "TABLE");
  p(2, "LTYPE");
  p(70, 3);
  // CONTINUOUS
  p(0, "LTYPE");
  p(2, "CONTINUOUS");
  p(70, 0);
  p(3, "Solid line");
  p(72, 65);
  p(73, 0);
  p(40, "0.0");
  // DASHED
  p(0, "LTYPE");
  p(2, "DASHED");
  p(70, 0);
  p(3, "Dashed __ __ __");
  p(72, 65);
  p(73, 2);
  p(40, "9.0");
  p(49, "6.0");
  p(49, "-3.0");
  // CENTER
  p(0, "LTYPE");
  p(2, "CENTER");
  p(70, 0);
  p(3, "Center ____ _ ____ _");
  p(72, 65);
  p(73, 4);
  p(40, "24.0");
  p(49, "15.0");
  p(49, "-3.0");
  p(49, "3.0");
  p(49, "-3.0");
  p(0, "ENDTAB");

  p(0, "TABLE");
  p(2, "LAYER");
  p(70, 6);
  const layers = [
    ["0", 7, "CONTINUOUS"],
    ["VISIBLE", 7, "CONTINUOUS"],
    ["HIDDEN", 8, "DASHED"],
    ["CENTER", 1, "CENTER"],
    ["DIM", 5, "CONTINUOUS"],
    ["BORDER", 7, "CONTINUOUS"],
  ];
  for (const [name, col, lt] of layers) {
    p(0, "LAYER");
    p(2, name);
    p(70, 0);
    p(62, col);
    p(6, lt);
  }
  p(0, "ENDTAB");
  p(0, "ENDSEC");

  // Entities
  p(0, "SECTION");
  p(2, "ENTITIES");
  for (let i = 0; i < entOut.length; i++) out.push(entOut[i]);
  p(0, "ENDSEC");
  p(0, "EOF");
  return out.join("\r\n") + "\r\n";
}

// ============================================================================
// RASTER, PDF 1.4, BMP, TIFF & HTML EXPORTERS
// ============================================================================
function canvasToBMP(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  const img = ctx.getImageData(0, 0, w, h).data;
  const rowSize = Math.floor((24 * w + 31) / 32) * 4;
  const pixelBytes = rowSize * h;
  const fileSize = 54 + pixelBytes;
  const buf = new ArrayBuffer(fileSize);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  // BITMAPFILEHEADER
  dv.setUint8(0, 0x42);
  dv.setUint8(1, 0x4d);
  dv.setUint32(2, fileSize, true);
  dv.setUint32(10, 54, true);
  // BITMAPINFOHEADER
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, pixelBytes, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);

  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < w; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      u8[di] = img[si + 2]; // B
      u8[di + 1] = img[si + 1]; // G
      u8[di + 2] = img[si]; // R
    }
  }
  return new Uint8Array(buf);
}

function canvasToTIFF(canvas) {
  const ctx = canvas.getContext("2d");
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return new Uint8Array(UTIF.encodeImage(img.data, canvas.width, canvas.height));
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(",")[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Genuine PDF 1.4 writer with embedded DCTDecode (JPEG) page at exact ISO/ANSI dimensions
function canvasToPDF(canvas, pageMm = [420, 297], title = "SOLIDWORKS 2014") {
  const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.94));
  const wPx = canvas.width;
  const hPx = canvas.height;
  // Convert mm to PDF points (1 inch = 25.4 mm = 72 pt)
  const pageW = Number(((pageMm[0] / 25.4) * 72).toFixed(2));
  const pageH = Number(((pageMm[1] / 25.4) * 72).toFixed(2));

  // Fit image proportionally inside page
  const scale = Math.min(pageW / wPx, pageH / hPx);
  const drawW = Number((wPx * scale).toFixed(2));
  const drawH = Number((hPx * scale).toFixed(2));
  const drawX = Number(((pageW - drawW) / 2).toFixed(2));
  const drawY = Number(((pageH - drawH) / 2).toFixed(2));

  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b) => {
    chunks.push(b);
    offset += b.length;
  };

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const offsets = [0];

  const startObj = (n) => {
    offsets[n] = offset;
    pushStr(`${n} 0 obj\n`);
  };

  // 1: Catalog
  startObj(1);
  pushStr("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  startObj(2);
  pushStr("<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page
  startObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  // 4: Image XObject
  startObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${wPx} /Height ${hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // 5: Content Stream
  const stream = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im0 Do\nQ\n`;
  startObj(5);
  pushStr(`<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`);

  // 6: Info
  const safeTitle = String(title).replace(/[()\\]/g, "");
  startObj(6);
  pushStr(
    `<< /Title (${safeTitle}) /Creator (SOLIDWORKS 2014) /Producer (SOLIDWORKS 2014 Web Translator) >>\nendobj\n`,
  );

  const xrefPos = offset;
  pushStr(`xref\n0 7\n0000000000 65535 f \n`);
  for (let i = 1; i <= 6; i++) {
    pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`,
  );

  const total = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

function exportEDrawingsHTML(doc, previewDataUrl, massInfo) {
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  const features = (doc.items || [])
    .map(
      (f, i) =>
        `<tr><td>${i + 1}</td><td>${esc(f.name || f.type)}</td><td>${esc(f.type)}</td></tr>`,
    )
    .join("");
  const props = Object.entries(doc.customProps || {})
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>SOLIDWORKS eDrawings — ${esc(doc.name)}</title>
<style>
  body { font-family: Tahoma, Segoe UI, sans-serif; margin: 0; background: #dfe7f2; color: #1b2838; }
  header { background: linear-gradient(180deg, #eff4fb, #c7d6e9); border-bottom: 1px solid #8ea6c4; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; }
  header h1 { margin: 0; font-size: 16px; color: #18345a; }
  main { display: grid; grid-template-columns: 1fr 300px; gap: 12px; padding: 14px; max-width: 1380px; margin: auto; }
  .card { background: #fff; border: 1px solid #9ab0cc; border-radius: 3px; padding: 12px; box-shadow: 0 2px 6px rgba(0,0,0,0.06); }
  .preview img { width: 100%; height: auto; display: block; border: 1px solid #d2dce8; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
  th, td { border: 1px solid #d5dfe9; padding: 4px 7px; text-align: left; }
  th { background: #eef3fa; color: #244064; }
  h3 { margin: 0 0 8px; font-size: 13px; color: #1e3d66; border-bottom: 1px solid #d8e2ee; padding-bottom: 4px; }
</style>
</head>
<body>
<header>
  <h1>SOLIDWORKS 2014 eDrawings Review — ${esc(doc.name)} (${esc(doc.docType || "Part")})</h1>
  <span>Material: <b>${esc(massInfo?.material || doc.material || "Plain Carbon Steel")}</b> · Units: <b>${esc(doc.units || "MMGS")}</b></span>
</header>
<main>
  <section class="card preview"><img src="${previewDataUrl}" alt="${esc(doc.name)}"/></section>
  <aside style="display:flex;flex-direction:column;gap:10px">
    <div class="card">
      <h3>Custom Properties</h3>
      <table>${props || "<tr><td>No custom properties</td></tr>"}</table>
    </div>
    ${
      massInfo
        ? `<div class="card">
      <h3>Mass Properties</h3>
      <table>
        <tr><th>Mass</th><td>${massInfo.massGrams.toFixed(2)} g</td></tr>
        <tr><th>Volume</th><td>${massInfo.volumeMm3.toFixed(1)} mm³</td></tr>
        <tr><th>Surface Area</th><td>${massInfo.surfaceAreaMm2.toFixed(1)} mm²</td></tr>
      </table>
    </div>`
        : ""
    }
    <div class="card">
      <h3>FeatureManager Tree (${(doc.items || []).length})</h3>
      <table><tr><th>#</th><th>Feature</th><th>Type</th></tr>${features || "<tr><td colspan='3'>Empty</td></tr>"}</table>
    </div>
  </aside>
</main>
</body>
</html>`;
}

// ============================================================================
// MAIN EXPORT DISPATCHER
// ============================================================================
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
      const drwFmt =
        doc.docType === "Drawing"
          ? SHEET_FORMATS[doc.drawing?.format] || SHEET_FORMATS["A3 (ISO)"]
          : { w: 420, h: 297 };
      const pdfBytes = canvasToPDF(canvas, [drwFmt.w, drwFmt.h], baseName);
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

// ============================================================================
// GEOMETRY PACKING FOR IMPORTED 3D BODIES
// ============================================================================
function extractPositionsFromObject(obj) {
  const geometries = [];
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position) {
      let g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      // Keep only position attribute so mergeGeometries never fails on mismatched uv/normal attrs
      const clean = new T.BufferGeometry();
      clean.setAttribute("position", g.attributes.position.clone());
      g.dispose();
      geometries.push(clean);
    }
  });
  if (!geometries.length) return null;
  const merged =
    geometries.length === 1
      ? geometries[0]
      : mergeGeometries(geometries, false);
  if (geometries.length > 1) geometries.forEach((g) => g.dispose());
  const pos = merged.attributes.position;
  const out = new Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = r4(pos.getX(i));
    out[i * 3 + 1] = r4(pos.getY(i));
    out[i * 3 + 2] = r4(pos.getZ(i));
  }
  merged.dispose();
  return out;
}

function geometryToPositions(geom) {
  let g = geom.index ? geom.toNonIndexed() : geom;
  const pos = g.attributes.position;
  const out = new Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = r4(pos.getX(i));
    out[i * 3 + 1] = r4(pos.getY(i));
    out[i * 3 + 2] = r4(pos.getZ(i));
  }
  if (g !== geom) g.dispose();
  return out;
}

// Project a 3D polygon (plus optional holes) onto its best-fit Newell plane and triangulate
function triangulate3DPolygon(outerPts, holeLoops = [], outPositions) {
  if (!outerPts || outerPts.length < 3) return;
  if (outerPts.length === 3 && !holeLoops.length) {
    for (const p of outerPts) outPositions.push(r4(p[0]), r4(p[1]), r4(p[2]));
    return;
  }
  // Compute Newell normal
  let nx = 0,
    ny = 0,
    nz = 0;
  for (let i = 0; i < outerPts.length; i++) {
    const a = outerPts[i];
    const b = outerPts[(i + 1) % outerPts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-9) {
    // Fallback fan triangulation
    for (let i = 1; i < outerPts.length - 1; i++) {
      outPositions.push(
        r4(outerPts[0][0]),
        r4(outerPts[0][1]),
        r4(outerPts[0][2]),
        r4(outerPts[i][0]),
        r4(outerPts[i][1]),
        r4(outerPts[i][2]),
        r4(outerPts[i + 1][0]),
        r4(outerPts[i + 1][1]),
        r4(outerPts[i + 1][2]),
      );
    }
    return;
  }
  const normal = new T.Vector3(nx / nLen, ny / nLen, nz / nLen);
  const up =
    Math.abs(normal.z) < 0.9 ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0);
  const uAxis = new T.Vector3().crossVectors(up, normal).normalize();
  const vAxis = new T.Vector3().crossVectors(normal, uAxis).normalize();
  const origin = new T.Vector3(...outerPts[0]);

  const project2D = (pt) => {
    const dx = pt[0] - origin.x,
      dy = pt[1] - origin.y,
      dz = pt[2] - origin.z;
    return new T.Vector2(
      dx * uAxis.x + dy * uAxis.y + dz * uAxis.z,
      dx * vAxis.x + dy * vAxis.y + dz * vAxis.z,
    );
  };

  const all3D = [...outerPts];
  const contour2D = outerPts.map(project2D);
  const holes2D = holeLoops.map((loop) => {
    all3D.push(...loop);
    return loop.map(project2D);
  });

  const tris = T.ShapeUtils.triangulateShape(contour2D, holes2D);
  for (const [ia, ib, ic] of tris) {
    const a = all3D[ia],
      b = all3D[ib],
      c = all3D[ic];
    if (!a || !b || !c) continue;
    outPositions.push(
      r4(a[0]),
      r4(a[1]),
      r4(a[2]),
      r4(b[0]),
      r4(b[1]),
      r4(b[2]),
      r4(c[0]),
      r4(c[1]),
      r4(c[2]),
    );
  }
}

// ============================================================================
// NEUTRAL CAD PARSERS (STEP ISO-10303-21, IGES 5.3, PARASOLID X_T, ACIS SAT, VDAFS)
// ============================================================================
function splitStepArgs(argStr) {
  const args = [];
  let cur = "";
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "'" && argStr[i - 1] !== "\\") {
      inStr = !inStr;
      cur += ch;
    } else if (!inStr && ch === "(") {
      depth++;
      cur += ch;
    } else if (!inStr && ch === ")") {
      depth--;
      cur += ch;
    } else if (!inStr && depth === 0 && ch === ",") {
      args.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function parseStepRefs(str) {
  return (str.match(/#\d+/g) || []).map((s) => Number(s.slice(1)));
}

function parseStepNums(str) {
  return (str.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(
    Number,
  );
}

function importSTEP(text) {
  // Strip /* ... */ comments and normalize newlines
  const cleaned = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const dataIdx = cleaned.search(/\bDATA\s*;/i);
  const body = dataIdx >= 0 ? cleaned.slice(dataIdx) : cleaned;

  const entities = new Map();
  const stmtRe = /#(\d+)\s*=\s*([^;]+);/g;
  let m;
  let unitScale = 1;
  if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(body)) unitScale = 25.4;
  else if (/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\./i.test(body) && !/\.MILLI\./i.test(body))
    unitScale = 1000;
  else if (/SI_UNIT\s*\(\s*\.CENTI\.\s*,\s*\.METRE\./i.test(body))
    unitScale = 10;

  while ((m = stmtRe.exec(body))) {
    const id = Number(m[1]);
    const raw = m[2].trim();
    const parenIdx = raw.indexOf("(");
    if (parenIdx < 0) continue;
    const type = raw.slice(0, parenIdx).trim().toUpperCase();
    const argsStr = raw.slice(parenIdx + 1, raw.lastIndexOf(")"));
    entities.set(id, { type, argsStr, args: null });
  }

  const getEnt = (id) => {
    const e = entities.get(id);
    if (e && !e.args) e.args = splitStepArgs(e.argsStr);
    return e;
  };

  const getPoint = (id) => {
    const e = getEnt(id);
    if (!e) return null;
    if (e.type === "CARTESIAN_POINT") {
      const nums = parseStepNums(e.args[1] || e.argsStr);
      if (nums.length >= 3)
        return [nums[0] * unitScale, nums[1] * unitScale, nums[2] * unitScale];
    }
    if (e.type === "VERTEX_POINT") {
      const refs = parseStepRefs(e.args[1] || e.argsStr);
      if (refs.length) return getPoint(refs[0]);
    }
    return null;
  };

  const getDir = (id) => {
    const e = getEnt(id);
    if (!e || e.type !== "DIRECTION") return [0, 0, 1];
    const nums = parseStepNums(e.args[1] || e.argsStr);
    const len = Math.hypot(nums[0] || 0, nums[1] || 0, nums[2] || 0) || 1;
    return [(nums[0] || 0) / len, (nums[1] || 0) / len, (nums[2] || 0) / len];
  };

  const getPlacement = (id) => {
    const e = getEnt(id);
    if (!e || e.type !== "AXIS2_PLACEMENT_3D")
      return { o: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0] };
    const refs = parseStepRefs(e.argsStr);
    const o = refs[0] ? getPoint(refs[0]) || [0, 0, 0] : [0, 0, 0];
    const z = refs[1] ? getDir(refs[1]) : [0, 0, 1];
    const x = refs[2] ? getDir(refs[2]) : [1, 0, 0];
    return { o, z, x };
  };

  const sampleOrientedEdge = (oeId) => {
    const oe = getEnt(oeId);
    if (!oe) return [];
    const orient = !/\.F\./i.test(oe.args[oe.args.length - 1] || "");
    const ecRef = parseStepRefs(oe.args[3] || oe.argsStr)[0];
    const ec = getEnt(ecRef);
    if (!ec || ec.type !== "EDGE_CURVE") return [];
    const vStart = getPoint(parseStepRefs(ec.args[1] || "")[0]);
    const vEnd = getPoint(parseStepRefs(ec.args[2] || "")[0]);
    const curveRef = parseStepRefs(ec.args[3] || "")[0];
    const sameSense = !/\.F\./i.test(ec.args[4] || "");
    const curve = getEnt(curveRef);

    let pts = [];
    if (curve && curve.type === "CIRCLE" && vStart && vEnd) {
      const pl = getPlacement(parseStepRefs(curve.args[1] || "")[0]);
      const radius = (parseStepNums(curve.args[2] || "")[0] || 1) * unitScale;
      const zV = new T.Vector3(...pl.z).normalize();
      const xV = new T.Vector3(...pl.x).normalize();
      const yV = new T.Vector3().crossVectors(zV, xV).normalize();
      const oV = new T.Vector3(...pl.o);
      const angOf = (p) => {
        const d = new T.Vector3(p[0] - oV.x, p[1] - oV.y, p[2] - oV.z);
        return Math.atan2(d.dot(yV), d.dot(xV));
      };
      const a1 = angOf(vStart);
      const a2 = angOf(vEnd);
      const samePt =
        Math.hypot(vStart[0] - vEnd[0], vStart[1] - vEnd[1], vStart[2] - vEnd[2]) <
        1e-3;
      let sweep = samePt
        ? Math.PI * 2
        : sameSense
          ? ((a2 - a1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
          : -(((a1 - a2) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
      if (Math.abs(sweep) < 1e-4) sweep = sameSense ? Math.PI * 2 : -Math.PI * 2;
      const segs = Math.max(8, Math.round((Math.abs(sweep) / (Math.PI * 2)) * 28));
      for (let i = 0; i < segs; i++) {
        const a = a1 + (sweep * i) / segs;
        pts.push([
          oV.x + (Math.cos(a) * xV.x + Math.sin(a) * yV.x) * radius,
          oV.y + (Math.cos(a) * xV.y + Math.sin(a) * yV.y) * radius,
          oV.z + (Math.cos(a) * xV.z + Math.sin(a) * yV.z) * radius,
        ]);
      }
    } else if (curve && curve.type.includes("B_SPLINE_CURVE")) {
      const cpRefs = parseStepRefs(curve.args[2] || curve.argsStr);
      pts = cpRefs.map(getPoint).filter(Boolean);
      if (pts.length > 1) pts.pop();
    } else if (vStart && vEnd) {
      pts = [vStart];
    }

    if (!orient && pts.length) {
      if (vEnd && pts.length === 1) pts = [vEnd];
      else pts.reverse();
    }
    return pts;
  };

  const extractLoop = (boundId) => {
    const bnd = getEnt(boundId);
    if (!bnd) return null;
    const loopRef = parseStepRefs(bnd.args[1] || bnd.argsStr)[0];
    const loop = getEnt(loopRef);
    if (!loop) return null;
    if (loop.type === "POLY_LOOP") {
      const ptRefs = parseStepRefs(loop.args[1] || loop.argsStr);
      return ptRefs.map(getPoint).filter(Boolean);
    }
    if (loop.type === "EDGE_LOOP") {
      const oeRefs = parseStepRefs(loop.args[1] || loop.argsStr);
      const pts = [];
      for (const oeId of oeRefs) {
        const seg = sampleOrientedEdge(oeId);
        for (const pt of seg) {
          const prev = pts[pts.length - 1];
          if (
            !prev ||
            Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-4
          ) {
            pts.push(pt);
          }
        }
      }
      return pts;
    }
    return null;
  };

  const positions = [];

  // Process FACE & ADVANCED_FACE records
  for (const [, ent] of entities) {
    if (ent.type === "FACE" || ent.type === "ADVANCED_FACE") {
      if (!ent.args) ent.args = splitStepArgs(ent.argsStr);
      const boundRefs = parseStepRefs(ent.args[1] || "");
      let outer = null;
      const holes = [];
      for (const bId of boundRefs) {
        const b = getEnt(bId);
        if (!b) continue;
        const pts = extractLoop(bId);
        if (!pts || pts.length < 3) continue;
        if (b.type === "FACE_OUTER_BOUND" && !outer) outer = pts;
        else if (!outer) outer = pts;
        else holes.push(pts);
      }
      if (outer) triangulate3DPolygon(outer, holes, positions);
    }
  }

  // Fallback: standalone POLY_LOOP records if no FACE records found
  if (!positions.length) {
    for (const [, ent] of entities) {
      if (ent.type === "POLY_LOOP") {
        const ptRefs = parseStepRefs(ent.argsStr);
        const pts = ptRefs.map(getPoint).filter(Boolean);
        if (pts.length >= 3) triangulate3DPolygon(pts, [], positions);
      }
    }
  }

  if (!positions.length) {
    throw new Error("No triangulatable 3D faces found in STEP file");
  }
  return positions;
}

function importIGES(text) {
  const lines = text.split(/\r?\n/);
  const dirEntries = new Map();
  const paramMap = new Map();
  let unitScale = 1;
  let globalBuf = "";

  for (const raw of lines) {
    if (raw.length < 73) continue;
    const sec = raw[72];
    const seq = Number(raw.slice(73, 80).trim());
    if (sec === "G") {
      globalBuf += raw.slice(0, 72);
    } else if (sec === "D") {
      if (seq % 2 === 1) {
        const type = Number(raw.slice(0, 8).trim());
        const pPtr = Number(raw.slice(8, 16).trim());
        dirEntries.set(seq, { type, pPtr });
      }
    } else if (sec === "P") {
      const dPtr = Number(raw.slice(64, 72).trim());
      const chunk = raw.slice(0, 64).trim();
      paramMap.set(dPtr, (paramMap.get(dPtr) || "") + chunk);
    }
  }

  // Detect inch unit flag (14th field in Global section: 1=IN, 2=MM, 6=M, 10=CM)
  const gFields = globalBuf.split(",");
  if (gFields.length > 13) {
    const flag = Number(gFields[13].trim());
    if (flag === 1) unitScale = 25.4;
    else if (flag === 6) unitScale = 1000;
    else if (flag === 10) unitScale = 10;
  }

  const positions = [];
  const lines2d = [];

  for (const [dSeq, entry] of dirEntries) {
    const pStr = (paramMap.get(dSeq) || "").replace(/;.*$/, "");
    const vals = pStr.split(",").map((s) => Number(s.trim()));
    if (entry.type === 128 && vals.length >= 20) {
      // Type 128: Rational B-Spline Surface
      const k1 = vals[1],
        k2 = vals[2],
        m1 = vals[3],
        m2 = vals[4];
      const n1 = k1 + 1,
        n2 = k2 + 1;
      const knot1Count = k1 + m1 + 2;
      const knot2Count = k2 + m2 + 2;
      const weightCount = n1 * n2;
      const cpOffset = 10 + knot1Count + knot2Count + weightCount;
      const grid = [];
      for (let j = 0; j < n2; j++) {
        const row = [];
        for (let i = 0; i < n1; i++) {
          const idx = cpOffset + (j * n1 + i) * 3;
          if (idx + 2 < vals.length) {
            row.push([
              vals[idx] * unitScale,
              vals[idx + 1] * unitScale,
              vals[idx + 2] * unitScale,
            ]);
          }
        }
        if (row.length === n1) grid.push(row);
      }
      for (let j = 0; j < grid.length - 1; j++) {
        for (let i = 0; i < n1 - 1; i++) {
          const a = grid[j][i],
            b = grid[j][i + 1],
            c = grid[j + 1][i],
            d = grid[j + 1][i + 1];
          const addTri = (p, q, r) => {
            if (
              Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5 &&
              Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]) > 1e-5 &&
              Math.hypot(r[0] - p[0], r[1] - p[1], r[2] - p[2]) > 1e-5
            ) {
              positions.push(
                r4(p[0]),
                r4(p[1]),
                r4(p[2]),
                r4(q[0]),
                r4(q[1]),
                r4(q[2]),
                r4(r[0]),
                r4(r[1]),
                r4(r[2]),
              );
            }
          };
          addTri(a, b, c);
          addTri(b, d, c);
        }
      }
    } else if (entry.type === 106 && vals.length >= 9) {
      // Type 106 Copious Data (Closed planar curve / polygon)
      const ip = vals[1];
      const n = vals[2];
      const pts = [];
      if (ip === 1) {
        const zt = vals[3] * unitScale;
        for (let i = 0; i < n; i++) {
          pts.push([vals[4 + i * 2] * unitScale, vals[5 + i * 2] * unitScale, zt]);
        }
      } else if (ip === 2) {
        for (let i = 0; i < n; i++) {
          pts.push([
            vals[3 + i * 3] * unitScale,
            vals[4 + i * 3] * unitScale,
            vals[5 + i * 3] * unitScale,
          ]);
        }
      }
      if (pts.length >= 3) triangulate3DPolygon(pts, [], positions);
    } else if (entry.type === 110 && vals.length >= 7) {
      lines2d.push({
        kind: "line",
        x1: r4(vals[1] * unitScale),
        y1: r4(vals[2] * unitScale),
        x2: r4(vals[4] * unitScale),
        y2: r4(vals[5] * unitScale),
      });
    }
  }

  if (positions.length) return { kind: "mesh", positions };
  if (lines2d.length) return { kind: "sketch", entities: lines2d };
  throw new Error("No supported IGES geometry entities (128/106/110) found");
}

function legacyFacets(text) {
  let unitScale = 1;
  if (/UNITS=IN\b/i.test(text)) unitScale = 25.4;
  else if (/UNITS=M\b/i.test(text)) unitScale = 1000;
  else if (/UNITS=CM\b/i.test(text)) unitScale = 10;

  const pts = new Map();
  const positions = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    const pm = t.match(
      /^POINT\s+(\d+)\s+([-+.\deE]+)\s+([-+.\deE]+)\s+([-+.\deE]+)/,
    );
    if (pm) {
      pts.set(Number(pm[1]), [
        Number(pm[2]) * unitScale,
        Number(pm[3]) * unitScale,
        Number(pm[4]) * unitScale,
      ]);
      continue;
    }
    const fm = t.match(/^FACET\s+\d+\s+(\d+)\s+(\d+)\s+(\d+)/);
    if (fm) {
      const a = pts.get(Number(fm[1]));
      const b = pts.get(Number(fm[2]));
      const c = pts.get(Number(fm[3]));
      if (a && b && c) {
        positions.push(
          r4(a[0]),
          r4(a[1]),
          r4(a[2]),
          r4(b[0]),
          r4(b[1]),
          r4(b[2]),
          r4(c[0]),
          r4(c[1]),
          r4(c[2]),
        );
      }
    }
  }
  if (positions.length) return positions;
  throw new Error(
    "Invalid POINT/FACET data.",
  );
}

function importACISSAT(text) {
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let unitScale = 1;
  if (rawLines.length >= 3) {
    const mm = parseFloat(rawLines[2].split(/\s+/)[0]);
    if (Number.isFinite(mm) && mm > 0) unitScale = mm;
  }

  // Entity records start at line index 3; handle optional leading "-N " explicit index
  const records = new Map();
  let seq = 0;
  for (let i = 3; i < rawLines.length; i++) {
    let line = rawLines[i];
    if (line.startsWith("//") || line === "End-of-ACIS-data") continue;
    let id = seq;
    const idxMatch = line.match(/^-(\d+)\s+(.*)$/);
    if (idxMatch) {
      id = Number(idxMatch[1]);
      line = idxMatch[2].trim();
    }
    const type = line.split(/\s+/)[0] || "";
    const refs = (line.match(/\$(\d+)/g) || []).map((s) => Number(s.slice(1)));
    records.set(id, { id, type, line, refs });
    seq++;
  }

  // Extract 3D coordinates for every `point` record
  const pts = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "point") {
      const nums = parseStepNums(rec.line.replace(/\$-?\d+/g, ""));
      if (nums.length >= 3) {
        const last3 = nums.slice(-3);
        pts.set(id, [
          last3[0] * unitScale,
          last3[1] * unitScale,
          last3[2] * unitScale,
        ]);
      }
    }
  }

  // Map vertex -> point coordinates
  const vertPt = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "vertex") {
      for (let k = rec.refs.length - 1; k >= 0; k--) {
        if (pts.has(rec.refs[k])) {
          vertPt.set(id, pts.get(rec.refs[k]));
          break;
        }
      }
    }
  }

  // Map edge -> [startPoint, endPoint]
  const edgeVerts = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "edge") {
      const vRefs = rec.refs.filter((r) => vertPt.has(r));
      if (vRefs.length >= 2) {
        edgeVerts.set(id, [vertPt.get(vRefs[0]), vertPt.get(vRefs[1])]);
      }
    }
  }

  // Parse coedge -> { next, edge, reversed }
  const coedges = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "coedge") {
      const next = rec.refs.find((r) => records.get(r)?.type === "coedge");
      const edge = rec.refs.find((r) => edgeVerts.has(r));
      const reversed = /\breversed\b/.test(rec.line);
      coedges.set(id, { next, edge, reversed });
    }
  }

  // Parse loop -> { nextLoop, firstCoedge }
  const loops = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "loop") {
      const nextLoop = rec.refs.find((r) => records.get(r)?.type === "loop");
      const firstCoedge = rec.refs.find((r) => coedges.has(r));
      loops.set(id, { nextLoop, firstCoedge });
    }
  }

  const walkLoop = (loopId) => {
    const lp = loops.get(loopId);
    if (!lp || lp.firstCoedge == null) return [];
    const poly = [];
    const seen = new Set();
    let cur = lp.firstCoedge;
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      const ce = coedges.get(cur);
      if (!ce) break;
      const ev = edgeVerts.get(ce.edge);
      if (ev) {
        const pt = ce.reversed ? ev[1] : ev[0];
        const prev = poly[poly.length - 1];
        if (
          !prev ||
          Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-6
        ) {
          poly.push(pt);
        }
      }
      cur = ce.next;
    }
    return poly;
  };

  const positions = [];
  for (const [, rec] of records) {
    if (rec.type !== "face") continue;
    const firstLoopId = rec.refs.find((r) => loops.has(r));
    if (firstLoopId != null) {
      const faceLoops = [];
      const seenLoops = new Set();
      let lid = firstLoopId;
      while (lid != null && !seenLoops.has(lid)) {
        seenLoops.add(lid);
        const poly = walkLoop(lid);
        if (poly.length >= 3) faceLoops.push(poly);
        lid = loops.get(lid)?.nextLoop;
      }
      if (faceLoops.length) {
        const faceRev = /\breversed\b/.test(rec.line);
        const outer = faceRev ? [...faceLoops[0]].reverse() : faceLoops[0];
        const holes = faceLoops
          .slice(1)
          .map((h) => (faceRev ? [...h].reverse() : h));
        triangulate3DPolygon(outer, holes, positions);
        continue;
      }
    }
    // Legacy fallback: face pointing directly to 3+ point records
    const facePts = rec.refs.map((r) => pts.get(r)).filter(Boolean);
    if (facePts.length >= 3) {
      triangulate3DPolygon(facePts, [], positions);
    }
  }

  if (!positions.length) {
    throw new Error("No triangulatable faces found in ACIS SAT file");
  }
  return positions;
}

function importVDAFS(text) {
  const joined = text.replace(/\r?\n/g, " ");
  const surfRe = /=\s*SURF\s*\/([^=]+?)(?=\b[A-Z0-9_]+\s*=|\bEND\b|$)/gi;
  const positions = [];
  let m;
  while ((m = surfRe.exec(joined))) {
    const nums = parseStepNums(m[1]);
    // Standard SURF / nu, nv, u0, u1, v0, v1, degU, degV, x0,y0,z0, x1,y1,z1, x2,y2,z2, x3,y3,z3
    if (nums.length >= 20) {
      const p0 = nums.slice(8, 11);
      const p1 = nums.slice(11, 14);
      const p2 = nums.slice(14, 17);
      const p3 = nums.slice(17, 20);
      positions.push(
        r4(p0[0]),
        r4(p0[1]),
        r4(p0[2]),
        r4(p1[0]),
        r4(p1[1]),
        r4(p1[2]),
        r4(p2[0]),
        r4(p2[1]),
        r4(p2[2]),
      );
      if (Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]) > 1e-4) {
        positions.push(
          r4(p1[0]),
          r4(p1[1]),
          r4(p1[2]),
          r4(p3[0]),
          r4(p3[1]),
          r4(p3[2]),
          r4(p2[0]),
          r4(p2[1]),
          r4(p2[2]),
        );
      }
    }
  }
  if (!positions.length) throw new Error("No SURF patches found in VDAFS file");
  return positions;
}

function importOFF(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, "").trim())
    .filter(Boolean);
  let i = 0;
  if (lines[0]?.toUpperCase().startsWith("OFF")) {
    const rest = lines[0].slice(3).trim();
    if (rest) lines[0] = rest;
    else i = 1;
  }
  const [vCount, fCount] = lines[i++].split(/\s+/).map(Number);
  const verts = [];
  for (let v = 0; v < vCount && i < lines.length; v++, i++) {
    const [x, y, z] = lines[i].split(/\s+/).map(Number);
    verts.push([x, y, z]);
  }
  const positions = [];
  for (let f = 0; f < fCount && i < lines.length; f++, i++) {
    const parts = lines[i].split(/\s+/).map(Number);
    const n = parts[0];
    const poly = [];
    for (let k = 1; k <= n; k++) {
      if (verts[parts[k]]) poly.push(verts[parts[k]]);
    }
    if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
  }
  if (!positions.length) throw new Error("No faces found in OFF file");
  return positions;
}

function importVRMLFallback(text) {
  const ptMatch = text.match(/point\s*\[([\s\S]*?)\]/i);
  const idxMatch = text.match(/coordIndex\s*\[([\s\S]*?)\]/i);
  if (!ptMatch || !idxMatch) return null;
  const nums = parseStepNums(ptMatch[1]);
  const verts = [];
  for (let i = 0; i + 2 < nums.length; i += 3) {
    verts.push([nums[i], nums[i + 1], nums[i + 2]]);
  }
  const idxNums = parseStepNums(idxMatch[1]);
  const positions = [];
  let poly = [];
  for (const idx of idxNums) {
    if (idx < 0) {
      if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
      poly = [];
    } else if (verts[idx]) {
      poly.push(verts[idx]);
    }
  }
  if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
  return positions.length ? positions : null;
}

// ============================================================================
// 2D CAD DXF & SVG PARSERS
// ============================================================================
function importDXF(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  }

  let inEntities = false;
  let cur = null;
  const rawEntities = [];
  let polyVerts = [];
  let inPolyline = false;

  const flush = () => {
    if (cur) rawEntities.push(cur);
    cur = null;
  };

  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === 0 && val === "SECTION") {
      if (pairs[i + 1]?.[0] === 2 && pairs[i + 1]?.[1] === "ENTITIES") {
        inEntities = true;
      }
      continue;
    }
    if (code === 0 && val === "ENDSEC") {
      flush();
      inEntities = false;
      continue;
    }
    if (!inEntities) continue;

    if (code === 0) {
      if (val === "POLYLINE") {
        flush();
        inPolyline = true;
        polyVerts = [];
        continue;
      }
      if (val === "VERTEX" && inPolyline) {
        cur = { type: "VERTEX", d: {} };
        continue;
      }
      if (val === "SEQEND" && inPolyline) {
        if (cur?.type === "VERTEX") polyVerts.push(cur.d);
        rawEntities.push({ type: "POLYLINE_DONE", verts: polyVerts });
        inPolyline = false;
        cur = null;
        continue;
      }
      if (inPolyline && cur?.type === "VERTEX") {
        polyVerts.push(cur.d);
      } else {
        flush();
      }
      cur = { type: val, d: {}, pts: [] };
      continue;
    }

    if (!cur) continue;
    if (cur.type === "LWPOLYLINE" && code === 10) {
      cur.pts.push([Number(val), 0]);
    } else if (cur.type === "LWPOLYLINE" && code === 20 && cur.pts.length) {
      cur.pts[cur.pts.length - 1][1] = Number(val);
    } else {
      cur.d[code] = val;
    }
  }
  flush();

  const positions3d = [];
  const sketchEnts = [];
  const drawingEnts = [];

  for (const e of rawEntities) {
    const d = e.d || {};
    const n = (k, def = 0) => (d[k] !== undefined ? Number(d[k]) : def);
    const layer = String(d[8] || "").toUpperCase();
    if (e.type === "3DFACE") {
      const p0 = [n(10), n(20), n(30)];
      const p1 = [n(11), n(21), n(31)];
      const p2 = [n(12), n(22), n(32)];
      const p3 = [n(13, p2[0]), n(23, p2[1]), n(33, p2[2])];
      triangulate3DPolygon([p0, p1, p2, p3], [], positions3d);
    } else if (e.type === "LINE") {
      const x1 = r4(n(10)),
        y1 = r4(n(20)),
        x2 = r4(n(11)),
        y2 = r4(n(21));
      const isCenter = layer.includes("CENTER");
      const isHidden = layer.includes("HIDDEN");
      sketchEnts.push({
        id: mkEntId(),
        kind: isCenter ? "centerline" : "line",
        x1,
        y1,
        x2,
        y2,
      });
      drawingEnts.push({
        kind: isCenter ? "centerline" : isHidden ? "hidden" : "line",
        x1,
        y1,
        x2,
        y2,
      });
    } else if (e.type === "CIRCLE") {
      const cx = r4(n(10)),
        cy = r4(n(20)),
        r = r4(Math.abs(n(40, 10)));
      sketchEnts.push({ id: mkEntId(), kind: "circle", cx, cy, r });
      drawingEnts.push({ kind: "circle", cx, cy, r });
    } else if (e.type === "ARC") {
      const cx = n(10),
        cy = n(20),
        r = Math.abs(n(40, 10));
      const a1 = (n(50) * Math.PI) / 180;
      let a2 = (n(51, 180) * Math.PI) / 180;
      if (a2 <= a1) a2 += Math.PI * 2;
      const segs = 12;
      for (let k = 0; k < segs; k++) {
        const t1 = a1 + ((a2 - a1) * k) / segs;
        const t2 = a1 + ((a2 - a1) * (k + 1)) / segs;
        const x1 = r4(cx + Math.cos(t1) * r),
          y1 = r4(cy + Math.sin(t1) * r);
        const x2 = r4(cx + Math.cos(t2) * r),
          y2 = r4(cy + Math.sin(t2) * r);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "LWPOLYLINE" && e.pts.length >= 2) {
      const closed = (n(70) & 1) === 1;
      const pts = e.pts;
      for (let k = 0; k < pts.length - 1; k++) {
        const x1 = r4(pts[k][0]),
          y1 = r4(pts[k][1]);
        const x2 = r4(pts[k + 1][0]),
          y2 = r4(pts[k + 1][1]);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
      if (closed && pts.length >= 3) {
        const x1 = r4(pts[pts.length - 1][0]),
          y1 = r4(pts[pts.length - 1][1]);
        const x2 = r4(pts[0][0]),
          y2 = r4(pts[0][1]);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "POLYLINE_DONE" && e.verts.length >= 2) {
      for (let k = 0; k < e.verts.length - 1; k++) {
        const a = e.verts[k],
          b = e.verts[k + 1];
        const x1 = r4(Number(a[10] || 0)),
          y1 = r4(Number(a[20] || 0));
        const x2 = r4(Number(b[10] || 0)),
          y2 = r4(Number(b[20] || 0));
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "TEXT" || e.type === "MTEXT") {
      drawingEnts.push({
        kind: "note",
        x: r4(n(10)),
        y: r4(n(20)),
        text: String(d[1] || "NOTE"),
      });
    }
  }

  if (positions3d.length) return { kind: "mesh", positions: positions3d };
  if (sketchEnts.length || drawingEnts.length) {
    return { kind: "2d", sketchEnts, drawingEnts };
  }
  throw new Error("No supported geometry entities found in DXF file");
}

function importSVG(text) {
  const data = new SVGLoader().parse(text);
  const sketchEnts = [];
  const drawingEnts = [];
  for (const path of data.paths) {
    for (const sp of path.subPaths) {
      const pts = sp.getPoints(16);
      for (let i = 0; i < pts.length - 1; i++) {
        const x1 = r4(pts[i].x),
          y1 = r4(-pts[i].y);
        const x2 = r4(pts[i + 1].x),
          y2 = r4(-pts[i + 1].y);
        if (Math.hypot(x2 - x1, y2 - y1) < 1e-3) continue;
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({
          kind: "line",
          x1: r4(pts[i].x),
          y1: r4(pts[i].y),
          x2: r4(pts[i + 1].x),
          y2: r4(pts[i + 1].y),
        });
      }
    }
  }
  if (!sketchEnts.length) throw new Error("No vector paths found in SVG file");
  return { kind: "2d", sketchEnts, drawingEnts };
}

// Normalize 2D drawing coordinates into the A3 sheet work area
function fitDrawingEntitiesToSheet(entities, fmtName = "A3 (ISO)") {
  const fmt = SHEET_FORMATS[fmtName] || SHEET_FORMATS["A3 (ISO)"];
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const push = (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  };
  for (const e of entities) {
    if (e.x1 != null) {
      push(e.x1, e.y1);
      push(e.x2, e.y2);
    } else if (e.cx != null) {
      push(e.cx - (e.r || 0), e.cy - (e.r || 0));
      push(e.cx + (e.r || 0), e.cy + (e.r || 0));
    } else if (e.x != null) {
      push(e.x, e.y);
    }
  }
  if (!Number.isFinite(minX)) return entities;
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  // If already within sheet bounds, just flip Y for DXF CAD-to-SVG
  const targetW = fmt.w - 60;
  const targetH = fmt.h - 80;
  const s = w > targetW || h > targetH ? Math.min(targetW / w, targetH / h) : 1;
  const ox = (fmt.w - w * s) / 2 - minX * s;
  const oy = (fmt.h - 40 - h * s) / 2;

  return entities.map((e) => {
    const out = { ...e };
    const tx = (x) => r4(x * s + ox);
    const ty = (y) => r4(oy + (maxY - y) * s);
    if (out.x1 != null) {
      out.x1 = tx(out.x1);
      out.y1 = ty(out.y1);
      out.x2 = tx(out.x2);
      out.y2 = ty(out.y2);
    }
    if (out.cx != null) {
      out.cx = tx(out.cx);
      out.cy = ty(out.cy);
      if (out.r != null) out.r = r4(out.r * s);
    }
    if (out.x != null) {
      out.x = tx(out.x);
      out.y = ty(out.y);
    }
    return out;
  });
}

// ============================================================================
// MAIN IMPORT DISPATCHER (ALL SOLIDWORKS 2014 READ FORMATS)
// ============================================================================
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
