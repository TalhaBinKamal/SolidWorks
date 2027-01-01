import { compile, dragForm, jogLine, lawEntity, lawPose, setLaw } from "./sketch/curveForms";
import { modelMaterial } from "./features/bodyMaterials";
import { bodyCommands, bodyPanel } from "./features/bodyCommands";
import { blendTargets } from "./features/edgeBlends";
import { solidPicker } from "./features/blendPicker";
import { openBlendPanel, selectionBox } from "./features/blendPanel";
import { sketchPicker } from "./sketch/sketchCorners";
import { propertyInputs } from "./ui/propertyInputs";
import { featureId, independentCopy, linkInstance, inputSketches, place } from "./features/featureLinks";
import { attach, attachPlane, propagate, numberOperations, extrudeEnds, planeFrom, planeKinds, planeFrame } from "./features/featureRefs";
import { settleMates, placedByHand } from "./assembly/mates";
import { deviationCommand, alignmentCommand } from "./evaluate/alignmentTools";
import { tolAnalystCommand } from "./evaluate/tolAnalyst";
import { dimxpertCommand, drawScheme, schemeRows, removeDim } from "./evaluate/dimxpert";
import { sheetsOf, sheetName, sheetDocs, openSheet, addSheet, deleteSheet, renameSheet, moveSheet, copySheet } from "./drawing/drawingSheets";
import { configList, activeConfiguration, switchConfiguration, addConfiguration, renameConfiguration, deleteConfiguration } from "./features/configurations";
import { clearance } from "./molds/molds";
import * as assembly from "./assembly/assembly";
import { motionStudy } from "./assembly/motionStudy";
import { editHistory, dependents } from "./features/featureHistory";
import { featureIssues } from "./features/featureErrors";
import { windowSelection, entityEditor, sketchIssues } from "./sketch/sketchInteraction";
import { evaluateReport } from "./evaluate/evaluationReports";
import { partTabs, partRibbon, splitButtons, flyouts } from "./ui/partRibbon";
import {
  sketchTools,
  construct,
  transformEntity,
  editEdge,
  trace,
} from "./sketch/sketchCurves";
import { edits, editPanel, replaceEdges, toggleConstruction } from "./sketch/sketchEdits";
import { weldCommand, drawWelds, weldName } from "./weldments/welds";
import { sketch3dCommand } from "./sketch/sketch3d";
import { foldName } from "./sheetMetal/sheetCommands";
import { sheetFeatureCommands, sheetFeaturePanel, featureBody, cornerName } from "./sheetMetal/sheetFeaturePanels";
import { markSheets } from "./sheetMetal/sheetUnroll";
import { specialtyTabs, specialtyCommands, isSurface } from "./features/workshop";
import { straightEdges } from "./sheetMetal/sheetMetal";
import { openWorkshop, decorations } from "./features/workshopUI";
import { patternCommand, shellCommand } from "./features/featurePanels";
import { holeTypes, sizeNames, pipeNames, screwSizes, holeSize, holeOps, holeProblem, holeLabel } from "./features/holeWizard";
import { modelEdges, updateSilhouette } from "./geometry/modelEdges";
import { legacyXT } from "./files/parasolid";
import { openIges } from "./files/iges";
import { sensorStatus, sensorDialog } from "./measure/measureSensors";
import { openMeasure } from "./measure/measure";
import { sheetDimensionEdit, sheetPick, sheetSketch, sheetPreview, deleteSheetEntity, referenceView } from "./drawing/sheetDimensions";
import { axisTypes, pointTypes, picksNeeded, usable, datumPicks, datumFrom } from "./features/datums";
import * as sheetViews from "./drawing/drawingCommands";
import { attach as attachToView, byId, dragged, midOf, viewAt } from "./drawing/drawingViews";
import { annotation, balloonShapes } from "./drawing/drawingSymbols";
import { pickReference, proposeDimension, sameDimension, resolveReference, arcGeometry } from "./sketch/dimensions";
import { overdefines } from "./sketch/sketchSolver";
import {
  inferRelations,
  pickEntity,
  pickKey,
  pickLabel,
  sameRelation,
} from "./sketch/sketchRelations";
import { modifyDimension } from "./sketch/modifyDimension";
import { createSectionLayer, initialOffset, newSection } from "./geometry/section";
import { sectionEditorControls } from "./evaluate/sectionEditor";
import { profileFrame, throughDepth, createHandle, contourControls } from "./features/extrusion";
import {
  facePatch,
  meshTriangles,
  supportFromHit,
  faceOverlay,
  faceSnaps,
  profileFromLoop,
  cylinderAxis,
  axisFrame,
} from "./geometry/faces";
import "./styles/style.css";
import "./styles/classic.css";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { icons } from "lucide";
import { swIcon, injectIconDefs } from "./ui/icons";
import {
  MATERIALS,
  getMaterial,
  example,
  presets,
  geometry,
  massProperties,
  evaluate,
  toolMesh,
} from "./features/model";
import { isBodyFeature } from "./features/bodyFeatures";
import { drawing } from "./drawing/sheet";
import {
  SHEET_FORMATS,
  createDefaultDrawing,
  renderSheetSvgContent,
  buildStandaloneSvg,
  exportDrawingPng,
  hitTestEntity,
  collectSnapPoints,
  previewMarkup,
} from "./drawing/drawing2d";
import {
  nextEntId,
  parseDimensionExpr,
  ensureSketchEntities,
  extractSketchShapes,
  extractThinFeatureShapes,
  solveSketch,
  getSketchBoundsX,
  hitTestSketchEntity,
  collectSketchSnaps,
  jogTarget,
  renderSketchSvg,
} from "./sketch/sketcher";
import {
  evaluateInterference,
  buildCurvatureAnalysisOverlay,
  checkGeometry,
} from "./evaluate/evaluate.js";
import {
  SAVE_FORMATS,
  UNIT_SCALES,
  exportDocument,
  webProject,
  importFile,
} from "./files/fileio";
import {
  getEntityParams,
  applyEntityParam,
  getCreateToolSpec,
  createSketchEntityFromValues,
  getDrawingEntityParams,
  applyDrawingEntityParam,
  createDrawingEntityFromValues,
} from "./sketch/sketchParams";
import {
  internMeshFromItem,
  resolveMeshSync,
  snapshotDoc,
  restoreSnapshotSync,
  hydrateDocFromDisk,
  offloadInactiveMeshes,
  saveProjectToDisk,
  recentProjects,
  deleteRecentProject,
  loadProjectFromDisk,
  pushHistoryToDisk,
  getDiskStats,
  clearUnusedDiskMeshes,
  clearHistoryOnDisk,
  requestPersistentStorage,
  formatBytes,
} from "./files/diskStore.js";

injectIconDefs();

const $ = (s) => document.querySelector(s);
const canvas = $("#gl");
const area = $("#viewport");
const draft = $("#draft");
const sheet2dWrap = $("#sheet2d-wrap");
const sheet2d = $("#sheet2d");
const startupPicker = $("#startup-picker");
const modifyDimEl = $("#modify-dim");
const modal = $("#modal");
const modalForm = $("#modal-form");
const propPane = $("#prop-pane");
const propForm = $("#prop-form");
const treeView = $("#tree-view");
const managerAlt = $("#manager-alt");
const flyoutTree = $("#flyout-tree");
const taskDrawer = $("#task-drawer");
const viewSelector = $("#view-selector");
const sBar = $("#s-bar");
const zoomBox = $("#zoom-box");

const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const fallbackPic = (n) =>
  '<svg class="sw-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">' +
  (icons[n] || icons.Box)
    .map(
      ([k, v]) =>
        "<" +
        k +
        " " +
        Object.entries(v)
          .map(([a, b]) => a + '="' + b + '"')
          .join(" ") +
        "/>",
    )
    .join("") +
  "</svg>";

const ico = (name) =>
  swIcon(name === "Face Sketch" ? "Sketch" : name, fallbackPic);

const UNITS = {
  MMGS: { label: "MMGS", len: "mm", factor: 1, mass: "g", massFactor: 1 },
  IPS: {
    label: "IPS",
    len: "in",
    factor: 1 / 25.4,
    mass: "lb",
    massFactor: 1 / 453.592,
  },
  CGS: { label: "CGS", len: "cm", factor: 0.1, mass: "g", massFactor: 1 },
  MKS: {
    label: "MKS",
    len: "m",
    factor: 0.001,
    mass: "kg",
    massFactor: 0.001,
  },
};

const SCENES = {
  "3 Point Faded":
    "linear-gradient(180deg, #9fb4d1 0%, #c8d6e8 28%, #e8eef6 68%, #ffffff 100%)",
  "Plain White": "#ffffff",
  "Studio Room":
    "linear-gradient(180deg, #cfd6df 0%, #e7ebf0 45%, #d6dce4 100%)",
  "Soft Spotlight":
    "radial-gradient(circle at 50% 42%, #ffffff 0%, #dbe4f0 62%, #9eb1c9 100%)",
  "Dark Gradient":
    "linear-gradient(180deg, #273242 0%, #44556b 55%, #677a94 100%)",
};

function blankDocument(docType = "Part", name = "", sheetFormat = "A3 (ISO)") {
  return {
    name,
    docType,
    units: "MMGS",
    material: "Plain Carbon Steel",
    customProps: {
      Description: docType === "Drawing" ? "2D Engineering Drawing" : "",
      PartNo: "SW2014-001",
      DrawnBy: "Engineer",
      Revision: "A",
    },
    planes: [],
    items: [],
    drawing: createDefaultDrawing(sheetFormat),
  };
}

let doc = blankDocument();
let sel = -1;
let tab = doc.docType === "Drawing" ? "Sketch" : "Features";
let mgrTab = "FeatureManager";
let plane = "Front";
let planeOffset = 0;
let tool = "";
let points = [];
let inSketchMode = false;
let activeSketchIdx = -1;
let sketchSel = [];
let showRelations = true;
let dimMode = "auto", dimReference = false;
let dimPick = null, dimPreviewSketch = null, dimDrag = null, dimShift = false;
let sketchDrag = null;
let lastSnap = null;
let lastSketchCursor = [0, 0];
let undo = [];
let redo = [];
let displayStyle = "Shaded With Edges"; // Shaded With Edges | Shaded | HLR | HLV | Wireframe
let view = "Isometric";
let snap = true;
let sceneName = "3 Point Faded";
let showPlanes = false;
let hoverPlane = "";
let showOrigin = true;
let showSketches = true;
let showShadows = true;
let realView = true;
let zebraMode = false, zebraSettings = {direction: 0, stripes: 10, thickness: 50, invert: false};
let priorShading = "Shaded With Edges";
let exploded = false;
let displayPaneOpen = false;
let rollbackIdx = null; // null = at bottom (all active)
let activeTaskTab = "";
let taskPinned = false;
let menuPinned = true;
let zoomAreaActive = false;
let zoomStart = null;
let propCleanup = null;
let propOpen = false;
let cornerPicker = null, solidSelection = null, sketchEditPick = null;
let lastMouse = [480, 320];
let viewHistory = [];
let measuring = null;
let sensorValues = [];
let sectionState = doc.sectionView || newSection(), sectionEditor = null;
let expandedNodes = new Set(["root", "sheet1", "sensors"]);

// Standalone 2D Engineering Drawing (.SLDDRW) interactive state
let drwTool = "";
let drwPts = [];
let drwCur = null;
let drwSel = -1;
let sheetRefs = [], sheetShift = false;
let drwCam = { x: -20, y: -15, w: 460, h: 327 };
let drwPanning = null;
let drwDragging = null;
let sheetPreviewItems = null, sheetLabelDrag = null;

const isDrawingDoc = () => doc.docType === "Drawing";
const ensureDrawing = () => (doc.drawing ??= createDefaultDrawing("A3 (ISO)"));
const activeSketch = () => {
  const parent = doc.items[activeSketchIdx];
  return sketchStart?.opIndex >= 0
    ? parent?.ops?.[sketchStart.opIndex]?.item
    : parent;
};
const item = () => doc.items[sel];
const line = (f) => f && f.type === "Sketch" && !f.depth && !f.revolve;
const activeUnit = () => UNITS[doc.units] || UNITS.MMGS;
const fmtLen = (mm) => (mm * activeUnit().factor).toFixed(2);
const docExt = () =>
  doc.docType === "Assembly"
    ? ".SLDASM"
    : doc.docType === "Drawing"
      ? ".SLDDRW"
      : ".SLDPRT";

// ============================================================================
// THREE.JS VIEWPORT & STUDIO RENDERER
// ============================================================================
const scene = new T.Scene();
const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20000);
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.localClippingEnabled = true;

const orbit = new OrbitControls(camera, canvas);
orbit.mouseButtons = {
  LEFT: null,
  MIDDLE: T.MOUSE.ROTATE,
  RIGHT: null,
};
orbit.enableDamping = false;
orbit.zoomToCursor = true;

const model = new T.Group();
const helpers = new T.Group();
const previewGroup = new T.Group();
const explodeLines = new T.Group();
const evalGroup = new T.Group();
const comMarkerGroup = new T.Group();
const dimxpertGroup = new T.Group();
const weldGroup = new T.Group();
const sketch3dLayer = new T.Group();
let weldState = [];
scene.add(model, helpers, previewGroup, explodeLines, evalGroup, comMarkerGroup, dimxpertGroup, weldGroup, sketch3dLayer);

let evalMode = "";
let showComMarker = false;
let rebuildTimings = [];
let totalRebuildMs = 0;

function clearEvalOverlay() {
  evalGroup.traverse((o) => {
    o.geometry?.dispose();
    if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
    else o.material?.dispose();
  });
  evalGroup.clear();
  evalMode = "";
}

function updateComMarker() {
  comMarkerGroup.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  comMarkerGroup.clear();
  if (!showComMarker) return;
  const solidMeshes = model.children.filter(
    (o) => o.isMesh && !o.geometry?.userData?.surface,
  );
  if (!solidMeshes.length) return;
  const mp = massProperties(solidMeshes, doc.material);
  if (mp.volumeMm3 < 1e-4) return;
  const c = mp.centerOfMass;
  const box = new T.Box3().setFromObject(model);
  const span = box.isEmpty() ? 40 : box.getSize(new T.Vector3()).length();
  const r = Math.max(2.2, Math.min(8, span * 0.028));
  const arm = r * 3.4;
  const sphere = new T.Mesh(
    new T.SphereGeometry(r, 20, 14),
    new T.MeshBasicMaterial({ color: 0xe91e78, depthTest: false }),
  );
  sphere.position.copy(c);
  sphere.renderOrder = 100;
  const lineMat = new T.LineBasicMaterial({ color: 0xe91e78, depthTest: false });
  const axesPts = [
    new T.Vector3(c.x - arm, c.y, c.z),
    new T.Vector3(c.x + arm, c.y, c.z),
    new T.Vector3(c.x, c.y - arm, c.z),
    new T.Vector3(c.x, c.y + arm, c.z),
    new T.Vector3(c.x, c.y, c.z - arm),
    new T.Vector3(c.x, c.y, c.z + arm),
  ];
  const cross = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(axesPts),
    lineMat,
  );
  cross.renderOrder = 100;
  comMarkerGroup.add(sphere, cross);
}

// Studio 3-point lighting matching SolidWorks 2014 RealView / 3 Point Faded
const hemiLight = new T.HemisphereLight(0xf6f9ff, 0x99adc7, 1.25);
const keyLight = new T.DirectionalLight(0xffffff, 1.9);
keyLight.position.set(-140, 260, 180);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 10;
keyLight.shadow.camera.far = 1200;
keyLight.shadow.camera.left = -260;
keyLight.shadow.camera.right = 260;
keyLight.shadow.camera.top = 260;
keyLight.shadow.camera.bottom = -260;
keyLight.shadow.bias = -0.0006;
keyLight.shadow.normalBias = 0.22;

const fillLight = new T.DirectionalLight(0xeef5ff, 0.95);
fillLight.position.set(180, 110, -140);
const rimLight = new T.DirectionalLight(0xffffff, 0.65);
rimLight.position.set(20, 60, 240);
scene.add(hemiLight, keyLight, fillLight, rimLight);

const shadowFloor = new T.Mesh(
  new T.PlaneGeometry(1800, 1800),
  new T.ShadowMaterial({ opacity: 0.16 }),
);
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

const sectionLayer = createSectionLayer(scene, model);

// Zebra Stripes evaluation shader
function createZebraMaterial() {
  return new T.ShaderMaterial({
    clipping: true,
    uniforms: {
      stripes: { value: Math.PI * zebraSettings.stripes },
      direction: {
        value: new T.Vector2(
          Math.sin((zebraSettings.direction * Math.PI) / 180),
          Math.cos((zebraSettings.direction * Math.PI) / 180),
        ),
      },
      threshold: { value: Math.cos((zebraSettings.thickness * Math.PI) / 100) },
      polarity: { value: zebraSettings.invert ? -1 : 1 },
    },
    side: T.DoubleSide,
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      varying vec3 vNormalView;
      void main() {
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform vec2 direction;
      uniform float stripes, threshold, polarity;
      varying vec3 vNormalView;
      void main() {
        #include <clipping_planes_fragment>
        vec3 reflected = reflect(vec3(0.,0.,-1.), normalize(vNormalView));
        float s = polarity * sin(dot(direction, reflected.xy) * stripes);
        float width = max(0.015, fwidth(s)*0.65);
        float c = smoothstep(threshold-width, threshold+width, s);
        gl_FragColor = vec4(mix(vec3(0.08, 0.1, 0.14), vec3(0.96, 0.98, 1.0), c), 1.0);
      }
    `,
  });
}

const dims = () => [area.clientWidth || 1, area.clientHeight || 1];

function pushViewHistory() {
  viewHistory.push({
    pos: camera.position.clone(),
    target: orbit.target.clone(),
    zoom: camera.zoom,
    view,
  });
  if (viewHistory.length > 25) viewHistory.shift();
}

function render() {
  for (const body of [...model.children, ...previewGroup.children])
    if (body.isMesh && body.children[0]?.isLineSegments)
      updateSilhouette(body.children[0].geometry, camera);
  const pixel = (camera.top - camera.bottom) / camera.zoom / Math.max(1, canvas.clientHeight);
  for (const o of dimxpertGroup.children)
    if (o.userData.pixels) o.scale.set(o.userData.pixels[0] * pixel, o.userData.pixels[1] * pixel, 1);
  renderer.render(scene, camera);
  depthHandle?.render();
  sectionEditor?.render();
  measuring?.render();
  renderTriad();
  $("#viewname").textContent = tool
    ? `${plane} Plane  |  ${snap ? "5 mm Snap" : "Free"}`
    : `*${view}${sectionState.active ? " (Section)" : ""}${exploded ? " (Exploded)" : ""}`;
  if (sectionLayer.openContours)
    $("#viewname").textContent += " · Open contours left unfilled";
}

function renderTriad() {
  const axis = $("#axis");
  const axes = [
    ["X", 0, "#d13229", "Right"],
    ["Y", 1, "#1e8c3e", "Top"],
    ["Z", 2, "#1c5ec7", "Front"],
  ];
  axis.innerHTML =
    axes
      .map(([n, i, c, viewName]) => {
        const v = new T.Vector3()
          .setComponent(i, 1)
          .applyQuaternion(camera.quaternion.clone().invert());
        const x = v.x * 36;
        const y = -v.y * 36;
        const len = Math.hypot(x, y) || 1;
        const ux = x / len,
          uy = y / len;
        const ax = 54 + x,
          ay = 54 + y;
        const p1x = ax - ux * 6 - uy * 2.5,
          p1y = ay - uy * 6 + ux * 2.5;
        const p2x = ax - ux * 6 + uy * 2.5,
          p2y = ay - uy * 6 - ux * 2.5;
        return (
          `<g data-triad="${viewName}" stroke="${c}" fill="${c}">` +
          `<line x1="54" y1="54" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke-width="1.8"/>` +
          `<polygon points="${ax.toFixed(1)},${ay.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" stroke="none"/>` +
          `<text stroke="none" font-family="Tahoma, Arial" font-size="11" x="${(50 + x * 1.28).toFixed(1)}" y="${(58 + y * 1.28).toFixed(1)}">${n}</text>` +
          `</g>`
        );
      })
      .join("") +
    `<circle cx="54" cy="54" r="2.2" fill="#46566b"/>`;
}

$("#axis").addEventListener("click", (e) => {
  const g = e.target.closest("[data-triad]");
  if (g) fit(g.dataset.triad);
});

orbit.addEventListener("change", render);
orbit.addEventListener("start", beginOrbit);
function beginOrbit() {
  pushViewHistory();
  faceBar.hidden = true;
  clearHover();
  view = "Custom";
}

const VIEW_VECTORS = {
  Isometric: [1, 1, 1],
  Trimetric: [0.85, 0.62, 1.15],
  Dimetric: [1, 0.52, 1],
  Front: [0, 0, 1],
  Back: [0, 0, -1],
  Right: [1, 0, 0],
  Left: [-1, 0, 0],
  Top: [0, 1, 0.0001],
  Bottom: [0, -1, 0.0001],
};

function fit(name, target = model) {
  if (inSketchMode) {
    const box = new T.Box2();
    for (const e of activeSketch()?.entities || [])
      for (const p of trace(e)) box.expandByPoint(new T.Vector2(...p));
    for (const loop of sketchSupport?.loops || [])
      for (const p of loop) box.expandByPoint(new T.Vector2(...p));
    if (!box.isEmpty()) {
      const size=box.getSize(new T.Vector2()), c=box.getCenter(new T.Vector2());
      scale=T.MathUtils.clamp(.75*Math.min(area.clientWidth/(size.x||1), area.clientHeight/(size.y||1)),.05,150);
      panX=-c.x*scale; panY=c.y*scale;
      draw();
      return;
    }
    panX = panY = 0;
    scale = sketchSupport
      ? Math.min(
          (0.68 * area.clientWidth) / sketchSupport.size[0],
          (0.68 * area.clientHeight) / sketchSupport.size[1],
        )
      : 4;
    draw();
    return;
  }
  if (name) pushViewHistory();
  const [w, h] = dims();
  const box = new T.Box3().setFromObject(target);
  const mid = box.isEmpty() ? new T.Vector3() : box.getCenter(new T.Vector3());

  // Keep the entire bounding sphere in front of the camera as it orbits.
  // Orthographic scale is set by zoom, independent of camera distance.
  const distance = Math.max(1200, box.getSize(new T.Vector3()).length() * 1.1);
  camera.far = Math.max(20000, 3 * distance);
  if (name && VIEW_VECTORS[name]) {
    view = name;
    camera.up.set(0, 1, 0);
    camera.position
      .copy(mid)
      .addScaledVector(new T.Vector3(...VIEW_VECTORS[name]).normalize(), distance);
  } else {
    camera.position.sub(orbit.target).setLength(distance).add(mid);
  }
  orbit.target.copy(mid);
  orbit.update();
  camera.updateMatrixWorld();

  const ext = new T.Box3();
  const vertex = new T.Vector3();
  target.children.forEach((o) => {
    const p = o.geometry?.attributes?.position;
    if (!p) return;
    for (let i = 0; i < p.count; i++) {
      ext.expandByPoint(
        vertex
          .fromBufferAttribute(p, i)
          .applyMatrix4(o.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse),
      );
    }
  });
  const sz = ext.isEmpty()
    ? new T.Vector3(200, 150, 150)
    : ext.getSize(new T.Vector3());
  camera.zoom = 0.68 * Math.min(w / (sz.x || 200), h / (sz.y || 150));
  camera.updateProjectionMatrix();
  render();
}

function resize() {
  const [w, h] = dims();
  renderer.setSize(w, h, false);
  Object.assign(camera, {
    left: -w / 2,
    right: w / 2,
    top: h / 2,
    bottom: -h / 2,
  });
  camera.updateProjectionMatrix();
  if (isDrawingDoc()) fitSheet2d();
  else if (inSketchMode) draw();
  else render();
}

function datumVisual(ref, length) {
  const center = new T.Vector3(...ref.center);
  const coords = [];
  const directions = ref.direction
    ? [new T.Vector3(...ref.direction).normalize()]
    : [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1)];
  const span = ref.direction ? length : Math.max(0.5, length * 0.025);
  for (const direction of directions)
    coords.push(
      center.clone().addScaledVector(direction, -span),
      center.clone().addScaledVector(direction, span),
    );
  const mat = ref.direction
    ? new T.LineDashedMaterial({
        color: 0x1465b0,
        dashSize: span / 20,
        gapSize: span / 65,
        depthTest: false,
      })
    : new T.LineBasicMaterial({ color: 0x155bbc, depthTest: false });
  const lines = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(coords),
    mat,
  );
  lines.computeLineDistances();
  lines.renderOrder = 8;
  return lines;
}
function editDatum(axis, index = -1) {
  const prev = doc.datums?.[index];
  const name = axis ? "Reference Axis" : "Reference Point";
  const start = prev?.center || selectedFace?.point?.toArray() || [0, 0, 0];
  const dir =
    prev?.direction ||
    (selectedFace?.support
      ? selectedFace.support.matrix.slice(8, 11)
      : [0, 1, 0]);
  const unit = activeUnit(),
    group = (prefix, values, scale) =>
      Object.fromEntries(
        values.map((value, i) => [
          prefix + i,
          {
            label: "XYZ"[i] + (prefix === "p" ? " (" + unit.len + ")" : ""),
            value: +(value * scale).toPrecision(8),
          },
        ]),
      );
  const types = axis ? axisTypes : pointTypes, typed = types.length - 1;
  const principal = ["Front", "Top", "Right", ...(doc.planes || []).map((p) => p.name)];
  const planes = () => ({ options: ["Pick in view", ...principal], value: 0 });
  const groups = [
    ...(prev ? [] : [{ title: "Selections", fields: {
      type: { label: "Type", options: types, value: selectedFace ? typed : 0 },
      ...(axis ? { plane1: { label: "First plane", ...planes() }, plane2: { label: "Second plane", ...planes() } }
        : { percent: { label: "Along edge (%)", value: 50, min: 0, max: 100 } }),
    } }]),
    { title: "Location", fields: group("p", start, unit.factor) },
  ];
  if (axis)
    groups.push({ title: "Direction vector", fields: group("v", dir, 1) });
  if (prev)
    groups.push({
      title: "Options",
      fields: {
        hidden: { type: "checkbox", label: "Hide", value: prev.hidden },
        remove: { type: "checkbox", label: "Delete reference", value: false },
      },
    });
  const value = (v) => ({
    center: [v.p0, v.p1, v.p2].map((x) => x / unit.factor),
    direction: axis ? [v.v0, v.v1, v.v2] : null,
    hidden: v.hidden,
  });
  let link = null, built = null, picks = [], lastType = selectedFace ? typed : 0;
  const plane = (i) => {
    const name = principal[i - 1], cp = doc.planes?.find((p) => p.name === name);
    return { support: { matrix: profileFrame(cp ? { plane: cp.base, planeOffset: cp.offset, support: cp.support } : { plane: name }).toArray() }, planeName: name };
  };
  // Work the reference out from the picks and show it as coordinates.
  const solve = (v) => {
    built = null;
    if (v.type == null || v.type === typed) return true;
    const chosen = axis && v.type === 1 ? [v.plane1 ? plane(v.plane1) : picks[0], v.plane2 ? plane(v.plane2) : picks[v.plane1 ? 0 : 1]] : picks;
    const count = picksNeeded(axis, v.type);
    if (chosen.filter(Boolean).length < count) return false;
    const datum = { axis, type: v.type, ...(v.type === 5 && { percent: v.percent }) }, parts = datumPicks(axis, v.type, chosen);
    const made = datumFrom(datum, parts);
    built = { datum, parts, center: made.center.toArray(), direction: made.direction?.toArray() };
    "012".split("").forEach((k) => {
      propForm.elements["p" + k].value = +(made.center.toArray()[k] * unit.factor).toPrecision(8);
      if (axis) propForm.elements["v" + k].value = +made.direction.toArray()[k].toPrecision(8);
      v["p" + k] = +propForm.elements["p" + k].value;
      if (axis) v["v" + k] = +propForm.elements["v" + k].value;
    });
    return true;
  };
  const clear = () => {
    previewGroup.children.forEach((o) => {
      o.geometry.dispose();
      o.material.dispose();
    });
    previewGroup.clear();
    render();
  };
  openPropertyManager(
    name,
    groups,
    (v) =>
      change(() => {
        doc.datums ??= [];
        if (v.remove) doc.datums.splice(index, 1);
        else {
          const made = value(v);
          // Typed coordinates win over the picked geometry.
          const same = (a, b) => !a || a.every((x, i) => Math.abs(x - b[i]) < 1e-4);
          if (built && same(made.center, built.center) && same(made.direction, built.direction)) {
            made.datum = built.datum;
            built.parts.forEach(({ matrix, role, loops, size, ...part }, i) => {
              made["ref" + (i + 1)] = linkPick({ ...part, where: { matrix, role, ...(loops && { loops, size }) } });
            });
          } else if (link && same(made.center, link.center) && same(made.direction, link.direction))
            made.support = attach(doc, link.where, link.item, axis ? "axis" : link.kind);
          else if ((prev?.support || prev?.datum) && same(made.center, prev.center) && same(made.direction, prev.direction))
            for (const k of ["support", "datum", "ref1", "ref2"]) if (prev[k]) made[k] = prev[k];
          doc.datums[index < 0 ? doc.datums.length : index] = made;
        }
      }),
    {
      icon: name,
      info: "Pick a vertex, edge, circular rim or face to set the reference.",
      onCleanup() { setReferencePicker(null); clear(); },
      onPreview(v) {
        clear();
        const info = propForm.querySelector(".pm-info"), form = propForm.elements;
        if (v.type != null) {
          if (v.type !== lastType) [picks, link, lastType] = [[], null, v.type];
          const show = (key, on) => { if (form[key]) form[key].closest(".pm-row").hidden = !on; };
          show("plane1", v.type === 1);
          show("plane2", v.type === 1);
          show("percent", v.type === 5);
          for (const el of form) if (/^[pv][012]$/.test(el.name)) el.readOnly = v.type !== typed;
        }
        let waiting = false, problem = "";
        try {
          waiting = !solve(v);
        } catch (error) {
          problem = error.message;
          picks = picks.slice(0, 1);
        }
        info.textContent = problem || (waiting
          ? `${types[v.type]}: pick ${picksNeeded(axis, v.type) - picks.length} more.`
          : "Pick a vertex, edge, circular rim or face to set the reference.");
        const ref = value(v);
        const invalid = waiting || !!problem || (axis && !Math.hypot(...ref.direction));
        propForm.querySelector(".pm-ok").disabled = invalid;
        if (!invalid && !v.remove && !v.hidden)
          previewGroup.add(datumVisual(ref, 95));
        render();
      },
    },
  );
  setReferencePicker((picked) => {
    const {hit, edge, support, vertex, patch, item} = picked;
    const type = propForm.elements.type ? +propForm.elements.type.value : typed;
    if (type !== typed) {
      const full = picksNeeded(axis, type);
      const list = picks.length >= full ? [] : picks;
      const bad = usable(axis, type, picked, list.length);
      if (bad) return notice(bad);
      // The getters read the model, so keep what they say now.
      picks = [...list, { edge, support, vertex, patch, item }];
      link = null;
      return propForm.oninput();
    }
    let point = hit.point, direction = support?.matrix.slice(8, 11), kind = "plane";
    const cylinder = cylinderAxis(patch);
    if (edge?.ring) {
      point = edge.ring.center;
      direction = edge.ring.normal.toArray();
    } else if (edge?.straight) {
      const {a,b} = edge;
      direction = b.clone().sub(a).normalize().toArray();
      point = [a,b].find(p => p.distanceTo(hit.point) * camera.zoom < 10) ||
        new T.Line3(a,b).closestPointToPoint(hit.point, true, new T.Vector3());
    } else if (cylinder) {
      point = cylinder.center;
      direction = cylinder.axis.toArray();
    }
    if (edge?.ring || cylinder) kind = "axis";
    if (vertex && !axis) [point, kind] = [vertex, "point"];
    const frame = direction ? axisFrame(new T.Vector3(...direction), point) : new T.Matrix4().setPosition(point);
    link = { item, kind, center: point.toArray(), direction, where: { matrix: frame.toArray() } };
    if (axis && !direction) return notice("Select a straight edge, circular rim or flat face.");
    point.toArray().forEach((x,i) => {
      propForm.elements["p"+i].value = +(x * unit.factor).toPrecision(8);
      if (axis) propForm.elements["v"+i].value = direction[i];
    });
    propForm.oninput();
  });
}

// What a pick in the graphics area can stand for in a reference.
function pickedReference({ hit, support, edge, vertex, patch, item }, want) {
  const at = (m, kind) => ({ where: { matrix: m.toArray() }, kind, item });
  const cylinder = cylinderAxis(patch);
  if (want === "point") {
    const p = vertex || edge?.ring?.center || cylinder?.center || null;
    return p && at(new T.Matrix4().makeTranslation(p.x, p.y, p.z), vertex ? "point" : "axis");
  }
  if (want === "axis") {
    if (edge?.straight) return at(axisFrame(edge.b.clone().sub(edge.a), edge.a), "axis");
    if (edge?.ring) return at(axisFrame(edge.ring.normal, edge.ring.center), "axis");
    if (cylinder) return at(axisFrame(cylinder.axis, cylinder.center), "axis");
    return null;
  }
  return support && { where: { matrix: support.matrix, size: support.size }, kind: "plane", item, planeName: support.planeName };
}
// Store a pick so that it follows its body or reference plane.
function linkPick({ where, item, kind, planeName, kept }) {
  if (kept) return where;
  const cp = planeName && doc.planes?.find((p) => p.name === planeName);
  if (cp) return attachPlane(doc, where, cp);
  return attach(doc, where, item, kind);
}
function createReferencePlane(index = -1) {
  const unit = activeUnit();
  const prev = doc.planes?.[index];
  const bases = ["Front", "Top", "Right", "Selected face"];
  const start = !prev && (selectedFace?.support || (selectedPlane?.matrix ? selectedPlane : null));
  const picked = [prev?.ref1, prev?.ref2, prev?.ref3].map((ref) => ref && { where: ref, kept: true });
  if (start) picked[0] = { where: { matrix: start.matrix, size: start.size }, kind: "plane", planeName: start.planeName, item: start === selectedPlane ? null : item() };
  else if (prev?.support && !prev.how) picked[0] = { where: { matrix: prev.support.face || prev.support.matrix, size: prev.support.size }, kind: "plane", item: null };
  // What each way of building a plane needs, in the order of picking.
  const wants = {
    Offset: ["plane"],
    "Parallel through point": ["plane", "point"],
    "At angle through edge": ["plane", "axis"],
    "Three points": ["point", "point", "point"],
    "Normal to edge": ["axis"],
    "Mid plane": ["plane", "plane"],
  };
  const words = { plane: "a flat face", point: "a vertex or center", axis: "a straight edge, rim or cylinder" };
  const extent = new T.Box3().setFromObject(model).getSize(new T.Vector3());
  const span = Math.max(95, extent.length() * 1.1);
  const baseFrame = (k) => profileFrame({ plane: bases[k] });
  const config = (v, link = false) => {
    const how = planeKinds[v.how], offset = (v.reverse ? -1 : 1) * v.offset / unit.factor;
    if (how === "Offset" && v.base !== 3) return { base: bases[v.base], offset };
    const plan = { base: "Face", how, offset, angle: v.angle };
    wants[how].forEach((want, i) => {
      let ref = picked[i];
      if (!i && want === "plane" && v.base !== 3)
        ref = { where: { matrix: baseFrame(v.base).toArray() }, kind: "plane" };
      if (!ref) return;
      plan["ref" + (i + 1)] = link ? linkPick(ref) : ref.where;
    });
    if (!plan.ref1) throw Error("Pick " + words[wants[how][0]] + " to define the plane.");
    plan.support = { matrix: planeFrom(plan), size: plan.ref1.size || [100, 100], loops: [] };
    return plan;
  };
  const clear = () => {
    previewGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    previewGroup.clear();
  };
  openPropertyManager(prev ? "Edit " + prev.name : "Plane", [{
    title: "References",
    fields: {
      how: { label: "Type", options: planeKinds, value: Math.max(0, planeKinds.indexOf(prev?.how)) },
      base: { label: "First plane", options: bases, value: picked[0] ? 3 : Math.max(0, bases.indexOf(prev?.base || plane)) },
      offset: { label: "Offset (" + unit.len + ")", value: +(Math.abs(prev ? prev.offset || 0 : 25) * unit.factor).toPrecision(8) },
      reverse: { label: "Flip offset", type: "checkbox", value: prev?.offset < 0 },
      angle: { label: "Angle (°)", value: prev?.angle ?? 45, min: -360, max: 360 },
    },
  }, ...(prev ? [{ title: "Options", fields: {
    name: { label: "Name", value: prev.name },
    remove: { label: "Delete plane", type: "checkbox", value: false },
  } }] : [])], (v) => {
    if (v.remove) return change(() => { doc.planes.splice(index, 1); });
    change(() => {
      const cp = config(v, true);
      doc.planes ??= [];
      if (prev) doc.planes[index] = { id: prev.id, name: v.name.trim() || prev.name, ...cp };
      else {
        let k = doc.planes.length + 1;
        while (doc.planes.some((p) => p.name === "Plane" + k)) k++;
        doc.planes.push({ name: "Plane" + k, ...cp });
      }
      showPlanes = true;
      const made = doc.planes.at(prev ? index : -1);
      plane = made.base;
      planeOffset = 0;
      selectedPlane = { matrix: planeFrame(made).toArray(), size: [100, 100], loops: [], planeName: made.name };
    });
  }, {
    icon: "Reference Plane", status: true,
    info: "Click a flat face or choose a base plane. Other types also take edges, vertices and cylinders.",
    onCleanup() { clear(); setReferencePicker(null); render(); },
    onPreview(v) {
      clear();
      const status = propForm.querySelector(".work-status");
      const ok = propForm.querySelector(".pm-ok");
      const need = wants[planeKinds[v.how]];
      const show = (k, on) => { propForm.elements[k].closest(".pm-row").hidden = !on; propForm.elements[k].disabled = !on; };
      show("base", need[0] === "plane");
      show("angle", planeKinds[v.how] === "At angle through edge");
      try {
        if (v.remove) { status.textContent = "The plane will be deleted."; ok.disabled = false; return render(); }
        const cp = config(v);
        const frame = planeFrame(cp);
        const g = new T.PlaneGeometry(span,span * 0.78).applyMatrix4(frame);
        const sheet = new T.Mesh(g, new T.MeshBasicMaterial({
          side: T.DoubleSide, color: 0xffc332, transparent: true, opacity: 0.26, depthWrite: false,
        }));
        sheet.add(new T.LineSegments(new T.EdgesGeometry(g), new T.LineBasicMaterial({color:0x985300})));
        previewGroup.add(sheet);
        status.textContent = (cp.how && cp.how !== "Offset" ? cp.how : bases[v.base]) + " · " + fmtLen(cp.offset) + " " + unit.len;
        ok.disabled = !propForm.checkValidity();
      } catch (error) {
        ok.disabled = true;
        status.textContent = error.message;
      }
      status.classList.toggle("invalid", ok.disabled);
      render();
    },
  });
  let turn = prev || !picked[0] ? 0 : 1;
  propForm.elements.how.addEventListener("change", () => {
    const need = wants[planeKinds[+propForm.elements.how.value]];
    // Keep a face that was picked first. Other references start over.
    if (need[0] !== "plane" || picked[0]?.kind !== "plane") picked[0] = null;
    picked[1] = picked[2] = null;
    turn = picked[0] || (need[0] === "plane" && +propForm.elements.base.value !== 3) ? 1 : 0;
    propForm.oninput();
  });
  setReferencePicker((ref) => {
    const need = wants[planeKinds[+propForm.elements.how.value]];
    const slot = turn % need.length;
    const found = pickedReference(ref, need[slot]) ;
    if (!found) return notice("Choose " + words[need[slot]] + ".");
    picked[slot] = found;
    turn = slot + 1;
    if (!slot && need[0] === "plane") propForm.elements.base.value = 3;
    propForm.oninput();
  }, true);
}

function rebuildHelpers() {
  helpers.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  helpers.clear();

  const box = new T.Box3().setFromObject(model);
  const sizeVal = box.isEmpty()
    ? 120
    : Math.max(box.getSize(new T.Vector3()).length() * 0.72, 95);

  // Reference Planes (Front, Top, Right + Custom Planes)
  const addPlaneVisual = (name, rotX, rotY, offset, highlight, support) => {
    if (!showPlanes && !pickingPlane && hoverPlane !== name) return;
    const g = new T.PlaneGeometry(sizeVal, sizeVal * 0.78);
    const fill = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: highlight ? 0x4ca2ff : 0x7cb9f5,
        transparent: true,
        opacity: highlight ? 0.22 : 0.1,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    const edges = new T.LineSegments(
      new T.EdgesGeometry(g),
      new T.LineBasicMaterial({
        color: highlight ? 0x0b5ed7 : 0x2c72c7,
      }),
    );
    const grp = new T.Group();
    fill.userData.plane = name;
    grp.add(fill, edges);
    grp.rotation.set(rotX, rotY, 0);
    if (support) grp.applyMatrix4(new T.Matrix4().fromArray(support.matrix));
    else if (offset) grp.translateZ(offset);
    helpers.add(grp);
  };

  addPlaneVisual("Front", 0, 0, 0, hoverPlane === "Front" || (tool && plane === "Front"));
  addPlaneVisual(
    "Top",
    -Math.PI / 2,
    0,
    0,
    hoverPlane === "Top" || (tool && plane === "Top"),
  );
  addPlaneVisual(
    "Right",
    0,
    Math.PI / 2,
    0,
    hoverPlane === "Right" || (tool && plane === "Right"),
  );
  for (const cp of doc.planes || []) {
    const rot =
      cp.base === "Top"
        ? [-Math.PI / 2, 0]
        : cp.base === "Right"
          ? [0, Math.PI / 2]
          : [0, 0];
    addPlaneVisual(cp.name, rot[0], rot[1], cp.offset, hoverPlane === cp.name, cp.support);
  }

  for (const ref of doc.datums || [])
    if (!ref.hidden) helpers.add(datumVisual(ref, sizeVal));

  // 3D Origin Marker (SW 2014 blue/red arrows at 0,0,0)
  if (showOrigin) {
    const originLen = 14;
    const mkAxis = (dir, color) =>
      new T.Line(
        new T.BufferGeometry().setFromPoints([
          new T.Vector3(0, 0, 0),
          new T.Vector3(...dir).multiplyScalar(originLen),
        ]),
        new T.LineBasicMaterial({ color }),
      );
    helpers.add(
      mkAxis([1, 0, 0], 0xd92b24),
      mkAxis([0, 1, 0], 0x1e8c3e),
      mkAxis([0, 0, 1], 0x1c5ec7),
    );
  }

}

// Problems found in the last rebuild, by body.
let bodyIssues = [];
const errorCount = () => bodyIssues.reduce((n, list) => n + (list?.length || 0), 0);
function rebuild() {
  boxed = [];
  const tRebuildStart = performance.now();
  rebuildTimings = [];
  bodyIssues = [];
  clearEvalOverlay();
  stopMeasure();
  clearFace();
  model.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  model.clear();
  explodeLines.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  explodeLines.clear();

  if (!sectionEditor) sectionState = doc.sectionView || newSection();
  const limit = rollbackIdx === null ? doc.items.length : rollbackIdx;

  // If any visible item's mesh was offloaded to local IndexedDB disk while hidden,
  // reload it on demand from disk and rebuild once ready.
  const needsDiskHydrate = doc.items.some(
    (f, i) =>
      i < limit &&
      !f.hidden &&
      f.meshRef &&
      !f.positions?.length &&
      !resolveMeshSync(f.meshRef),
  );
  if (needsDiskHydrate) {
    hydrateDocFromDisk(doc, { includeHidden: false }).then(() => rebuild());
  }

  // Automatic iPad / Large-Model WebGL memory guard
  const isTouchDevice =
    (typeof navigator !== "undefined" &&
      (navigator.maxTouchPoints > 1 || /iPad|iPhone|Android/i.test(navigator.userAgent))) ||
    false;
  const estVisibleTris = doc.items.reduce((sum, f, i) => {
    if (i >= limit || f.hidden) return sum;
    if (f.indices?.length) return sum + Math.floor(f.indices.length / 3);
    if (f.positions?.length) return sum + Math.floor(f.positions.length / 9);
    const rec = f.meshRef ? resolveMeshSync(f.meshRef) : null;
    if (rec?.indices?.length) return sum + Math.floor(rec.indices.length / 3);
    if (rec?.positions?.length) return sum + Math.floor(rec.positions.length / 9);
    return sum;
  }, 0);
  const heavyWebGL = estVisibleTris > 150000 || (isTouchDevice && estVisibleTris > 50000);
  const ultraDenseWebGL = estVisibleTris > 250000 || (isTouchDevice && estVisibleTris > 100000);
  const targetPr = heavyWebGL ? 1 : Math.min(devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== targetPr) {
    renderer.setPixelRatio(targetPr);
    resize();
  }
  renderer.shadowMap.enabled = showShadows && !ultraDenseWebGL;

  // Compute global center for Exploded View offsets
  const explodeShift = assembly.explodeOffsets(doc);
  const solidOffsets = [];
  doc.items.forEach((f, i) => {
    if (i >= limit || f.hidden) return;
    if (line(f) && !showSketches) return;

    const tItem0 = performance.now();
    const made = evaluate(f);
    const g = made.geometry;
    bodyIssues[i] = featureIssues(f, made.issues);
    const tItemMs = performance.now() - tItem0;
    const triCount = line(f)
      ? 0
      : g.index
        ? Math.floor(g.index.count / 3)
        : Math.floor((g.attributes?.position?.count || 0) / 3);
    rebuildTimings.push({
      name: f.name || f.type,
      type: f.command || (line(f) ? "Sketch" : f.type),
      ms: tItemMs,
      triangles: triCount,
      vertices: g.attributes?.position?.count || 0,
    });
    const isSel = i === sel;
    const bodyMat = getMaterial(f.physicalMaterial || doc.material);
    const itemDisplay = f.displayStyle || displayStyle;
    const isWire = itemDisplay === "Wireframe";
    const isHLR = itemDisplay === "HLR";
    const isHLV = itemDisplay === "HLV";
    const skipHeavyEdges = !isWire && !isHLR && !isHLV && triCount > 120000;
    const showEdges =
      !skipHeavyEdges && (itemDisplay === "Shaded With Edges" || isHLR || isHLV);

    let obj;
    if (line(f)) {
      obj = new T.LineSegments(
        g,
        new T.LineBasicMaterial({
          color: isSel ? 0x1290ff : 0x165bc2,
        }),
      );
    } else {
      let mat;
      if (zebraMode && !isWire) {
        mat = createZebraMaterial();
      } else {
        const baseColor = isHLR || isHLV ? "#f8fafd" : f.color || bodyMat.color;
        const finish = !isHLR && !isHLV && f.sourceAppearance;
        mat = new T.MeshPhongMaterial({
          // Line styles show flat white faces, whatever the light.
          emissive: isHLR || isHLV ? 0xffffff : 0x000000,
          color: baseColor,
          specular:
            finish ? new T.Color().setScalar(finish.specular * 0.18) : isHLR || isHLV ? 0x000000 : realView ? bodyMat.specular : 0x333a44,
          shininess: finish ? Math.max(1, finish.shininess * 128) : isHLR || isHLV ? 0 : realView ? bodyMat.shininess : 22,
          side: T.DoubleSide,
          // Keep a pickable mesh while drawing only CAD edges in wireframe.
          colorWrite: !isWire,
          depthWrite: !isWire,
          transparent: !!f.transparent,
          opacity: f.transparent ? 1 - (finish?.transparency || 0.52) : 1,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
      }
      obj = new T.Mesh(g, mat);
      obj.castShadow = showShadows && !ultraDenseWebGL && !isWire && !isHLR && !isHLV;
      obj.receiveShadow = showShadows && !ultraDenseWebGL && !isWire && !isHLR && !isHLV;

      if (showEdges || isWire) {
        const edgeGeom = modelEdges(g);
        obj.add(
          new T.LineSegments(
            edgeGeom,
            new T.LineBasicMaterial({
              depthTest: !isWire,
              color: isSel ? 0x004ec4 : 0x1d252e,
            }),
          ),
        );
        // Edges behind the faces, in gray.
        if (isHLV)
          obj.add(
            new T.LineSegments(
              edgeGeom,
              new T.LineBasicMaterial({ depthFunc: T.GreaterDepth, depthWrite: false, color: 0x9aa5b1 }),
            ),
          );
      }
    }

    if (exploded && !line(f)) {
      const c = new T.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new T.Vector3());
      const shift = explodeShift.get(f.cadId) || new T.Vector3();
      obj.position.copy(shift);
      solidOffsets.push([c, c.clone().add(shift)]);
    }

    obj.userData.physicalMaterial = f.physicalMaterial;
    obj.userData.appearanceColor = f.color || bodyMat.color;
    obj.userData.baseColor = line(f)
      ? 0x165bc2
      : isHLR || isHLV
        ? "#f8fafd"
        : f.color || bodyMat.color;
    obj.userData.id = i;
    if (obj.isMesh) decorations(obj, f);
    model.add(obj);
  });

  // Draw dashed red explode lines when Exploded View is active
  if (exploded && solidOffsets.length) {
    for (const [p1, p2] of solidOffsets) {
      if (p1.distanceTo(p2) < 1) continue;
      const lg = new T.BufferGeometry().setFromPoints([p1, p2]);
      const l = new T.Line(
        lg,
        new T.LineDashedMaterial({
          color: 0x2068c7,
          dashSize: 5,
          gapSize: 3,
        }),
      );
      l.computeLineDistances();
      explodeLines.add(l);
    }
  }

  // Position shadow floor just below lowest model Y
  const box = new T.Box3().setFromObject(model);
  shadowFloor.visible =
    showShadows && !ultraDenseWebGL && !box.isEmpty() && displayStyle.startsWith("Shaded");
  if (!box.isEmpty()) shadowFloor.position.y = box.min.y - 0.35;

  rebuildHelpers();
  schemeShown = null;
  weldState = drawWelds(assemblyApp(), weldGroup, !isDrawingDoc() && !exploded);
  updateComMarker();
  totalRebuildMs = performance.now() - tRebuildStart;
  if (sectionEditor) sectionEditor.refresh();
  else sectionLayer.update(sectionState);
  refreshSensors();
  ui();
  render();
}

let autosaveFailed = false;
let diskBadgeTimer = null;
function refreshDiskBadge() {
  clearTimeout(diskBadgeTimer);
  diskBadgeTimer = setTimeout(async () => {
    const btn = $("#disk-btn");
    if (!btn) return;
    const st = await getDiskStats();
    if (!st.available) {
      btn.textContent = "Local Storage";
      return;
    }
    const diskBytes = st.diskMeshBytes || st.usage || 0;
    btn.textContent =
      st.diskMeshes > 0
        ? `Local Disk: ${formatBytes(diskBytes)} (${st.diskMeshes} mesh${st.diskMeshes === 1 ? "" : "es"})`
        : "Local Disk: Active";
  }, 120);
}

// Tabs own document data and history. Only the active tab has a WebGL scene.
const documents = [];
let activeDocument = null;
let tabMarkup = "";
const documentBar = $("#document-tabs");
const newKey = () =>
  "doc-" + Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
const iconFor = (type) =>
  ico(
    type === "Drawing"
      ? "DrawingDoc"
      : type === "Assembly"
        ? "AssemblyDoc"
        : "PartDoc",
  );

function nextName(type) {
  const base = type === "Assembly" ? "Assem" : type;
  let n = 1;
  while (documents.some((t) => t.doc.name === base + n)) n++;
  return base + n;
}

function renderDocuments() {
  if (activeDocument) activeDocument.doc = doc;
  const html = documents
    .map((t, i) => {
      const name = escape(t.doc.name);
      return `<div class="design-tab ${t === activeDocument ? "current" : ""}">
      <button type="button" role="tab" aria-selected="${t === activeDocument}" data-design="${i}" title="${name}">${iconFor(t.doc.docType)}<span>${name}</span></button>
      <button type="button" data-close-design="${i}" title="Close ${name}" aria-label="Close ${name}">×</button></div>`;
    })
    .join("");
  if (html === tabMarkup) return;
  tabMarkup = html;
  documentBar.innerHTML = html;
  documentBar
    .querySelector(".current")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function rememberWorkspace() {
  if (!activeDocument) return;
  Object.assign(activeDocument, {
    doc,
    undo,
    redo,
    sel,
    tab,
    plane,
    planeOffset,
    displayStyle,
    exploded,
    rollbackIdx,
    expandedNodes,
    view,
    viewHistory,
    drwCam,
    zebraMode,
    camera: {
      pos: camera.position.clone(),
      target: orbit.target.clone(),
      up: camera.up.clone(),
      zoom: camera.zoom,
      far: camera.far,
    },
  });
}

function useWorkspace(t) {
  motionStudy.close();
  activeDocument = t;
  doc = t?.doc || blankDocument();
  undo = t?.undo || [];
  redo = t?.redo || [];
  sel = t?.sel ?? -1;
  tab =
    t?.tab ||
    (isDrawingDoc()
      ? "Sketch"
      : doc.docType === "Assembly"
        ? "Assembly"
        : "Features");
  plane = t?.plane || "Front";
  planeOffset = t?.planeOffset || 0;
  displayStyle = t?.displayStyle || "Shaded With Edges";
  exploded = !!t?.exploded;
  zebraMode = !!t?.zebraMode;
  rollbackIdx = t?.rollbackIdx ?? null;
  expandedNodes = t?.expandedNodes || new Set(["root", "sheet1", "sensors"]);
  view = t?.view || "Isometric";
  viewHistory = t?.viewHistory || [];
  drwCam = t?.drwCam || { x: -20, y: -15, w: 460, h: 327 };
  drwTool = pendingFeature = "";
  drwPts = [];
  sheetRefs = [];
  drwSel = -1;
  drwCur = drwDragging = drwPanning = zoomStart = null;
  zoomAreaActive = selectedPlane = false;
  zoomBox.hidden = startupPicker.hidden = liveDimPill.hidden = true;
  mgrTab = "FeatureManager";
  $("#filter input").value = "";
  if (activeTaskTab) openTaskPane(activeTaskTab);
  closePopups();
  stopPicking();
  dismissSize();
  rebuild();
  if (t?.camera) {
    const pose = t.camera;
    camera.position.copy(pose.pos);
    camera.up.copy(pose.up);
    orbit.target.copy(pose.target);
    camera.zoom = pose.zoom;
    camera.far = pose.far;
    camera.updateProjectionMatrix();
    orbit.update();
    render();
  } else {
    if (isDrawingDoc()) fitSheet2d();
    else fit("Isometric");
    viewHistory = [];
  }
  if (!t) showStartupPicker();
}

function canLeaveDesign() {
  if (propOpen || inSketchMode || sheetLabelDrag || !modifyDimEl.hidden || drwPts.length || sheetRefs.length) {
    notice("Finish or cancel the active command before changing documents.");
    return false;
  }
  return true;
}

function activateDesign(next) {
  if (!canLeaveDesign()) return false;
  const previous = activeDocument;
  rememberWorkspace();
  const isNew = !documents.includes(next);
  if (isNew) documents.push(next);
  try {
    useWorkspace(next);
  } catch (err) {
    if (isNew) documents.splice(documents.indexOf(next), 1);
    useWorkspace(previous);
    throw err;
  }
  autosave();
  return true;
}

function openDesign(data, options = {}) {
  return activateDesign({ key: newKey(), doc: data, ...options });
}

async function closeDesign(t) {
  if (!t || !canLeaveDesign()) return;
  closePopups();
  // A long-lived tab may have aged out of the recent list. Refresh it before closing.
  const saved = (t.saved = saveProjectToDisk(t.doc, t.key));
  if (!(await saved)) {
    openModal(
      "Close document",
      `<p>Could not save ${escape(t.doc.name)} in Recent Files. Cancel and use File → Save for a backup, or close and discard these changes.</p>`,
      () => {
        if (saved === t.saved) removeDesign(t);
      },
      { okText: "Discard and close" },
    );
    return;
  }
  if (saved === t.saved && canLeaveDesign()) removeDesign(t);
}

function removeDesign(t) {
  const index = documents.indexOf(t);
  if (index < 0) return;
  documents.splice(index, 1);
  if (activeDocument !== t) return renderDocuments();
  const next = documents[index] || documents[index - 1];
  useWorkspace(next || null);
  if (next) autosave();
}

documentBar.onclick = (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.dataset.closeDesign != null)
    return closeDesign(documents[button.dataset.closeDesign]);
  const next = documents[button.dataset.design];
  if (next && next !== activeDocument) activateDesign(next);
};

// Migrate the single autosave used by older versions, without displaying it.
const migrated = (async () => {
  let legacy;
  try {
    legacy = localStorage.getItem("cad1");
  } catch {}
  // An empty index means the user deleted the last project.
  if (await recentProjects(null)) return;
  let old;
  try {
    old = JSON.parse(legacy);
  } catch {}
  if (!Array.isArray(old?.items))
    old = await loadProjectFromDisk("active_doc", false);
  if (old) await saveProjectToDisk(old, "active_doc");
})().catch(() => {});

async function populateRecent(container) {
  await migrated;
  if (activeDocument) await activeDocument.saved;
  const entries = await recentProjects();
  if (!container?.isConnected) return;
  container.innerHTML = entries.length
    ? ""
    : "<p>No recent files on this device.</p>";
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.recent = entry.key;
    button.innerHTML = `${iconFor(entry.type)}<span>${escape(entry.name)}</span><small>${escape(entry.type)} · ${new Date(entry.savedAt).toLocaleString()}</small>`;
    button.onclick = async () => {
      if (!canLeaveDesign()) return;
      try {
        const opened = documents.find((t) => t.key === entry.key);
        const data = opened ? null : await loadProjectFromDisk(entry.key);
        if (!container?.isConnected || !container.getClientRects().length)
          return;
        if (!opened && !data)
          throw Error("Local copy unavailable. Open the original file.");
        if (modal.open) modal.close();
        if (opened) activateDesign(opened);
        else openDesign(data, { key: entry.key });
      } catch (e) {
        button.textContent = e.message;
      }
    };
    const row = document.createElement("div");
    row.className = "recent-row";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.dataset.deleteRecent = entry.key;
    remove.disabled = documents.some(t => t.key === entry.key);
    remove.textContent = remove.disabled ? "Close tab first" : "Delete";
    remove.title = remove.disabled
      ? "Close the design tab before deleting its local copy"
      : "Delete local copy of " + entry.name;
    remove.onclick = async () => {
      if (!confirm(`Delete “${entry.name}” from this browser? This cannot be undone. Files saved on your device are unchanged.`)) return;
      button.disabled = remove.disabled = true;
      try {
        rememberWorkspace();
        await deleteRecentProject(entry, documents);
        try {
          const key = localStorage.getItem("cad1Key");
          const legacy = !key && JSON.parse(localStorage.getItem("cad1"));
          if (key === entry.key || legacy?.name === entry.name &&
              entries.find(e => e.name === entry.name)?.key === entry.key) {
            localStorage.removeItem("cad1");
            localStorage.removeItem("cad1Key");
          }
        } catch {}
        refreshDiskBadge();
        await populateRecent(container);
      } catch (error) {
        button.disabled = remove.disabled = false;
        const message = document.createElement("p");
        message.textContent = error.message;
        row.after(message);
      }
    };
    row.append(button, remove);
    container.append(row);
  }
}

function autosave() {
  const current = activeDocument;
  if (!current) return;
  current.doc = doc;
  renderDocuments();
  // Intern large meshes into deduplicated compact binary TypedArrays on IndexedDB
  for (const it of doc.items || []) internMeshFromItem(it);
  const totalFloats = (doc.items || []).reduce(
    (sum, f) => sum + (f.positions?.length || 0),
    0,
  );
  // Always persist the full project (including huge assemblies) to local IndexedDB disk
  const project = doc;
  const pending = current.saved = saveProjectToDisk(project,current.key);
  pending.then(ok => {
    if (activeDocument !== current || doc !== project || current.saved !== pending) return;
    autosaveFailed = !ok;
    if (ok) {
      offloadInactiveMeshes(project).catch(() => {});
      refreshDiskBadge();
    } else notice("Recent Files unavailable. Use File → Save to keep your changes.");
  });

  // Mirror the last small document for compatibility with existing local projects.
  // large models write only a lightweight disk pointer to localStorage and live on IndexedDB.
  try {
    if (totalFloats > 150000) {
      localStorage.setItem(
        "cad1",
        JSON.stringify({
          _diskBacked: true,
          name: doc.name,
          docType: doc.docType || "Part",
          savedAt: Date.now(),
        }),
      );
    } else {
      localStorage.setItem(
        "cad1",
        JSON.stringify(doc, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)),
      );
    }
    localStorage.setItem("cad1Key", current.key);
    autosaveFailed = false;
  } catch {
    try {
      localStorage.setItem(
        "cad1",
        JSON.stringify({
          _diskBacked: true,
          name: doc.name,
          docType: doc.docType || "Part",
          savedAt: Date.now(),
        }),
      );
      localStorage.setItem("cad1Key", current.key);
      autosaveFailed = false;
    } catch {
      autosaveFailed = true;
      notice("Local disk autosave active (IndexedDB). Use File → Save for portable backups.");
    }
  }
}

function change(fn, zoom = false) {
  const priorDoc = doc;
  numberOperations(doc);
  markSheets(doc);
  const prev = snapshotDoc(doc);
  try {
    fn();
    markSheets(doc);
    if (doc === priorDoc) propagate(doc, prev, doc.mates?.length ? (d) => settleMates(d, { pinned: placedByHand(prev, d) }) : undefined);
    const known = errorCount();
    rebuild();
    if (errorCount() > known) notice("A feature has a problem. Right-click it in the tree and choose What's Wrong?");
    if (zoom) fit();
    autosave();
    undo.push(prev);
    pushHistoryToDisk(prev, activeDocument?.key);
    if (undo.length > 60) undo.shift();
    redo = [];
    return true;
  } catch (e) {
    doc = restoreSnapshotSync(prev);
    sel = -1;
    rebuild();
    notice(
      "Rebuild Error: Cannot apply this feature. Verify sketch geometry or dimensions.",
    );
    console.error(e);
  }
}

function historyStep(a, b) {
  if (!a.length) return;
  b.push(snapshotDoc(doc));
  doc = restoreSnapshotSync(a.pop());
  sel = -1;
  rollbackIdx = null;
  autosave();
  rebuild();
  fit();
}

function notice(s) {
  $("#hint").textContent = s;
}

// ============================================================================
// COMMANDMANAGER, MENUS, TOOLBARS & TASK PANE DEFINITIONS
// ============================================================================
const ribbons = {
  Features: partTabs.Features.flat().join(","),
  Sketch: partTabs.Sketch.flat().join(","),
  Evaluate:
    partTabs.Evaluate.flat().join(","),
  ...specialtyTabs,
  DimXpert: "Auto Dimension Scheme,|,Location Dimension,Size Dimension,Datum,Geometric Tolerance,|,Show Tolerance Status,Copy Scheme,Delete All Tolerances,|,TolAnalyst,|,Smart Dimension,Measure,Make Drawing",
  Assembly:
    "Insert Part,Mate,Linear Pattern,|,Move Component,Duplicate,Hide/Show,|,Extruded Cut,Reference Plane,Bill of Materials,|,Exploded View,Interference Detection,New Motion Study,Delete",
  Drawing: "New 2D Drawing:DrawingDoc,Make Drawing,|,Section View,Measure,Mass Properties,FileProperties",
  View: "Isometric,Trimetric,Dimetric,|,Front,Back,Left,Right,Top,Bottom,NormalTo,|,Zoom to Fit,Zoom to Area,Zoom to Selection,Previous View,Rotate View,Section View,|,Shaded With Edges:Edges,Shaded:PartDoc,Hidden Lines Removed:HLR,Hidden Lines Visible:HLV,Wireframe,Shadows,|,Hide/Show",
};

const drawingRibbons = {
  "View Layout":
    "Standard 3 View,Model View,Projected View,Auxiliary View,|,Section View:Section Line,Aligned Section,Broken-out Section,Break,Detail View,Crop View,Alternate Position View,|,Sheet Format,Add Sheet,FileProperties,|,Export PNG:Save,Export SVG:Export STL,Print",
  Annotation:
    "Smart Dimension,Model Items,Note,Balloon,Auto Balloon,|,Surface Finish,Weld Symbol,Hole Callout,|,Geometric Tolerance,Datum Feature,Datum Target,|,Area Hatch,Revision Symbol,Revision Cloud,|,Center Mark,Centerline,|,BOM Table,Hole Table,Revision Table,General Table,|,Select,Delete",
  Sketch:
    "Line,Hidden Line,Centerline,|,Rectangle,Center Rectangle,Circle,3 Point Arc,Straight Slot,Polygon,|,Area Hatch,Trim Entities,|,Smart Dimension,Grid Snap,Select",
  Evaluate:
    "Measure,Smart Dimension,Zoom to Fit,Zoom In:ZoomIn,Zoom Out:ZoomOut,|,Sheet Format,Save As,Export PNG:Save,Export SVG:Export STL",
};

const activeRibbons = () => (isDrawingDoc() ? drawingRibbons : ribbons);

const menus = {
  File: "New,Open,Close,Save,Save As,|,Rename,New 2D Drawing:DrawingDoc,Make Drawing,Export STL,|,FileProperties,Print,|,Sample Part",
  Edit: "Undo,Redo,|,Edit Feature,Duplicate,Delete,|,Rebuild",
  View: "Zoom to Fit,Zoom to Area,Previous View,|,Isometric,Front,Top,Right,NormalTo,|,Section View,Wireframe,Edges,|,Hide/Show",
  Insert:
    "Sketch,|,Extruded Boss/Base,Revolved Boss/Base,Extruded Cut,Hole Wizard,|,Fillet,Chamfer,Shell,|,Sheet Metal:Base Flange/Tab,Surfaces:Planar Surface,Mold Tools:Tooling Split,Structure System:Frame,Weldments:Structural Member,|,Reference Plane,|,Block,Cylinder,Sphere,Insert Part",
  Tools:
    "Measure,Mass Properties,Section Properties,|,Interference Detection,Draft Analysis,Curvature,Zebra Stripes,Check,Performance Evaluation,|,Appearance,Edit Material,Options",
  Window: "Tile View:Isometric,Feature Tree,Collapse Tree",
  Help: "Quick Help",
};

function renderButtons(list, mode = "") {
  return list
    .split(",")
    .map((entry) => {
      if (entry === "|") return '<i class="sep"></i>';
      const [rawName, iconOverride] = entry.split(":");
      const actName = rawName;
      const iconName = iconOverride || rawName;
      const isOn =
        actName === tab ||
        actName === tool ||
        (isDrawingDoc() && actName === drwTool) ||
        (actName === "Grid Snap" && snap) ||
        (actName === "Edges" && displayStyle === "Shaded With Edges") ||
        (actName === "Wireframe" && displayStyle === "Wireframe") ||
        (actName === displayStyle) ||
        (actName === "Hidden Lines Removed" && displayStyle === "HLR") ||
        (actName === "Hidden Lines Visible" && displayStyle === "HLV") ||
        (actName === "Shadows" && showShadows) ||
        (actName === "Flatten" && item()?.flat) ||
        (actName === item()?.analysis?.command) ||
        (actName === "Measure" && !!measuring) ||
        (actName === "Section View" && sectionState.active) ||
        (actName === "Zebra Stripes" && zebraMode) ||
        (actName === "Curvature" && evalMode === "curvature") ||
        (actName === "Interference Detection" && evalMode === "interference") ||
        (actName === "Exploded View" && exploded) ||
        (actName === "Rotate View" && leftRotates) ||
        (actName === "Zoom to Area" && zoomAreaActive);
      const label =
        mode === "icon"
          ? ""
          : mode === "large"
            ? actName.replace(" ", "<br>")
            : actName;
      return `<button type="button" class="${isOn ? "active" : ""}" title="${escape(actName)}" data-act="${escape(actName)}">${ico(iconName)}${label}</button>`;
    })
    .join("");
}

// Static top bar initialization
$("#sw-badge").innerHTML = ico("SWLogo");
$("#menus").innerHTML = Object.keys(menus)
  .map(
    (m) =>
      `<button type="button" data-menu="${m}">${m}</button>`,
  )
  .join("");
$("#pin-menu").classList.add("pinned");
$("#pin-menu").onclick = () => {
  menuPinned = !menuPinned;
  $("#pin-menu").classList.toggle("pinned", menuPinned);
  $("#menus").classList.toggle("unpinned", !menuPinned);
};
$("#brand").onmouseenter = () => {
  if (!menuPinned) $("#menus").classList.remove("unpinned");
};
$("#menubar").onmouseleave = () => {
  if (!menuPinned) $("#menus").classList.add("unpinned");
};

$("#quick").innerHTML = renderButtons(
  "New,Open,Save,Save As,Print,|,Undo,Redo,|,Select,Rebuild,FileProperties,Options",
  "icon",
);
$("#help").onclick = () => act("Quick Help");

// 5 Authentic SolidWorks 2014 Manager Tabs
const managerTabs = [
  ["FeatureManager", "FeatureManager Design Tree"],
  ["PropertyManager", "PropertyManager"],
  ["ConfigurationManager", "ConfigurationManager"],
  ["DimXpertManager", "DimXpertManager"],
  ["DisplayManager", "DisplayManager"],
];

const dimensionPane = $("#dimension-pane");
const entityPane = $("#sketch-entity-pane");
const liveDimPill = $("#live-dim-pill");
let entityPaneDismissed = false;
let entityAddDim = true;
let entityPaneKey = "";
function renderManagersBar() {
  const activeTab =
    !dimensionPane.hidden || !entityPane.hidden ? "PropertyManager" : mgrTab;
  $("#managers").innerHTML = managerTabs
    .map(
      ([id, tip]) =>
        `<button type="button" class="${activeTab === id ? "active" : ""}" data-mgr="${id}" title="${tip}">${ico(id)}</button>`,
    )
    .join("");
  $("#dp-toggle").classList.toggle("active", displayPaneOpen);
}

$("#dp-toggle").onclick = () => {
  displayPaneOpen = !displayPaneOpen;
  $("#tree-columns").hidden = !displayPaneOpen;
  renderManagersBar();
  tree();
};

// Task Pane right strip
const taskTabs = [
  ["Resources", "SOLIDWORKS Resources"],
  ["DesignLibrary", "Design Library"],
  ["FileExplorer", "File Explorer"],
  ["ViewPalette", "View Palette"],
  ["Appearance", "Appearances, Scenes, and Decals"],
  ["CustomProperties", "Custom Properties"],
];

function renderRail() {
  $("#rail").innerHTML = taskTabs
    .map(
      ([id, tip]) =>
        `<button type="button" class="${activeTaskTab === id ? "active" : ""}" data-task="${id}" title="${tip}">${ico(id)}</button>`,
    )
    .join("");
}

// Search Commands autocomplete
const allCommands = [
  ...new Set(
    [
      ...Object.values(ribbons),
      ...Object.values(flyouts).flat(),
      ...Object.values(menus),
      "Edit Material",
      "Options",
      "Mass Properties",
      "Fillet",
      "Chamfer",
      "Shell",
      "Section View",
      "Exploded View",
      "Reference Plane",
    ]
      .join(",")
      .split(",")
      .map((v) => v.split(":")[0])
      .filter((v) => v !== "|"),
  ),
];
$("#commands").innerHTML = allCommands
  .map((c) => `<option value="${escape(c)}"></option>`)
  .join("");

function runSearch() {
  const input = $("#search");
  const q = input.value.toLowerCase().trim();
  const match =
    allCommands.find((x) => x.toLowerCase() === q) ||
    allCommands.find((x) => x.toLowerCase().includes(q));
  if (q && match) {
    input.blur();
    input.value = "";
    act(match);
  }
}
$("#search").onkeydown = (e) => {
  if (e.key === "Enter") runSearch();
};
$("#search-go").onclick = runSearch;

// Left Pane Resizer & Collapse Arrow
$("#pane-collapse").onclick = () => {
  const lp = $("#left-pane");
  lp.classList.toggle("collapsed");
  $("#pane-collapse").textContent = lp.classList.contains("collapsed")
    ? "▶"
    : "◀";
  resize();
};
let resizing = false;
$("#pane-splitter").onpointerdown = (e) => {
  if (e.target === $("#pane-collapse")) return;
  resizing = true;
  document.body.style.cursor = "ew-resize";
};
window.addEventListener("pointermove", (e) => {
  lastMouse = [e.clientX, e.clientY];
  if (resizing) {
    const w = T.MathUtils.clamp(e.clientX, 196, 440);
    $("#left-pane").style.width = w + "px";
    resize();
  }
});
window.addEventListener("pointerup", () => {
  if (resizing) {
    resizing = false;
    document.body.style.cursor = "";
  }
});

// Rollback bar controls
$("#rb-up").onclick = () => {
  if (!doc.items.length) return;
  const cur = rollbackIdx === null ? doc.items.length : rollbackIdx;
  rollbackIdx = Math.max(0, cur - 1);
  rebuild();
  notice(`Rolled back to ${rollbackIdx} of ${doc.items.length} features`);
};
$("#rb-down").onclick = () => {
  if (rollbackIdx === null) return;
  rollbackIdx = rollbackIdx + 1 >= doc.items.length ? null : rollbackIdx + 1;
  rebuild();
  notice(
    rollbackIdx === null
      ? "Rollback bar at end of FeatureManager design tree"
      : `Rolled forward to ${rollbackIdx} of ${doc.items.length} features`,
  );
};

// ============================================================================
// UI REFRESH (RIBBON, HEADS-UP TOOLBAR, TREE, STATUS BAR)
// ============================================================================
function renderHeadsUp() {
  if (isDrawingDoc()) {
    const drwHeads = [
      ["Zoom to Fit", "Fit Sheet (F)", false],
      ["Zoom In", "Zoom In", false, "ZoomIn"],
      ["Zoom Out", "Zoom Out", false, "ZoomOut"],
      ["|"],
      ["Grid Snap", "Toggle Drafting Grid & Snap", false],
      ["Sheet Format", "Sheet Format & Title Block", false],
      ["|"],
      ["Export PNG", "Save Sheet as PNG", false, "Save"],
      ["Export SVG", "Export Vector SVG", false, "Export STL"],
    ];
    $("#heads").innerHTML = drwHeads
      .map((entry) => {
        if (entry[0] === "|") return '<i class="sep"></i>';
        const [actName, tip, , iconOverride] = entry;
        const on = actName === "Grid Snap" && snap;
        return `<button type="button" class="${on ? "active" : ""}" data-act="${actName}" title="${tip}">${ico(iconOverride || actName)}</button>`;
      })
      .join("");
    return;
  }

  const headsItems = [
    ["Zoom to Fit", "Zoom to Fit", false],
    ["Zoom to Area", "Zoom to Area", false],
    ["Previous View", "Previous View", false],
    ["Section View", "Section View", false],
    ["|"],
    ["View Orientation", "View Orientation", true],
    ["Display Style", "Display Style", true],
    ["Hide/Show Items", "Hide/Show Items", true],
    ["|"],
    ["Appearance", "Edit Appearance", false],
    ["Apply Scene", "Apply Scene", true],
    ["View Settings", "View Settings", true],
  ];
  $("#heads").innerHTML = headsItems
    .map((entry) => {
      if (entry[0] === "|") return '<i class="sep"></i>';
      const [actName, tip, hasDrop] = entry;
      const on =
        (actName === "Section View" && sectionState.active) ||
        (actName === "Zoom to Area" && zoomAreaActive);
      return `<button type="button" class="${on ? "active" : ""}" data-heads="${actName}" data-act="${actName}" title="${tip}">${ico(actName)}${hasDrop ? '<span class="caret">▾</span>' : ""}</button>`;
    })
    .join("");
}

function isSolidWorksMesh(f) {
  return f.type === "Imported" && (f.format === "SLDASM" || f.format === "SLDPRT");
}

$("#import-info").onclick = () => {
  const count = doc.items.filter(isSolidWorksMesh).length;
  const material = doc.items.some(o => isSolidWorksMesh(o) && (o.physicalMaterial || doc.material) === "Unspecified")
    ? "<p>Physical material is unspecified. Use Edit Material to assign a density before relying on mass estimates.</p>"
    : "";
  openModal("SOLIDWORKS Import", `<p>${count} imported display mesh${count === 1 ? "" : "es"}.</p>
    <p>Measurements are approximate because the viewer uses saved display triangles. Native features and mates are unavailable.</p>${material}`,
    null, { cancelText: "" });
};

function ui() {
  $("#import-info").hidden = !doc.items.some(isSolidWorksMesh);
  renderDocuments();
  const fullTitle = activeDocument ? `SOLIDWORKS 2014 - [${doc.name}${docExt()}]` : "SOLIDWORKS 2014";
  document.title = fullTitle;
  $("#title").textContent = fullTitle;

  const rSet = activeRibbons();
  if (!(tab in rSet)) tab = Object.keys(rSet)[0];

  $("#ribbon").innerHTML =
    !isDrawingDoc() && partTabs[tab]
      ? partRibbon(tab, renderButtons, tool)
      : isDrawingDoc()
        ? renderButtons(rSet[tab], "large")
        : rSet[tab].split(",").map((n) => splitButtons(renderButtons, tool)(n, "large")).join("");
  $("#tabs").innerHTML = Object.keys(rSet)
    .map(
      (t) =>
        `<button type="button" class="${t === tab ? "active" : ""}" data-act="${t}">${t}</button>`,
    )
    .join("");

  const currentTab = $("#tabs .active");
  if (currentTab && $("#tabs").scrollWidth > $("#tabs").clientWidth)
    currentTab.scrollIntoView({ block: "nearest", inline: "nearest" });
  // Toggle 3D canvas vs Standalone 2D Engineering Drawing viewport
  const inDrw = isDrawingDoc();
  sheet2dWrap.hidden = !inDrw;
  $("#section-edit").hidden = !sectionState.active || inDrw || propOpen || inSketchMode;
  $("#axis").style.display = inDrw ? "none" : "";
  $("#viewname").hidden = inDrw;
  $("#rollback-bar").hidden = inDrw || !activeDocument;
  if (inDrw) renderSheet2d();

  dimensionPane.hidden = propOpen || !inSketchMode || tool !== "Smart Dimension";
  if (!dimensionPane.hidden) showDimensionPanel();
  entityPane.hidden = !shouldShowEntityPane();
  if (!entityPane.hidden) showEntityPanel();
  else {
    entityPaneKey = "";
    entityPane.innerHTML = "";
  }
  if ((!inSketchMode || !points.length) && (!inDrw || !drwPts.length)) {
    liveDimPill.hidden = true;
  }
  renderHeadsUp();
  renderManagersBar();
  renderRail();

  // Confirmation corner (top-right of viewport)
  $("#corner").innerHTML =
    inSketchMode || tool || propOpen || (inDrw && drwTool)
      ? renderButtons("Finish,Cancel Sketch", "icon")
      : "";

  if (!propOpen && ((inSketchMode && tool) || (inDrw && drwTool))) {
    $("#corner").insertAdjacentHTML("beforeend", `
      <button type="button" class="tool-action" id="end-chain" hidden></button>
      <button type="button" class="tool-action" data-act="Select" title="Stop the tool and keep completed geometry (Esc)">Select</button>`);
    $("#end-chain").onclick = () => endPlacement();
    updatePlacementButton();
  }

  // Bottom quick document / mode buttons (preserves check.js selectors)
  $("#modes").innerHTML = [
    ["Model", "PartDoc", !inDrw && tab === "Features"],
    ["Sketch", "Sketch", !inDrw && (tab === "Sketch" || inSketchMode)],
    ["Assembly", "AssemblyDoc", !inDrw && tab === "Assembly"],
    ["2D Drawing", "DrawingDoc", inDrw],
    ["Make Drawing", "Make Drawing", false],
  ]
    .map(
      ([n, ic, isAct]) =>
        `<button type="button" class="${isAct ? "active" : ""}" data-act="${n}">${ico(ic)}${n}</button>`,
    )
    .join("");

  // Bottom-right sheet / motion study tabs
  $("#motion-tabs").innerHTML = inDrw
    ? sheetsOf(ensureDrawing()).map((s, i) => `<button type="button" class="mtab ${i === (ensureDrawing().active || 0) ? "active" : ""}" data-act="sheet:${i}" title="Double-click to rename. Right-click for more.">${escape(sheetName(ensureDrawing(), i))}</button>`).join("")
      + '<button type="button" class="mtab" data-act="Add Sheet" title="Add Sheet">+</button>'
    : `<button type="button" class="mtab active" data-mtab="Model">Model</button>
       <button type="button" class="mtab" data-mtab="3D Views">3D Views</button>
       <button type="button" class="mtab" data-mtab="Motion Study 1">Motion Study 1</button>`;

  // Status Bar (authentic SolidWorks 2014 Fully Defined / Under Defined indicator)
  const skSt = inSketchMode
    ? activeSketch()?._status || "Under Defined"
    : "";
  const statusEl = $("#status");
  statusEl.classList.remove("fully-defined", "under-defined", "over-defined");
  if (inSketchMode) {
    statusEl.textContent = `${skSt}  |  Editing ${activeSketch()?.name || "Sketch"}`;
    if (skSt === "Fully Defined") statusEl.classList.add("fully-defined");
    else if (skSt === "Over Defined") statusEl.classList.add("over-defined");
    else statusEl.classList.add("under-defined");
  } else {
    statusEl.textContent = inDrw
      ? `Editing ${sheetName(ensureDrawing(), ensureDrawing().active || 0)}  |  Scale ${ensureDrawing().scale}`
      : tab === "Assembly" || doc.docType === "Assembly"
        ? "Editing Assembly"
        : "Editing Part";
  }
  $("#unit-btn").textContent = activeUnit().label + " ▴";

  if (!activeDocument) {
    statusEl.textContent = "No document";
    notice("Create a design or open a recent file.");
  } else if (measuring) {
    measuring.status();
  } else if (propOpen) {
    notice("Adjust the parameters · Green check to accept · Esc to cancel");
  } else if (!inSketchMode && !tool && !inDrw) {
    notice(
      item()
        ? `${item().name} selected · Double-click to edit · Right-click for Edit Sketch · Space for View Selector`
        : "Click a face or drag a box to select · Middle-drag or Alt + drag to rotate · Ctrl + middle-drag to pan · Space for views · S for shortcuts",
    );
  } else if (inDrw && !drwTool) {
    notice(
      drwSel >= 0
        ? `Selected ${ensureDrawing().entities[drwSel]?.type || "Entity"} · Edit parameters on left or double-click · Delete to remove`
        : "2D Engineering Drawing Ready · Pick Sketch or Annotation tools above · Right-drag to pan · Scroll to zoom",
    );
  }

  // Left pane visibility depending on active manager tab
  treeView.hidden =
    !dimensionPane.hidden ||
    !entityPane.hidden ||
    propOpen ||
    mgrTab !== "FeatureManager";
  propPane.hidden = !propOpen;
  managerAlt.hidden =
    !dimensionPane.hidden ||
    !entityPane.hidden ||
    propOpen ||
    mgrTab === "FeatureManager";
  if (!managerAlt.hidden) renderAltManager();

  // Flyout FeatureManager in viewport top-left when PropertyManager is open
  flyoutTree.hidden = !propOpen;
  if (propOpen) renderFlyoutTree();

  tree();
  showScheme();
}

function featureIconName(f) {
  if (specialtyCommands.has(f.command)) return f.command;
  if (line(f)) return "SketchNode";
  if (f.type === "Imported") return "Imported";
  if (f.revolve) return "Revolved Boss/Base";
  if (f.type === "Rib") return "Rib";
  if (f.type === "Cylinder") return "Cylinder";
  if (f.type === "Sphere") return "Sphere";
  if (f.ops?.some((o) => o.cut)) return "Extruded Cut";
  return "Extruded Boss/Base";
}

function tree() {
  if (!activeDocument) {
    $("#tree").textContent = "";
    return;
  }
  const q = $("#filter input").value.toLowerCase().trim();
  $("#filter-clear").hidden = !q;

  if (isDrawingDoc()) {
    const drw = ensureDrawing();
    const row2d = (label, iconName, actName, { cls = "", indent = 0, twisty = "", twistyId = "" } = {}) =>
      `<div class="tree-row ${cls} ${indent ? "indent-" + indent : ""}">
        ${twistyId ? `<button type="button" class="twisty" data-twisty="${twistyId}">${twisty}</button>` : `<span class="twisty">${twisty}</span>`}
        <button type="button" class="tree-btn" data-act="${escape(actName)}">${ico(iconName)}<span>${escape(label)}</span></button>
      </div>`;
    const rootOpen = expandedNodes.has("root");
    const sheetOpen = expandedNodes.has("sheet1");
    let html = row2d(`${doc.name}.SLDDRW`, "DrawingDoc", "Rename", {
      cls: "root",
      twisty: rootOpen ? "▾" : "▸",
      twistyId: "root",
    });
    if (rootOpen) {
      html += row2d("Annotations", "Folder", "Annotation", { indent: 1 });
      const at = drw.active || 0, all = sheetsOf(drw);
      const others = (from, to) => all.slice(from, to).map((s, k) => row2d(`${sheetName(drw, from + k)} (${s.format})`, "Sheet Format", "sheet:" + (from + k), { indent: 1 })).join("");
      html += others(0, at);
      html += row2d(`${sheetName(drw, at)} (${drw.format})`, "Sheet Format", "Sheet Format", {
        indent: 1,
        twisty: sheetOpen ? "▾" : "▸",
        twistyId: "sheet1",
      });
      if (sheetOpen) {
        html += row2d("Sheet Format1 (Title Block)", "FileProperties", "Sheet Format", {
          indent: 2,
        });
        (drw.entities || []).forEach((e, i) => {
          const nm = e.name || `${e.type}${i + 1}`;
          if (q && !nm.toLowerCase().includes(q)) return;
          html += row2d(nm, e.type === "Dimension" ? "Smart Dimension" : e.type, "ent" + i, {
            indent: 2,
            cls: drwSel === i ? "active" : "",
          });
        });
      }
      html += others(at + 1);
    }
    $("#tree").innerHTML = html;
    return;
  }

  const limit = rollbackIdx === null ? doc.items.length : rollbackIdx;

  const makeRow = (
    label,
    iconName,
    actName,
    {
      cls = "",
      indent = 0,
      twisty = "",
      twistyId = "",
      dpIndex = -1,
      hoverP = "",
      feature = "",
      title = "",
    } = {},
  ) => {
    const f = dpIndex >= 0 ? doc.items[dpIndex] : null;
    const dpHtml =
      displayPaneOpen && f
        ? `<div class="tree-dp">
            <button type="button" data-dp-hide="${dpIndex}" title="Hide/Show">${f.hidden ? "○" : "👁"}</button>
            <button type="button" data-dp-wire="${dpIndex}" title="Display Mode">${f.displayStyle === "Wireframe" ? "◇" : "◼"}</button>
            <button type="button" data-dp-col="${dpIndex}" title="Appearance"><span class="swatch" style="background:${f.color || getMaterial(f.physicalMaterial || doc.material).color}"></span></button>
            <button type="button" data-dp-trans="${dpIndex}" title="Transparency">${f.transparent ? "◌" : "●"}</button>
          </div>`
        : "";
    return `<div class="tree-row ${cls} ${indent ? "indent-" + indent : ""}" ${hoverP ? `data-hover-plane="${hoverP}"` : ""} ${dpIndex >= 0 ? `data-item-idx="${dpIndex}"` : ""} ${feature ? `data-feature="${feature}"` : ""} ${title ? `title="${escape(title)}"` : ""}>
      ${twistyId ? `<button type="button" class="twisty" data-twisty="${twistyId}">${twisty}</button>` : `<span class="twisty">${twisty}</span>`}
      <button type="button" class="tree-btn" data-act="${escape(actName)}">${ico(iconName)}<span>${escape(label)}</span></button>
      ${dpHtml}
    </div>`;
  };

  const solids = doc.items.filter((f, i) => i < limit && !line(f) && !isSurface(f));
  const surfaces = doc.items.filter((f, i) => i < limit && isSurface(f));
  const rootOpen = expandedNodes.has("root");
  let html = makeRow(
    `${doc.name} (${activeConfiguration(doc)})`,
    doc.docType === "Assembly" ? "AssemblyDoc" : "PartDoc",
    "Rename",
    { cls: "root", twisty: rootOpen ? "▾" : "▸", twistyId: "root" },
  );

  if (rootOpen) {
    html += makeRow("History", "Folder", "Feature Tree", { indent: 1 });
    const sensors = doc.measureSensors || [];
    const sensorsOpen = expandedNodes.has("sensors");
    html += makeRow("Sensors", "Sensors", "Measure", {
      indent: 1,
      twistyId: sensors.length ? "sensors" : "",
      twisty: sensors.length ? (sensorsOpen ? "▾" : "▸") : "",
    });
    if (sensorsOpen) sensors.forEach((sensor, i) => {
      const status = sensorValues[i];
      html += makeRow(
        (status?.warning ? "⚠ " : "") + sensor.name + " = " + (status?.text || "Unavailable"),
        "Sensors", "sensor:" + i,
        { indent: 2, cls: status?.warning ? "sensor-warning" : "" },
      );
    });
    html += makeRow("Annotations", "Folder", "FileProperties", { indent: 1 });

    if (surfaces.length) {
      const open = expandedNodes.has("surfaces");
      html += makeRow(
        `Surface Bodies(${surfaces.length})`,
        "Folder",
        "Zoom to Fit",
        { indent: 1, twisty: open ? "▾" : "▸", twistyId: "surfaces" },
      );
      if (open)
        doc.items.forEach((f, i) => {
          if (i < limit && isSurface(f))
            html += makeRow(f.name, featureIconName(f), "id" + i, {
              indent: 2,
              cls: sel === i ? "active" : "",
            });
        });
    }
    const members = solids.filter((f) => f.type === "Member");
    if (members.length)
      html += makeRow(`Cut List(${members.length})`, "Cut List", "Cut List", {
        indent: 1,
      });
    if (doc.welds?.length) {
      const open = expandedNodes.has("welds");
      html += makeRow("Weld Folder(" + doc.welds.length + ")", "Folder", "Weld Bead", { indent: 1, twisty: open ? "▾" : "▸", twistyId: "welds" });
      if (open)
        doc.welds.forEach((w, i) => {
          const made = weldState[i];
          html += makeRow(
            (made?.error ? "⚠ " : w.hidden ? "(Hidden) " : "") + w.name + (made?.length ? " (" + weldName(made) + " " + fmtLen(w.size) + " " + activeUnit().len + ", length " + fmtLen(made.length) + " " + activeUnit().len + ")" : ""),
            "Weld Bead", "weld:" + i,
            { indent: 2, cls: made?.error ? "feature-error" : "", title: made?.error || "" },
          );
        });
    }
    const solidsOpen = expandedNodes.has("solids");
    html += makeRow(
      `Solid Bodies(${solids.length})`,
      "Folder",
      "Zoom to Fit",
      {
        indent: 1,
        twisty: solidsOpen ? "▾" : "▸",
        twistyId: "solids",
      },
    );
    if (solidsOpen) {
      doc.items.forEach((f, i) => {
        if (i >= limit || line(f) || isSurface(f)) return;
        html += makeRow(f.name, "PartDoc", "id" + i, {
          indent: 2,
          cls: sel === i ? "active" : "",
        });
      });
    }

    html += makeRow(`Material <${selectedMaterial()}>`, "Material", "Edit Material", {
      indent: 1,
    });

    for (const pName of ["Front", "Top", "Right"]) {
      html += makeRow(pName + " Plane", "Plane", pName, {
        indent: 1,
        cls:
          (selectedPlane || inSketchMode) &&
          plane === pName &&
          !planeOffset &&
          !sketchSupport
            ? "active"
            : "",
        hoverP: pName,
      });
    }
    for (const cp of doc.planes || []) {
      html += makeRow(
        ((cp.support?.lost || cp.ref1?.lost || cp.ref2?.lost || cp.ref3?.lost) ? "⚠ " : "") +
          (cp.how && cp.how !== "Offset" ? `${cp.name} (${cp.how})`
            : `${cp.name} (${cp.base} ${cp.offset < 0 ? "" : "+"}${fmtLen(cp.offset)} ${activeUnit().len})`),
        "Plane",
        "plane:" + cp.name,
        { indent: 1, hoverP: cp.name },
      );
    }

    (doc.datums || []).forEach((ref, i) => {
      const name = ref.direction ? "Reference Axis" : "Reference Point";
      html += makeRow(
        (ref.hidden ? "(Hidden) " : "") + name + " " + (i + 1),
        name,
        "datum:" + i,
        { indent: 1 },
      );
    });
    html += makeRow("Origin", "Origin", "Isometric", { indent: 1 });

    const marks = assembly.componentMarks(doc);
    doc.items.forEach((f, i) => {
      if (q && !f.name.toLowerCase().includes(q)) return;
      const suppressed = i >= limit || f.suppressed;
      const issues = bodyIssues[i] || [];
      const featureRow = (kind, k) => {
        const part = kind === "op" ? f.ops[k] : f.edgeBlends[k];
        const issue = issues.find((x) => x[kind] === k);
        return {
          indent: 2,
          feature: i + ":" + kind + ":" + k,
          cls: (part.suppressed ? "suppressed " : "") + (issue ? "feature-error" : ""),
          title: issue?.message || "",
          mark: issue ? "⚠ " : "",
        };
      };
      const inputs=inputSketches(f,doc.items);
      const hasKids = !line(f) && (inputs.length || f.shell>0 || f.sketchName || f.ops?.length || f.edgeBlends?.length || f.type==="SheetMetal" || f.analysis);
      const kidKey = "feat-" + i;
      const kidsOpen = expandedNodes.has(kidKey);
      html += makeRow(
        (issues.length ? "⚠ " : "") + (f.hidden && !f.suppressed ? "(Hidden) " : "") + (marks.get(f) || "") + (f.part ? assembly.componentName(f) + " · " : "") + f.name + (f.instance?" · "+f.instance.command:""),
        featureIconName(f),
        "id" + i,
        {
          indent: 1,
          cls: (sel === i ? "active " : "") + (suppressed ? "suppressed " : "") + (issues.length ? "feature-error" : ""),
          title: issues.map((x) => x.name + ": " + x.message).join("\n"),
          twisty: hasKids ? (kidsOpen ? "▾" : "▸") : "",
          twistyId: hasKids ? kidKey : "",
          dpIndex: i,
        },
      );
      if (hasKids && kidsOpen) {
        for(const input of inputs)html+=makeRow(doc.items[input].name,"SketchNode","profile:"+input+":-1",{indent:2});
        if(f.shell>0)html+=makeRow("Shell ("+fmtLen(f.shell)+" "+activeUnit().len+")","Shell","edit-shell:"+i,{indent:2});
        if (f.analysis)
          html += makeRow(f.analysis.command, f.analysis.command, "id" + i, {
            indent: 2,
          });
        if (f.type === "SheetMetal") {
          f.bends.forEach((bend, k) => {
            if (bend)
              html += makeRow(
                (bend.miter ? "Miter-Flange" : bend.hem || bend.angle === 180 ? "Hem" : "Edge-Flange") +
                  (k + 1) +
                  " (" +
                  bend.angle +
                  "°)" +
                  (bend.unfolded ? " · Unfolded" : ""),
                bend.miter ? "Miter Flange" : bend.hem || bend.angle === 180 ? "Hem" : "Edge Flange",
                "flange:" + i + ":" + k,
                { indent: 2 },
              );
          });
          f.folds?.forEach((fold, k) => {
            html += makeRow(
              foldName(f.folds, k) + " (" + fold.angle + "°)" + (fold.unfolded ? " · Unfolded" : ""),
              fold.kind === "jog" ? "Jog" : "Sketched Bend",
              "fold:" + i + ":" + k,
              { indent: 2 },
            );
          });
          for (const k of Object.keys(f.corners || {}))
            html += makeRow("Closed Corner (" + cornerName(f, +k) + ")", "Closed Corner", "corner:" + i + ":" + k, { indent: 2 });
          f.breaks?.forEach((_, k) => {
            html += makeRow("Cross Break" + (k + 1), "Cross-Break", "break:" + i + ":" + k, { indent: 2 });
          });
          html += makeRow(
            "Flat-Pattern" + (f.flat ? "" : " (Suppressed)"),
            "Flatten",
            "flat:" + i,
            { indent: 2 },
          );
        }
        if (f.sketchName) {
          html += makeRow(
            f.sketchName,
            "SketchNode",
            f.type === "Sketch" ? "profile:" + i + ":-1" : "preset:" + i,
            { indent: 2 },
          );
        }
        const edgeFeatures = after => {
          (f.edgeBlends || []).forEach((op, k) => {
            if (op.after !== after) return;
            const name = op.round ? "Fillet" : "Chamfer";
            const row = featureRow("blend", k);
            html += makeRow(row.mark + (op.name || name + (k + 1)) + " (" + (op.full ? "full round" : op.corner ? "vertex" : fmtLen(op.size) + " " + activeUnit().len) + ")",
              name, "blend:" + i + ":" + k, row);
          });
        };
        edgeFeatures(0);
        let holeEnd=0;
        (f.ops || []).forEach((op, oi) => {
          if(oi<holeEnd){edgeFeatures(oi+1);return;}
          if(op.holeSpec){
            const spec=op.holeSpec;
            holeEnd=oi+spec.count;
            const row=featureRow("op",oi);
            html+=makeRow(row.mark+op.item.name+" ("+(spec.label||(1+spec.positions.length)+" × Ø"+fmtLen(op.item.radius*2)+" "+activeUnit().len)+")","Hole Wizard","hole:"+i+":"+oi,row);
            edgeFeatures(oi+1);
            return;
          }
          const bodyFeature = isBodyFeature(op.item);
          const editable =
            op.item.type === "Sketch" && (op.item.depth || op.item.revolve);
          const row = featureRow("op", oi);
          html += makeRow(
            row.mark + (op.item.name || (op.cut ? "Cut-Extrude" : "Combine") + (oi + 1)),
            bodyFeature
              ? op.item.command || "Shell"
              : op.item.revolve
              ? op.cut
                ? "Revolved Cut"
                : "Revolved Boss/Base"
              : op.cut
                ? "Extruded Cut"
                : "Combine",
            editable || bodyFeature ? "operation:" + i + ":" + oi : "id" + i,
            row,
          );
          if (editable)
            html += makeRow(
              op.item.sketchName || "Sketch",
              "SketchNode",
              "profile:" + i + ":" + oi,
              { indent: 3 },
            );
          edgeFeatures(oi + 1);
        });
      }
    });
    if (doc.mates?.length) {
      const open = expandedNodes.has("mates");
      const bad = doc.mates.some((m) => m.error);
      html += makeRow((bad ? "⚠ " : "") + "Mates", "Mate", "Mate", { indent: 1, twisty: open ? "▾" : "▸", twistyId: "mates", cls: bad ? "feature-error" : "" });
      if (open) for (const m of doc.mates) {
        const names = m.refs.map((r) => doc.items.find((f) => f.cadId === r.body)).filter(Boolean).map(assembly.componentName);
        html += makeRow((m.error ? "⚠ " : "") + m.name + " (" + [...new Set(names)].join(", ") + ")", "Mate", "mate:" + m.id + ":edit",
          { indent: 2, title: m.error || "", cls: (m.suppressed ? "suppressed " : "") + (m.error ? "feature-error" : "") });
      }
    }
    if (doc.explode) {
      html += makeRow("Exploded View (" + doc.explode.steps.length + ")", "Exploded View", "Edit Exploded View", { indent: 1 });
    }
  }

  $("#tree").innerHTML = html;
}

function renderFlyoutTree() {
  const open = expandedNodes.has("flyout");
  flyoutTree.innerHTML =
    `<div class="fly-head" id="fly-toggle">${open ? "▾" : "▸"} ${ico("PartDoc")} <span>${escape(doc.name)}</span></div>` +
    (open
      ? `<div class="fly-list">` +
        ["Front", "Top", "Right", ...(doc.planes || []).map(cp => cp.name)]
          .map((p, i) => {
            const label = i < 3 ? p + " Plane" : p;
            const action = solidSelection?.tree ? "pick-plane:" + i : (i < 3 ? p : "plane:" + p);
            return `<button type="button" data-act="${escape(action)}">${ico("Plane")} ${escape(label)}</button>`;
          }).join("") +
        doc.items
          .map(
            (f, i) =>
              `<button type="button" data-act="id${i}">${ico(featureIconName(f))} ${escape(f.name)}</button>`,
          )
          .join("") +
        `</div>`
      : "");
  $("#fly-toggle").onclick = () => {
    if (expandedNodes.has("flyout")) expandedNodes.delete("flyout");
    else expandedNodes.add("flyout");
    renderFlyoutTree();
  };
}

let schemeShown = null;
function showScheme() {
  const on = !isDrawingDoc() && !inSketchMode && !exploded && (tab === "DimXpert" || mgrTab === "DimXpertManager");
  if (schemeShown === on) return;
  schemeShown = on;
  drawScheme(assemblyApp(), dimxpertGroup, on);
  render();
}
const configId = (f) => featureId(doc, f);
function configAction(run) {
  if (propOpen || inSketchMode) return notice("Finish or cancel the current command first.");
  let problem;
  change(() => {
    try { run(); } catch (error) { problem = error.message; }
  });
  if (problem) { act("Undo"); notice(problem); }
}
function renderAltManager() {
  if (mgrTab === "ConfigurationManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>${escape(doc.name)} Configurations</h4>
        <div class="mgr-section-body">
          ${configList(doc)
            .map(({ name, description }) => {
              const on = name === activeConfiguration(doc);
              return `<div class="cfg-row"><button type="button" class="td-list-btn ${on ? "active" : ""}" data-cfg="${escape(name)}" title="${escape(description || "Show this configuration")}">${ico("ConfigurationManager")} ${escape(name)} ${on ? "(Active)" : ""}</button>` +
                `<button type="button" data-cfg-name="${escape(name)}" title="Rename">✎</button>${on ? "" : `<button type="button" data-cfg-del="${escape(name)}" title="Delete">✕</button>`}</div>`;
            })
            .join("")}
          <button type="button" class="td-list-btn" id="add-cfg">+ Add Configuration...</button>
          <p class="pm-info">Dimensions and suppression are kept for each configuration. Bodies added later start suppressed in the others.</p>
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-cfg]").forEach((b) => {
      b.onclick = () => b.dataset.cfg !== activeConfiguration(doc) && configAction(() => switchConfiguration(doc, b.dataset.cfg, configId));
    });
    managerAlt.querySelectorAll("[data-cfg-del]").forEach((b) => {
      b.onclick = () => configAction(() => deleteConfiguration(doc, b.dataset.cfgDel));
    });
    const ask = (title, value, done) => openPropertyManager(title, [{ title: "Configuration Properties", fields: {
      name: { label: "Configuration name", value }, ...(title === "Add Configuration" ? { description: { label: "Description", value: "-" } } : {}),
    } }], (v) => { mgrTab = "ConfigurationManager"; configAction(() => done(v)); ui(); }, { icon: "ConfigurationManager" });
    managerAlt.querySelectorAll("[data-cfg-name]").forEach((b) => {
      b.onclick = () => ask("Rename Configuration", b.dataset.cfgName, (v) => renameConfiguration(doc, b.dataset.cfgName, v.name.trim()));
    });
    $("#add-cfg").onclick = () => ask("Add Configuration", "Config" + (configList(doc).length + 1),
      (v) => addConfiguration(doc, v.name.trim(), v.description.replace(/^-$/, "").trim(), configId));
  } else if (mgrTab === "DimXpertManager") {
    const rows = schemeRows(assemblyApp());
    const text = { full: "Fully constrained", under: "Needs a size or location", over: "Over constrained" };
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>${escape(doc.name)} Scheme</h4>
        <div class="mgr-section-body">
          ${rows.map((f) => `<div class="dx-feature ${f.status}" title="${text[f.status]}"><b>${f.lost ? "⚠ " : ""}${escape(f.name)}</b>${f.dims
            .map((d) => `<div>${escape(d.text)} <button type="button" data-dx="${d.id}" title="Delete">✕</button></div>`).join("")}</div>`).join("")
            || '<p class="pm-info">No DimXpert dimensions yet. Auto Dimension Scheme adds them to every hole and flat face.</p>'}
          <button type="button" class="td-list-btn" data-act="Auto Dimension Scheme">${ico("Auto Dimension Scheme")} Auto Dimension Scheme</button>
          <button type="button" class="td-list-btn" data-act="Show Tolerance Status">${ico("Show Tolerance Status")} Show Tolerance Status</button>
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-dx]").forEach((b) => {
      b.onclick = () => removeDim(assemblyApp(), +b.dataset.dx);
    });
  } else if (mgrTab === "DisplayManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>Active Material &amp; Appearances</h4>
        <div class="mgr-section-body">
          <div>Material: <b>${escape(selectedMaterial())}</b></div>
          <button type="button" class="td-list-btn" data-act="Edit Material">${ico("Material")} Edit Material...</button>
          <button type="button" class="td-list-btn" data-act="Appearance">${ico("Appearance")} Edit Color Appearance...</button>
        </div>
      </div>
      <div class="mgr-section">
        <h4>Active Scene</h4>
        <div class="mgr-section-body">
          ${Object.keys(SCENES)
            .map(
              (s) =>
                `<button type="button" class="td-list-btn ${s === sceneName ? "active" : ""}" data-scene="${escape(s)}">${ico("Apply Scene")} ${escape(s)}</button>`,
            )
            .join("")}
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-scene]").forEach((b) => {
      b.onclick = () => setScene(b.dataset.scene);
    });
  } else if (mgrTab === "PropertyManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>PropertyManager</h4>
        <div class="mgr-section-body">
          <p class="pm-info">Select a feature command (Extruded Boss/Base, Fillet, Hole Wizard, Section View...) or double-click a feature in the tree to open its PropertyManager.</p>
          ${item() ? `<button type="button" class="td-list-btn" data-act="Edit Feature">${ico("Edit Feature")} Edit ${escape(item().name)}</button>` : ""}
        </div>
      </div>`;
  }
}

$("#filter input").oninput = tree;
$("#filter-clear").onclick = () => {
  $("#filter input").value = "";
  tree();
};

// Hovering a plane in the FeatureManager previews that 3D plane!
$("#tree").addEventListener("pointerover", (e) => {
  const row = e.target.closest("[data-hover-plane]");
  const next = row ? row.dataset.hoverPlane : "";
  if (next !== hoverPlane) {
    hoverPlane = next;
    rebuildHelpers();
    render();
  }
});
$("#tree").addEventListener("pointerleave", () => {
  if (hoverPlane) {
    hoverPlane = "";
    rebuildHelpers();
    render();
  }
});

// ============================================================================
// TASK PANE DRAWER (RIGHT EDGE)
// ============================================================================
function openTaskPane(id) {
  if (activeTaskTab === id) {
    activeTaskTab = "";
    taskDrawer.hidden = true;
    renderRail();
    return;
  }
  activeTaskTab = id;
  taskDrawer.hidden = false;
  renderRail();

  const titles = Object.fromEntries(taskTabs);
  let body = "";
  if (id === "Resources") {
    body = `
      <div class="td-card">
        <h5>Getting Started</h5>
        <button type="button" class="td-list-btn" data-act="New">${ico("New")} New Document...</button>
        <button type="button" class="td-list-btn" data-act="Open">${ico("Open")} Open Document...</button>
        <button type="button" class="td-list-btn" data-act="Quick Help">${ico("FileProperties")} SOLIDWORKS 2014 Tutorials</button>
      </div>
      <div class="td-card">
        <h5>Sample Parts Library</h5>
        ${Object.keys(presets)
          .map(
            (k) =>
              `<button type="button" class="td-list-btn" data-preset="${escape(k)}">${ico("PartDoc")} ${escape(k)}</button>`,
          )
          .join("")}
      </div>
      <div class="td-card">
        <h5>Keyboard Shortcuts</h5>
        <div style="font-size:10.5px;line-height:1.55;color:#33465e">
          <b>Space</b>: View Orientation / Cube<br>
          <b>S</b>: Contextual Shortcut Bar<br>
          <b>F</b>: Zoom to Fit · <b>F9</b>: Toggle Tree<br>
          <b>Ctrl+1..7</b>: Front/Back/Left/Right/Top/Bottom/Iso<br>
          <b>Ctrl+8</b>: Normal To Plane
        </div>
      </div>`;
  } else if (id === "DesignLibrary") {
    body = `
      <div class="td-card">
        <h5>Toolbox Standard Parts</h5>
        <button type="button" class="td-list-btn" data-act="Block">${ico("Block")} Rectangular Block</button>
        <button type="button" class="td-list-btn" data-act="Cylinder">${ico("Cylinder")} Shaft / Cylinder</button>
        <button type="button" class="td-list-btn" data-act="Sphere">${ico("Sphere")} Ball / Sphere</button>
        <button type="button" class="td-list-btn" data-lib="Flange">${ico("Circular Pattern")} 6-Bolt Pipe Flange</button>
        <button type="button" class="td-list-btn" data-lib="HexNut">${ico("Fillet")} M16 Hex Nut</button>
      </div>`;
  } else if (id === "FileExplorer") {
    body = `
      <div class="td-card">
        <h5>Active Document</h5>
        <div style="font-size:11px;margin-bottom:6px"><b>${escape(doc.name + docExt())}</b></div>
        <button type="button" class="td-list-btn" data-act="Save">${ico("Save")} Save Web Project (.scadweb)</button>
        <button type="button" class="td-list-btn" data-act="Save As">${ico("Save As")} Save As (STEP / X_T / IGES / STL...)</button>
        <button type="button" class="td-list-btn" data-act="Open">${ico("Open")} Open / Import CAD File...</button>
        <button type="button" class="td-list-btn" data-act="Insert Part">${ico("Insert Part")} Insert Part / CAD into Assembly</button>
        <button type="button" class="td-list-btn" data-act="Export STL">${ico("Export STL")} Quick Export Binary STL</button>
        <button type="button" class="td-list-btn" data-act="Make Drawing">${ico("Make Drawing")} Make Drawing from Part</button>
      </div>
      <div class="td-card">
        <h5>Verified CAD Formats</h5>
        <div style="font-size:10px;line-height:1.5;color:#39506b">
          <b>Windows SOLIDWORKS:</b> STEP (AP214/AP203), IGES, ACIS (SAT), STL, 3MF, AMF, VRML, OBJ, PLY, DXF<br>
          <b>3D Mesh &amp; AR:</b> glTF/GLB, COLLADA, USDZ, OFF, XYZ (+ FBX &amp; BREP import)<br>
          <b>2D, Docs &amp; Web:</b> SVG, PDF, PNG, JPEG, TIFF, BMP, eDrawings HTML, Web Project (.scadweb)
        </div>
      </div>`;
  } else if (id === "ViewPalette") {
    body = `
      <div class="td-card">
        <h5>Standard Views</h5>
        <div class="vs-grid">
          ${["Front", "Back", "Top", "Bottom", "Left", "Right", "Isometric", "Trimetric", "Dimetric"]
            .map(
              (v) =>
                `<button type="button" data-view="${v}">${v}</button>`,
            )
            .join("")}
        </div>
      </div>
      <div class="td-card">
        <h5>Drawing</h5>
        <button type="button" class="td-list-btn" data-act="Make Drawing">${ico("Make Drawing")} Generate 4-View Sheet</button>
      </div>`;
  } else if (id === "Appearance") {
    body = `
      <div class="td-card">
        <button type="button" class="td-list-btn" data-act="Edit Material">${ico("Material")} Edit Material…</button>
        <button type="button" class="td-list-btn" data-act="Appearance">${ico("Appearance")} Edit Color &amp; Transparency…</button>
        <h5>Appearance colors only</h5>
        <div class="swatch-grid">
          ${MATERIALS.map(
            (m) =>
              `<button type="button" class="swatch-tile" data-apply-mat="${escape(m.name)}" title="${escape(m.name)} (${m.density} g/cm³)">
                <span class="swatch-ball" style="background:${m.color}"></span>
                <span>${escape(m.name.split(" ")[0])}</span>
              </button>`,
          ).join("")}
        </div>
      </div>
      <div class="td-card">
        <h5>Studio Scenes</h5>
        ${Object.keys(SCENES)
          .map(
            (s) =>
              `<button type="button" class="td-list-btn ${s === sceneName ? "active" : ""}" data-scene="${escape(s)}">${ico("Apply Scene")} ${escape(s)}</button>`,
          )
          .join("")}
      </div>`;
  } else if (id === "CustomProperties") {
    const cp = doc.customProps || {};
    body = `
      <div class="td-card">
        <h5>Document Summary Properties</h5>
        <div class="pm-group-content" style="padding:0">
          <div class="pm-row"><label>Part No.</label><input id="cp-partno" type="text" value="${escape(cp.PartNo || "")}"/></div>
          <div class="pm-row"><label>Description</label><input id="cp-desc" type="text" value="${escape(cp.Description || "")}"/></div>
          <div class="pm-row"><label>Drawn By</label><input id="cp-drawn" type="text" value="${escape(cp.DrawnBy || "")}"/></div>
          <div class="pm-row"><label>Revision</label><input id="cp-rev" type="text" value="${escape(cp.Revision || "A")}"/></div>
          <button type="button" class="pm-ok" id="cp-save" style="margin-top:4px">Apply Properties</button>
        </div>
      </div>`;
  }

  taskDrawer.innerHTML = `
    <div class="td-head">
      <span>${escape(titles[id] || id)}</span>
      <span>
        <button type="button" id="td-pin" title="Pin Task Pane">${taskPinned ? "Pinned" : "Pin"}</button>
        <button type="button" id="td-close" title="Close">×</button>
      </span>
    </div>
    <div class="td-body">${body}</div>`;

  $("#td-pin").onclick = () => {
    taskPinned = !taskPinned;
    $("#td-pin").textContent = taskPinned ? "Pinned" : "Pin";
  };
  $("#td-close").onclick = () => openTaskPane(activeTaskTab);

  taskDrawer.querySelectorAll("[data-preset]").forEach((b) => {
    b.onclick = () => {
      if (propOpen || inSketchMode)
        return notice("Finish or cancel the active command first.");
      const sample = presets[b.dataset.preset]();
      const sampleTab = {
          "Sheet Metal Tray": "Sheet Metal",
          "Lofted Surface": "Surfaces",
          "Split Mold": "Mold Tools",
          "Welded Frame": "Structure System",
        }[b.dataset.preset];
      openDesign(sample,{tab:sampleTab || "Features", sel:sampleTab && sample.items.length === 1 ? 0 : -1});
      if (tab === "Sheet Metal") { expandedNodes.add("feat-0"); ui(); }
    };
  });
  taskDrawer.querySelectorAll("[data-lib]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.lib === "Flange") {
        add({
          type: "Flange",
          name: "Flange" + (doc.items.length + 1),
          radius: 46,
          bore: 16,
          height: 12,
          boltRadius: 34,
          hole: 4.5,
          holes: 6,
        });
      } else if (b.dataset.lib === "HexNut") {
        add({
          type: "HexNut",
          name: "HexNut" + (doc.items.length + 1),
          radius: 14,
          bore: 7.5,
          height: 11,
        });
      }
    };
  });
  taskDrawer.querySelectorAll("[data-view]").forEach((b) => {
    b.onclick = () => fit(b.dataset.view);
  });
  taskDrawer.querySelectorAll("[data-apply-mat]").forEach((b) => {
    b.onclick = () => {
      const m = getMaterial(b.dataset.applyMat);
      if (propOpen) return notice("Finish or cancel the active command first.");
      const target = item();
      if (line(target)) return notice("Select a body to change its appearance.");
      const bodies = target ? [target] : doc.items.filter(o => !line(o));
      if (!bodies.length) return notice("Create a body first.");
      if (change(() => bodies.forEach(o => o.color = m.color)))
        notice(`Applied ${m.name} color to ${target?.name || "all bodies"}.`);
    };
  });
  taskDrawer.querySelectorAll("[data-scene]").forEach((b) => {
    b.onclick = () => setScene(b.dataset.scene);
  });
  const cpSave = $("#cp-save");
  if (cpSave) {
    cpSave.onclick = () => {
      change(() => {
        doc.customProps = {
          PartNo: $("#cp-partno").value,
          Description: $("#cp-desc").value,
          DrawnBy: $("#cp-drawn").value,
          Revision: $("#cp-rev").value,
        };
      });
      notice("Custom Properties updated (will appear on Drawing title block)");
    };
  }
}

function setScene(name) {
  if (!SCENES[name]) return;
  sceneName = name;
  area.style.background = SCENES[name];
  if (activeTaskTab === "Appearance") {
    activeTaskTab = "";
    openTaskPane("Appearance");
  }
  ui();
}

// ============================================================================
// SOLIDWORKS 2014 INTERACTIVE VIEW SELECTOR CUBE (SPACEBAR / ORIENTATION)
// ============================================================================
function toggleViewSelector(force) {
  const show = force !== undefined ? force : viewSelector.hidden;
  closePopups();
  viewSelector.hidden = !show;
  if (!show) return;
  viewSelector.innerHTML = `
    <div class="vs-title">
      <span>Orientation (Spacebar)</span>
      <button type="button" id="vs-close">×</button>
    </div>
    <div class="vs-grid">
      <button type="button" data-vs="Front">${ico("Front")} Front</button>
      <button type="button" data-vs="Back">${ico("Front")} Back</button>
      <button type="button" data-vs="Top">${ico("Top")} Top</button>
      <button type="button" data-vs="Bottom">${ico("Top")} Bottom</button>
      <button type="button" data-vs="Left">${ico("Right")} Left</button>
      <button type="button" data-vs="Right">${ico("Right")} Right</button>
      <button type="button" data-vs="Isometric">${ico("Isometric")} Isometric</button>
      <button type="button" data-vs="Trimetric">${ico("Isometric")} Trimetric</button>
      <button type="button" data-vs="Dimetric">${ico("Isometric")} Dimetric</button>
    </div>
    <div class="vs-cube-wrap">
      <div class="vs-cube-hint">View Selector Cube — Click a face or corner</div>
      <svg width="144" height="122" viewBox="0 0 144 122">
        <polygon data-vs="Top" points="72,10 124,34 72,58 20,34" fill="#d8ebff" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <polygon data-vs="Front" points="20,34 72,58 72,110 20,86" fill="#9cc6f2" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <polygon data-vs="Right" points="72,58 124,34 124,86 72,110" fill="#6ca3de" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <circle data-vs="Isometric" cx="72" cy="58" r="8" fill="#ffd666" stroke="#855a0c" stroke-width="1.2" style="cursor:pointer"/>
        <text x="72" y="38" text-anchor="middle" font-size="10" font-weight="bold" fill="#163861" pointer-events="none">TOP</text>
        <text x="45" y="75" text-anchor="middle" font-size="10" font-weight="bold" fill="#163861" pointer-events="none">FRONT</text>
        <text x="98" y="75" text-anchor="middle" font-size="10" font-weight="bold" fill="#ffffff" pointer-events="none">RIGHT</text>
      </svg>
      <button type="button" class="td-list-btn" data-act="NormalTo" style="justify-content:center;margin-top:3px">${ico("NormalTo")} Normal To (${plane} Plane)</button>
    </div>`;
  $("#vs-close").onclick = () => (viewSelector.hidden = true);
  viewSelector.querySelectorAll("[data-vs]").forEach((el) => {
    el.onclick = () => {
      fit(el.dataset.vs);
      viewSelector.hidden = true;
    };
  });
}

// ============================================================================
// POPOVER MENUS (MENU BAR, HEADS-UP DROPDOWNS, UNIT SWITCHER, CONTEXT MENU, S-KEY)
// ============================================================================
function closePopups() {
  viewSelector.hidden = true;
  $("#menu")?.remove();
  $("#ctx-menu")?.remove();
  sBar.hidden = true;
}

function openMenuPopover(items, anchorRect, alignRight = false) {
  closePopups();
  const el = document.createElement("div");
  el.id = "menu";
  el.innerHTML = items
    .map((entry) => {
      if (entry === "|") return "<hr/>";
      if (typeof entry === "object") {
        return `<button type="button" data-pop-fn="${entry.id}">${entry.icon ? ico(entry.icon) : ""}<span>${escape(entry.label)}</span></button>`;
      }
      const [n, iconOverride] = entry.split(":");
      return `<button type="button" data-act="${escape(n)}">${ico(iconOverride || n)}<span>${escape(n)}</span></button>`;
    })
    .join("");
  document.body.append(el);
  const x = alignRight ? anchorRect.right - el.offsetWidth : anchorRect.left;
  const maxX = window.innerWidth - el.offsetWidth - 6;
  const maxY = window.innerHeight - el.offsetHeight - 6;
  const y = anchorRect.bottom <= maxY ? anchorRect.bottom : anchorRect.top - el.offsetHeight;
  el.style.left = Math.max(6, Math.min(maxX, x)) + "px";
  el.style.top = Math.max(6, Math.min(maxY, y)) + "px";
  return el;
}

function openHeadsDropdown(kind, btn) {
  const rect = btn.getBoundingClientRect();
  if (kind === "View Orientation") {
    toggleViewSelector();
    return;
  }
  if (kind === "Display Style") {
    const styles = [
      ["Shaded With Edges", "Edges", "Shaded With Edges"],
      ["Shaded", "PartDoc", "Shaded"],
      ["HLR", "Wireframe", "Hidden Lines Removed"],
      ["HLV", "Wireframe", "Hidden Lines Visible"],
      ["Wireframe", "Wireframe", "Wireframe"],
    ];
    const pop = openMenuPopover(
      styles.map(([id, icon, label]) => ({
        id,
        icon,
        label: (displayStyle === id ? "✓ " : "   ") + label,
      })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        displayStyle = b.dataset.popFn;
        pop.remove();
        rebuild();
      };
    });
    return;
  }
  if (kind === "Hide/Show Items") {
    const items = [
      ["planes", "Plane", `${showPlanes ? "✓ " : "   "}View Planes`],
      ["origin", "Origin", `${showOrigin ? "✓ " : "   "}View Origins`],
      ["sketches", "SketchNode", `${showSketches ? "✓ " : "   "}View Sketches`],
      ["relations", "Add Relation", `${showRelations ? "✓ " : "   "}View Sketch Relations`],
    ];
    const pop = openMenuPopover(
      items.map(([id, icon, label]) => ({ id, icon, label })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.popFn === "planes") showPlanes = !showPlanes;
        if (b.dataset.popFn === "origin") showOrigin = !showOrigin;
        if (b.dataset.popFn === "sketches") showSketches = !showSketches;
        if (b.dataset.popFn === "relations") showRelations = !showRelations;
        pop.remove();
        if (inSketchMode) draw(lastSketchCursor);
        else rebuild();
      };
    });
    return;
  }
  if (kind === "Apply Scene") {
    const pop = openMenuPopover(
      Object.keys(SCENES).map((s) => ({
        id: s,
        icon: "Apply Scene",
        label: (sceneName === s ? "✓ " : "   ") + s,
      })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        setScene(b.dataset.popFn);
        pop.remove();
      };
    });
    return;
  }
  if (kind === "View Settings") {
    const items = [
      ["realview", "View Settings", `${realView ? "✓ " : "   "}RealView Graphics`],
      ["shadows", "Apply Scene", `${showShadows ? "✓ " : "   "}Shadows In Shaded Mode`],
      ["zebra", "Zebra Stripes", `${zebraMode ? "✓ " : "   "}Zebra Stripes`],
    ];
    const pop = openMenuPopover(
      items.map(([id, icon, label]) => ({ id, icon, label })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.popFn === "realview") realView = !realView;
        if (b.dataset.popFn === "shadows") showShadows = !showShadows;
        if (b.dataset.popFn === "zebra") zebraMode = !zebraMode;
        pop.remove();
        rebuild();
      };
    });
  }
}

async function openLocalDiskDialog() {
  const st = await getDiskStats();
  const body = `
    <div style="font-size:11.5px;line-height:1.6;min-width:340px">
      <div style="display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:6px 8px;background:#f4f7fb;border:1px solid #c5d4e6;margin-bottom:8px">
        <span>Storage Engine</span><b>${st.available ? "IndexedDB (Device Local Disk)" : "Unavailable"}</b>
        <span>Persistent Storage</span><b>${st.persistent ? "Granted (Protected)" : "Standard Browser Quota"}</b>
        <span>Deduplicated Meshes on Disk</span><b>${st.diskMeshes} (${formatBytes(st.diskMeshBytes)})</b>
        <span>Active Mesh RAM Cache</span><b>${st.ramMeshCount} (${formatBytes(st.ramBytes)})</b>
        <span>Disk Undo Snapshots</span><b>${st.historyCount}</b>
        ${st.quota ? `<span>Device Browser Storage</span><b>${formatBytes(st.usage)} / ${formatBytes(st.quota)}</b>` : ""}
      </div>
      <p style="margin:0 0 8px;color:#3d536c">Large imported meshes, autosaves, and undo history are stored directly on your device's local disk (IndexedDB) instead of duplicating full copies in RAM. Hidden parts are automatically offloaded from RAM and reloaded on demand.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" id="ld-offload" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Offload Hidden Parts to Disk</button>
        <button type="button" id="ld-prune" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Prune Unused Disk Meshes</button>
        <button type="button" id="ld-clear" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Clear Undo Cache</button>
      </div>
    </div>`;
  openModal("Local Disk Storage (IndexedDB)", body, null, false);
  const offBtn = $("#ld-offload");
  if (offBtn) {
    offBtn.onclick = async () => {
      const freed = await offloadInactiveMeshes(doc);
      refreshDiskBadge();
      notice(
        freed > 0
          ? `Offloaded ${formatBytes(freed)} of hidden mesh buffers from RAM to local disk.`
          : "All hidden parts are already offloaded to local disk.",
      );
      modal.close();
    };
  }
  const pruneBtn = $("#ld-prune");
  if (pruneBtn) {
    pruneBtn.onclick = async () => {
      const removed = await clearUnusedDiskMeshes(doc);
      refreshDiskBadge();
      notice(`Removed ${removed} unused mesh buffer${removed === 1 ? "" : "s"} from local disk.`);
      modal.close();
    };
  }
  const clearBtn = $("#ld-clear");
  if (clearBtn) {
    clearBtn.onclick = async () => {
      await clearHistoryOnDisk();
      refreshDiskBadge();
      notice("Cleared cached undo snapshots. Recent Files are preserved.");
      modal.close();
    };
  }
}

if ($("#disk-btn")) $("#disk-btn").onclick = () => openLocalDiskDialog();

$("#unit-btn").onclick = (e) => {
  e.stopPropagation();
  if(propOpen)return notice("Finish the command before changing document units.");
  const rect = $("#unit-btn").getBoundingClientRect();
  const pop = openMenuPopover(
    Object.keys(UNITS).map((k) => ({
      id: k,
      label:
        (doc.units === k ? "● " : "   ") +
        k +
        ` (${UNITS[k].len}, ${UNITS[k].mass}, s)`,
    })),
    rect,
    true,
  );
  pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
    b.onclick = () => {
      doc.units = b.dataset.popFn;
      measuring?.setUnit(activeUnit());
      refreshSensors();
      autosave();
      pop.remove();
      ui();
      notice(`Document unit system set to ${doc.units}`);
    };
  });
};

$("#tags-btn").onclick = () => {
  notice(
    `Tags: ${doc.docType}, ${doc.material}, ${doc.units}, ${doc.items.length} features`,
  );
};

// S-Key Contextual Shortcut Toolbar
function showShortcutBar() {
  closePopups();
  const cmds = isDrawingDoc()
    ? [
        "Line",
        "Hidden Line",
        "Centerline",
        "Rectangle",
        "Circle",
        "Smart Dimension",
        "Note",
        "Balloon",
      ]
    : tool
      ? [
          "Smart Dimension",
          "Line",
          "Rectangle",
          "Center Rectangle",
          "Circle",
          "Straight Slot",
          "Polygon",
          "Extruded Boss/Base",
        ]
      : [
          "Sketch",
          "Extruded Boss/Base",
          "Extruded Cut",
          "Hole Wizard",
          "Fillet",
          "Chamfer",
          "Measure",
          "Section View",
        ];
  sBar.innerHTML = cmds
    .map(
      (c) =>
        `<button type="button" data-act="${c}" title="${c}">${ico(c)}</button>`,
    )
    .join("");
  sBar.hidden = false;
  sBar.style.left =
    Math.min(window.innerWidth - 140, Math.max(8, lastMouse[0] - 20)) + "px";
  sBar.style.top =
    Math.min(window.innerHeight - 90, Math.max(40, lastMouse[1] - 20)) + "px";
}

// Right-Click Context Toolbar + Context Menu (Viewport & FeatureManager Tree)
function showFeatureMenu(e, key) {
  e.preventDefault();
  closePopups();
  const [i, kind, k] = key.split(":");
  const f = doc.items[i],
    part = kind === "op" ? f.ops[k] : f.edgeBlends[k];
  sel = +i;
  rebuild();
  const edit = e.target.closest("[data-feature]").querySelector(".tree-btn").dataset.act;
  const rows = [
    ...(/^(operation|hole|blend):/.test(edit) ? [["Edit Feature", "Edit Feature", edit]] : []),
    ...(part.item?.support && part.item.type === "Sketch"
      ? [["Edit Sketch Plane", "Plane", "feature:" + key + ":plane"]] : []),
    "|",
    part.suppressed
      ? ["Unsuppress", "Hide/Show", "feature:" + key + ":unsuppress"]
      : ["Suppress", "Hide/Show", "feature:" + key + ":suppress"],
    ["Rename", "Annotation", "feature:" + key + ":rename"],
    ...(kind === "op"
      ? [["Move up", "Undo", "feature:" + key + ":up"], ["Move down", "Redo", "feature:" + key + ":down"]]
      : []),
    ["What's Wrong?", "Check Geometry", "What's Wrong?"],
    "|",
    ["Delete", "Delete", "feature:" + key + ":delete"],
  ];
  const el = document.createElement("div");
  el.id = "ctx-menu";
  el.innerHTML = rows
    .map((row) => row === "|" ? "<hr/>"
      : `<button type="button" data-act="${escape(row[2])}">${ico(row[1])}<span>${escape(row[0])}</span></button>`)
    .join("");
  document.body.append(el);
  el.style.left = Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top = Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}
function featureAction(key) {
  if (propOpen || inSketchMode) return notice("Finish or cancel the current command first.");
  const [, i, kind, k, action] = key.split(":");
  const f = doc.items[i],
    part = kind === "op" ? f?.ops?.[k] : f?.edgeBlends?.[k];
  if (!part) return;
  sel = +i;
  if (action === "plane") return editSketchPlane(part.item, f);
  const name = part.item?.name || part.name || (part.round ? "Fillet" : "Chamfer") + (+k + 1);
  if (action === "rename")
    return openPropertyManager("Rename", [{ title: "Feature name", fields: { name: { label: "Name", value: name } } }],
      (v) => change(() => {
        const text = v.name.trim();
        if (text) (part.item || part).name = text;
      }), { icon: "Edit Feature" });
  const orphans = kind === "op" && action === "delete" ? dependents(f, +k) : [];
  change(() => {
    if (editHistory(f, kind, +k, action) === -1) notice("This feature is already " + (action === "up" ? "first." : "last."));
  });
  if (orphans.length) notice(orphans.join(", ") + " used this feature. Edit or delete it next.");
}
function showIssues() {
  const list = bodyIssues.flatMap((issues, i) => (issues || []).map((x) => ({ body: doc.items[i].name, ...x })));
  return openModal(
    "What's Wrong",
    list.length
      ? '<table class="mp-table"><tr><th>Type</th><th>Feature</th><th>Body</th><th>Description</th></tr>' +
        list.map((x) => "<tr>" + [x.error ? "Error" : "Warning", x.name, x.body, x.message]
          .map((t) => "<td>" + escape(t) + "</td>").join("") + "</tr>").join("") + "</table>"
      : "<p>No errors or warnings in this part.</p>",
    null, { okText: "Close", cancelText: "", wide: true },
  );
}
// Move a sketch, with the feature made from it, onto another face or plane.
function editSketchPlane(sk, home) {
  let target = null;
  const name = sk.support?.planeId
    ? doc.planes?.find((p) => p.id === sk.support.planeId)?.name || "Plane"
    : sk.support ? "Face" : (sk.plane || "Front") + " Plane";
  openPropertyManager("Sketch Plane", [{ title: "Sketch Plane / Face", fields: {
    plane: { label: "Plane", options: [name + " (current)", "Front Plane", "Top Plane", "Right Plane",
      ...(doc.planes || []).map((p) => p.name), "Picked face"], value: 0 },
  } }], (v) => {
    if (!v.plane) return;
    change(() => {
      delete sk.support;
      sk.planeOffset = 0;
      for (const k of ["x", "y", "z", "rx", "ry", "rz"]) delete sk[k];
      if (v.plane <= 3) sk.plane = ["Front", "Top", "Right"][v.plane - 1];
      else {
        const cp = doc.planes?.[v.plane - 4];
        sk.plane = "Face";
        sk.support = cp
          ? attachPlane(doc, { matrix: profileFrame({ plane: cp.base, planeOffset: cp.offset, support: cp.support }).toArray(), loops: [], size: [100, 100] }, cp)
          : attach(doc, target.support, target.item);
      }
    });
  }, {
    icon: "Reference Plane", info: "Pick a flat face or choose a plane for this sketch.",
    onPreview(v) {
      propForm.querySelector(".pm-ok").disabled = v.plane === 4 + (doc.planes?.length || 0) && !target;
    },
    onCleanup() { setReferencePicker(null); },
  });
  setReferencePicker(({ support, item }) => {
    if (!support) return notice("Choose a flat face.");
    if (item === home && sk === home)
      return notice("Pick a face of another body.");
    target = { support, item };
    propForm.elements.plane.value = 4 + (doc.planes?.length || 0);
    propForm.oninput();
  });
}

function showContextMenu(e, itemIdx = -1) {
  e.preventDefault();
  closePopups();
  if (itemIdx >= 0) {
    sel = itemIdx;
    rebuild();
  }
  const el = document.createElement("div");
  el.id = "ctx-menu";
  const quickRow = item()
    ? selectedFace?.support
      ? [
          "Face Sketch",
          "NormalTo",
          "Extruded Boss/Base",
          "Extruded Cut",
          "Edit Feature",
        ]
      : ["Edit Feature", "Edit Sketch", "Hide/Show", "Appearance", "Delete"]
    : ["Sketch", "Isometric", "Zoom to Fit", "Section View", "Measure"];
  const listRows = item()
    ? [
        ...(selectedFace?.support
          ? [
              "Face Sketch",
              "NormalTo",
              "Extruded Boss/Base",
              "Extruded Cut",
              "|",
            ]
          : []),
        "Edit Feature",
        "Edit Sketch",
        ...(item().type === "Sketch" ? ["Edit Sketch Plane"] : []),
        "Smart Dimension",
        "|",
        item().suppressed ? "Unsuppress" : "Suppress",
        ...(bodyIssues[sel]?.length ? ["What's Wrong?"] : []),
        "Hide/Show",
        "Edit Material",
        "Appearance",
        "Fillet",
        "Chamfer",
        "Shell",
        "|",
        ...(doc.docType === "Assembly" && !line(item()) ? [item().fixed ? "Float" : "Fix", "Mate", "|"] : []),
        "Duplicate",
        "Delete",
      ]
    : [
        "Sketch",
        "Extruded Boss/Base",
        "|",
        "Isometric",
        "NormalTo",
        "Zoom to Fit",
        "|",
        "Section View",
        "Mass Properties",
      ];
  el.innerHTML =
    `<div class="ctx-toolbar">${quickRow.map((n) => `<button type="button" data-act="${n}" title="${n}">${ico(n)}</button>`).join("")}</div>` +
    listRows
      .map((n) =>
        n === "|"
          ? "<hr/>"
          : `<button type="button" data-act="${n}">${ico(n)}<span>${n}</span></button>`,
      )
      .join("");
  document.body.append(el);
  el.style.left =
    Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top =
    Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}

$("#tree").addEventListener("contextmenu", (e) => {
  if (e.target.closest('[data-act="Edit Material"]')) {
    e.preventDefault();
    return act("Edit Material");
  }
  const cp = e.target.closest("[data-hover-plane]")?.dataset.hoverPlane;
  const planeIndex = doc.planes?.findIndex((p) => p.name === cp) ?? -1;
  if (planeIndex >= 0) {
    e.preventDefault();
    return act("edit-plane:" + planeIndex);
  }
  const mate = e.target.closest('[data-act^="mate:"]');
  if (mate) return mateMenu(e, mate.dataset.act.split(":")[1]);
  const child = e.target.closest("[data-feature]");
  if (child) return showFeatureMenu(e, child.dataset.feature);
  const row = e.target.closest("[data-item-idx]");
  showContextMenu(e, row ? +row.dataset.itemIdx : -1);
});

// ============================================================================
// DOCKED PROPERTYMANAGER (NON-MODAL) & MODAL DIALOGS
// ============================================================================
function closePropertyManager() {
  propForm.oninput = null;
  propForm.onchange = null;
  propForm.onsubmit = null;
  if (propCleanup) {
    propCleanup();
    propCleanup = null;
  }
  propOpen = false;
  propForm.innerHTML = "";
  mgrTab = "FeatureManager";
  ui();
}

// Double-clicking a feature opens its panel on the first click. The second
// click lands on the panel, where it must not change anything.
let propOpenedAt = 0;
for (const type of ["mousedown", "click"])
  propForm.addEventListener(type, (e) => {
    if (e.detail < 2 || performance.now() - propOpenedAt > 500) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
function openPropertyManager(title, groups, cb, opts = {}) {
  propOpenedAt = performance.now();
  closePropertyManager();
  propOpen = true;
  mgrTab = "PropertyManager";

  const fieldKeys = [];
  const factor = activeUnit().factor;
  const lengths = new Set();
  for (const group of groups) {
    for (const [k, spec] of Object.entries(group.fields)) {
      if (!spec.internalLength) continue;
      lengths.add(k);
      spec.label =
        (spec.label || k[0].toUpperCase() + k.slice(1)) +
        " (" +
        activeUnit().len +
        ")";
      for (const key of ["value", "min", "max"])
        if (spec[key] != null)
          spec[key] = +(spec[key] * factor).toPrecision(12);
    }
  }
  const groupsHtml = groups
    .map((g) => {
      const rows = Object.entries(g.fields)
        .map(([k, spec]) => {
          fieldKeys.push(k);
          const label = spec.label || k[0].toUpperCase() + k.slice(1);
          if (Array.isArray(spec.options)) {
            return `<div class="pm-row"><label>${escape(label)}</label><select name="${escape(k)}">${spec.options
              .map(
                (opt, i) =>
                  `<option value="${i}" ${spec.value === i || spec.value === opt ? "selected" : ""}>${escape(opt)}</option>`,
              )
              .join("")}</select></div>`;
          }
          if (spec.type === "checkbox") {
            return `<div class="pm-row"><label>${escape(label)}</label><input name="${escape(k)}" type="checkbox" ${spec.value ? "checked" : ""}/></div>`;
          }
          if (spec.type === "color") {
            return `<div class="pm-row"><label>${escape(label)}</label><input name="${escape(k)}" type="color" value="${escape(spec.value || "#bfc7d0")}"/></div>`;
          }
          const isNum = typeof spec.value === "number";
          return `<div class="pm-row"><label>${escape(label)}</label><input ${spec.optional ? "" : "required"} name="${escape(k)}" type="${isNum ? "number" : "text"}" ${isNum ? `step="${spec.step || "any"}" min="${spec.min ?? -100000}" max="${spec.max ?? 100000}"` : ""} value="${escape(spec.value)}"/></div>`;
        })
        .join("");
      return `<div class="pm-group"><div class="pm-group-title"><span>${escape(g.title)}</span><span>«</span></div><div class="pm-group-content">${rows}</div></div>`;
    })
    .join("");

  propForm.innerHTML = `
    <div class="pm-head">${ico(opts.icon || title)}<span>${escape(title)}</span></div>
    <div class="pm-actions">
      <button type="submit" class="pm-ok" title="OK (Accept Feature)">✔ <span>OK</span></button>
      <button type="button" class="pm-cancel" title="Cancel">✖ <span>Cancel</span></button>
    </div>
    <div class="pm-body">
      ${opts.info ? `<p class="pm-info">${opts.info}</p>` : ""}
      ${opts.status ? '<div class="work-status" role="status"></div>' : ""}
      ${groupsHtml}
    </div>
    <div class="pm-foot">Units: ${activeUnit().label} (${activeUnit().len} / deg)</div>`;

  propertyInputs(propForm, activeUnit());
  const readValues = () => {
    const out = {};
    for (const k of fieldKeys) {
      const node = propForm.elements.namedItem(k);
      if (!node) continue;
      if (lengths.has(k)) out[k] = +(+node.value / factor).toPrecision(12);
      else if (node.type === "checkbox") out[k] = node.checked;
      else if (node.type === "number" || node.tagName === "SELECT")
        out[k] = +node.value;
      else out[k] = node.value;
    }
    return out;
  };

  for (const header of propForm.querySelectorAll(".pm-group-title")) {
    header.style.cursor = "pointer";
    header.onclick = () => {
      const content = header.nextElementSibling;
      content.hidden = !content.hidden;
      header.lastElementChild.textContent = content.hidden ? "»" : "«";
    };
  }
  propForm.querySelector(".pm-cancel").onclick = () => closePropertyManager();
  propForm.onsubmit = (e) => {
    e.preventDefault();
    if (propForm.querySelector(".pm-ok").disabled) return;
    const expression = propForm.querySelector(".pm-expression input");
    if (expression) {
      expression.focus();
      return;
    }
    const vals = readValues();
    closePropertyManager();
    cb(vals);
  };

  if (opts.onPreview) {
    const runPreview = () => {
      propForm.querySelector(".pm-ok").disabled = false;
      opts.onPreview(readValues());
      if (!propForm.checkValidity())
        propForm.querySelector(".pm-ok").disabled = true;
    };
    propForm.oninput = runPreview;
    propForm.onchange = null;
    runPreview();
  }
  propCleanup = opts.onCleanup || null;
  ui();
}

function openModal(
  title,
  bodyHtml,
  onSubmit,
  { okText = "OK", cancelText = "Cancel", wide = false } = {},
) {
  modal.classList.toggle("wide-modal", !!wide);
  modalForm.innerHTML = `
    <div class="dlg-title">
      <span>${escape(title)}</span>
      <button type="button" id="dlg-x">×</button>
    </div>
    <div class="dlg-body">${bodyHtml}</div>
    <div class="dlg-foot">
      ${cancelText ? `<button type="button" id="dlg-cancel">${escape(cancelText)}</button>` : ""}
      <button type="submit" class="primary">${escape(okText)}</button>
    </div>`;
  $("#dlg-x").onclick = () => modal.close();
  const cBtn = $("#dlg-cancel");
  if (cBtn) cBtn.onclick = () => modal.close();
  modalForm.onsubmit = (e) => {
    e.preventDefault();
    const frm = modalForm;
    if (onSubmit) onSubmit(frm);
    modal.close();
  };
  modal.onclose = () => {
    modal.classList.remove("wide-modal");
    modalForm.innerHTML = "";
  };
  modal.showModal();
}

// ============================================================================
// AUTHENTIC SOLIDWORKS 2014 PARAMETRIC SKETCHING ENGINE & SMART DIMENSION
// ============================================================================
let scale = 4;

function closeModifyDim() {
  dimPreviewSketch = dimDrag = null;
  modifyDimEl.onkeydown = null;
  modifyDimEl.hidden = true;
  modifyDimEl.innerHTML = "";
}

function nextFeatureName(prefix) {
  const names = new Set();
  function collect(f) {
    names.add(f.name);
    names.add(f.sketchName);
    for (const op of f.ops || []) collect(op.item);
  }
  doc.items.forEach(collect);
  let i = 1;
  while (names.has(prefix + i)) i++;
  return prefix + i;
}
// A new sketch follows the face or reference plane it was started on.
function linkedSupport() {
  if (!sketchSupport) return undefined;
  const { planeName, ...support } = sketchSupport;
  const cp = planeName && doc.planes?.find((p) => p.name === planeName);
  if (cp) return attachPlane(doc, support, cp);
  return attach(doc, support, doc.items[support.bodyIndex]);
}
function getOrCreateActiveSketch() {
  if (activeSketchIdx >= 0 && doc.items[activeSketchIdx]) {
    const sk = activeSketch();
    ensureSketchEntities(sk);
    return sk;
  }
  const sk = {
    type: "Sketch",
    name: nextFeatureName("Sketch"),
    kind: "Rectangle",
    plane,
    planeOffset,
    support: linkedSupport(),
    closed: false,
    points: [],
    entities: [],
    dimensions: [],
    relations: [],
  };
  rollbackIdx = null;
  activeSketchIdx = doc.items.push(sk) - 1;
  sel = activeSketchIdx;
  return sk;
}

function enterSketchMode(existingIdx = -1, initialTool = "", opIndex = -1) {
  if (inSketchMode) return;
  if (propOpen) closePropertyManager();
  closeModifyDim();
  numberOperations(doc);
  sketchStart = {
    doc: snapshotDoc(doc),
    sel,
    existingIdx,
    opIndex,
    undo: [],
    redo: [],
    rollbackIdx,
  };
  tab = "Sketch";
  inSketchMode = true;
  sketchSel = [];
  points = [];
  dimPick = sketchDrag = lastSnap = null;
  panX = panY = 0;
  activeSketchIdx = existingIdx;
  if (existingIdx >= 0) {
    sel = existingIdx;
    const sk = activeSketch();
    ensureSketchEntities(sk);
    plane = sk.plane || "Front";
    planeOffset = sk.planeOffset || 0;
    sketchSupport = sk.support || null;
    solveSketch(sk);
  } else {
    sketchSupport = selectedFace?.support
      ? { ...selectedFace.support, bodyIndex: sel, bodyName: item().name }
      : selectedPlane?.matrix ? selectedPlane : null;
    if (sketchSupport) {
      plane = "Face";
      planeOffset = 0;
    } else if (plane === "Face") {
      plane = "Front";
      planeOffset = 0;
    }
  }
  selectedPlane = false;
  supportSnaps = faceSnaps(sketchSupport);
  clearFace();
  tool = initialTool;
  orbit.enabled = false;
  if (sketchSupport) {
    normalView(sketchSupport);
    scale = T.MathUtils.clamp(camera.zoom, 0.05, 150);
  } else {
    scale = 4;
  }
  // The sketch and its backing CAD model use the same orthographic frame.
  const sk = activeSketch();
  const transform = profileFrame(
    sk || { plane, planeOffset, support: sketchSupport },
  );
  sketchStart.frame = transform;
  model.children.forEach((o) => {
    if (o.userData.id === existingIdx && line(item())) o.visible = false;
  });
  canvas.style.opacity = sketchSupport ? ".76" : ".34";
  draft.style.display = "block";
  draw();
  ui();
  notice(
    sketchSupport
      ? "Sketch on " +
          sketchSupport.bodyName +
          " · Snap to edges or use Convert Entities"
      : "Choose a sketch tool · Esc returns to Select",
  );
}
function endSketch(discardEmpty = true, cancel = false) {
  if (!inSketchMode) return true;
  dismissSize();
  closeModifyDim();
  const sk = activeSketch();
  if (
    !cancel &&
    sk &&
    !line(sk) &&
    !(
      sk.thin
        ? extractThinFeatureShapes(sk, sk.thinWall)
        : extractSketchShapes(sk)
    ).length
  ) {
    notice("A solid needs a profile. Draw a contour or cancel your edits.");
    return false;
  }
  if (
    !cancel &&
    (doc.items[activeSketchIdx]?.edgeBlends?.length || sk?.contours?.length)
  ) {
    try {
      geometry(doc.items[activeSketchIdx]).dispose();
    } catch (error) {
      notice(error.message);
      return false;
    }
  }
  if (!cancel && sk?.revolve && sk.axisKind != null) {
    try {
      geometry({ ...sk, ops: [] }).dispose();
    } catch (e) {
      notice(e.message);
      return false;
    }
  }
  const { doc: before, sel: original, rollbackIdx: rb } = sketchStart;
  if (cancel || (discardEmpty && !sk?.entities?.length)) {
    doc = restoreSnapshotSync(before);
    sel = original;
    rollbackIdx = rb;
  } else {
    solveSketch(sk);
    if (doc.items[activeSketchIdx]?.cadId) {
      const draftState = snapshotDoc(doc);
      try {
        for (const child of propagate(doc, before)) {
          const g = geometry(child);
          const empty = !g.attributes.position?.count;
          g.dispose();
          if (empty) throw Error("Edit leaves " + child.name + " empty.");
        }
      } catch (e) {
        doc = restoreSnapshotSync(draftState);
        notice("Cannot rebuild dependent feature · " + e.message);
        return false;
      }
    }
    sel = activeSketchIdx;
    if (snapshotDoc(doc) !== before) {
      undo.push(before);
      pushHistoryToDisk(before, activeDocument?.key);
      if (undo.length > 60) undo.shift();
      redo = [];
    }
  }
  autosave();
  inSketchMode = false;
  activeSketchIdx = -1;
  tool = "";
  points = [];
  sketchStart = null;
  sketchWindow = lastEntityTap = null;
  pendingFeature = "";
  sketchSupport = null;
  supportSnaps = [];
  dimPick = sketchDrag = sketchPan = lastSnap = null;
  sketchSel = [];
  if (plane === "Face") {
    plane = "Front";
    planeOffset = 0;
  }
  liveDimPill.hidden = true;
  draft.style.display = "none";
  canvas.style.opacity = "";
  orbit.enabled = true;
  rebuild();
  return true;
}
function saveSketchStep(prev) {
  if (!sketchStart || prev === snapshotDoc(doc)) return;
  sketchStart.undo.push(prev);
  if (sketchStart.undo.length > 60) sketchStart.undo.shift();
  sketchStart.redo = [];
  if (
    !doc.items[activeSketchIdx]?.cadId &&
    !doc.items[activeSketchIdx]?.edgeBlends?.length &&
    !activeSketch()?.contours?.length
  )
    autosave();
}
function stepSketch(back) {
  const a = back ? sketchStart.undo : sketchStart.redo;
  const b = back ? sketchStart.redo : sketchStart.undo;
  if (!a.length) return;
  b.push(snapshotDoc(doc));
  doc = restoreSnapshotSync(a.pop());
  activeSketchIdx = sketchStart.existingIdx;
  if (
    activeSketchIdx < 0 &&
    doc.items.length > JSON.parse(sketchStart.doc).items.length
  )
    activeSketchIdx = doc.items.length - 1;
  sel = activeSketchIdx;
  sketchSel = [];
  points = [];
  dimPick = sketchDrag = lastSnap = null;
  dismissSize();
  liveDimPill.hidden = true;
  closeModifyDim();
  if (
    !doc.items[activeSketchIdx]?.cadId &&
    !doc.items[activeSketchIdx]?.edgeBlends?.length &&
    !activeSketch()?.contours?.length
  )
    autosave();
  draw();
  ui();
}
// drawn: the tool that created new geometry, so touching points, midpoints,
// curves and tangents become relations. Holding Alt while clicking skips this.
function commitSketchMutation(fn, drawn = "") {
  const prev = snapshotDoc(doc);
  const sk = getOrCreateActiveSketch();
  const known = new Set(sk.entities.map((e) => e.id));
  const conflicted = !!sk._conflicts;
  fn(sk);
  if (drawn && !inferOff)
    for (const e of sk.entities) if (!known.has(e.id)) captureRelations(sk, e, drawn);
  solveSketch(sk);
  if (sk._conflicts && !conflicted)
    notice("Sketch is over defined. Delete or change the dimensions and relations shown in red.");
  saveSketchStep(prev);
  draw(lastSketchCursor);
  ui();
}

function captureRelations(sk, ent, drawn) {
  const skip = [];
  for (const r of sk.relations) {
    if (r.toOrigin && r.a === ent.id) {
      if (ent.kind === "rect" && !ent.centered)
        skip.push({ type: "vertex", id: ent.id, i: r.top ? (r.right ? 2 : 3) : r.right ? 1 : 0 });
      else if (["circle", "rect", "ellipse", "arc"].includes(ent.kind))
        skip.push({ type: "center", id: ent.id });
      else skip.push({ type: "vertex", id: ent.id, i: 0 });
    }
    if (r.endB && r.b === ent.id) skip.push({ type: "vertex", id: ent.id, i: r.endB - 1 });
    if (r.endA && r.a === ent.id) skip.push({ type: "vertex", id: ent.id, i: r.endA - 1 });
  }
  for (const r of inferRelations(sk, ent, { skip, tool: drawn }))
    if (!sk.relations.some((t) => sameRelation(t, r))) sk.relations.push(r);
}

function showDimensionPanel() {
  const dimensions = activeSketch()?.dimensions || [];
  dimensionPane.innerHTML = `
    <div class="pm-head">${ico("Smart Dimension")} Smart Dimension</div>
    <div class="pm-actions">
      <button type="button" class="pm-ok" data-act="Select" title="Finish Smart Dimension">✔ <span>Done</span></button>
      <button type="button" class="pm-cancel" id="dim-clear" title="Clear selections">✖ <span>Clear</span></button>
    </div>
    <div class="pm-body">
      <div class="pm-group">
        <div class="pm-group-title">Selections</div>
        <div class="pm-group-content">
          <div id="dim-selection" class="sec-reference"></div>
          <p class="pm-info">Pick an edge or curve, or select two references. Move the pointer to position the dimension and click to place it.</p>
        </div>
      </div>
      <div class="pm-group">
        <div class="pm-group-title">Dimension Type</div>
        <div class="pm-group-content">
          <div class="pm-row"><label for="dim-mode">Direction</label>
            <select id="dim-mode">
              <option value="auto">Automatic</option>
              <option value="H">Horizontal</option>
              <option value="V">Vertical</option>
              <option value="A">Aligned</option>
              <option value="diameter">Diameter</option>
              <option value="radius">Radius</option>
            </select>
          </div>
          <label class="sec-check"><input id="dim-reference" type="checkbox" ${dimReference ? "checked" : ""}> Driven (reference)</label>
          <output id="dim-measure"></output>
        </div>
      </div>
      ${
        dimensions.length
          ? `<div class="pm-group">
        <div class="pm-group-title">Sketch Dimensions</div>
        <div class="pm-group-content">
          ${dimensions.map((d, i) => `<button class="dim-item" type="button" data-dim-edit="${i}">${escape(d.name || "D" + (i + 1))}<b>${d.kind === "angle" ? d.value.toFixed(2) + "°" : fmtLen(d.value) + " " + activeUnit().len}</b></button>`).join("")}
        </div>
      </div>`
          : ""
      }
      <p class="pm-info">Drag a label to move it. Click its value to modify the dimension. Shift switches diameter and radius or locks aligned length.</p>
    </div>`;
  $("#dim-mode").value = dimMode;
  $("#dim-mode").onchange = (e) => {
    dimMode = e.target.value;
    draw(lastSketchCursor);
  };
  $("#dim-reference").onchange = (e) => {
    dimReference = e.target.checked;
    draw(lastSketchCursor);
  };
  $("#dim-clear").onclick = () => {
    closeModifyDim();
    dimPick = null;
    draw(lastSketchCursor);
  };
  dimensionPane.querySelectorAll("[data-dim-edit]").forEach((b) => {
    b.onclick = (e) =>
      openModifyDimension(+b.dataset.dimEdit, e.clientX + 90, e.clientY);
  });
  updateDimensionPanel();
}

function updateDimensionPanel(d) {
  if (dimensionPane.hidden) return;
  const label = (r) => {
    if (r.type === "origin") return "Origin";
    if (!r.id) return r.b ? "Face edge" : "Face vertex";
    const index = activeSketch()?.entities.findIndex((e) => e.id === r.id);
    const type = {
      vertex: "Endpoint",
      width: "Slot width",
      round: "Curve",
      edge: "Edge",
      center: "Center",
    }[r.type];
    return type + " " + (index + 1) + (r.i != null ? "." + (r.i + 1) : "");
  };
  $("#dim-selection").textContent =
    dimPick?.map(label).join("  /  ") || "Select geometry";
  const name = { H: "Horizontal", V: "Vertical", A: "Aligned" }[d?.orient];
  const kind =
    d &&
    ({
      angle: "Angle",
      radius: "Radius",
      diameter: "Diameter",
      rectWidth: "Width",
      slotWidth: "Slot width",
      ellipseRadius: "Ellipse radius",
      rectHeight: "Height",
    }[d.kind] ||
      name ||
      "Distance");
  $("#dim-measure").textContent = d
    ? kind +
      "   " +
      (d.kind === "angle"
        ? d.value.toFixed(2) + "°"
        : fmtLen(d.value) + " " + activeUnit().len)
    : "";
}

function getEntityPanelTarget() {
  if (propOpen || !dimensionPane.hidden || entityPaneDismissed) return null;
  if (inSketchMode) {
    const sk = activeSketch();
    if (sketchSel.length === 1 && sk) {
      const ent = sk.entities.find((e) => e.id === sketchSel[0]);
      const spec = getEntityParams(ent);
      if (spec) return { mode: "edit-3d", sk, ent, spec };
    }
    const createSpec = getCreateToolSpec(tool, false);
    if (createSpec) return { mode: "create-3d", tool, spec: createSpec };
    return null;
  }
  if (isDrawingDoc()) {
    const drw = ensureDrawing();
    if (drwSel >= 0 && drw.entities[drwSel]) {
      const ent = drw.entities[drwSel];
      const spec = getDrawingEntityParams(ent);
      if (spec) return { mode: "edit-2d", drw, idx: drwSel, ent, spec };
    }
    const createSpec = getCreateToolSpec(drwTool, true);
    if (createSpec) return { mode: "create-2d", tool: drwTool, spec: createSpec };
  }
  return null;
}

function shouldShowEntityPane() {
  return !!getEntityPanelTarget();
}

function formatParamField(f) {
  if (f.unit === "deg") return f.value.toFixed(2);
  if (f.unit === "num") return f.value.toFixed(3);
  if (f.unit === "int") return String(Math.round(f.value));
  return fmtLen(f.value);
}

function paramUnitLabel(f) {
  if (f.unit === "deg") return "°";
  if (f.unit === "int" || f.unit === "num") return "";
  return activeUnit().len;
}

function parseParamField(f, raw) {
  const s = String(raw ?? "").trim();
  if (!s) return NaN;
  let v;
  if (f.unit === "deg") v = Number(s.replace(/°$/u, ""));
  else if (f.unit === "int") v = Math.round(Number(s));
  else if (f.unit === "num") v = Number(s);
  else v = parseDimensionExpr(s, activeUnit().factor);
  if (!Number.isFinite(v)) return NaN;
  if (f.min != null && v < f.min) return NaN;
  if (f.max != null && v > f.max) return NaN;
  return v;
}

function showEntityPanel() {
  const target = getEntityPanelTarget();
  if (!target) {
    entityPane.hidden = true;
    entityPaneKey = "";
    return;
  }
  const nextKey =
    target.mode === "edit-3d"
      ? `edit-3d:${activeSketchIdx}:${target.ent.id}:${doc.units}`
      : target.mode === "edit-2d"
        ? `edit-2d:${target.idx}:${target.ent.type}:${doc.units}`
        : `${target.mode}:${target.tool}:${doc.units}`;

  // Preserve active input focus if the same entity/tool is already rendered
  if (entityPaneKey === nextKey && entityPane.contains(document.activeElement)) {
    const activeEl = document.activeElement;
    for (const f of target.spec.fields) {
      const inp = entityPane.querySelector(`[data-param-key="${f.key}"]`);
      if (inp && inp !== activeEl) {
        inp.value = formatParamField(f);
        inp.removeAttribute("aria-invalid");
      }
    }
    return;
  }
  entityPaneKey = nextKey;

  const isEdit = target.mode === "edit-3d" || target.mode === "edit-2d";
  const is3D = target.mode === "edit-3d" || target.mode === "create-3d";
  const { spec } = target;
  const rowsHtml = spec.fields
    .map(
      (f) => `
      <div class="pm-row">
        <label for="sep-${f.key}">${escape(f.label)}</label>
        <input id="sep-${f.key}" data-param-key="${f.key}" type="text" autocomplete="off" value="${escape(formatParamField(f))}" />
        <span class="sep-unit">${escape(paramUnitLabel(f))}</span>
      </div>`,
    )
    .join("");

  const optionsHtml = is3D
    ? `<div class="pm-group">
        <div class="pm-group-title">Options</div>
        <div class="pm-group-content">
          <label class="sec-check"><input id="sep-add-dim" type="checkbox" ${entityAddDim ? "checked" : ""}> Add driving dimensions</label>
          ${
            target.mode === "edit-3d"
              ? `<label class="sec-check"><input id="sep-construction" type="checkbox" ${target.ent.construction ? "checked" : ""}> For construction</label>`
              : `<label class="sec-check"><input id="sep-construction" type="checkbox"> For construction</label>`
          }
        </div>
      </div>`
    : "";

  const statusBadge = isEdit
    ? `<span class="sep-badge">${target.mode === "edit-3d" && target.ent._defined ? "Defined" : "Selected"}</span>`
    : `<span class="sep-badge">New</span>`;

  entityPane.innerHTML = `
    <div class="pm-head">${ico(spec.icon)} ${escape(spec.title)} ${statusBadge}</div>
    <div class="pm-actions">
      <button type="button" class="pm-ok" id="sep-ok" title="${isEdit ? "Finish Editing Entity" : "Create with Entered Dimensions"}">✔ <span>${isEdit ? "Done" : "Create"}</span></button>
      <button type="button" class="pm-cancel" id="sep-close" title="Show FeatureManager Tree">✖ <span>Tree</span></button>
    </div>
    <div class="pm-body">
      <div class="pm-group">
        <div class="pm-group-title">Parameters</div>
        <div class="pm-group-content">
          ${rowsHtml}
          <button type="button" class="sep-btn primary" id="sep-apply">${isEdit ? "Apply Dimensions" : `Create ${escape(spec.title)}`}</button>
        </div>
      </div>
      ${optionsHtml}
      ${
        isEdit
          ? `<div class="pm-group">
              <div class="pm-group-title">Quick Actions</div>
              <div class="pm-group-content">
                <button type="button" class="sep-btn" id="sep-smart-dim">${ico("Smart Dimension")} Smart Dimension</button>
                ${
                  (is3D && tool && getCreateToolSpec(tool, false)) ||
                  (!is3D && drwTool && getCreateToolSpec(drwTool, true))
                    ? `<button type="button" class="sep-btn" id="sep-new-shape">+ New ${escape(is3D ? tool : drwTool)} by Value</button>`
                    : ""
                }
              </div>
            </div>`
          : ""
      }
      <p class="pm-info">${
        isEdit
          ? "Type any value (e.g. 50, 2in, 25+10) and press Enter or Apply to resize immediately."
          : "Click in the viewport to draw, start typing numbers mid-draw, or enter exact values above and click Create."
      }</p>
    </div>`;

  const inputs = new Map(
    spec.fields.map((f) => [f.key, entityPane.querySelector(`[data-param-key="${f.key}"]`)]),
  );
  const addDimBox = $("#sep-add-dim");
  if (addDimBox) {
    addDimBox.onchange = () => {
      entityAddDim = addDimBox.checked;
    };
  }

  // Keep Diameter <-> Radius inputs synchronized while editing in create mode
  if (!isEdit && inputs.has("d") && inputs.has("r")) {
    const dInp = inputs.get("d"),
      rInp = inputs.get("r");
    const dField = spec.fields.find((f) => f.key === "d");
    const rField = spec.fields.find((f) => f.key === "r");
    dInp.oninput = () => {
      const v = parseParamField(dField, dInp.value);
      dInp.setAttribute("aria-invalid", Number.isFinite(v) ? "false" : "true");
      if (Number.isFinite(v)) rInp.value = formatParamField({ ...rField, value: v / 2 });
    };
    rInp.oninput = () => {
      const v = parseParamField(rField, rInp.value);
      rInp.setAttribute("aria-invalid", Number.isFinite(v) ? "false" : "true");
      if (Number.isFinite(v)) dInp.value = formatParamField({ ...dField, value: v * 2 });
    };
  }

  function applySingleField(field, force = false) {
    const inp = inputs.get(field.key);
    if (!inp) return false;
    if (!force && inp.value.trim() === inp.dataset.applied) return false;
    const val = parseParamField(field, inp.value);
    if (!Number.isFinite(val)) {
      inp.setAttribute("aria-invalid", "true");
      notice(`Enter a valid value for ${field.label}`);
      return false;
    }
    inp.removeAttribute("aria-invalid");
    if (target.mode === "edit-3d") {
      commitSketchMutation((sk) => {
        const ent = sk.entities.find((e) => e.id === target.ent.id);
        if (ent) applyEntityParam(sk, ent, field.key, val, { addDim: entityAddDim });
      });
      // Refresh all displayed values from the solved entity
      const solved = activeSketch()?.entities.find((e) => e.id === target.ent.id);
      const updated = getEntityParams(solved);
      if (updated) {
        for (const f of updated.fields) {
          const el = inputs.get(f.key);
          if (el) {
            el.value = formatParamField(f);
            el.dataset.applied = el.value;
          }
        }
      }
      return true;
    }
    if (target.mode === "edit-2d") {
      change(() => {
        const ent = ensureDrawing().entities[target.idx];
        if (ent) applyDrawingEntityParam(ent, field.key, val);
      });
      renderSheet2d();
      const updated = getDrawingEntityParams(ensureDrawing().entities[target.idx]);
      if (updated) {
        for (const f of updated.fields) {
          const el = inputs.get(f.key);
          if (el) {
            el.value = formatParamField(f);
            el.dataset.applied = el.value;
          }
        }
      }
      return true;
    }
    return false;
  }

  function applyAllOrCreate() {
    if (isEdit) {
      let changedAny = false;
      const updates = [];
      for (const f of spec.fields) {
        const inp = inputs.get(f.key);
        if (!inp) continue;
        if (inp.value.trim() === inp.dataset.applied) continue;
        const val = parseParamField(f, inp.value);
        if (!Number.isFinite(val)) {
          inp.setAttribute("aria-invalid", "true");
          return notice(`Enter a valid value for ${f.label}`);
        }
        inp.removeAttribute("aria-invalid");
        updates.push([f.key, val]);
      }
      if (!updates.length) return;
      if (target.mode === "edit-3d") {
        commitSketchMutation((sk) => {
          const ent = sk.entities.find((e) => e.id === target.ent.id);
          if (!ent) return;
          for (const [k, v] of updates) {
            if (applyEntityParam(sk, ent, k, v, { addDim: entityAddDim })) changedAny = true;
          }
        });
      } else if (target.mode === "edit-2d") {
        change(() => {
          const ent = ensureDrawing().entities[target.idx];
          if (!ent) return;
          for (const [k, v] of updates) {
            if (applyDrawingEntityParam(ent, k, v)) changedAny = true;
          }
        });
        renderSheet2d();
      }
      if (changedAny) {
        entityPaneKey = "";
        showEntityPanel();
      }
      return;
    }

    // Create new entity from typed values
    const vals = {};
    for (const f of spec.fields) {
      const inp = inputs.get(f.key);
      const val = parseParamField(f, inp.value);
      if (!Number.isFinite(val)) {
        inp.setAttribute("aria-invalid", "true");
        return notice(`Enter a valid value for ${f.label}`);
      }
      inp.removeAttribute("aria-invalid");
      vals[f.key] = val;
    }
    const construction = !!$("#sep-construction")?.checked;
    if (target.mode === "create-3d") {
      points = [];
      dismissSize();
      commitSketchMutation((sk) => {
        const ent = createSketchEntityFromValues(sk, target.tool, vals, {
          addDim: entityAddDim,
          construction,
        });
        if (ent) sketchSel = [ent.id];
      });
      entityPaneDismissed = false;
      entityPaneKey = "";
      ui();
      return;
    }
    if (target.mode === "create-2d") {
      drwPts = [];
      dismissSize();
      const ent = createDrawingEntityFromValues(ensureDrawing(), target.tool, vals);
      if (ent) {
        addDrawingEntity(ent);
        entityPaneDismissed = false;
        entityPaneKey = "";
        ui();
      }
    }
  }

  for (const f of spec.fields) {
    const inp = inputs.get(f.key);
    if (!inp) continue;
    inp.dataset.applied = inp.value;
    inp.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        if (isEdit) {
          applySingleField(f, true);
          inp.blur();
        } else {
          applyAllOrCreate();
        }
      } else if (e.key === "Escape") {
        e.preventDefault();
        inp.blur();
      }
    };
    if (isEdit) {
      inp.onchange = () => applySingleField(f);
    }
  }

  const consBox = $("#sep-construction");
  if (consBox && target.mode === "edit-3d") {
    consBox.onchange = () => {
      commitSketchMutation((sk) => {
        const ent = sk.entities.find((e) => e.id === target.ent.id);
        if (ent) ent.construction = consBox.checked;
      });
    };
  }

  $("#sep-apply").onclick = () => applyAllOrCreate();
  $("#sep-ok").onclick = () => {
    if (isEdit) {
      applyAllOrCreate();
      if (entityPane.querySelector('[aria-invalid="true"]')) return;
      endPlacement(true);
    } else {
      applyAllOrCreate();
    }
  };
  $("#sep-close").onclick = () => {
    entityPaneDismissed = true;
    ui();
  };
  const sdBtn = $("#sep-smart-dim");
  if (sdBtn) sdBtn.onclick = () => act("Smart Dimension");
  const newBtn = $("#sep-new-shape");
  if (newBtn) {
    newBtn.onclick = () => {
      entityPaneKey = "";
      endPlacement(true);
    };
  }
}

function openModifyDimension(index, x, y, proposed) {
  const sk = activeSketch();
  if (!sk) return;
  dimPick = null;
  modifyDimension({
    el: modifyDimEl,
    sk,
    index,
    proposed,
    x,
    y,
    unit: activeUnit(),
    preview(copy) {
      dimPreviewSketch = copy;
      draw(lastSketchCursor);
    },
    finish(result) {
      closeModifyDim();
      if (!result) return draw(lastSketchCursor);
      commitSketchMutation((s) => {
        if (result === "delete") s.dimensions.splice(index, 1);
        else s.dimensions[index] = result;
      });
    },
  });
}

function dimensionClick(p, e) {
  const sk = activeSketch();
  if (!sk) return notice("Draw sketch geometry before adding a dimension.");
  const ref = pickReference(sk, p, 8 / scale, sketchSupport?.loops);
  if (!dimPick) {
    if (!ref) return notice("Select an edge, arc, circle, endpoint or origin.");
    dimPick = [ref];
    draw(p);
    return;
  }
  if (
    ref &&
    dimPick.length === 1 &&
    JSON.stringify(ref) !== JSON.stringify(dimPick[0])
  ) {
    const pair = [dimPick[0], ref];
    if (proposeDimension(sk, pair, p, e.shiftKey)) {
      dimPick = pair;
      draw(p);
      return;
    }
  }
  const d = proposeDimension(sk, dimPick, p, e.shiftKey, dimMode);
  if (!d)
    return notice("Select a second point or edge to measure the distance.");
  const index = sk.dimensions.findIndex((q) => sameDimension(q, d));
  if (index !== -1) return openModifyDimension(index, e.clientX, e.clientY);
  let id = sk.dimensions.length + 1;
  while (sk.dimensions.some((q) => q.name === "D" + id + "@" + sk.name)) id++;
  d.name = "D" + id + "@" + sk.name;
  if (dimReference) d.driven = true;
  else if (!d.driven && !sk._conflicts && overdefines(sk, d)) {
    d.driven = true;
    notice("This dimension would over define the sketch, so it was added as Driven.");
  }
  openModifyDimension(sk.dimensions.length, e.clientX, e.clientY, d);
}

const dist = ([x, y], [u, v]) => Math.hypot(x - u, y - v);

// Closest place on a line, circle or arc near the pointer. Prefers the spot
// where a horizontal or vertical guide crosses a line.
function curveSnap(sk, raw, tol, guide) {
  const ref = pickReference(
    { ...sk, entities: sk.entities.filter((e) => e.kind !== "slot" && !e.controls) },
    raw,
    tol,
  );
  if (!ref?.id || !["edge", "round"].includes(ref.type)) return null;
  const g = resolveReference(sk, ref);
  if (ref.type === "round") {
    const l = dist(raw, g.a);
    return l > 1e-6
      ? [0, 1].map((k) => g.a[k] + ((raw[k] - g.a[k]) * g.r) / l)
      : null;
  }
  const v = [g.b[0] - g.a[0], g.b[1] - g.a[1]];
  const l2 = v[0] ** 2 + v[1] ** 2;
  if (l2 < 1e-9) return null;
  const at = (t) => [g.a[0] + v[0] * t, g.a[1] + v[1] * t];
  for (const k of [0, 1])
    if (guide && Math.abs(raw[k] - guide[k]) < tol && Math.abs(v[k]) > 1e-9) {
      const t = (guide[k] - g.a[k]) / v[k];
      if (t >= 0 && t <= 1 && dist(at(t), raw) < tol * 1.5) return at(t);
    }
  const t = ((raw[0] - g.a[0]) * v[0] + (raw[1] - g.a[1]) * v[1]) / l2;
  return at(T.MathUtils.clamp(t, 0, 1));
}

let inferOff = false;
function sketchCursor(e) {
  inferOff = !!e.altKey;
  const [w, h] = dims();
  const r = draft.getBoundingClientRect();
  const rawX = (e.clientX - r.left - w / 2 - panX) / scale,
    rawY = (h / 2 + panY - (e.clientY - r.top)) / scale;
  if (
    !tool ||
    ["Trim Entities", "Split Entities", "Extend Entities"].includes(tool) ||
    tool === "Smart Dimension" ||
    dimDrag ||
    cornerPicker ||
    sketchEditPick
  ) {
    dimShift = e.shiftKey;
    lastSnap = null;
    return [rawX, rawY];
  }
  const sk = activeSketch();
  const snaps = collectSketchSnaps(sk).concat(supportSnaps);
  const tol = 8 / scale;

  lastSnap = null;
  let nearest = tol;
  if (!e.altKey)
    for (const s of snaps) {
      const d = Math.hypot(s.pt[0] - rawX, s.pt[1] - rawY);
      if (d < nearest) {
        lastSnap = s;
        nearest = d;
      }
    }
  if (lastSnap) return [...lastSnap.pt];

  let x = rawX,
    y = rawY;
  // Horizontal / Vertical alignment inference to previous sketch point
  if (!e.altKey && points.length && tool && tool !== "Smart Dimension") {
    const last = points[points.length - 1];
    if (Math.abs(y - last[1]) < tol * 0.7) y = last[1];
    if (Math.abs(x - last[0]) < tol * 0.7) x = last[0];
  }
  const step = snap && !e.altKey ? 5 : 0.01;
  const rounded = [Math.round(x / step) * step, Math.round(y / step) * step];
  const curve =
    !e.altKey && sk && curveSnap(sk, [rawX, rawY], 5 / scale, points.at(-1));
  if (curve) {
    // A grid point on the same curve gives a round coordinate.
    const near = curveSnap(sk, rounded, 5 / scale);
    const p =
      dist(rounded, [rawX, rawY]) < tol && near && dist(near, rounded) < 1e-6
        ? rounded
        : curve;
    lastSnap = { pt: p, kind: "curve" };
    return [...p];
  }
  return rounded;
}

// Ending a chain releases its last point. Each line segment has already
// been saved, while polygons and splines still need to be committed.
function placementLabel(name, count) {
  if (!count) return "";
  if (["Line", "Centerline", "Hidden Line"].includes(name)) return "End Chain";
  if (name === "Polygon" && count >= 3) return "Finish Polygon";
  if (name === "Spline" && count >= 2) return "Finish Spline";
  return "Start Over";
}

function updatePlacementButton() {
  const button = $("#end-chain");
  if (!button) return;
  const label = isDrawingDoc()
    ? placementLabel(drwTool, drwPts.length)
    : placementLabel(tool, dimPick?.length || points.length);
  button.hidden = !label;
  if (button.textContent !== label) button.textContent = label;
}

function endPlacement(cancel = false) {
  dismissSize();
  liveDimPill.hidden = true;
  if (isDrawingDoc()) {
    if (cancel) drwPts = [];
    finishDrwChain();
    drwSel = -1;
  } else {
    if (!cancel && (tool === "Polygon" || tool === "Spline")) finish();
    points = [];
    dimPick = lastSnap = lastEntityTap = null;
    sketchSel = [];
    draw();
  }
  ui();
  const active = isDrawingDoc() ? drwTool : tool;
  notice(active ? `${active} · Ready for a new selection or start point · Esc to Select` : "Select an entity");
}

function draw(cur) {
  if (!inSketchMode) return;
  updatePlacementButton();
  const key = [scale, panX, panY, area.clientWidth, area.clientHeight].join();
  if (sketchStart.viewKey !== key) {
    sketchStart.viewKey = key;
    const frame = sketchStart.frame;
    camera.quaternion.setFromRotationMatrix(frame);
    orbit.target.set(-panX / scale, panY / scale, 0).applyMatrix4(frame);
    camera.position.set(-panX / scale, panY / scale, 1200).applyMatrix4(frame);
    camera.zoom = scale;
    camera.updateProjectionMatrix();
    render();
  }
  const [w, h] = dims();
  const sk = dimPreviewSketch || activeSketch();
  const others = doc.items.filter(
    (f, idx) =>
      idx !== activeSketchIdx && line(f) && !f.hidden && f.plane === plane,
  );
  const u = activeUnit();
  const dimensioning =
    tool === "Smart Dimension" && sk && cur && modifyDimEl.hidden;
  const hoverRef = dimensioning
    ? pickReference(sk, cur, 8 / scale, sketchSupport?.loops)
    : null;
  const dimPreview = dimensioning
    ? proposeDimension(sk, dimPick, cur, dimShift, dimMode)
    : null;
  if (dimReference && dimPreview) dimPreview.driven = true;
  updateDimensionPanel(dimPreview);
  draft.innerHTML = renderSketchSvg({
    w,
    h,
    scale,
    sketch: sk,
    otherSketches: [
      ...(sketchSupport ? [] : others),
      ...(sketchEditPick && dimPreviewSketch && activeSketch()
        ? [activeSketch()]
        : []),
    ],
    panX,
    panY,
    showGrid: snap,
    supportLoops: sketchSupport?.loops,
    tool,
    points,
    cursor: cur,
    snapInfo: lastSnap,
    selectedIds: sketchSel,
    pickedRefs: sketchSel.filter((k) => k.includes("#") || k === "origin"),
    showRelations,
    unitFactor: u.factor,
    unitLen: u.len,
    dimPreview,
    dimReferences: dimensioning ? [hoverRef, ...(dimPick || [])] : [],
  });
  if (sketchWindow?.end) {
    const {
      start: [a, b],
      end: [x, y],
    } = sketchWindow;
    const crossing = x < a;
    draft.insertAdjacentHTML(
      "beforeend",
      '<rect pointer-events="none" x="' +
        (w / 2 + panX + Math.min(a, x) * scale) +
        '" y="' +
        (h / 2 + panY - Math.max(b, y) * scale) +
        '" width="' +
        Math.abs(x - a) * scale +
        '" height="' +
        Math.abs(y - b) * scale +
        '" fill-opacity=".12" ' +
        (crossing
          ? 'fill="#37b54b" stroke="#148337" stroke-dasharray="5,3"'
          : 'fill="#438aea" stroke="#125eac"') +
        "/>",
    );
  }
  if (cornerPicker)
    draft.insertAdjacentHTML(
      "beforeend",
      cornerPicker.markup(([x, y]) => [
        w / 2 + panX + x * scale,
        h / 2 + panY - y * scale,
      ]),
    );
}

function convertEdges() {
  const edges = [];
  for (const [i, loop] of sketchSupport.loops.entries()) {
    const entity = profileFromLoop(loop);
    if (entity.kind === "circle") edges.push({ ...entity, loop: i });
    else
      loop.forEach(([x1, y1], k) => {
        const [x2, y2] = loop[(k + 1) % loop.length];
        edges.push({ x1, y1, x2, y2, kind: "line", loop: i });
      });
  }
  const pick = new Set();
  const insert = (sk, construction) => {
    for (const edge of pick) {
      const { loop, ...entity } = edge;
      sk.entities.push({ ...entity, id: nextEntId(sk), construction });
    }
  };
  tool = "";
  points = [];
  sketchSel = [];
  dimPick = null;
  const picker = {
    title: "Selected edges",
    allLabel: "All edges",
    all() {
      edges.forEach((e) => pick.add(e));
    },
    clear() {
      pick.clear();
    },
    entries: () =>
      [...pick].map((e) => ({
        e,
        label:
          "Loop " +
          (e.loop + 1) +
          " · " +
          (e.kind === "circle" ? "Circle" : "Edge") +
          " " +
          (edges.indexOf(e) + 1),
      })),
    remove(row) {
      pick.delete(row.e);
    },
  };
  let list;
  openPropertyManager(
    "Convert Selected Edges",
    [
      {
        title: picker.title,
        fields: {
          loop: { label: "Select loop", type: "checkbox", value: false },
          construction: {
            label: "For construction",
            type: "checkbox",
            value: false,
          },
        },
      },
    ],
    (v) => commitSketchMutation((sk) => insert(sk, v.construction)),
    {
      icon: "Convert Entities",
      info: "Pick individual edges or enable Select loop to convert complete boundaries, including holes.",
      onPreview(v) {
        list ??= selectionBox(propForm, picker, () => propForm.oninput());
        propForm.querySelector(".pm-ok").disabled = !list();
        dimPreviewSketch = structuredClone(
          activeSketch() || { entities: [], dimensions: [], relations: [] },
        );
        insert(dimPreviewSketch, v.construction);
        draw();
      },
      onCleanup() {
        sketchEditPick = dimPreviewSketch = null;
        draw();
      },
    },
  );
  sketchEditPick = (pt, tol) => {
    const hit = hitTestSketchEntity({ entities: edges }, pt, tol);
    if (!hit) return notice("Choose a boundary on the supporting face.");
    const group = propForm.elements.loop.checked
      ? edges.filter((e) => e.loop === hit.entity.loop)
      : [hit.entity];
    const remove = group.every((e) => pick.has(e));
    for (const edge of group) remove ? pick.delete(edge) : pick.add(edge);
    propForm.oninput();
  };
}

function startSketchCorners(name) {
  if (!inSketchMode && line(item())) enterSketchMode(sel);
  if (!inSketchMode || !activeSketch()) return notice("Draw a sketch with adjoining sides first.");
  if (propOpen) closePropertyManager();
  closeModifyDim();
  let picker;
  try {
    picker = sketchPicker(activeSketch(), sketchSel, name === "Sketch Fillet", (preview) => {
      dimPreviewSketch = preview;
      draw();
    }, (result) => commitSketchMutation(sk => {
      for (const key of ["entities", "dimensions", "relations", "_nextId"])
        sk[key] = result[key];
    }));
  } catch (error) {
    return notice(error.message);
  }
  sketchSel = [];
  points = [];
  dimPick = lastSnap = null;
  tool = name;
  cornerPicker = openBlendPanel(name, picker, propForm, activeUnit(), openPropertyManager, () => {
    cornerPicker = dimPreviewSketch = null;
    tool = "";
    draw();
  });
  draw();
}

function sketchEdit(cmd) {
  if (!inSketchMode) {
    if (line(item())) enterSketchMode(sel);
    else if (cmd === "Sketch Text") enterSketchMode();
    else return notice("Edit a sketch and select entities first.");
  }
  if (propOpen) closePropertyManager();
  closeModifyDim();
  if (["Add Relation", "Construction Geometry"].includes(cmd) && !activeSketch()?.entities.length)
    return notice("Draw sketch entities first.");
  tool = "";
  points = [];
  dimPick = null;
  const source = activeSketch() || {
    type: "Sketch",
    entities: [],
    relations: [],
    dimensions: [],
  };
  let panel;
  try {
    panel = editPanel(cmd, source, sketchSel, activeUnit());
  } catch (e) {
    return notice(e.message);
  }
  const relation = cmd === "Add Relation";
  const editable = !["Sketch Text", "Display/Delete Relations"].includes(cmd);
  let updateSelection;
  const initial = sketchSel.slice();
  if (editable) {
    const setSelection = (ids) => {
      sketchSel = ids;
      if (ids.length || relation) panel = editPanel(cmd, source, ids, activeUnit());
      if (relation) {
        const select = propForm.elements.rel;
        const previous = select.selectedOptions[0]?.textContent;
        select.replaceChildren(...panel.fields.rel.options.map((name, index) =>
          new Option(name, index, false, name === previous)));
      }
      propForm.oninput();
    };
    let implicitAll = !sketchSel.length && !relation && cmd !== "Construction Geometry";
    const toggle = (id) => {
      implicitAll = false;
      setSelection(sketchSel.includes(id)
        ? sketchSel.filter(k => k !== id)
        : [...sketchSel, id]);
    };
    sketchEditPick = (p, tolerance) => {
      if (relation) {
        const ref = pickReference(source, p, tolerance);
        const key = ref && pickKey(source, ref);
        if (key) return toggle(key);
      }
      const hit = hitTestSketchEntity(source, p, tolerance);
      if (hit) toggle(hit.entity.id);
    };
    const picker = {
      title: "Entities", allLabel: relation ? "" : "All entities",
      entries: () => implicitAll ? [{ label: "All sketch entities" }] :
        relation ? sketchSel.map(key => ({ id: key, label: pickLabel(source, key) })) :
        source.entities.filter(e => sketchSel.includes(e.id)).map(e => ({
          id: e.id, label: e.kind[0].toUpperCase() + e.kind.slice(1) + " " + e.id,
        })),
      remove: e => e.id ? toggle(e.id) : picker.clear(),
      clear() { implicitAll = false; setSelection([]); },
      all() { implicitAll = true; setSelection(source.entities.map(e => e.id)); },
    };
    let list;
    updateSelection = () => {
      list ??= selectionBox(propForm, picker, () => {});
      if (!list()) throw Error("Select entities in the sketch.");
    };
  }
  const apply = (v) => {
    const result = panel.plan(v);
    sketchSel = [];
    commitSketchMutation((sk) => {
      for (const key of ["entities", "dimensions", "relations", "_nextId"])
        sk[key] = result[key];
    });
  };
  openPropertyManager(
    cmd,
    [
      ...(editable ? [{ title: "Entities", fields: {} }] : []),
      ...(Object.keys(panel.fields).length ? [{ title: "Parameters", fields: panel.fields }] : []),
    ],
    apply,
    {
      icon: cmd,
      info: editable && !relation ? "Click original sketch entities to add or remove them." : panel.info,
      status: true,
      onPreview(v) {
        const msg = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        try {
          updateSelection?.();
          if (!propForm.checkValidity()) throw Error("Check input values.");
          dimPreviewSketch = panel.plan(v);
          msg.textContent =
            dimPreviewSketch.entities.length +
            " entities · " +
            dimPreviewSketch.relations.length +
            " relations";
          ok.disabled = false;
        } catch (e) {
          dimPreviewSketch = null;
          ok.disabled = true;
          msg.textContent = e.message;
        }
        msg.classList.toggle("invalid", ok.disabled);
        draw();
      },
      onCleanup() {
        sketchEditPick = null;
        sketchSel = [...new Set(initial.map(pickEntity))];
        dimPreviewSketch = null;
        draw();
      },
    },
  );
}

let lastTrim;
function modifyEdge(p) {
  const sk = activeSketch();
  if (!sk) return;
  const hit = hitTestSketchEntity(sk, p, 8 / scale);
  if (!hit) {
    lastTrim = null;
    return;
  }
  const e = hit.entity;
  if (lastTrim && dist(lastTrim, p) < 12 / scale) return;
  try {
    const pieces = editEdge(e, p, sk.entities, tool);
    lastTrim = p;
    sketchSel = [];
    commitSketchMutation((s) =>
      replaceEdges(
        s,
        [e.id],
        pieces.map((x) => ({ ...x, construction: e.construction })),
        { join: true },
      ),
    );
  } catch (err) {
    notice(err.message);
  }
}
function drawEntity(p) {
  const spline = tool === "Spline",
    first = points[0];
  const closed = spline && points.length >= 3 && dist(p, first) < 8 / scale;
  if (!closed && points.length && dist(p, points.at(-1)) < 1e-6) return;
  if (!closed) points.push(p);
  if (!closed && (spline || points.length < sketchTools[tool].length)) {
    draw(p);
    updateLiveDimPill(p, false);
    return;
  }
  try {
    if (tool === "Jog Line") {
      const line = jogTarget(activeSketch(), points[0], 8 / scale), parts = jogLine(line, ...points);
      points = [];
      return commitSketchMutation((s) => {
        const made = replaceEdges(s, [line.id], parts.map((e) => ({ ...e, construction: line.construction })), { join: true });
        // Every side of the jog stays square to the one before it.
        for (const [i, e] of made.slice(1).entries())
          if (!s.relations.some((r) => ["Horizontal", "Vertical"].includes(r.type) && r.a === e.id)) {
            const flat = [["Horizontal", "y"], ["Vertical", "x"]].find(([, k]) => Math.abs(e[k + 1] - e[k + 2]) < 1e-9);
            s.relations.push(flat ? { type: flat[0], a: e.id } : { type: "Perpendicular", a: made[i].id, b: e.id });
          }
      });
    }
    const entity = construct(tool, points, activeSketch(), closed);
    points = [];
    liveDimPill.hidden = true;
    if (tool === "Regular Polygon") {
      const pair = [first, p];
      return openPropertyManager(
        "Polygon",
        [
          {
            title: "Parameters",
            fields: {
              sides: {
                label: "Number of sides",
                value: 6,
                min: 3,
                max: 200,
                step: 1,
              },
            },
          },
        ],
        (v) => {
          entityPaneDismissed = false;
          commitSketchMutation((s) => {
            const id = nextEntId(s);
            s.entities.push({
              ...construct("Regular Polygon", pair, s, false, v.sides),
              id,
            });
            sketchSel = [id];
          }, "Regular Polygon");
        },
        {
          icon: "Polygon",
          onPreview: (v) => {
            if (!propForm.checkValidity()) return;
            const sk = structuredClone(
              activeSketch() || { entities: [], relations: [], dimensions: [] },
            );
            sk.entities.push({
              ...construct("Regular Polygon", pair, sk, false, v.sides),
              id: nextEntId(sk),
            });
            dimPreviewSketch = sk;
            draw();
          },
          onCleanup() {
            dimPreviewSketch = null;
            draw();
          },
        },
      );
    }
    entityPaneDismissed = false;
    commitSketchMutation((s) => {
      const id = nextEntId(s);
      s.entities.push({ ...entity, id });
      sketchSel = [id];
    }, tool);
  } catch (e) {
    points.pop();
    notice(e.message);
  }
}

// Explicit curves give y for each x. Parametric ones give both from t.
function equationCurve(id) {
  if (!inSketchMode) enterSketchMode(line(item()) ? sel : -1);
  const sk = activeSketch(), old = sk?.entities.find((e) => e.id === id), law = old?.law;
  if (propOpen) closePropertyManager();
  tool = "";
  points = [];
  const unit = activeUnit();
  const make = (v) => {
    const parametric = +v.type === 1, range = [v.from, v.to].map((s) => compile(s, "x")(0));
    if (!range.every(Number.isFinite) || range[0] >= range[1]) throw Error("Set an end value above the start value.");
    const next = { type: "equation", y: v.y, from: range[0], to: range[1], unit: law?.unit ?? 1 / unit.factor, ...(parametric && { x: v.x }) };
    return lawEntity(next, old ? lawPose(old) : undefined);
  };
  const place = (s, made) => {
    if (!old) return s.entities.push({ ...made, id: nextEntId(s) });
    for (const e of s.entities)
      if (e.id === id || s.relations.some((r) => ["Symmetric", "Pattern"].includes(r.type) && r.a === id && r.b === e.id)) setLaw(e, { x: undefined, ...made.law });
  };
  openPropertyManager("Equation Driven Curve", [
    { title: "Equation Type", fields: { type: { label: "Type", options: ["Explicit", "Parametric"], value: law?.x != null ? 1 : 0 } } },
    { title: "Parameters", fields: {
      x: { label: "x(t) =", value: law?.x ?? "20*cos(t)" },
      y: { label: law?.x != null ? "y(t) =" : "y(x) =", value: law?.y ?? "10*sin(x/5)" },
      from: { label: "Start", value: String(law?.from ?? 0) },
      to: { label: "End", value: String(law?.to ?? 50) },
    } },
  ], (v) => {
    const made = make(v);
    commitSketchMutation((s) => {
      place(s, made);
      sketchSel = [old ? id : s.entities.at(-1).id];
    }, old ? "" : "Equation Driven Curve");
  }, {
    icon: "Equation Driven Curve",
    status: true,
    info: "Use sin, cos, tan, sqrt, exp, ln, log, abs, ^ and pi. Angles are in radians and results in " + unit.len + ".",
    onPreview(v) {
      const message = propForm.querySelector(".work-status"), ok = propForm.querySelector(".pm-ok");
      const row = propForm.elements.x.closest(".pm-row"), on = +v.type === 1;
      row.hidden = !on;
      propForm.elements.y.closest(".pm-row").querySelector("label, .pm-label, span")?.replaceChildren(on ? "y(t) =" : "y(x) =");
      try {
        const made = make(v), copy = structuredClone(activeSketch() || { entities: [], relations: [], dimensions: [] });
        place(copy, made);
        dimPreviewSketch = copy;
        message.textContent = "Preview";
        ok.disabled = false;
      } catch (error) {
        dimPreviewSketch = null;
        message.textContent = error.message;
        ok.disabled = true;
      }
      message.classList.toggle("invalid", ok.disabled);
      draw();
    },
    onCleanup() {
      dimPreviewSketch = null;
      draw();
    },
  });
}

function editSketchEntity(id) {
  const sk = activeSketch();
  const shape = sk.entities.find((e) => e.id === id);
  if (shape.law?.type === "equation") return equationCurve(id);
  if (shape.law) {
    // Its radii and angles are in the entity pane.
    sketchSel = [id];
    entityPaneDismissed = false;
    return draw();
  }
  const editor = entityEditor(sk, id, activeUnit());
  let result;
  const kind = sk.entities.find((e) => e.id === id).kind;
  openPropertyManager(
    "Edit " + kind,
    [{ title: "Parameters", fields: editor.fields }],
    () =>
      commitSketchMutation((s) => {
        s.entities = result.entities;
      }),
    {
      icon: "Edit Sketch",
      status: true,
      onPreview(v) {
        const message = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        try {
          if (v.point != null) {
            editor.updatePoint(v.point, propForm.elements);
            v.px = +propForm.elements.px.value;
            v.py = +propForm.elements.py.value;
          }
          if (!propForm.checkValidity())
            throw Error("Enter valid coordinates.");
          result = dimPreviewSketch = editor.plan(v);
          ok.disabled = false;
          message.textContent = "Preview · " + id + " · " + activeUnit().len;
        } catch (e) {
          ok.disabled = true;
          dimPreviewSketch = null;
          message.textContent = e.message;
        }
        message.classList.toggle("invalid", ok.disabled);
        draw();
      },
      onCleanup() {
        dimPreviewSketch = null;
        draw();
      },
    },
  );
}

// Move one point, side or rim of an entity. Polygon corners scale the shape.
function dragReference(ent, ref, [dx, dy], p) {
  const e = structuredClone(ent);
  const i = ref.i || 0;
  if (ref.type === "round") {
    e.r = Math.max(0.01, dist([e.cx, e.cy], p));
    return e;
  }
  if (e.kind === "rect") {
    const sides = ref.type === "edge" ? [i] : [[0, 3], [0, 1], [1, 2], [2, 3]][i];
    for (const side of sides) {
      const key = ["y1", "x2", "y2", "x1"][side];
      const d = side % 2 ? dx : dy;
      e[key] += d;
      if (e.centered) e[["y2", "x1", "y1", "x2"][side]] -= d;
    }
    if (Math.abs(e.x2 - e.x1) < 0.01 || Math.abs(e.y2 - e.y1) < 0.01) return ent;
    return e;
  }
  if (e.form === "regular") {
    const c = [0, 1].map((k) => e.points.reduce((n, q) => n + q[k], 0) / e.points.length);
    const q = e.points[i];
    const from = new T.Vector2(q[0] - c[0], q[1] - c[1]);
    const to = new T.Vector2(q[0] + dx - c[0], q[1] + dy - c[1]);
    if (to.length() < 0.01) return ent;
    const turn = to.angle() - from.angle(),
      k = to.length() / from.length();
    return transformEntity(e, (v) =>
      new T.Vector2(v[0] - c[0], v[1] - c[1]).multiplyScalar(k).rotateAround(new T.Vector2(), turn).add(new T.Vector2(...c)).toArray(),
    );
  }
  const list = e.controls || e.points;
  if (e.form && e.kind === "spline") dragForm(e, i, [dx, dy]);
  else if (e.kind === "ellipse" && i) {
    // Keep the two radii perpendicular while one of them moves.
    const [c, a, b] = list;
    const old = list[i],
      other = i === 1 ? b : a;
    const to = [old[0] + dx - c[0], old[1] + dy - c[1]];
    const l = Math.hypot(...to);
    if (l < 0.01) return ent;
    const r = dist(other, c);
    const side = Math.sign((a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0])) * (i === 1 ? 1 : -1);
    list[i] = [c[0] + to[0], c[1] + to[1]];
    list[3 - i] = [c[0] - (side * r * to[1]) / l, c[1] + (side * r * to[0]) / l];
  } else if (e.kind === "ellipse")
    e.controls = list.map(([x, y]) => [x + dx, y + dy]);
  else if (list) list[i] = [list[i][0] + dx, list[i][1] + dy];
  else if (e.kind === "point") {
    e.cx += dx;
    e.cy += dy;
  } else {
    e["x" + (i + 1)] += dx;
    e["y" + (i + 1)] += dy;
    if (e.kind === "arc" && !arcGeometry(e)) return ent;
  }
  return e;
}

let sketchWindow = null,
  lastEntityTap = null;
let powerTrimActive = false,
  ignoreDimensionClick = false;

const pickRadius = (e) => (e.pointerType === "touch" ? 15 : 8);
draft.onpointerleave = () => cornerPicker?.move(null);
draft.onpointerdown = (e) => {
  if (sketchEditPick && e.button === 0)
    return sketchEditPick(sketchCursor(e), pickRadius(e) / scale);
  if (cornerPicker && e.button === 0)
    return cornerPicker.select(sketchCursor(e), pickRadius(e) / scale);
  if (propOpen) return;
  ignoreDimensionClick = false;
  dismissSize();
  if (!modifyDimEl.hidden && e.button === 0) {
    ignoreDimensionClick = true;
    $("#md-cancel").click();
    return;
  }
  const label = e.target.closest?.("[data-dim-idx]");
  if (e.button === 0 && label && (!tool || tool === "Smart Dimension")) {
    dimPick = null;
    ignoreDimensionClick = true;
    const center = label.querySelector("text").getScreenCTM();
    dimDrag = {
      index: +label.dataset.dimIdx,
      x: e.clientX,
      y: e.clientY,
      dx: center.e - e.clientX,
      dy: center.f - e.clientY,
    };
    draft.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button === 1 || e.button === 2) {
    e.preventDefault();
    sketchPan = { x: e.clientX, y: e.clientY, panX, panY, moved: false };
    draft.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button !== 0) return;
  const p = sketchCursor(e);
  lastSketchCursor = p;
  const sk = activeSketch();

  if (
    ["Trim Entities", "Extend Entities", "Split Entities"].includes(tool) &&
    sk
  ) {
    powerTrimActive = tool === "Trim Entities";
    lastTrim = null;
    return modifyEdge(p);
  }

  // Live entity dragging when in Select mode inside active sketch (under-defined blue entities move smoothly!)
  if (!tool && sk) {
    const hit = hitTestSketchEntity(sk, p, pickRadius(e) / scale);
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    if (hit) {
      const id = hit.entity.id;
      // Redrawing the SVG removes the original pointer target, so some
      // browsers do not dispatch a native double-click on that element.
      const previous = lastEntityTap;
      lastEntityTap = add ? null : { id, p, time: e.timeStamp };
      if (
        !add &&
        previous?.id === id &&
        e.timeStamp - previous.time < 400 &&
        dist(previous.p, p) * scale < 5
      ) {
        lastEntityTap = null;
        return editSketchEntity(id);
      }
      if (add)
        sketchSel = sketchSel.includes(id)
          ? sketchSel.filter((k) => k !== id)
          : [...sketchSel, id];
      else {
        if (!sketchSel.includes(id)) sketchSel = [id];
        entityPaneDismissed = false;
      }
      const parts = sk.entities.filter((ent) => sketchSel.includes(ent.id));
      if (!add && parts.some((ent) => !ent._defined)) {
        // A single entity can be reshaped by its endpoint, corner, side or rim.
        let ref = parts.length === 1 ? pickReference({ ...sk, entities: parts, handles: true }, p, pickRadius(e) / scale) : null;
        const kind = hit.entity.kind;
        if (
          ref?.id !== id ||
          ref.type === "center" ||
          (ref.type === "edge" && kind !== "rect") ||
          (ref.type === "round" && kind !== "circle") ||
          ref.type === "width" || hit.entity.fitted ||
          (ref.type === "vertex" && kind === "polygon" && !["rectangle", "parallelogram"].includes(hit.entity.form) && hit.entity.points.length > 12)
        )
          ref = null;
        sketchDrag = {
          start: p,
          ref,
          ids: parts.map((ent) => ent.id),
          originals: structuredClone(sk.entities),
          last: null,
          before: snapshotDoc(doc),
          conflicted: !!sk._conflicts,
          single: id,
        };
        draft.setPointerCapture(e.pointerId);
      }
    } else {
      lastEntityTap = null;
      if (!add) sketchSel = [];
      sketchWindow = { start: p, original: sketchSel.slice() };
      draft.setPointerCapture(e.pointerId);
    }
    draw(p);
    ui();
  }
};

draft.onpointermove = (e) => {
  if (cornerPicker)
    return cornerPicker.move(sketchCursor(e), pickRadius(e) / scale);
  if (sketchEditPick) return;
  if (!sizeBox.hidden || !modifyDimEl.hidden) return;
  if (dimDrag) {
    if (
      Math.hypot(e.clientX - dimDrag.x, e.clientY - dimDrag.y) > 3 ||
      dimDrag.point
    ) {
      const [tx, ty] = sketchCursor(e);
      dimDrag.point = {
        tx: tx + dimDrag.dx / scale,
        ty: ty - dimDrag.dy / scale,
      };
      dimPreviewSketch = structuredClone(activeSketch());
      Object.assign(dimPreviewSketch.dimensions[dimDrag.index], dimDrag.point);
      draw();
    }
    return;
  }
  if (
    !sketchPan &&
    !sketchDrag &&
    !dimPick &&
    (!tool || tool === "Smart Dimension") &&
    e.target.closest?.("[data-dim-idx]")
  )
    return;
  if (sketchPan) {
    const dx = e.clientX - sketchPan.x, dy = e.clientY - sketchPan.y;
    if (!sketchPan.moved && Math.hypot(dx, dy) < 4) return;
    sketchPan.moved = true;
    panX = sketchPan.panX + dx;
    panY = sketchPan.panY + dy;
    draw();
    return;
  }
  const p = sketchCursor(e);
  lastSketchCursor = p;
  $("#coords").textContent =
    `X: ${fmtLen(p[0])}  Y: ${fmtLen(p[1])}  Z: ${fmtLen(planeOffset)}`;

  if (sketchWindow && activeSketch()) {
    if (dist(p, sketchWindow.start) * scale < 4 && !sketchWindow.end) return;
    sketchWindow.end = p;
    const hits = windowSelection(
      activeSketch().entities,
      sketchWindow.start,
      p,
    );
    sketchSel = [...new Set([...sketchWindow.original, ...hits])];
    notice(
      (p[0] < sketchWindow.start[0] ? "Crossing" : "Window") +
        " · " +
        hits.length +
        " entities",
    );
    return draw(p);
  }
  if (powerTrimActive && tool === "Trim Entities") modifyEdge(p);

  // Drag under-defined sketch entity live
  if (sketchDrag && activeSketch()) {
    const dx = p[0] - sketchDrag.start[0];
    const dy = p[1] - sketchDrag.start[1];
    if (!sketchDrag.moved && Math.hypot(dx, dy) * scale < 3) return;
    sketchDrag.moved = true;
    lastEntityTap = null;
    const step = snap && !e.altKey ? 5 : 0.001;
    const delta = [dx, dy].map((n) => Math.round(n / step) * step);
    const sk = activeSketch();
    const { ids, ref, originals } = sketchDrag;
    sk.entities = structuredClone(originals);
    for (const [i, ent] of sk.entities.entries())
      if (ids.includes(ent.id))
        sk.entities[i] = ref
          ? dragReference(ent, ref, delta, p)
          : transformEntity(ent, ([x, y]) => [x + delta[0], y + delta[1]]);
    solveSketch(sk, { drag: { ids, ref } });
    // Geometry that cannot follow the pointer stays at its last valid place.
    if (sk._conflicts && !sketchDrag.conflicted) {
      sk.entities = structuredClone(sketchDrag.last || originals);
      delete sk._conflicts;
      solveSketch(sk, { drag: { ids, ref } });
    } else sketchDrag.last = structuredClone(sk.entities);
    draw(p);
    return;
  }

  draw(p);
  updateLiveDimPill(p, false);
  if (canTypeSize(false)) {
    notice(
      tool === "Circle"
        ? "Click to set radius, or type a diameter (Tab for radius) and press Enter"
        : ["Line", "Centerline", "Midpoint Line"].includes(tool)
          ? tool === "Midpoint Line" ? "Click end point or type a length"
            : "Click next point or type a length · Double-click, right-click or Enter to end chain · Esc to Select"
          : ["Rectangle", "Center Rectangle"].includes(tool)
            ? "Click opposite corner, or type width, Tab, height, Enter"
            : "Click to place, or type an exact dimension and press Enter",
    );
    return;
  }
  if (tool === "Smart Dimension") {
    notice(
      !dimPick
        ? "Smart Dimension · Select a point, edge, arc or circle. Drag a dimension to move it."
        : dimPick.length === 1
          ? "Select another reference or click to place. Hold Shift for aligned length or to switch radius and diameter."
          : "Move to choose the dimension direction. Click to place. Shift locks aligned length.",
    );
  } else if (sketchTools[tool]) {
    notice(
      tool +
        " · " +
        (sketchTools[tool][points.length] || sketchTools[tool][0]) +
        " · Esc to Select",
    );
  } else if (tool) {
    notice(
      `Editing ${activeSketch()?.name || "Sketch"} (${plane} Plane) · Tool: ${tool} · (${fmtLen(p[0])}, ${fmtLen(p[1])}) ${activeUnit().len} · Esc to Select · Exit Sketch or Extrude when ready`,
    );
  }
};

window.addEventListener("pointerup", (event) => {
  if (dimDrag && activeSketch()) {
    const { index, point } = dimDrag;
    dimDrag = dimPreviewSketch = null;
    if (point)
      commitSketchMutation((s) => Object.assign(s.dimensions[index], point));
    else openModifyDimension(index, event.clientX, event.clientY);
    return;
  }
  powerTrimActive = false;
  const rightClick = event.button === 2 && sketchPan && !sketchPan.moved;
  sketchPan = null;
  if (rightClick && tool && !propOpen) {
    if (points.length || dimPick) endPlacement();
    else act("Select");
    return;
  }
  if (sketchWindow) {
    sketchWindow = null;
    draw();
    ui();
  }
  if (sketchDrag && activeSketch()) {
    if (!sketchDrag.moved) {
      sketchSel = [sketchDrag.single];
      draw();
    }
    else {
      solveSketch(activeSketch());
      draw();
    }
    saveSketchStep(sketchDrag.before);
    sketchDrag = null;
    autosave();
    ui();
  }
});

draft.onpointercancel = () => {
  if (sketchWindow) sketchSel = sketchWindow.original;
  if (sketchDrag) doc = restoreSnapshotSync(sketchDrag.before);
  sketchWindow = sketchDrag = sketchPan = dimDrag = null;
  if (!propOpen) dimPreviewSketch = null;
  powerTrimActive = false;
  draw();
};
draft.oncontextmenu = (e) => e.preventDefault();

draft.onwheel = (e) => {
  e.preventDefault();
  const r = draft.getBoundingClientRect(),
    x = e.clientX - r.left - r.width / 2,
    y = e.clientY - r.top - r.height / 2;
  const next = T.MathUtils.clamp(
    scale * Math.exp(-0.0015 * e.deltaY),
    0.05,
    150,
  );
  panX = x - ((x - panX) * next) / scale;
  panY = y - ((y - panY) * next) / scale;
  scale = next;
  draw(lastSketchCursor);
};

draft.ondblclick = (e) => {
  if (!modifyDimEl.hidden||propOpen) return;
  if (!tool && activeSketch() && !e.target.closest?.("[data-dim-idx]")) {
    const hit=hitTestSketchEntity(activeSketch(),sketchCursor(e),pickRadius(e)/scale);
    if(hit)return editSketchEntity(hit.entity.id);
  }
  if (points.length && ["Line", "Centerline", "Polygon", "Spline"].includes(tool))
    endPlacement();
};

draft.onclick = (e) => {
  if (propOpen) return;
  if (ignoreDimensionClick || !modifyDimEl.hidden) return;
  const p = sketchCursor(e);
  lastSketchCursor = p;

  if (
    !tool ||
    ["Trim Entities", "Split Entities", "Extend Entities"].includes(tool)
  )
    return;
  // Redrawing the SVG can suppress dblclick. Handle the repeated
  // endpoint here as well, including a second tap on a touch screen.
  if (["Line", "Centerline", "Polygon", "Spline"].includes(tool) &&
      points.length && dist(points.at(-1), p) < 0.001) {
    if (tool === "Polygon" && points.length < 3) return;
    if (tool === "Spline" && points.length < 2) return;
    return endPlacement();
  }
  if (e.detail === 2 && !points.length && tool !== "Smart Dimension") return;
  if (sketchTools[tool]) return drawEntity(p);
  if (tool === "Smart Dimension") return dimensionClick(p, e);

  // Polygon (multi-click until clicking first point or Enter)
  if (tool === "Polygon") {
    if (points.length >= 3 && dist(points[0], p) < 8 / scale) {
      finish();
      return;
    }
    points.push(p);
    draw(p);
    return;
  }

  // Continuous Line / Centerline chaining (just like real SolidWorks 2014!)
  if (tool === "Line" || tool === "Centerline") {
    points.push(p);
    if (points.length === 2) finishLine(points[0], points[1], !e.altKey);
    draw(p);
    updateLiveDimPill(p, false);
    return;
  }

  // Two-click entities
  if (points.length && dist(points.at(-1), p) < 0.001) return;
  points.push(p);
  if (
    points.length === 2 &&
    ["Circle", "Rectangle", "Center Rectangle"].includes(tool)
  ) {
    finish();
  } else {
    draw(p);
    updateLiveDimPill(p, false);
  }
};

function finishLine(a, b, infer = true, dimensioned = false) {
  let closed = false;
  entityPaneDismissed = false;
  commitSketchMutation((sk) => {
    const ent = {
      id: nextEntId(sk),
      kind: tool === "Centerline" ? "centerline" : "line",
      x1: a[0],
      y1: a[1],
      x2: b[0],
      y2: b[1],
    };
    if (infer) {
      for (const [i, p] of [a, b].entries()) {
        const other = sk.entities.find(
          (e) =>
            e.kind === ent.kind &&
            [1, 2].some((k) => dist([e["x" + k], e["y" + k]], p) < 1e-6),
        );
        if (!other) continue;
        const endA = dist([other.x1, other.y1], p) < 1e-6 ? 1 : 2;
        sk.relations.push({
          type: "Coincident",
          a: other.id,
          b: ent.id,
          endA,
          endB: i + 1,
        });
        if (i) closed = true;
      }
      if (Math.abs(a[1] - b[1]) < 1e-6)
        sk.relations.push({ type: "Horizontal", a: ent.id });
      if (Math.abs(a[0] - b[0]) < 1e-6)
        sk.relations.push({ type: "Vertical", a: ent.id });
      if (Math.hypot(...a) < 1e-6)
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
    }
    sk.entities.push(ent);
    if (dimensioned)
      sk.dimensions.push({
        entityId: ent.id,
        kind: "lineLength",
        orient: "A",
        value: dist(a, b),
        name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
      });
    sketchSel = [ent.id];
  }, infer ? tool : "");
  points = closed || lastSnap?.kind === "endpoint" ? [] : [b];
  if (!points.length) liveDimPill.hidden = true;
}

// Numeric input during any sketch or 2D drawing command. Keep the live rubber
// band until the user confirms, then create both the profile and its driving dimensions.
const sizeBox = $("#size-box");
function dismissSize() {
  sizeBox.hidden = true;
  sizeBox.innerHTML = "";
}

function canTypeSize(is2D = false) {
  if (propOpen || !modifyDimEl.hidden) return false;
  if (is2D) {
    return (
      isDrawingDoc() &&
      drwPts.length === 1 &&
      [
        "Circle",
        "Rectangle",
        "Center Rectangle",
        "Line",
        "Hidden Line",
        "Centerline",
        "Straight Slot",
      ].includes(drwTool)
    );
  }
  if (!inSketchMode || !points.length) return false;
  if (points.length === 1) {
    return [
      "Circle",
      "Rectangle",
      "Center Rectangle",
      "Line",
      "Centerline",
      "Midpoint Line",
      "Straight Slot",
      "Centerpoint Straight Slot",
      "Ellipse",
      "Centerpoint Arc",
      "Regular Polygon",
    ].includes(tool);
  }
  if (points.length === 2) {
    return [
      "Straight Slot",
      "Centerpoint Straight Slot",
      "Ellipse",
      "Centerpoint Arc",
    ].includes(tool);
  }
  return false;
}

function updateLiveDimPill(p, is2D = false) {
  if (!canTypeSize(is2D) || !sizeBox.hidden || !p) {
    liveDimPill.hidden = true;
    return;
  }
  const activeTool = is2D ? drwTool : tool;
  const pts = is2D ? drwPts : points;
  const u = activeUnit().len;
  const a = pts[0];
  let text = "";

  if (activeTool === "Circle") {
    const r = dist(a, p);
    text = `Ø ${fmtLen(r * 2)} ${u}  (R ${fmtLen(r)})`;
  } else if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
    const f = activeTool === "Center Rectangle" ? 2 : 1;
    const w = Math.abs(p[0] - a[0]) * f;
    const h = Math.abs(p[1] - a[1]) * f;
    text = `W ${fmtLen(w)} × H ${fmtLen(h)} ${u}`;
  } else if (
    ["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)
  ) {
    const mult = activeTool === "Midpoint Line" ? 2 : 1;
    const len = dist(a, p) * mult;
    const ang = ((Math.atan2(p[1] - a[1], p[0] - a[0]) * 180) / Math.PI + 360) % 360;
    text = `L ${fmtLen(len)} ${u}  ∠ ${ang.toFixed(1)}°`;
  } else if (
    activeTool === "Straight Slot" ||
    activeTool === "Centerpoint Straight Slot"
  ) {
    if (pts.length === 1) {
      const mult = activeTool.startsWith("Centerpoint") ? 2 : 1;
      text = `L ${fmtLen(dist(a, p) * mult)} ${u}`;
    } else {
      const b = pts[1];
      const d = Math.max(1e-6, dist(a, b));
      const w =
        (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d) *
        2;
      text = `W ${fmtLen(w)} ${u}`;
    }
  } else if (activeTool === "Ellipse") {
    if (pts.length === 1) text = `Rx ${fmtLen(dist(a, p))} ${u}`;
    else {
      const b = pts[1];
      const d = Math.max(1e-6, dist(a, b));
      const ry =
        Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d;
      text = `Ry ${fmtLen(ry)} ${u}`;
    }
  } else if (activeTool === "Centerpoint Arc") {
    if (pts.length === 1) text = `R ${fmtLen(dist(a, p))} ${u}`;
    else {
      const b = pts[1];
      const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const ang2 = Math.atan2(p[1] - a[1], p[0] - a[0]);
      const deg = (Math.abs(ang2 - ang1) * 180) / Math.PI;
      text = `∠ ${deg.toFixed(1)}°`;
    }
  } else if (activeTool === "Regular Polygon") {
    const r = dist(a, p);
    text = `Ø ${fmtLen(r * 2)} ${u}`;
  }

  if (!text) {
    liveDimPill.hidden = true;
    return;
  }
  liveDimPill.dataset.is2d = is2D ? "1" : "0";
  liveDimPill.innerHTML = `<span>${escape(text)}</span><span class="ldp-hint">Type value</span>`;
  liveDimPill.hidden = false;
  const r = area.getBoundingClientRect();
  liveDimPill.style.left =
    Math.max(
      4,
      Math.min(r.width - liveDimPill.offsetWidth - 8, lastMouse[0] - r.left + 18),
    ) + "px";
  liveDimPill.style.top =
    Math.max(
      42,
      Math.min(r.height - liveDimPill.offsetHeight - 8, lastMouse[1] - r.top + 18),
    ) + "px";
}

liveDimPill.onpointerdown = (e) => {
  e.stopPropagation();
  e.preventDefault();
  const is2D = liveDimPill.dataset.is2d === "1";
  typeSize("", is2D);
};

function typeSize(key, is2D = false) {
  if (!canTypeSize(is2D)) return;
  liveDimPill.hidden = true;
  const activeTool = is2D ? drwTool : tool;
  const pts = is2D ? drwPts : points;
  const cur = (is2D ? drwCur : lastSketchCursor) || [pts[0][0] + 20, pts[0][1]];
  const a = pts[0];
  const b = pts[1];
  const step = pts.length;
  const sx = Math.sign(cur[0] - a[0]) || 1;
  const sy = Math.sign(cur[1] - a[1]) || 1;
  const curAngDeg = ((Math.atan2(cur[1] - a[1], cur[0] - a[0]) * 180) / Math.PI + 360) % 360;
  const unitLen = activeUnit().len;

  // Define field schema per tool & step
  let fields = [];
  let confirmOnFirstEnter = false;
  if (activeTool === "Circle") {
    const curR = Math.max(0.5, dist(a, cur));
    fields = [
      { key: "d", label: "Diameter", unit: "len", def: fmtLen(curR * 2) },
      { key: "r", label: "Radius", unit: "len", def: fmtLen(curR) },
    ];
    confirmOnFirstEnter = true;
  } else if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
    const f = activeTool === "Center Rectangle" ? 2 : 1;
    fields = [
      { key: "w", label: "Width", unit: "len", def: fmtLen(Math.max(1, Math.abs(cur[0] - a[0]) * f)) },
      { key: "h", label: "Height", unit: "len", def: fmtLen(Math.max(1, Math.abs(cur[1] - a[1]) * f)) },
    ];
  } else if (
    ["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)
  ) {
    const mult = activeTool === "Midpoint Line" ? 2 : 1;
    fields = [
      { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur) * mult)) },
      { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
    ];
    confirmOnFirstEnter = true;
  } else if (
    activeTool === "Straight Slot" ||
    activeTool === "Centerpoint Straight Slot"
  ) {
    if (is2D) {
      fields = [
        { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "w", label: "Width", unit: "len", def: fmtLen(16) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
    } else if (step === 1) {
      const mult = activeTool.startsWith("Centerpoint") ? 2 : 1;
      fields = [
        { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur) * mult)) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const d = Math.max(1e-6, dist(a, b));
      const cw =
        (Math.abs((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) / d) *
        2;
      fields = [{ key: "w", label: "Width", unit: "len", def: fmtLen(Math.max(2, cw)) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Ellipse") {
    if (step === 1) {
      fields = [
        { key: "rx", label: "Radius 1", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const d = Math.max(1e-6, dist(a, b));
      const cry =
        Math.abs((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) / d;
      fields = [{ key: "ry", label: "Radius 2", unit: "len", def: fmtLen(Math.max(1, cry)) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Centerpoint Arc") {
    if (step === 1) {
      fields = [
        { key: "r", label: "Radius", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "ang", label: "Start °", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const a2 = Math.atan2(cur[1] - a[1], cur[0] - a[0]);
      const deg = (Math.abs(a2 - a1) * 180) / Math.PI;
      fields = [{ key: "sweep", label: "Sweep °", unit: "deg", def: Math.max(5, deg).toFixed(1) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Regular Polygon") {
    fields = [
      { key: "d", label: "Diameter", unit: "len", def: fmtLen(Math.max(2, dist(a, cur) * 2)) },
      { key: "sides", label: "Sides", unit: "int", def: "6" },
    ];
    confirmOnFirstEnter = true;
  }

  sizeBox.innerHTML =
    fields
      .map((f, i) => {
        const initVal = i === 0 ? (key ? key : f.def) : f.def;
        const uSpan =
          f.unit === "deg" ? "°" : f.unit === "len" ? unitLen : "";
        return (
          `<label>${escape(f.label)}` +
          `<input autocomplete="off" data-sb-key="${f.key}" aria-label="${escape(f.label)}" value="${escape(initVal)}">` +
          `${uSpan ? `<span class="sb-unit">${escape(uSpan)}</span>` : ""}</label>`
        );
      })
      .join("") +
    `<button type="button" class="sb-ok" title="Apply (Enter)">✔</button>` +
    `<button type="button" class="sb-cancel" title="Cancel (Esc)">✖</button>`;
  sizeBox.hidden = false;

  const r = area.getBoundingClientRect();
  sizeBox.style.left =
    Math.max(
      4,
      Math.min(r.width - sizeBox.offsetWidth - 8, lastMouse[0] - r.left + 18),
    ) + "px";
  sizeBox.style.top =
    Math.max(
      42,
      Math.min(r.height - sizeBox.offsetHeight - 8, lastMouse[1] - r.top + 18),
    ) + "px";

  const inputs = [...sizeBox.querySelectorAll("input")];
  inputs[0].focus();
  if (key) inputs[0].setSelectionRange(key.length, key.length);
  else inputs[0].select();

  const readVal = (f, inp) => {
    const raw = inp.value.trim();
    if (f.unit === "deg") return parseDimensionExpr(raw.replace(/°$/u, ""), 1);
    if (f.unit === "int") return Math.round(Number(raw));
    return parseDimensionExpr(raw, activeUnit().factor);
  };

  function computeResult() {
    const vals = {};
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const v = readVal(f, inputs[i]);
      if (!Number.isFinite(v)) return null;
      if (f.unit === "len" && (v < 0.1 || v > 100000)) return null;
      if (f.unit === "int" && (v < 3 || v > 64)) return null;
      vals[f.key] = v;
    }

    if (activeTool === "Circle") {
      const rad = vals.d / 2;
      return { end: [a[0] + rad, a[1]], vals };
    }
    if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
      const f = activeTool === "Center Rectangle" ? 2 : 1;
      return { end: [a[0] + (sx * vals.w) / f, a[1] + (sy * vals.h) / f], vals };
    }
    if (["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)) {
      const rad = (vals.ang * Math.PI) / 180;
      const mult = activeTool === "Midpoint Line" ? 0.5 : 1;
      return {
        end: [a[0] + Math.cos(rad) * vals.len * mult, a[1] + Math.sin(rad) * vals.len * mult],
        vals,
      };
    }
    if (activeTool === "Straight Slot" || activeTool === "Centerpoint Straight Slot") {
      if (is2D || step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        const mult = !is2D && activeTool.startsWith("Centerpoint") ? 0.5 : 1;
        return {
          end: [a[0] + Math.cos(rad) * vals.len * mult, a[1] + Math.sin(rad) * vals.len * mult],
          vals,
        };
      }
      const d = Math.max(1e-6, dist(a, b));
      const nx = -(b[1] - a[1]) / d,
        ny = (b[0] - a[0]) / d;
      const side =
        Math.sign((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) || 1;
      return {
        end: [a[0] + nx * side * (vals.w / 2), a[1] + ny * side * (vals.w / 2)],
        vals,
      };
    }
    if (activeTool === "Ellipse") {
      if (step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        return {
          end: [a[0] + Math.cos(rad) * vals.rx, a[1] + Math.sin(rad) * vals.rx],
          vals,
        };
      }
      const d = Math.max(1e-6, dist(a, b));
      const nx = -(b[1] - a[1]) / d,
        ny = (b[0] - a[0]) / d;
      const side =
        Math.sign((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) || 1;
      return { end: [a[0] + nx * side * vals.ry, a[1] + ny * side * vals.ry], vals };
    }
    if (activeTool === "Centerpoint Arc") {
      if (step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        return {
          end: [a[0] + Math.cos(rad) * vals.r, a[1] + Math.sin(rad) * vals.r],
          vals,
        };
      }
      const rArc = dist(a, b);
      const startAng = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const sweep = Math.max(0.5, Math.min(359.5, Math.abs(vals.sweep))) * (Math.PI / 180);
      return {
        end: [a[0] + Math.cos(startAng + sweep) * rArc, a[1] + Math.sin(startAng + sweep) * rArc],
        vals,
      };
    }
    if (activeTool === "Regular Polygon") {
      const rad = vals.d / 2;
      const ang = (curAngDeg * Math.PI) / 180;
      return { end: [a[0] + Math.cos(ang) * rad, a[1] + Math.sin(ang) * rad], vals };
    }
    return null;
  }

  function update(e) {
    // Synchronize Diameter <-> Radius live for Circle
    if (activeTool === "Circle" && e?.target) {
      if (e.target === inputs[0]) {
        const d = parseDimensionExpr(inputs[0].value, activeUnit().factor);
        if (Number.isFinite(d) && d > 0) inputs[1].value = fmtLen(d / 2);
      } else if (e.target === inputs[1]) {
        const rad = parseDimensionExpr(inputs[1].value, activeUnit().factor);
        if (Number.isFinite(rad) && rad > 0) inputs[0].value = fmtLen(rad * 2);
      }
    }
    const res = computeResult();
    if (!res) return null;
    if (is2D) {
      drwCur = res.end;
      renderSheet2d();
    } else {
      draw(res.end);
    }
    return res;
  }

  function confirm() {
    const res = update();
    if (!res)
      return notice("Enter a positive dimension from 0.1 to 100000 mm");
    dismissSize();
    const { end, vals } = res;

    if (is2D) {
      const drw = ensureDrawing();
      if (activeTool === "Circle") {
        drwPts = [];
        addDrawingEntity({
          type: "Circle",
          name: `Circle Ø${vals.d.toFixed(1)}`,
          cx: a[0],
          cy: a[1],
          r: vals.d / 2,
          centerMark: true,
        });
      } else if (activeTool === "Rectangle") {
        drwPts = [];
        addDrawingEntity({
          type: "Rectangle",
          name: "Rectangle" + (drw.entities.length + 1),
          x1: Math.min(a[0], end[0]),
          y1: Math.min(a[1], end[1]),
          x2: Math.max(a[0], end[0]),
          y2: Math.max(a[1], end[1]),
        });
      } else if (activeTool === "Center Rectangle") {
        drwPts = [];
        addDrawingEntity({
          type: "Center Rectangle",
          name: "CenterRect" + (drw.entities.length + 1),
          x1: a[0] - vals.w / 2,
          y1: a[1] - vals.h / 2,
          x2: a[0] + vals.w / 2,
          y2: a[1] + vals.h / 2,
        });
      } else if (["Line", "Hidden Line", "Centerline"].includes(activeTool)) {
        addDrawingEntity({
          type: activeTool,
          name: activeTool + (drw.entities.length + 1),
          points: [a, end],
        });
        drwPts = [end];
      } else if (activeTool === "Straight Slot") {
        drwPts = [];
        addDrawingEntity({
          type: "Straight Slot",
          name: "Slot" + (drw.entities.length + 1),
          p1: a,
          p2: end,
          r: vals.w / 2,
        });
      }
      renderSheet2d();
      return;
    }

    // 3D Sketch confirmation
    if (["Circle", "Rectangle", "Center Rectangle"].includes(activeTool)) {
      points.push(end);
      finish(true);
      return;
    }
    if (activeTool === "Line" || activeTool === "Centerline") {
      lastSnap = null;
      finishLine(a, end, true, true);
      draw(end);
      return;
    }
    if (activeTool === "Midpoint Line") {
      points = [];
      entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const ent = { ...construct("Midpoint Line", [a, end], sk), id: nextEntId(sk) };
        sk.entities.push(ent);
        sk.dimensions.push({
          entityId: ent.id,
          kind: "lineLength",
          orient: "A",
          value: vals.len,
          name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
        });
        sketchSel = [ent.id];
      }, activeTool);
      return;
    }
    if (activeTool === "Regular Polygon") {
      points = [];
      entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const ent = {
          ...construct("Regular Polygon", [a, end], sk, false, vals.sides),
          id: nextEntId(sk),
        };
        sk.entities.push(ent);
        sketchSel = [ent.id];
      });
      return;
    }
    // Multi-step sketchTools (Slot, Ellipse, Centerpoint Arc)
    if (step === 1) {
      points.push(end);
      draw(end);
      updateLiveDimPill(end, false);
      return;
    }
    try {
      const entity = construct(activeTool, [...points, end], activeSketch(), false);
      points = [];
      entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const id = nextEntId(sk);
        sk.entities.push({ ...entity, id });
        if (entity.kind === "slot") {
          sk.dimensions.push(
            {
              entityId: id,
              kind: "slotLength",
              value: dist([entity.x1, entity.y1], [entity.x2, entity.y2]),
              name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
            },
            {
              entityId: id,
              kind: "slotWidth",
              value: entity.r * 2,
              name: "D" + (sk.dimensions.length + 2) + "@" + sk.name,
            },
          );
        } else if (entity.kind === "ellipse") {
          sk.dimensions.push(
            {
              entityId: id,
              kind: "ellipseRadius",
              index: 1,
              orient: "A",
              value: dist(entity.controls[0], entity.controls[1]),
              name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
            },
            {
              entityId: id,
              kind: "ellipseRadius",
              index: 2,
              orient: "A",
              value: dist(entity.controls[0], entity.controls[2]),
              name: "D" + (sk.dimensions.length + 2) + "@" + sk.name,
            },
          );
        } else if (entity.kind === "arc") {
          sk.dimensions.push({
            entityId: id,
            kind: "radius",
            value: dist(a, b),
            name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
          });
        }
        sketchSel = [id];
      }, activeTool);
    } catch (err) {
      notice(err.message);
    }
  }

  sizeBox.oninput = update;
  sizeBox.querySelector(".sb-ok").onclick = confirm;
  sizeBox.querySelector(".sb-cancel").onclick = () => {
    dismissSize();
    if (is2D) renderSheet2d();
    else draw(cur);
  };
  sizeBox.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      dismissSize();
      if (is2D) renderSheet2d();
      else draw(cur);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const idx = inputs.indexOf(e.target);
      if (idx >= 0 && inputs.length > 1) {
        const next = inputs[(idx + (e.shiftKey ? -1 : 1) + inputs.length) % inputs.length];
        next.focus();
        next.select();
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const idx = inputs.indexOf(e.target);
      if (!confirmOnFirstEnter && idx >= 0 && idx < inputs.length - 1) {
        inputs[idx + 1].focus();
        inputs[idx + 1].select();
        return;
      }
      confirm();
    }
  };
  if (key && activeTool === "Circle") {
    const d = parseDimensionExpr(inputs[0].value, activeUnit().factor);
    if (Number.isFinite(d) && d > 0) inputs[1].value = fmtLen(d / 2);
  }
  update();
}

function finish(dimensioned = false) {
  liveDimPill.hidden = true;
  if (tool === "Spline" && points.length >= 2) {
    const entity = construct(tool, points);
    points = [];
    entityPaneDismissed = false;
    return commitSketchMutation((s) => {
      const id = nextEntId(s);
      s.entities.push({ ...entity, id });
      sketchSel = [id];
    }, "Spline");
  }
  if (sketchTools[tool]) return;
  if (points.length < (tool === "Polygon" ? 3 : 2)) return;
  const [a, b] = points;
  if (
    (tool === "Rectangle" || tool === "Center Rectangle") &&
    (Math.abs(a[0] - b[0]) < 0.1 || Math.abs(a[1] - b[1]) < 0.1)
  ) {
    points = [];
    return notice("Choose an opposite corner with non-zero width and height");
  }

  const curTool = tool;
  const curPts = points.slice();
  points = [];
  entityPaneDismissed = false;

  commitSketchMutation((sk) => {
    let ent;
    if (curTool === "Rectangle") {
      ent = {
        id: nextEntId(sk),
        kind: "rect",
        centered: false,
        x1: Math.min(a[0], b[0]),
        y1: Math.min(a[1], b[1]),
        x2: Math.max(a[0], b[0]),
        y2: Math.max(a[1], b[1]),
        fillets: [0, 0, 0, 0],
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true, right:b[0]<a[0], top:b[1]<a[1] });
      }
    } else if (curTool === "Center Rectangle") {
      const dx = Math.abs(b[0] - a[0]),
        dy = Math.abs(b[1] - a[1]);
      ent = {
        id: nextEntId(sk),
        kind: "rect",
        centered: true,
        x1: a[0] - dx,
        y1: a[1] - dy,
        x2: a[0] + dx,
        y2: a[1] + dy,
        fillets: [0, 0, 0, 0],
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
      }
    } else if (curTool === "Circle") {
      ent = {
        id: nextEntId(sk),
        kind: "circle",
        cx: a[0],
        cy: a[1],
        r: dist(a,b),
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
      }
    } else if (curTool === "Polygon") {
      ent = {
        id: nextEntId(sk),
        kind: "polygon",
        points: curPts,
      };
    }
    if (ent) {
      sk.entities.push(ent);
      if (dimensioned) {
        const dims =
          curTool === "Circle"
            ? [["diameter", 2 * ent.r]]
            : [
                ["rectWidth", ent.x2 - ent.x1],
                ["rectHeight", ent.y2 - ent.y1],
              ];
        for (const [kind, value] of dims)
          sk.dimensions.push({
            entityId: ent.id,
            kind,
            value,
            name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
          });
      }
      sketchSel = [ent.id];
    }
  }, curTool);
  // STAY IN EDIT SKETCH MODE (just like authentic SolidWorks 2014!)
  // User can immediately add holes, centerlines, Smart Dimensions, or click Extruded Boss/Base!
}

// ============================================================================
// GEOMETRY HELPERS & OPERATIONS
// ============================================================================
const bounds = (f) =>
  new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
const size = (f) => bounds(f).getSize(new T.Vector3());
const move = (f, k, d) => {
  f[k] = (f[k] || 0) + d;
  f.ops?.forEach((o) => move(o.item, k, d));
};

function add(f) {
  change(() => {
    rollbackIdx = null;
    sel = doc.items.push(f) - 1;
  }, true);
}

function removeItem(index) {
  doc.items.splice(index, 1);
  for (const sensor of doc.measureSensors || []) {
    for (const ref of sensor.refs) {
      if (ref.index === index) ref.index = -1;
      if (ref.index > index) ref.index--;
    }
  }
  if (doc.sectionView) {
    doc.sectionView.excluded = doc.sectionView.excluded
      .filter(i => i !== index)
      .map(i => i > index ? i - 1 : i);
  }
}

function combine(target, source, cut, profile = doc.items[source]) {
  change(() => {
    const f = doc.items[target];
    const item = typeof profile === "function" ? profile() : profile;
    (f.ops ??= []).push({ item, cut });
    removeItem(source);
    sel = doc.items.indexOf(f);
  }, true);
}

// ============================================================================
// POINTER INTERACTION ON 3D CANVAS (SELECTION, ZOOM-TO-AREA, COORDS, CONTEXT)
// ============================================================================
let pickSheetEdge = null;
let downPos = null,
  selectedFace = null,
  hovering = null,
  faceMark = null,
  hoverMark = null;
let pendingFeature = "",
  pickingPlane = false,
  selectedPlane = false,
  sketchSupport = null;
let sketchStart = null,
  sketchPan = null,
  panX = 0,
  panY = 0,
  supportSnaps = [],
  depthHandle = null;
const faceBar = $("#face-bar"),
  planeChooser = $("#plane-chooser");
function removeMark(group) {
  if (!group) return;
  scene.remove(group);
  group.children.forEach((o) => {
    o.geometry.dispose();
    o.material.dispose();
  });
}
function clearHover() {
  removeMark(hoverMark);
  hoverMark = null;
  hovering = null;
}
function clearFace() {
  clearHover();
  removeMark(faceMark);
  faceMark = null;
  selectedFace = null;
  faceBar.hidden = true;
}
function editSection() {
  if (inSketchMode)
    return notice("Exit the sketch before creating a section view.");
  if (!model.children.some((o) => o.isMesh))
    return notice("Open a part or assembly to use Section View.");
  const face = selectedFace?.support;
  clearFace();
  const next = structuredClone(doc.sectionView || newSection());
  next.active = true;
  const first = next.planes[0];
  if (face) Object.assign(first, { ref: 3, face: face.matrix, offset: 0 });
  else if (selectedPlane?.matrix && !sectionState.active) {
    Object.assign(first, { ref: 3, face: selectedPlane.matrix, offset: 0 });
    selectedPlane = false;
  } else if (selectedPlane && !sectionState.active) {
    const ref = ["Front", "Top", "Right"].indexOf(plane);
    Object.assign(first, { ref: Math.max(0, ref), offset: planeOffset });
    selectedPlane = false;
  } else if (!doc.sectionView) {
    first.offset = initialOffset(new T.Box3().setFromObject(model), first.ref);
  }
  openPropertyManager(
    "Section View",
    [],
    () =>
      change(() => {
        doc.sectionView = next;
      }),
    {
      onCleanup() {
        sectionEditor?.dispose();
        sectionEditor = null;
        sectionState = doc.sectionView || newSection();
        sectionLayer.update(sectionState);
        render();
      },
    },
  );
  sectionState = next;
  sectionEditor = sectionEditorControls({
    panel: propForm.querySelector(".pm-body"),
    svg: $("#section-gizmo"),
    camera,
    model,
    state: next,
    items: doc.items,
    unit: activeUnit(),
    ico,
    escape,
    preview(index, show) {
      const info = sectionLayer.update(next, index, show);
      render();
      return info;
    },
  });
  ui();
}

function pick(e, objects = model.children) {
  const r = canvas.getBoundingClientRect(),
    ray = new T.Raycaster();
  ray.params.Line.threshold = 4 / camera.zoom;
  ray.setFromCamera(
    {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: 1 - ((e.clientY - r.top) / r.height) * 2,
    },
    camera,
  );
  const hit = ray
    .intersectObjects(objects, false)
    .find(sectionLayer.visibleAt);
  if (hit && sectionLayer.capBefore(ray, hit.distance)) return {ray};
  if (hit) hit.rayDirection = ray.ray.direction;
  return { hit, ray };
}
// Keep the unmodified source pickable while the PropertyManager draws its preview.
function setReferencePicker(callback, treePick = false) {
  clearHover();
  solidSelection = callback && {
    tree: treePick && ((index, ref) => {
      try { callback(ref || { item: doc.items[index] }); }
      catch (error) { notice(error.message); }
    }),
    move(e) {
      if (e) return hover(e);
      clearHover();
      render();
    },
    select(e, tolerance) {
      const { hit, ray } = pick(e);
      clearHover();
      render();
      if (!hit) return notice("Pick geometry on the model.");
      const patch = facePatch(hit);
      const ref = {
        hit, patch, item: doc.items[hit.object.userData.id],
        support: supportFromHit(hit, patch),
        get vertex() {
          if (!patch) return;
          let best, limit = tolerance / camera.zoom;
          for (const { a, b } of patch.boundary)
            for (const p of [a, b]) {
              const d = ray.ray.distanceToPoint(p);
              if (d < limit) [best, limit] = [p, d];
            }
          return best;
        },
        get edge() {
          if (!patch) return;
          const { bySegment } = blendTargets(hit.object.geometry);
          let best, limit = (tolerance / camera.zoom) ** 2;
          for (const edge of patch.boundary) {
            const d = ray.ray.distanceSqToSegment(edge.a, edge.b);
            if (d <= limit && bySegment.has(edge)) {
              limit = d;
              best = bySegment.get(edge);
            }
          }
          return best;
        },
      };
      try { callback(ref); } catch (error) { notice(error.message); }
    },
  };
  if (propOpen && expandedNodes.has("flyout")) renderFlyoutTree();
}

function hover(e) {
  const { hit, ray } = pick(e);
  const p =
    hit?.point ||
    ray.ray.intersectPlane(
      new T.Plane().setFromNormalAndCoplanarPoint(
        ray.ray.direction,
        orbit.target,
      ),
      new T.Vector3(),
    );
  if (p)
    $("#coords").textContent = ["X", "Y", "Z"]
      .map((n, i) => n + ": " + fmtLen(p.getComponent(i)))
      .join("  ");
  const patch = facePatch(hit);
  if (patch === hovering || (patch === selectedFace?.patch && !hoverMark))
    return;
  clearHover();
  if (patch && patch !== selectedFace?.patch) {
    hovering = patch;
    hoverMark = faceOverlay(
      hit,
      patch,
      false,
      sectionLayer.planesFor(hit.object),
    );
    hoverMark.traverse(o => { if (o.material) o.material.clipIntersection = sectionState.zonal; });
    scene.add(hoverMark);
  }
  render();
}
function presentFace(e, hit, patch) {
  clearFace();
  selectedPlane = false;
  sel = hit?.object.userData.id ?? -1;
  const support = patch && !exploded ? supportFromHit(hit, patch) : null;
  if (patch) {
    selectedFace = { patch, support, point: hit.point, object: hit.object, faceIndex: hit.faceIndex };
    faceMark = faceOverlay(
      hit,
      patch,
      true,
      sectionLayer.planesFor(hit.object),
    );
    faceMark.traverse(o => { if (o.material) o.material.clipIntersection = sectionState.zonal; });
    scene.add(faceMark);
  }
  for (const o of model.children) {
    const on = !patch && o.userData.id === sel;
    o.material.color?.set(on && !o.isMesh ? "#5ca8f8" : o.userData.baseColor);
    if (o.children[0]?.isLineSegments && !o.children[0].material.isLineDashedMaterial)
      o.children[0].material.color.set(on ? 0x004ec4 : 0x1d252e);
  }
  ui();
  render();
  if (!patch) return;
  const u = activeUnit();
  notice(
    (patch.curved ? "Curved face" : "Planar face") +
      " · " +
      item().name +
      " · " +
      (patch.area * u.factor ** 2).toFixed(2) +
      " " +
      u.len +
      "²" +
      (!support ? " · Select a flat face or reference plane for a sketch" : ""),
  );
  if (e.button !== 0 || pickingPlane) return;
  faceBar.innerHTML = renderButtons(
    support
      ? "Face Sketch:Sketch,NormalTo,|,Extruded Boss/Base,Extruded Cut,Hole Wizard,|,Edit Feature,Hide/Show,Edit Material,Appearance"
      : "Edit Feature,Hide/Show,Edit Material,Appearance",
    "icon",
  );
  for (const b of faceBar.querySelectorAll("button")) {
    if (b.dataset.act === "Face Sketch") b.title = "Sketch on selected face";
    if (b.dataset.act === "NormalTo") b.title = "Normal To (Ctrl+8)";
    b.setAttribute("aria-label", b.title);
  }
  faceBar.hidden = false;
  faceBar.style.left =
    Math.max(
      4,
      Math.min(e.offsetX + 12, area.clientWidth - faceBar.offsetWidth - 36),
    ) + "px";
  faceBar.style.top = Math.max(40, e.offsetY - 42) + "px";
}
function start3dSketch(edited) {
  clearFace();
  sketch3dCommand({
    ...assemblyApp(), canvas, layer: sketch3dLayer,
    setSpacePicker(fn) {
      clearHover();
      solidSelection = {
        move(e) { fn.move(e, e ? pickRadius(e) : 0); },
        select(e, tolerance) {
          // A model corner under the pointer takes the point.
          let vertex;
          const { hit, ray } = pick(e), patch = hit && hit.object.isMesh && facePatch(hit);
          let limit = tolerance / camera.zoom;
          for (const edge of patch?.boundary || [])
            for (const p of [edge.a, edge.b]) {
              const d = ray.ray.distanceToPoint(p);
              if (d < limit) [vertex, limit] = [p, d];
            }
          fn.select(e, tolerance, vertex);
        },
      };
    },
  }, edited, nextFeatureName("3DSketch"));
}
function selectSourceBody(command, solids) {
  const targets = solids.map(o => doc.items[o.userData.id]);
  const start = (item, hit, patch) => {
    if (!targets.includes(item)) return notice("Select a visible solid body.");
    closePropertyManager();
    clearFace();
    sel = doc.items.indexOf(item);
    if (hit?.object) presentFace({}, hit, patch);
    act(command);
  };
  openPropertyManager(command, [{
    title: "Body selection",
    fields: { body: { label: "Body", options: ["Select a body", ...targets.map(f => f.name)], value: 0 } },
  }], v => start(targets[v.body - 1]), {
    icon: command,
    info: "Pick a body in the graphics area or flyout tree to continue.",
    onPreview(v) { propForm.querySelector(".pm-ok").disabled = !v.body; },
    onCleanup() { setReferencePicker(null); },
  });
  setReferencePicker(({item,hit,patch}) => start(item, hit, patch), true);
}

function useExistingProfile(index) {
  const feature = pendingFeature;
  stopPicking();
  pendingFeature = "";
  clearFace();
  sel = index;
  act(feature);
}

function chooseSupport(feature = "") {
  if (inSketchMode || propOpen) return;
  if (selectedFace?.support || selectedPlane) {
    enterSketchMode();
    pendingFeature = feature;
    return;
  }
  pickingPlane = true;
  pendingFeature = feature;
  planeChooser.hidden = false;
  planeChooser.innerHTML =
    "<b>" +
    escape(feature || "Sketch") +
    (feature ? "</b><span>Pick a sketch, plane or planar face</span>" :
      "</b><span>Select a plane or planar face</span>") +
    renderButtons("Front:Front,Top:Top,Right:Right,Cancel Sketch:X");
  if (!model.children.length) fit("Isometric");
  rebuildHelpers();
  render();
  notice("Select a reference plane or click a flat face in the graphics area.");
}
function stopPicking() {
  if (!pickingPlane) return;
  pickingPlane = false;
  planeChooser.hidden = true;
  rebuildHelpers();
  render();
}
function normalView(support) {
  const frame = new T.Matrix4().fromArray(support.matrix);
  const z = new T.Vector3().setFromMatrixColumn(frame, 2);
  orbit.target.setFromMatrixPosition(frame);
  const distance = Math.max(1200, new T.Box3().setFromObject(model).getSize(new T.Vector3()).length() * 1.1);
  camera.far = Math.max(20000, 3 * distance);
  camera.position.copy(orbit.target).addScaledVector(z, distance);
  camera.quaternion.setFromRotationMatrix(frame);
  camera.updateMatrixWorld();
  camera.zoom = Math.min(
    (0.68 * area.clientWidth) / Math.max(0.01, support.size[0]),
    (0.68 * area.clientHeight) / Math.max(0.01, support.size[1]),
  );
  camera.updateProjectionMatrix();
  view = "Normal To";
  render();
}
function normalTo() {
  if (selectedPlane?.matrix) return normalView(selectedPlane);
  if (!selectedFace?.support) return fit(plane);
  pushViewHistory();
  normalView(selectedFace.support);
}
function pickPlane(name) {
  if (propOpen || inSketchMode) return;
  const custom = (doc.planes || []).find((p) => p.name === name);
  const pending = pendingFeature;
  presentFace({}, null, null);
  plane = custom?.base || name;
  planeOffset = custom?.support ? 0 : custom?.offset || 0;
  const frame = custom && profileFrame({ plane: custom.base, planeOffset: custom.offset, support: custom.support });
  selectedPlane = custom
    ? { matrix: frame.toArray(), size: custom.support?.size || [100, 100], loops: [], planeName: custom.name }
    : true;
  if (custom) planeOffset = 0;
  if (pickingPlane) {
    stopPicking();
    enterSketchMode();
    pendingFeature = pending;
  } else {
    if (custom) normalView(selectedPlane);
    else fit(plane);
    tree();
    notice(name + " Plane selected · Select Sketch to begin");
  }
}
let lastMiddleClick = -Infinity,
  hoverRequest = 0;
// Track the primary mouse/trackpad button before Measure handles clicks.
// OrbitControls retains middle-button navigation and native touch gestures.
// The left button selects, as on the desktop, unless Rotate View is on. Alt
// turns the view at any time for a trackpad without a middle button.
let leftRotates = localStorage.getItem("leftRotates") === "1",
  boxed = [];
function boxSelect(from, to) {
  const crossing = to.x < from.x, rect = canvas.getBoundingClientRect();
  const [lo, hi] = [[Math.min(from.x, to.x), Math.min(from.y, to.y)], [Math.max(from.x, to.x), Math.max(from.y, to.y)]];
  const v = new T.Vector3(), ids = [];
  for (const o of model.children) {
    const id = o.userData.id, pos = o.geometry?.attributes.position;
    if (!o.visible || !pos || !doc.items[id]) continue;
    let inside = 0, a = [Infinity, Infinity], b = [-Infinity, -Infinity];
    const step = Math.max(1, Math.floor(pos.count / 20000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(camera);
      const p = [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
      for (const k of [0, 1]) { a[k] = Math.min(a[k], p[k]); b[k] = Math.max(b[k], p[k]); }
      if (p.every((x, k) => x >= lo[k] && x <= hi[k])) inside++;
    }
    const whole = [0, 1].every((k) => a[k] >= lo[k] && b[k] <= hi[k]);
    let hit = whole || (crossing && inside);
    if (!hit && crossing && a.every((x, k) => x < hi[k]) && b.every((x, k) => x > lo[k]))
      // The window can lie within one large face, with no corner inside it.
      hit = [[0.5, 0.5], [0, 0], [0, 1], [1, 0], [1, 1]].some(([s, t]) =>
        rayAt({ clientX: lo[0] + s * (hi[0] - lo[0]), clientY: lo[1] + t * (hi[1] - lo[1]) }).intersectObject(o, false).length);
    if (hit && !ids.includes(id)) ids.push(id);
  }
  clearFace();
  selectedPlane = false;
  sel = ids.at(-1) ?? -1;
  rebuild();
  boxed = ids.length > 1 ? ids : [];
  for (const o of model.children)
    if (boxed.includes(o.userData.id) && o.children[0]?.isLineSegments) o.children[0].material.color?.set(0x004ec4);
  if (boxed.length) document.querySelectorAll("#tree [data-item-idx]").forEach((row) => { if (boxed.includes(+row.dataset.itemIdx)) row.classList.add("active"); });
  render();
  notice(ids.length ? (ids.length > 1 ? ids.length + " bodies selected" : doc.items[sel].name + " selected")
    : "Nothing selected · To rotate, drag with the middle button, hold Alt while dragging, or turn on Rotate View");
}
const boxMark = document.createElement("div");
boxMark.className = "select-box";
boxMark.hidden = true;
canvas.parentElement.append(boxMark);

let leftDrag = null,
  componentMove = null;
const rayAt = (e) => {
  const box = canvas.getBoundingClientRect();
  const ray = new T.Raycaster();
  ray.setFromCamera(new T.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
  return ray;
};
// In an assembly a drag on a free component moves it, and a right drag turns it.
function startComponentDrag(e, turn) {
  if (doc.docType !== "Assembly" || exploded || propOpen || measuring || sectionState.active || motionStudy.isOpen) return null;
  const hit = rayAt(e).intersectObjects(model.children.filter((o) => o.isMesh && o.visible), false)[0];
  return hit ? assembly.componentDrag(assemblyApp(), hit, turn) : null;
}
let rightDrag = null;
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse" || e.button !== 2 || inSketchMode || isDrawingDoc()) return;
  const drag = startComponentDrag(e, true);
  if (!drag) return;
  rightDrag = { drag, x: e.clientX, y: e.clientY, moved: false };
  e.stopImmediatePropagation();
  canvas.setPointerCapture(e.pointerId);
}, true);
canvas.addEventListener("pointermove", (e) => {
  if (!rightDrag) return;
  const dx = e.clientX - rightDrag.x, dy = e.clientY - rightDrag.y;
  if (!rightDrag.moved && Math.hypot(dx, dy) <= 4) return;
  Object.assign(rightDrag, { moved: true, x: e.clientX, y: e.clientY });
  rightDrag.drag.move(rayAt(e), dx, dy);
  e.stopImmediatePropagation();
}, true);
let skipMenu = false;
for (const event of ["pointerup", "pointercancel"])
  canvas.addEventListener(event, (e) => {
    if (!rightDrag) return;
    const { drag, moved } = rightDrag;
    rightDrag = null;
    skipMenu = moved;
    drag.end(event === "pointercancel");
    if (moved) e.stopImmediatePropagation();
  }, true);
canvas.addEventListener("contextmenu", (e) => {
  if (!skipMenu) return;
  skipMenu = false;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
canvas.addEventListener("pointerdown", (e) => {
  if (e.button === 1) orbit.mouseButtons.MIDDLE = e.shiftKey ? T.MOUSE.DOLLY : T.MOUSE.ROTATE;
  if (e.pointerType !== "mouse" || e.button !== 0 || zoomAreaActive ||
      !orbit.enabled || inSketchMode || isDrawingDoc()) return;
  leftDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { x: e.clientX, y: e.clientY }, rotating: false };
}, true);
canvas.addEventListener("pointermove", (e) => {
  if (leftDrag?.id !== e.pointerId || !(e.buttons & 1)) return;
  const dx = e.clientX - leftDrag.x, dy = e.clientY - leftDrag.y;
  if (!leftDrag.rotating) {
    if (Math.hypot(dx, dy) <= 4) return;
    leftDrag.rotating = true;
    downPos = null;
    componentMove = startComponentDrag({ clientX: leftDrag.x, clientY: leftDrag.y });
    if (componentMove) canvas.style.cursor = "move";
  }
  if (componentMove) {
    componentMove.move(rayAt(e));
    return e.stopImmediatePropagation();
  }
  if (leftDrag.boxing || !(leftDrag.orbiting || leftRotates || e.altKey)) {
    leftDrag.boxing = true;
    leftDrag.to = { x: e.clientX, y: e.clientY };
    const r = canvas.parentElement.getBoundingClientRect(), { from, to } = leftDrag;
    boxMark.hidden = false;
    boxMark.classList.toggle("crossing", to.x < from.x);
    Object.assign(boxMark.style, { left: Math.min(from.x, to.x) - r.left + "px", top: Math.min(from.y, to.y) - r.top + "px", width: Math.abs(dx) + "px", height: Math.abs(dy) + "px" });
    return e.stopImmediatePropagation();
  }
  if (!leftDrag.orbiting) {
    leftDrag.orbiting = true;
    beginOrbit();
    canvas.style.cursor = "grabbing";
  }
  leftDrag.x = e.clientX;
  leftDrag.y = e.clientY;
  const radians = 2 * Math.PI * orbit.rotateSpeed / canvas.clientHeight;
  if (dx) orbit.rotateLeft(dx * radians);
  if (dy) orbit.rotateUp(dy * radians);
  e.stopImmediatePropagation();
}, true);
function endLeftDrag(e) {
  if (leftDrag?.id !== e.pointerId) return;
  if (componentMove) {
    const drag = componentMove;
    componentMove = null;
    drag.end(e.type === "pointercancel");
  }
  if (leftDrag?.rotating) {
    canvas.style.cursor = "";
    if (measuring && e.type === "pointerup") e.stopImmediatePropagation();
  }
  const { boxing, from, to } = leftDrag;
  leftDrag = null;
  boxMark.hidden = true;
  if (boxing && e.type === "pointerup" && !propOpen && !measuring && !pickingPlane && !sectionState.active && !motionStudy.isOpen) boxSelect(from, to);
}
for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
  canvas.addEventListener(event, endLeftDrag, true);

canvas.onpointerdown = (e) => {
  faceBar.hidden = true;
  cancelAnimationFrame(hoverRequest);
  if (hoverMark) {
    clearHover();
    render();
  }
  if (e.button === 1) {
    e.preventDefault();
    if (e.timeStamp - lastMiddleClick < 350) fit();
    lastMiddleClick = e.timeStamp;
  }
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  if (zoomAreaActive) {
    zoomStart = [e.offsetX, e.offsetY];
    zoomBox.hidden = false;
    Object.assign(zoomBox.style, {
      left: e.offsetX + "px",
      top: e.offsetY + "px",
      width: "0px",
      height: "0px",
    });
    return;
  }
  downPos = [e.clientX, e.clientY];
};
canvas.onpointermove = (e) => {
  if (zoomStart) {
    Object.assign(zoomBox.style, {
      left: Math.min(zoomStart[0], e.offsetX) + "px",
      top: Math.min(zoomStart[1], e.offsetY) + "px",
      width: Math.abs(e.offsetX - zoomStart[0]) + "px",
      height: Math.abs(e.offsetY - zoomStart[1]) + "px",
    });
    return;
  }
  if (solidSelection && !e.buttons) {
    cancelAnimationFrame(hoverRequest);
    hoverRequest = requestAnimationFrame(() => solidSelection?.move(e, pickRadius(e)));
    return;
  }
  if (e.buttons || propOpen || !startupPicker.hidden) return;
  cancelAnimationFrame(hoverRequest);
  hoverRequest = requestAnimationFrame(() => {
    if (!inSketchMode && !propOpen) hover(e);
  });
};
canvas.onpointerleave = () => {
  solidSelection?.move(null);
  cancelAnimationFrame(hoverRequest);
  if (hoverMark) {
    clearHover();
    render();
  }
};
canvas.onpointerup = (e) => {
  if (e.button !== 0) return;
  if (zoomStart) {
    const [vw, vh] = dims();
    const bw = Math.abs(e.offsetX - zoomStart[0]),
      bh = Math.abs(e.offsetY - zoomStart[1]);
    if (bw > 10 && bh > 10) {
      pushViewHistory();
      const shift = new T.Vector3(
        (e.offsetX + zoomStart[0] - vw) / 2,
        (vh - e.offsetY - zoomStart[1]) / 2,
        0,
      )
        .divideScalar(camera.zoom)
        .applyQuaternion(camera.quaternion);
      orbit.target.add(shift);
      camera.position.add(shift);
      camera.zoom = T.MathUtils.clamp(
        camera.zoom * Math.min(vw / bw, vh / bh) * 0.9,
        0.02,
        1000,
      );
      camera.updateProjectionMatrix();
      render();
    }
    zoomBox.hidden = true;
    zoomAreaActive = false;
    zoomStart = null;
    ui();
    return;
  }
  if (sectionEditor && downPos) {
    const [x, y] = downPos;
    downPos = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
    const {hit} = pick(e);
    const face = supportFromHit(hit, facePatch(hit));
    if (face) sectionEditor.setFace(face.matrix);
    else notice("Select a flat face or choose a plane in the Section View panel.");
    return;
  }
  if (solidSelection && downPos) {
    const [x, y] = downPos;
    downPos = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
    cancelAnimationFrame(hoverRequest);
    return solidSelection.select(e, pickRadius(e));
  }
  if (pickSheetEdge && downPos) {
    const [x, y] = downPos;
    downPos = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
    const { ray } = pick(e);
    const [hit] = ray.intersectObjects(previewGroup.children, false);
    if (hit) pickSheetEdge(hit.point);
    return;
  }
  if (
    !downPos ||
    propOpen ||
    Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 4
  )
    return;
  downPos = null;
  const { hit, ray } = pick(e);
  const patch = facePatch(hit);
  if (pickingPlane && pendingFeature && hit && line(doc.items[hit.object.userData.id]))
    return useExistingProfile(hit.object.userData.id);
  if (pickingPlane && !hit) {
    const planeHit = ray
      .intersectObjects(helpers.children, true)
      .find((h) => h.object.userData.plane);
    if (planeHit) return pickPlane(planeHit.object.userData.plane);
  }
  presentFace(e, hit, patch);
  if (pickingPlane && selectedFace?.support) {
    const pending = pendingFeature;
    stopPicking();
    chooseSupport(pending);
  }
};
canvas.ondblclick = () => {
  if (item() && !pickingPlane && !propOpen) act("Edit Feature");
};
canvas.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (propOpen) return;
  const { hit } = pick(e);
  presentFace(e, hit, facePatch(hit));
  showContextMenu(e);
});
// ============================================================================
// STANDALONE 2D ENGINEERING DRAWING (.SLDDRW) INTERACTION CONTROLLER
// ============================================================================
const DRW_TOOLS = [
  "Line",
  "Hidden Line",
  "Centerline",
  "Rectangle",
  "Center Rectangle",
  "Circle",
  "3 Point Arc",
  "Straight Slot",
  "Polygon",
  "Area Hatch",
  "Trim Entities",
  "Smart Dimension",
  "Note",
  "Balloon",
  "Center Mark",
  "Datum Feature",
  ...sheetViews.sheetTools,
];
let sheetPending = null,
  sheetState = "";
// The bodies of another configuration, built beside the open one.
function configMeshes(name) {
  const copy = structuredClone(doc);
  if (name !== activeConfiguration(copy)) {
    if (!configList(copy).some((c) => c.name === name)) throw Error(`The configuration ${name} of an alternate position no longer exists.`);
    switchConfiguration(copy, name, (f) => featureId(copy, f));
  }
  return copy.items.flatMap((f, i) => {
    if (f.hidden || line(f) || isSurface(f)) return [];
    const mesh = new T.Mesh(evaluate(f).geometry);
    mesh.userData.id = i;
    return [mesh];
  });
}
// Save a moved component as a new configuration and return to the open one.
function newPosition(name, parts, move, turn) {
  const indices = parts.map((f) => doc.items.indexOf(f)), home = activeConfiguration(doc);
  const copy = structuredClone(doc), id = (f) => featureId(copy, f);
  addConfiguration(copy, name, "", id);
  const before = JSON.stringify(copy);
  const box = new T.Box3();
  for (const o of model.children) if (indices.includes(o.userData.id)) box.union(new T.Box3().setFromObject(o));
  const c = box.getCenter(new T.Vector3()), rad = turn.map(T.MathUtils.degToRad);
  const delta = new T.Matrix4().makeTranslation(...c.clone().add(new T.Vector3(...move)))
    .multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rad, "ZYX"))).multiply(new T.Matrix4().makeTranslation(...c.negate()));
  for (const i of indices) place(copy.items[i], delta);
  settleMates(copy, { pinned: placedByHand(before, copy) });
  if (copy.mates?.some((m) => m.error)) throw Error("The mates do not allow this position. Try another component or move.");
  switchConfiguration(copy, home, id);
  change(() => {
    doc.configurations = copy.configurations;
    doc.lastFeatureId = copy.lastFeatureId;
    copy.items.forEach((f, i) => { if (f.cadId) doc.items[i].cadId = f.cadId; });
  });
}
function showSheet(i) {
  openSheet(ensureDrawing(), i);
  drwSel = -1;
  drwTool = "";
  drwPts = [];
  sheetState = "";
  autosave();
  ui();
  fitSheet2d();
}
function sheetAction(action, i) {
  if (propOpen) return notice("Finish or cancel the current command first.");
  const drw = ensureDrawing();
  if (!action) return i === (drw.active || 0) ? undefined : showSheet(i);
  if (action === "rename")
    return openPropertyManager("Rename Sheet", [{ title: "Sheet", fields: { name: { label: "Name", value: sheetName(drw, i) } } }],
      (v) => runSheet(() => { renameSheet(structuredClone(ensureDrawing()), i, v.name); change(() => renameSheet(ensureDrawing(), i, v.name)); }), { icon: "Sheet Format" });
  runSheet(() => {
    const run = { add: (d) => addSheet(d, createDefaultDrawing(d.format)), copy: (d) => copySheet(d, i), delete: (d) => deleteSheet(d, i), left: (d) => moveSheet(d, i, -1), right: (d) => moveSheet(d, i, 1) }[action];
    run(structuredClone(drw));
    change(() => run(ensureDrawing()));
    showSheet(ensureDrawing().active || 0);
  });
}
// Sheets that are not open may be out of date.
function refreshAllSheets() {
  refreshDrawing();
  const drw = ensureDrawing();
  sheetsOf(drw).forEach((s, i) => { if (i !== (drw.active || 0)) sheetViews.refreshSheet(sheetApp(s)); });
}
function sheetApp(drw = ensureDrawing()) {
  return {
    doc, drw, pending: sheetPending, unit: activeUnit(), tol: drwCam.w * 0.007, notice,
    format: SHEET_FORMATS[drw.format] || SHEET_FORMATS["A3 (ISO)"],
    meshes: () => model.children.filter((o) => o.isMesh && o.visible),
    configMeshes, newPosition,
    commit(run) {
      change(run);
      renderSheet2d();
    },
    add: addDrawingEntity,
    panel(title, groups, done, opts) {
      // Drawing text may be left empty.
      for (const g of groups) for (const f of Object.values(g.fields)) f.optional = typeof f.value === "string";
      openPropertyManager(title, groups, done, opts);
    },
    start(tool, pending) {
      sheetPending = pending;
      drwTool = tool;
      drwPts = [];
      drwSel = -1;
      ui();
      notice(sheetViews.sheetPrompts[tool]);
    },
    finish() {
      sheetPending = null;
      drwTool = "";
    },
  };
}
// Bring the views up to date when the model changed since the last time.
function refreshDrawing(force) {
  const drw = ensureDrawing();
  if (!drw.entities.some((e) => e.type === "Model View" || e.linked)) return;
  const signature = JSON.stringify([doc.items, drw.scale, doc.configurations]);
  if (signature === sheetState && !force) return;
  sheetState = signature;
  const problems = sheetViews.refreshSheet(sheetApp());
  if (problems.length) notice(problems[0]);
}

function createNewDocument(docType, name, sheetFormat = "A3 (ISO)") {
  const fresh = blankDocument(docType, name || nextName(docType), sheetFormat);
  fresh.units = doc.units || "MMGS";
  openDesign(fresh);
}

function fitSheet2d() {
  const drw = ensureDrawing();
  const fmt = SHEET_FORMATS[drw.format] || SHEET_FORMATS["A3 (ISO)"];
  const [vw, vh] = dims();
  const aspect = vw / Math.max(vh, 1);
  const pad = 22;
  const needW = fmt.w + pad * 2;
  const needH = fmt.h + pad * 2;
  if (needW / needH > aspect) {
    drwCam.w = needW;
    drwCam.h = needW / aspect;
  } else {
    drwCam.h = needH;
    drwCam.w = needH * aspect;
  }
  drwCam.x = (fmt.w - drwCam.w) / 2;
  drwCam.y = (fmt.h - drwCam.h) / 2;
  refreshDrawing();
  renderSheet2d();
}

function renderSheet2d() {
  if (!isDrawingDoc()) return;
  const u = activeUnit();
  updatePlacementButton();
  const preview = !modifyDimEl.hidden
    ? ""
    : drwTool === "Smart Dimension"
      ? sheetPreview(
          sheetSketch(ensureDrawing().entities, false, true),
          sheetRefs,
          drwCur,
          doc.units,
          sheetShift,
          drwCam.w * 0.007,
        )
      : (drwTool && sheetViews.sheetPreviewView(sheetApp(), drwTool, drwPts, drwCur)) || previewMarkup(drwTool, drwPts, drwCur, u.factor, u.len);
  const visibleDoc = sheetPreviewItems
    ? { ...doc, drawing: { ...doc.drawing, entities: sheetPreviewItems } }
    : doc;
  const { inner } = renderSheetSvgContent(visibleDoc, {
    selId: drwSel,
    preview,
  });
  sheet2d.classList.toggle("drawing-tool", !!drwTool);
  sheet2d.setAttribute(
    "viewBox",
    `${drwCam.x.toFixed(2)} ${drwCam.y.toFixed(2)} ${drwCam.w.toFixed(2)} ${drwCam.h.toFixed(2)}`,
  );
  sheet2d.innerHTML = `<g class="paper-shadow">${inner}</g>`;
  measuring?.render();
}

function sheetPointFromEvent(e) {
  const rect = sheet2d.getBoundingClientRect();
  let x = drwCam.x + ((e.clientX - rect.left) / Math.max(rect.width, 1)) * drwCam.w;
  let y = drwCam.y + ((e.clientY - rect.top) / Math.max(rect.height, 1)) * drwCam.h;

  if (drwTool === "Smart Dimension") {
    sheetShift = e.shiftKey;
    return [x, y];
  }
  // Snap to existing entity vertices/centers first
  const drw = ensureDrawing();
  const snapPts = collectSnapPoints(drw.entities || []);
  const tol = Math.max(2.5, drwCam.w * 0.008);
  let snapped = false;
  for (const sp of snapPts) {
    if (Math.hypot(sp[0] - x, sp[1] - y) <= tol) {
      x = sp[0];
      y = sp[1];
      snapped = true;
      break;
    }
  }
  // A cutting line lines up with hole centers and the middle of the view.
  if (!snapped && drwTool === "Section View" && drwPts.length < 2) {
    for (const v of drw.entities) {
      if (v.type !== "Model View" || !v.lines || x < v.x - 30 || x > v.x + v.w + 30 || y < v.y - 30 || y > v.y + v.h + 30) continue;
      for (const [cx, cy] of [...v.circles.map((c) => [v.x + c.x, v.y + c.y]), midOf(v)]) {
        if (Math.abs(x - cx) < tol * 0.7) [x, snapped] = [cx, true];
        else if (Math.abs(y - cy) < tol * 0.7) [y, snapped] = [cy, true];
        if (snapped) break;
      }
      if (snapped) break;
    }
  }
  // H/V inference from last point
  if (!snapped && drwPts.length) {
    const last = drwPts[drwPts.length - 1];
    if (Math.abs(y - last[1]) < tol * 0.7) y = last[1];
    if (Math.abs(x - last[0]) < tol * 0.7) x = last[0];
  }
  if (!snapped && snap) {
    x = Math.round(x / 5) * 5;
    y = Math.round(y / 5) * 5;
  } else if (!snapped) {
    x = Math.round(x * 2) / 2;
    y = Math.round(y * 2) / 2;
  }
  return [x, y];
}

function addDrawingEntity(ent) {
  const drw = ensureDrawing();
  // Annotations belong to the view they point at.
  if (!ent.on && (annotation[ent.type] || ["Note", "Balloon", "Datum Feature"].includes(ent.type)) && ent.type !== "Table") {
    const at = viewAt(drw.entities, ent.p1 || (ent.lx != null ? [ent.lx, ent.ly] : ent.tx != null ? [ent.tx, ent.ty] : [ent.x, ent.y]), 2);
    if (at >= 0) attachToView(ent, drw.entities[at], drw.entities);
  }
  liveDimPill.hidden = true;
  entityPaneDismissed = false;
  change(() => {
    drw.entities.push(ent);
    drwSel = drw.entities.length - 1;
  });
  renderSheet2d();
}

function finishDrwChain() {
  if (
    drwPts.length >= 2 &&
    ["Line", "Hidden Line", "Centerline", "Polygon"].includes(drwTool)
  ) {
    if (drwTool === "Polygon" && drwPts.length >= 3) {
      addDrawingEntity({
        type: "Polygon",
        name: "Polygon" + (ensureDrawing().entities.length + 1),
        points: drwPts.slice(),
      });
    } else if (drwTool !== "Polygon") {
      addDrawingEntity({
        type: drwTool,
        name: drwTool + (ensureDrawing().entities.length + 1),
        points: drwPts.slice(),
      });
    }
  }
  drwPts = [];
  sheetRefs = [];
  renderSheet2d();
}

function editSheetDimension(target, x, y, proposal) {
  const drawing = ensureDrawing();
  const edit = sheetDimensionEdit(drawing.entities, target, proposal);
  if (!edit)
    return notice(
      "The reference geometry is missing. Select the geometry again.",
    );
  drwPts = [];
  sheetRefs = [];
  drwCur = null;
  liveDimPill.hidden = true;
  modifyDimension({
    el: modifyDimEl,
    sk: edit.sk,
    index: edit.index,
    proposed: edit.proposed,
    x,
    y,
    unit: activeUnit(),
    preview(copy) {
      sheetPreviewItems = copy ? edit.result(copy) : null;
      renderSheet2d();
    },
    finish(result) {
      const items = sheetPreviewItems;
      sheetPreviewItems = null;
      closeModifyDim();
      if (!result) return renderSheet2d();
      change(() => {
        if (result === "delete") {
          deleteSheetEntity(drawing.entities, edit.target);
          drwSel = -1;
        } else {
          drawing.entities = items;
          drwSel = edit.target;
        }
      });
      if (drwTool === "Smart Dimension")
        notice("Pick another dimension or click a value to edit it.");
    },
  });
}

function editDrawingEntity(idx) {
  const drw = ensureDrawing();
  const e = drw.entities[idx];
  if (!e) return;
  if (annotation[e.type]) return sheetViews.editAnnotation(sheetApp(), e);
  if (e.type === "Model View" && e.view) return sheetViews.editView(sheetApp(), e);
  if (e.type === "Model Dimension") return notice("This dimension comes from the model. Edit it in the model and the drawing follows.");
  const onView = e.dimension && e.on;
  if (e.dimension && !onView) return editSheetDimension(idx, ...lastMouse);
  const fields = { name: { value: e.name || e.type } };
  if (e.type === "Note") {
    fields.text = { label: "Note Text", value: e.text || "" };
    fields.fontSize = { label: "Font Size (mm)", value: e.fontSize || 4.2, min: 2, max: 20, step: 0.5 };
  } else if (e.type === "Circle" || e.type === "Detail View") {
    fields.r = { label: "Radius (mm)", value: +e.r.toFixed(2), min: 1 };
  } else if (e.type === "Rectangle" || e.type === "Center Rectangle") {
    fields.width = { label: "Width (mm)", value: +Math.abs(e.x2 - e.x1).toFixed(2), min: 1 };
    fields.height = { label: "Height (mm)", value: +Math.abs(e.y2 - e.y1).toFixed(2), min: 1 };
  } else if (e.type === "Dimension") {
    fields.label = { label: "Dimension Text", value: e.label || "" };
  } else if (e.type === "Balloon") {
    fields.num = { label: "Item Number", value: String(e.num || 1) };
    fields.shape = { label: "Style", options: balloonShapes, value: e.shape || 0 };
  } else if (e.type === "Datum Feature" || e.type === "Section Line") {
    fields.letter = { label: "Label Letter", value: e.letter || "A" };
  } else if (e.type === "Model View") {
    fields.label = { label: "View Label", value: e.label || "" };
    fields.w = { label: "Width (mm)", value: +e.w.toFixed(1), min: 20 };
  }
  openPropertyManager(
    `Edit ${e.type}`,
    [{ title: "Entity Properties", fields }],
    (v) => {
      change(() => {
        e.name = v.name;
        if (e.type === "Note") {
          e.text = v.text;
          e.fontSize = v.fontSize;
        } else if (e.type === "Circle" || e.type === "Detail View") {
          e.r = v.r;
          if (e.on) {
            dragged(drw.entities, idx);
            refreshDrawing(true);
          }
        } else if (e.type === "Rectangle" || e.type === "Center Rectangle") {
          const minX = Math.min(e.x1, e.x2),
            minY = Math.min(e.y1, e.y2);
          e.x1 = minX;
          e.y1 = minY;
          e.x2 = minX + v.width;
          e.y2 = minY + v.height;
        } else if (e.type === "Dimension") {
          e.label = v.label;
        } else if (e.type === "Balloon") {
          e.num = v.num;
          e.shape = v.shape;
        } else if (e.type === "Datum Feature" || e.type === "Section Line") {
          e.letter = v.letter;
          const view = e.type === "Section Line" && drw.entities.find((x) => x.source && x.source === e.sheetId);
          if (view) Object.assign(view, { name: `Section View ${v.letter}-${v.letter}`, caption: `SECTION ${v.letter}-${v.letter}` });
        } else if (e.type === "Model View") {
          const ratio = e.h / Math.max(e.w, 1);
          e.label = v.label;
          e.w = v.w;
          e.h = v.w * ratio;
        }
      });
      renderSheet2d();
    },
    { icon: e.type === "Dimension" ? "Smart Dimension" : e.type },
  );
}

// Print the entire sheet without the zoom transform, grid or selection.
async function printSheet() {
  refreshAllSheets();
  const pages = sheetDocs(doc).map((sheet, i) => {
    const fmt = SHEET_FORMATS[sheet.drawing.format] || SHEET_FORMATS["A3 (ISO)"], image = new Image();
    image.src = URL.createObjectURL(new Blob([buildStandaloneSvg(sheet)], {type:"image/svg+xml"}));
    image.id = "print-sheet" + (i || "");
    image.className = "print-sheet";
    return { image, rule: `@page sheet${i} { size: ${fmt.w}mm ${fmt.h}mm; margin: 0; } #${image.id} { page: sheet${i}; }` };
  });
  const style = document.createElement("style");
  style.textContent = pages.map((p) => p.rule).join("\n");
  try {
    await Promise.all(pages.map((p) => p.image.decode()));
    document.body.append(...pages.map((p) => p.image), style);
    window.print();
  } catch {
    notice("Could not print the sheet. Export SVG or PNG instead.");
  } finally {
    for (const { image } of pages) {
      image.remove();
      URL.revokeObjectURL(image.src);
    }
    style.remove();
  }
}

function insertModelViews2d(allThree = true) {
  if (!model.children.some(o => o.isMesh && o.visible)) {
    return notice(
      "No 3D part in this document yet. Draw directly with Sketch/Annotation tools or open a 3D Part first.",
    );
  }
  runSheet(() => (allThree ? sheetViews.standardViews(sheetApp()) : sheetViews.modelView(sheetApp())));
}
function runSheet(run) {
  try {
    run();
  } catch (error) {
    notice(error.message);
  }
}

// Pointer handlers for 2D Engineering Drawing SVG Canvas
sheet2d.addEventListener("wheel", (e) => {
  e.preventDefault();
  const rect = sheet2d.getBoundingClientRect();
  const rx = (e.clientX - rect.left) / Math.max(rect.width, 1);
  const ry = (e.clientY - rect.top) / Math.max(rect.height, 1);
  const factor = e.deltaY < 0 ? 0.86 : 1.16;
  const nw = T.MathUtils.clamp(drwCam.w * factor, 40, 1400);
  const nh = T.MathUtils.clamp(drwCam.h * factor, 30, 1000);
  drwCam.x += (drwCam.w - nw) * rx;
  drwCam.y += (drwCam.h - nh) * ry;
  drwCam.w = nw;
  drwCam.h = nh;
  renderSheet2d();
});

sheet2d.addEventListener("pointerdown", (e) => {
  if (!modifyDimEl.hidden || propOpen) return;
  const label = e.target.closest(".sw-dim[data-dim-idx]");
  if (label && !sheetRefs.length && e.button === 0 && (!drwTool || drwTool === "Smart Dimension")) {
    e.preventDefault();
    const index = +label.closest("[data-ent]").dataset.ent;
    if (ensureDrawing().entities[index].type === "Model Dimension") {
      drwSel = index;
      return ui();
    }
    sheetLabelDrag = { index, x: e.clientX, y: e.clientY, pointer: e.pointerId };
    sheet2d.setPointerCapture(e.pointerId);
    return;
  }
  if (e.button === 1 || e.button === 2) {
    e.preventDefault();
    drwPanning = {
      sx: e.clientX,
      sy: e.clientY,
      cx: drwCam.x,
      cy: drwCam.y,
    };
    return;
  }
  if (e.button !== 0) return;
  dismissSize();

  const pt = sheetPointFromEvent(e);
  const drw = ensureDrawing();

  // Select & drag mode when no tool is active
  if (!drwTool) {
    const hit = hitTestEntity(drw.entities || [], pt, Math.max(3, drwCam.w * 0.01));
    drwSel = hit;
    if (hit >= 0) {
      entityPaneDismissed = false;
      drwDragging = { idx: hit, start: pt, orig: structuredClone(drw.entities[hit]) };
    }
    ui();
    return;
  }

  // Tools that work on model views
  let pending = null;
  const before = drwTool;
  try {
    pending = sheetViews.sheetClick(sheetApp(), drwTool, drwPts, pt);
  } catch (error) {
    notice(error.message);
    pending = [];
  }
  if (pending) {
    drwPts = pending;
    if (before !== drwTool) ui();
    renderSheet2d();
    return;
  }

  // Single-click tools
  if (drwTool === "Trim Entities") {
    const hit = hitTestEntity(drw.entities || [], pt, Math.max(4, drwCam.w * 0.012));
    if (hit >= 0) {
      const left = sheetViews.trimmed(drw.entities, hit, pt);
      change(() => {
        if (left.length) drw.entities.splice(hit, 1, ...left);
        else deleteSheetEntity(drw.entities, hit);
        drwSel = -1;
      });
      renderSheet2d();
    }
    return;
  }

  if (drwTool === "Area Hatch") {
    const hit = hitTestEntity(drw.entities || [], pt, 5);
    if (
      hit >= 0 &&
      ["Rectangle", "Center Rectangle", "Circle", "Straight Slot", "Polygon"].includes(
        drw.entities[hit].type,
      )
    ) {
      change(() => {
        drw.entities[hit].hatched = !drw.entities[hit].hatched;
        drwSel = hit;
      });
      renderSheet2d();
    } else {
      notice("Click inside a closed Rectangle, Circle, Slot, or Polygon to toggle ANSI31 Hatch");
    }
    return;
  }

  if (drwTool === "Center Mark") {
    let cx = pt[0],
      cy = pt[1],
      sz = 6;
    const hit = hitTestEntity(drw.entities || [], pt, 6);
    if (hit >= 0 && drw.entities[hit].type === "Circle") {
      cx = drw.entities[hit].cx;
      cy = drw.entities[hit].cy;
      sz = drw.entities[hit].r + 3;
    }
    addDrawingEntity({
      type: "Center Mark",
      name: "CenterMark" + (drw.entities.length + 1),
      x: cx,
      y: cy,
      size: sz,
    });
    return;
  }

  if (drwTool === "Datum Feature") {
    const letter = String.fromCharCode(65 + ((drw.nextDatum || 0) % 26));
    drw.nextDatum = (drw.nextDatum || 0) + 1;
    addDrawingEntity({
      type: "Datum Feature",
      name: "Datum " + letter,
      letter,
      x: pt[0],
      y: pt[1],
    });
    return;
  }

  if (drwTool === "Note") {
    openModal(
      "Insert Engineering Note",
      `<div class="pm-row"><label>Note Text</label><input name="txt" type="text" required value="ALL FILLETS R2.0 UNLESS NOTED" style="width:240px"/></div>
       <div class="pm-row" style="margin-top:8px"><label>Font Size (mm)</label><input name="sz" type="number" step="0.1" min="2" max="20" value="4.2" style="width:100px"/></div>`,
      (frm) => {
        addDrawingEntity({
          type: "Note",
          name: "Note" + (drw.entities.length + 1),
          x: pt[0],
          y: pt[1],
          text: frm.elements.txt.value.trim() || "NOTE",
          fontSize: +frm.elements.sz.value || 4.2,
        });
      },
    );
    return;
  }

  if (drwTool === "Smart Dimension") {
    const sk = sheetSketch(drw.entities, false, true);
    const result = sheetPick(sk, sheetRefs, pt, drwCam.w * 0.007, e.shiftKey);
    if (result.entity) {
      drwPts = [];
      sheetRefs = [];
      e.preventDefault();
      const key = referenceView(sk, result.entity.dimension.refs);
      if (key) {
        // Reference dimensions on a model view need no value.
        change(() => {
          sheetSketch(drw.entities, true);
          const ent = { ...result.entity, name: "RD" + (1 + drw.entities.filter((x) => x.dimension && x.on).length) };
          drw.entities.push(attachToView(ent, byId(drw.entities, key), drw.entities));
        });
        notice("Pick another dimension.");
        return renderSheet2d();
      }
      return editSheetDimension(drw.entities.length, e.clientX, e.clientY, result.entity);
    } else {
      sheetRefs = result.refs;
      drwPts = [pt];
      notice(sheetRefs.length === 1 ? "Select a second reference or click to place the dimension." : "Click to place the dimension. Hold Shift for aligned length.");
    }
    renderSheet2d();
    return;
  }

  if (drwPts.length && dist(drwPts.at(-1), pt) < 0.001) {
    if (["Line", "Hidden Line", "Centerline"].includes(drwTool) ||
        (drwTool === "Polygon" && drwPts.length >= 3)) endPlacement();
    return;
  }

  // 3-Point Arc (3 clicks)
  if (drwTool === "3 Point Arc") {
    drwPts.push(pt);
    if (drwPts.length === 3) {
      const [p1, p2, p3] = drwPts;
      drwPts = [];
      addDrawingEntity({
        type: "3 Point Arc",
        name: "Arc" + (drw.entities.length + 1),
        p1,
        p2,
        p3,
      });
    }
    renderSheet2d();
    return;
  }

  // Polygon (multi-click until clicking first point or pressing Enter)
  if (drwTool === "Polygon") {
    if (drwPts.length >= 3 && Math.hypot(drwPts[0][0] - pt[0], drwPts[0][1] - pt[1]) < 4) {
      finishDrwChain();
      return;
    }
    drwPts.push(pt);
    renderSheet2d();
    return;
  }

  // Line / Hidden Line / Centerline (chaining segments; every click commits segment cleanly)
  if (["Line", "Hidden Line", "Centerline"].includes(drwTool)) {
    drwPts.push(pt);
    if (drwPts.length === 2) {
      const seg = drwPts.slice();
      addDrawingEntity({
        type: drwTool,
        name: drwTool + (drw.entities.length + 1),
        points: seg,
      });
      drwPts = [pt]; // continue chaining smoothly; Esc/Right-click ends chain
    }
    renderSheet2d();
    return;
  }

  // 2-Click Tools: Rectangle, Center Rectangle, Circle, Straight Slot, Balloon, Section Line, Detail View
  drwPts.push(pt);
  if (drwPts.length === 2) {
    const [a, b] = drwPts;
    drwPts = [];
    if (drwTool === "Rectangle") {
      addDrawingEntity({
        type: "Rectangle",
        name: "Rectangle" + (drw.entities.length + 1),
        x1: a[0],
        y1: a[1],
        x2: b[0],
        y2: b[1],
      });
    } else if (drwTool === "Center Rectangle") {
      const dx = Math.abs(b[0] - a[0]),
        dy = Math.abs(b[1] - a[1]);
      addDrawingEntity({
        type: "Center Rectangle",
        name: "CenterRect" + (drw.entities.length + 1),
        x1: a[0] - dx,
        y1: a[1] - dy,
        x2: a[0] + dx,
        y2: a[1] + dy,
      });
    } else if (drwTool === "Circle") {
      const r = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (r > 0.5) {
        addDrawingEntity({
          type: "Circle",
          name: `Circle Ø${(r * 2).toFixed(1)}`,
          cx: a[0],
          cy: a[1],
          r,
          centerMark: true,
        });
      }
    } else if (drwTool === "Straight Slot") {
      addDrawingEntity({
        type: "Straight Slot",
        name: "Slot" + (drw.entities.length + 1),
        p1: a,
        p2: b,
        r: 8,
      });
    } else if (drwTool === "Balloon") {
      const item = sheetViews.itemAt(sheetApp(), a);
      const num = item || drw.nextBalloon || 1;
      if (!item) drw.nextBalloon = num + 1;
      addDrawingEntity({
        type: "Balloon",
        name: "Balloon " + num,
        num,
        tx: a[0],
        ty: a[1],
        cx: b[0],
        cy: b[1],
      });
    }
  }
  renderSheet2d();
});

sheet2d.addEventListener("pointermove", (e) => {
  // Keep the label under the pointer stable until its click or drag starts.
  if (!sheetLabelDrag && !drwDragging && !drwPanning && !sheetRefs.length &&
      drwTool === "Smart Dimension" && e.target.closest(".sw-dim[data-dim-idx]")) return;
  if (!modifyDimEl.hidden) return;
  if (sheetLabelDrag) {
    const { index, x, y, pointer } = sheetLabelDrag;
    if (e.pointerId !== pointer || Math.hypot(e.clientX - x, e.clientY - y) < 3) return;
    const m = sheet2d.getScreenCTM().inverse();
    const items = ensureDrawing().entities.slice();
    const original = items[index];
    items[index] = {
      ...original,
      ox: original.ox + (e.clientX - x) * m.a,
      oy: original.oy + (e.clientY - y) * m.d,
    };
    if (original.on) attachToView(items[index], byId(items, original.on), items);
    sheetPreviewItems = items;
    renderSheet2d();
    return;
  }
  if (drwPanning) {
    if (!drwPanning.moved && Math.hypot(e.clientX - drwPanning.sx, e.clientY - drwPanning.sy) < 4) return;
    drwPanning.moved = true;
    const rect = sheet2d.getBoundingClientRect();
    const dx = ((e.clientX - drwPanning.sx) / Math.max(rect.width, 1)) * drwCam.w;
    const dy = ((e.clientY - drwPanning.sy) / Math.max(rect.height, 1)) * drwCam.h;
    drwCam.x = drwPanning.cx - dx;
    drwCam.y = drwPanning.cy - dy;
    renderSheet2d();
    return;
  }
  const pt = sheetPointFromEvent(e);
  drwCur = pt;
  $("#coords").textContent = `X: ${fmtLen(pt[0])}  Y: ${fmtLen(pt[1])}  (Sheet)`;

  if (drwDragging) {
    const dx = pt[0] - drwDragging.start[0];
    const dy = pt[1] - drwDragging.start[1];
    const o = drwDragging.orig;
    const ent = ensureDrawing().entities[drwDragging.idx];
    if (!ent) return;
    if ("x" in ent && "y" in ent) {
      ent.x = o.x + dx;
      ent.y = o.y + dy;
    } else if ("cx" in ent && "cy" in ent) {
      ent.cx = o.cx + dx;
      ent.cy = o.cy + dy;
      if ("tx" in ent) {
        ent.tx = o.tx + dx;
        ent.ty = o.ty + dy;
      }
    } else if ("x1" in ent) {
      ent.x1 = o.x1 + dx;
      ent.y1 = o.y1 + dy;
      ent.x2 = o.x2 + dx;
      ent.y2 = o.y2 + dy;
    } else if (ent.p1 && ent.p2) {
      for (const key of ["p1", "p2", "p3", "bend"]) {
        if (o[key]) ent[key] = [o[key][0] + dx, o[key][1] + dy];
      }
    } else if ("ox" in ent) {
      ent.ox = o.ox + dx;
      ent.oy = o.oy + dy;
    } else if (ent.points) {
      ent.points = o.points.map((p) => [p[0] + dx, p[1] + dy]);
    }
    dragged(ensureDrawing().entities, drwDragging.idx);
    renderSheet2d();
    return;
  }
  if (drwTool === "Smart Dimension" || (drwTool && drwPts.length)) {
    if (sizeBox.hidden) {
      renderSheet2d();
      updateLiveDimPill(pt, true);
    }
  } else {
    liveDimPill.hidden = true;
  }
});

sheet2d.addEventListener("pointercancel", () => {
  if (!sheetLabelDrag) return;
  sheetLabelDrag = sheetPreviewItems = null;
  renderSheet2d();
});

window.addEventListener("pointerup", (e) => {
  if (sheetLabelDrag?.pointer === e.pointerId) {
    const { index } = sheetLabelDrag;
    const moved = sheetPreviewItems;
    sheetLabelDrag = sheetPreviewItems = null;
    if (moved) change(() => { ensureDrawing().entities = moved; });
    else if (ensureDrawing().entities[index]?.on) { drwSel = index; ui(); renderSheet2d(); }
    else editSheetDimension(index, e.clientX, e.clientY);
    return;
  }
  const rightClick = e.button === 2 && drwPanning && !drwPanning.moved;
  drwPanning = null;
  if (rightClick && drwTool && !propOpen) {
    if (drwPts.length) endPlacement();
    else act("Select");
  }
  if (drwDragging) {
    const moved = ensureDrawing().entities[drwDragging.idx];
    drwDragging = null;
    if (["Section Line", "Detail View"].includes(moved?.type) && moved.on) refreshDrawing(true), renderSheet2d();
    autosave();
  }
});

// Selecting redraws the sheet, and a browser sends no dblclick when the
// clicked element was replaced. Two quick presses in one place count as well.
let sheetPress = { t: 0 };
sheet2d.addEventListener("pointerup", (e) => {
  const now = performance.now(), last = sheetPress;
  sheetPress = { t: now, x: e.clientX, y: e.clientY };
  if (drwTool || e.button || now - last.t > 450 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 4) return;
  sheetPress = { t: 0 };
  setTimeout(() => { if (!propOpen && !drwTool) sheetDoubleClick(); });
});
sheet2d.addEventListener("dblclick", () => { if (!propOpen) sheetDoubleClick(); });
function sheetDoubleClick() {
  if (!modifyDimEl.hidden) return;
  if (drwTool) {
    if (drwPts.length && ["Line", "Hidden Line", "Centerline", "Polygon"].includes(drwTool)) endPlacement();
    return;
  }
  if (drwSel >= 0) editDrawingEntity(drwSel);
}

sheet2d.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  // Handle right-click on release so dragging to pan preserves the chain.
  if (drwTool || propOpen) return;
  openMenuPopover(
    [
      "Line",
      "Hidden Line",
      "Centerline",
      "Rectangle",
      "Circle",
      "|",
      "Smart Dimension",
      "Note",
      "Balloon",
      "Area Hatch",
      "|",
      "Sheet Format",
      "Zoom to Fit",
      "Delete",
    ],
    { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY },
  );
});

// ============================================================================
// SOLIDWORKS 2014 STARTUP "NEW SOLIDWORKS DOCUMENT" 3-OPTION PICKER
// ============================================================================
function showStartupPicker() {
  const descriptions = {
    Part: "A 3D representation of a single design component.",
    Assembly: "A 3D arrangement of parts and/or other assemblies.",
    Drawing: "A 2D engineering drawing, typically of a part or assembly (standalone 2D drafting & annotations).",
  };
  let selected = "Part";
  startupPicker.hidden = false;
  startupPicker.innerHTML = `
    <div class="sp-head">
      <span>New SOLIDWORKS Document</span>
      <button type="button" id="sp-close" title="Dismiss">×</button>
    </div>
    <div class="sp-body">
      <div class="sp-sub">Create a document or open a recent file.</div>
      <div class="sp-cards">
        <button type="button" class="sp-card selected" data-sp-type="Part">
          ${ico("PartDoc")}<span>Part</span>
        </button>
        <button type="button" class="sp-card" data-sp-type="Assembly">
          ${ico("AssemblyDoc")}<span>Assembly</span>
        </button>
        <button type="button" class="sp-card" data-sp-type="Drawing">
          ${ico("DrawingDoc")}<span>Drawing</span>
        </button>
      </div>
      <div class="sp-desc" id="sp-desc">${descriptions.Part}</div>
      <div class="sp-opts">
        <div class="pm-row"><label>Name</label><input id="sp-name" type="text" value="Part1"/></div>
        <div class="pm-row" id="sp-fmt-row" hidden><label>Sheet Size</label><select id="sp-fmt">${Object.keys(SHEET_FORMATS)
          .map((f) => `<option value="${escape(f)}">${escape(f)}</option>`)
          .join("")}</select></div>
      </div>
    </div>
    <section class="recent-panel"><strong>Recent Files</strong><div class="recent-list"></div></section>
    <div class="sp-foot">
      <button type="button" id="sp-open">Open…</button>
      <button type="button" id="sp-sample">Open Sample Part</button>
      <div class="sp-foot-right">
        <button type="button" class="primary" id="sp-ok">Start Document</button>
        <button type="button" id="sp-cancel">Cancel</button>
      </div>
    </div>`;

  const applySelection = (t) => {
    selected = t;
    startupPicker
      .querySelectorAll(".sp-card")
      .forEach((c) => c.classList.toggle("selected", c.dataset.spType === t));
    $("#sp-desc").textContent = descriptions[t];
    $("#sp-name").value =
      nextName(t);
    $("#sp-fmt-row").hidden = t !== "Drawing";
  };

  startupPicker.querySelectorAll(".sp-card").forEach((c) => {
    c.onclick = () => applySelection(c.dataset.spType);
    c.ondblclick = () => {
      applySelection(c.dataset.spType);
      createNewDocument(
        selected,
        $("#sp-name").value.trim(),
        $("#sp-fmt").value,
      );
    };
  });
  $("#sp-ok").onclick = () =>
    createNewDocument(
      selected,
      $("#sp-name").value.trim(),
      $("#sp-fmt").value,
    );
  $("#sp-sample").onclick = () => openDesign(example());
  $("#sp-open").onclick = () => act("Open");
  populateRecent(startupPicker.querySelector(".recent-list"));
  $("#sp-close").onclick = () => (startupPicker.hidden = true);
  $("#sp-cancel").onclick = () => (startupPicker.hidden = true);
}

// ============================================================================
// MAIN COMMAND DISPATCHER (`act`)
// ============================================================================
function pickFeatureTarget(targets, contours, endFace) {
  if (!propForm.elements.target && !contours && !endFace) return;
  setReferencePicker((ref) => {
    const { item } = ref;
    if (endFace?.(ref)) return;
    if (!propForm.elements.target) return;
    const index = targets.indexOf(doc.items.indexOf(item));
    if (index < 0) return notice("Pick a target solid.");
    const fields = propForm.elements;
    fields.target.value = index;
    if (fields.merge) fields.merge.checked = true;
    propForm.oninput();
  }, true);
  if (contours) {
    const select = solidSelection.select;
    solidSelection.select = (e,tol) => {
      if (!contours.pick(pick(e).ray.ray, propForm)) select(e,tol);
    };
  }
}

function editRevolve(f, cut, editing = false, opIndex = -1) {
  const index = sel;
  const targets = doc.items
    .map((_, i) => i)
    .filter(
      (i) =>
        i !== index &&
        !doc.items[i].hidden &&
        !line(doc.items[i]) &&
        !isSurface(doc.items[i]),
    );
  if (!editing && cut && !targets.length)
    return notice("Create a target body for the revolved cut.");
  const box = getSketchBoundsX(f);
  if (!box) return notice("Select a closed sketch to revolve.");
  const axes = [...f.entities.filter((e) => e.kind === "centerline"), ...f.entities.filter((e) => e.kind === "line")];
  const contours = contourControls(f, extractSketchShapes(f), profileFrame(f));
  const u = activeUnit(),
    axisX = editing ? f.axisX : box.minX - 10;
  const canMerge = !editing && !cut && targets.length;
  const owner = targets.findIndex((i) => doc.items[i].cadId && doc.items[i].cadId === f.support?.body);
  const open = !extractSketchShapes(f).length;
  const fields = {
    axis: {
      label: "Axis",
      options: [
        "Vertical",
        "Horizontal",
        ...axes.map((e, i) => (e.kind === "line" ? "Line " : "Centerline ") +
          (i + 1 - (e.kind === "line" ? axes.findIndex((a) => a.kind === "line") : 0))),
      ],
      value: editing
        ? f.axisKind === 2
          ? 2 + (f.axisId ? Math.max(0, axes.findIndex((e) => e.id === f.axisId)) : f.axisIndex)
          : f.axisKind || 0
        : axes[0]?.kind === "centerline"
          ? 2
          : 0,
    },
    axisX: {
      label: "Axis offset (" + u.len + ")",
      value: +(axisX * u.factor).toFixed(6),
    },
    angle: { label: "Angle (°)", value: f.angle || 360, min: 0.1, max: 360 },
    angle2: { label: "Direction 2 angle (°)", value: f.angle2 || 0, min: 0, max: 359.9 },
    reverse: {
      label: "Reverse direction",
      type: "checkbox",
      value: !!f.reverse,
    },
    midTurn: { label: "Mid plane", type: "checkbox", value: !!f.midTurn },
    ...(canMerge
      ? { merge: { label: "Merge result", type: "checkbox", value: true } }
      : {}),
    ...(!editing && targets.length
      ? {
          target: {
            label: "Target body",
            options: targets.map((i) => doc.items[i].name),
            value: Math.max(0, owner),
          },
        }
      : {}),
  };
  const params = (v) => ({
    revolve: true,
    contours: contours?.indices(v),
    axisX: v.axisX / u.factor,
    axisKind: Math.min(v.axis, 2),
    axisIndex: Math.max(0, v.axis - 2),
    axisId: v.axis >= 2 ? axes[v.axis - 2].id : undefined,
    angle: v.angle,
    angle2: v.midTurn || v.angle >= 360 ? 0 : v.angle2,
    thin: v.thin,
    ...thinValues(v),
    reverse: v.reverse,
    midTurn: v.midTurn,
  });
  if (!editing) fit("Isometric");
  const source = model.children.find((o) => o.userData.id === index);
  if (editing && source && opIndex < 0) source.visible = false;
  const mat = new T.MeshPhongMaterial({
    color: 0xffc824,
    transparent: true,
    opacity: 0.68,
    side: T.DoubleSide,
    depthTest: !cut,
  });
  const clear = () => {
    previewGroup.traverse((o) => o.geometry?.dispose());
    previewGroup.clear();
  };
  let touched = -1;
  openPropertyManager(
    cut ? "Cut-Revolve" : "Revolve",
    [{ title: "Axis of Revolution and Direction", fields },
      { title: "Thin Feature", fields: { thin: { label: "Thin Feature", type: "checkbox", value: f.revolve ? !!f.thin : open }, ...thinFields(f) } },
      ...(contours ? [contours.group] : [])],
    (v) => {
      const values = params(v);
      if (editing) change(() => Object.assign(f, values), true);
      else {
        const profile = {
          ...f,
          ...values,
          sketchName: f.name,
          name: nextFeatureName(cut ? "Cut-Revolve" : "Revolve"),
        };
        if (cut || (v.merge && touched >= 0)) combine(targets[cut ? v.target : touched], index, cut, profile);
        else change(() => Object.assign(f, profile), true);
      }
      tab = "Features";
      ui();
      fit();
    },
    {
      icon: cut ? "Revolved Cut" : "Revolved Boss/Base",
      status: true,
      onPreview(v) {
        clear();
        const msg = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        propForm.elements.axisX.disabled = v.axis >= 2;
        propForm.elements.reverse.disabled = v.midTurn;
        propForm.elements.angle2.disabled = v.midTurn || v.angle >= 360;
        showThin(propForm.elements, v, v.thin);
        if (contours) propForm.elements.pickContours.closest(".pm-group").hidden = v.thin;
        if (canMerge) propForm.elements.target.disabled = !v.merge;
        try {
          if (!propForm.checkValidity())
            throw Error("Check the axis and angle.");
          const made = geometry({ ...f, ...params(v), ops: editing&&opIndex<0?f.ops:[] });
          previewGroup.add(new T.Mesh(made, mat));
          if (canMerge) {
            touched = touchedTarget(made, targets, v.target);
            if (v.merge && touched >= 0) propForm.elements.target.value = touched;
          }
          ok.disabled = false;
          msg.textContent =
            (v.angle + (v.midTurn ? 0 : v.angle2)) +
            "° · " +
            (v.angle === 360 ? "Full revolution" : "Closed end faces");
        } catch (e) {
          ok.disabled = true;
          msg.textContent = e.message;
        }
        msg.classList.toggle("invalid", ok.disabled);
        render();
      },
      onCleanup() {
        setReferencePicker(null);
        clear();
        mat.dispose();
        if (source) source.visible = true;
        render();
      },
    },
  );
  pickFeatureTarget(targets, contours);
}

function editExtrusion(f, cut, editing = false, opIndex = -1) {
  const sourceIndex = sel;
  const embedded = opIndex >= 0;
  const targets = doc.items
    .map((v, i) => i)
    .filter(
      (i) =>
        i !== sourceIndex &&
        !line(doc.items[i]) &&
        !isSurface(doc.items[i]) &&
        !doc.items[i].hidden,
    );
  const names = targets.map((i) => doc.items[i].name);
  if (!editing && cut && !names.length)
    return notice("Select a visible solid body for the cut.");
  const owner = targets.findIndex(
    (i) =>
      i === f.support?.bodyIndex && doc.items[i].name === f.support.bodyName,
  );
  const fallback = names.indexOf(f.support?.bodyName);
  const match = owner >= 0 ? owner : fallback;
  const canMerge = !editing && !cut && targets.length > 0;
  const frame = profileFrame(f);
  const z = new T.Vector3().setFromMatrixColumn(frame, 2);
  const base = geometry({
    ...f,
    ops: [],
    edgeBlends: [],
    shell: 0,
    depth: 0,
    faceOffset: 0,
  });
  const center = new T.Box3()
    .setFromBufferAttribute(base.attributes.position)
    .getCenter(new T.Vector3());
  base.dispose();
  const previewMat = new T.MeshBasicMaterial({
    color: 0xffc827,
    transparent: true,
    opacity: cut ? 0.32 : 0.5,
    side: T.DoubleSide,
    depthTest: !cut,
    depthWrite: false,
  });
  const edgeMat = new T.LineBasicMaterial({
    color: 0x815100,
    transparent: true,
    opacity: 0.88,
    depthTest: !cut,
  });
  const clear = () => {
    previewGroup.traverse((o) => o.geometry?.dispose());
    previewGroup.clear();
  };
  const conditions = ["Blind", "Through All", "Through All - Both", "Up to Next", "Up to Vertex",
    "Up to Surface", "Offset from Surface", "Up to Body", "Mid Plane"];
  const starts = ["Sketch Plane", "Surface/Face/Plane", "Vertex", "Offset"];
  const contours = contourControls(f, extractSketchShapes(f), frame);
  const isSurfaceEnd = (condition) =>
    condition === "Up to Surface" || condition === "Offset from Surface";
  const keep = (ref) => ref && { where: ref, kept: true };
  let startPick = keep(f.startRef), endPick = keep(f.endRef);
  // The body as it was when this feature was added.
  const earlier = embedded
    ? { ...doc.items[sourceIndex], ops: doc.items[sourceIndex].ops.slice(0, opIndex),
        edgeBlends: (doc.items[sourceIndex].edgeBlends || []).filter((e) => e.after <= opIndex) }
    : null;
  const around = new Map();
  const bodyMesh = (index) => {
    if (!around.has(index)) {
      const part = embedded ? earlier : doc.items[index];
      around.set(index, part ? { geometry: evaluate(part).geometry, matrixWorld: new T.Matrix4() } : null);
    }
    return around.get(index);
  };
  const ends = doc.items.filter((v, i) => i !== sourceIndex && !v.hidden && !line(v) && !isSurface(v));
  const endBodies = f.until && !ends.some((v) => v.cadId === f.until.cadId) ? [f.until, ...ends] : ends;
  const groups = [
    {
      title: "From",
      fields: {
        from: {
          label: "Start",
          options: starts,
          value: f.startRef ? (f.startRef.kind ? 2 : 1) : f.faceOffset ? 3 : 0,
        },
        offset: {
          internalLength: true,
          label: "Offset",
          value: f.startRef ? 0 : f.faceOffset || 0,
        },
      },
    },
    {
      title: "Direction 1",
      fields: {
        endCondition: {
          label: "End Condition",
          options: conditions,
          value: Math.max(0, conditions.indexOf(f.endCondition)),
        },
        depth: {
          internalLength: true,
          label: "Depth D1",
          value: f.depth || 25,
          min: 0.001,
        },
        clearance: {
          internalLength: true,
          label: "Offset distance",
          value: f.clearance || 0,
        },
        ...(endBodies.length
          ? { endBody: { label: "End body", options: endBodies.map((v) => v.name),
              value: Math.max(0, endBodies.findIndex((v) => v.cadId && v.cadId === f.until?.cadId)) } }
          : {}),
        reverse: {
          label: "Reverse Direction",
          type: "checkbox",
          value: editing ? !!f.reverse : !!(cut && f.support),
        },
        ...(cut ? { flipSide: { label: "Flip side to cut", type: "checkbox", value: !!f.flipSide } } : {}),
        draft: { label: "Draft (°)", value: f.draft || 0, min: -80, max: 80 },
        draftOut: { label: "Draft outward", type: "checkbox", value: !!f.draftOut },
        ...(canMerge
          ? {
              merge: {
                label: "Merge result",
                type: "checkbox",
                value: true,
              },
            }
          : {}),
        ...(!editing && (cut || canMerge)
          ? {
              target: {
                label: "Target Body",
                options: names,
                value: Math.max(0, match),
              },
            }
          : {}),
      },
    },
    {
      title: "Direction 2",
      fields: {
        end2: { label: "End Condition", options: ["Blind", "Through All"], value: f.end2 === "Through All" ? 1 : 0 },
        depth2: {
          internalLength: true,
          label: "Depth D2",
          value: f.endCondition === "Through All - Both" || f.end2 ? 0 : f.depth2 || 0,
          min: 0,
        },
        draft2: { label: "Draft (°)", value: f.draft2 ?? f.draft ?? 0, min: -80, max: 80 },
        draft2Out: { label: "Draft outward", type: "checkbox", value: !!(f.draft2 == null ? f.draftOut : f.draft2Out) },
      },
    },
    {
      title: "Thin Feature",
      fields: {
        thin: {
          label: "Thin Feature",
          type: "checkbox",
          value: f.thin ?? !f.closed,
        },
        ...thinFields(f, editing),
      },
    },
  ];
  if (contours) groups.push(contours.group);
  const parameters = (v, link = false) => {
    const target = editing ? sourceIndex : targets[v.target];
    const endCondition = conditions[v.endCondition];
    const through = endCondition.startsWith("Through All");
    const both = endCondition === "Through All - Both";
    const surface = isSurfaceEnd(endCondition), vertex = endCondition === "Up to Vertex";
    const store = (pick) => pick && (link ? linkPick(pick)
      : pick.kind && pick.kind !== "plane" ? { ...pick.where, kind: pick.kind } : pick.where);
    const mid = endCondition === "Mid Plane";
    const params = {
      endCondition,
      contours: contours?.indices(v),
      clearance: endCondition === "Offset from Surface" ? v.clearance : undefined,
      flipSide: v.flipSide || undefined,
      depth: v.depth,
      depth2: mid ? 0 : v.depth2,
      end2: v.end2 && !both && !mid ? "Through All" : undefined,
      draft: v.draft,
      draftOut: v.draftOut || undefined,
      draft2: !mid && (v.draft2 !== v.draft || v.draft2Out !== v.draftOut) ? v.draft2 : undefined,
      draft2Out: v.draft2Out || undefined,
      thin: v.thin,
      ...thinValues(v),
      reverse: v.reverse,
      faceOffset: v.from === 3 ? v.offset : 0,
      startRef: undefined, endRef: undefined, endPlane: undefined, endZ: undefined, until: undefined,
    };
    if (v.from === 1 || v.from === 2) {
      if (!startPick || (v.from === 2) !== (startPick.kind === "point" || startPick.kind === "axis" || !!startPick.where.kind))
        throw Error(v.from === 1 ? "Pick the face where the extrusion starts." : "Pick the vertex where the extrusion starts.");
      params.startRef = store(startPick);
      Object.assign(params, extrudeEnds({ ...f, ...params }));
    }
    if (surface || vertex) {
      const point = endPick && (endPick.kind ? endPick.kind !== "plane" : !!endPick.where.kind);
      if (!endPick || point !== vertex) {
        // Files saved before end faces were stored keep their measured end.
        if (!surface || f.endZ == null || endPick)
          throw Error(vertex ? "Pick an end vertex." : "Pick an end face in the graphics area.");
        params.endZ = f.endZ;
        params.reverse = f.endZ < params.faceOffset;
        params.depth = Math.abs(f.endZ - params.faceOffset) - (params.clearance || 0);
      } else {
        params.endRef = store(endPick);
        Object.assign(params, extrudeEnds({ ...f, ...params }));
      }
    }
    if (through || params.end2) {
      const mesh = editing && !embedded ? null : bodyMesh(target);
      if (!mesh) throw Error("Through All needs another body. Choose another end condition.");
      const reach = (reverse) => throughDepth(mesh, frame, reverse, params.faceOffset);
      if (both) params.depth = params.depth2 = Math.max(reach(false), reach(true));
      else if (through) params.depth = reach(v.reverse);
      if (params.end2) params.depth2 = reach(!params.reverse);
    }
    if (endCondition === "Up to Next" && !embedded && !(cut || v.merge)) {
      const body = editing ? f.until : doc.items[target];
      if (!body) throw Error("Up to Next needs another body. Choose another end condition.");
      if (link && !editing) featureId(doc, body);
      params.until = structuredClone(body);
    }
    if (endCondition === "Up to Body") {
      const body = endBodies[v.endBody];
      if (!body) throw Error("Up to Body needs another body. Choose another end condition.");
      if (!editing && (cut || v.merge) && body === doc.items[target])
        throw Error("Pick an end body other than the target body.");
      if (link && doc.items.includes(body)) featureId(doc, body);
      params.until = structuredClone(body);
    }
    return params;
  };
  if (!editing) fit("Isometric");
  const name = cut ? "Cut-Extrude" : "Boss-Extrude";
  const sourceMesh = model.children.find((o) => o.userData.id === sourceIndex);
  if (editing && !embedded && sourceMesh) sourceMesh.visible = false;
  const fields = propForm.elements;
  const targetOf = (v) => (editing ? sourceIndex : targets[v.target]);
  let touched = canMerge ? Math.max(0, match) : -1;
  openPropertyManager(
    name,
    groups,
    (v) => {
      if (editing) {
        change(() => {
          Object.assign(f, parameters(v, true));
          sel = -1;
        });
      } else {
        const build = () => ({
          ...f,
          ...parameters(v, true),
          sketchName: f.name,
          name: nextFeatureName(name),
        });
        if (cut || (v.merge && touched >= 0)) {
          combine(targets[cut ? v.target : touched], sourceIndex, cut, build);
          expandedNodes.add("feat-" + sel);
          presentFace({}, null, null);
        } else change(() => Object.assign(f, build()), true);
      }
      tab = "Features";
      ui();
      fit();
    },
    {
      icon: cut ? "Extruded Cut" : "Extruded Boss/Base",
      info: "Drag the arrow to set depth. Click it to reverse.",
      onPreview: (v) => {
        clear();
        const info = propForm.querySelector(".pm-info"), ok = propForm.querySelector(".pm-ok");
        const condition = conditions[v.endCondition];
        const both = condition === "Through All - Both";
        const through = both || condition === "Through All";
        const mid = condition === "Mid Plane";
        const surface = isSurfaceEnd(condition) || condition === "Up to Vertex";
        const grown = condition === "Up to Next" || condition === "Up to Body";
        const show = (key, on) => {
          if (!fields[key]) return;
          fields[key].closest(".pm-row").hidden = !on;
          fields[key].disabled = !on;
        };
        show("offset", v.from === 3);
        show("clearance", condition === "Offset from Surface");
        show("endBody", condition === "Up to Body");
        show("draftOut", !!v.draft);
        show("end2", !mid && !both);
        show("depth2", !mid && !both && !v.end2);
        const second = !mid && (both || v.end2 || v.depth2 > 0);
        show("draft2", second);
        show("draft2Out", second && !!v.draft2);
        showThin(fields, v, v.thin);
        if (contours) fields.pickContours.closest(".pm-group").hidden = v.thin;
        fields.depth.disabled = through || surface || grown;
        fields.reverse.disabled = mid || both || surface;
        if (canMerge) fields.target.disabled = !v.merge && !through && !v.end2 && condition !== "Up to Next";
        let params, problem = "";
        try {
          params = parameters(v);
        } catch (error) {
          problem = error.message;
        }
        if (!depthHandle)
          depthHandle = createHandle(
            $("#depth-handle"),
            camera,
            fields.depth,
            fields.reverse,
            activeUnit(),
          );
        const depth = params && !grown ? params.depth - (params.endPlane ? 1 : 0) : 0;
        depthHandle.update(
          center.clone().addScaledVector(z, params?.faceOffset || 0),
          z.clone().multiplyScalar(!mid && (params || v).reverse ? -1 : 1),
          Math.max(0, mid ? depth / 2 : depth),
          grown || (surface && !params) ? condition
            : surface ? fmtLen(depth) + " " + activeUnit().len : through,
        );
        if (!problem && !propForm.checkValidity()) problem = "Enter a valid value in each highlighted field.";
        if (!problem && !(params.depth > 0))
          problem = "No depth in this direction. Reverse the arrow or change the offset.";
        if (!problem && !(v.thin ? extractThinFeatureShapes({ ...f, ...params }) : extractSketchShapes(f)).length)
          problem = "Select a closed contour or an open line with Thin Feature.";
        if (!problem) {
          let g;
          try {
            const joined = cut || embedded || v.merge;
            const body = (joined || v.flipSide) && bodyMesh(targetOf(v))?.geometry;
            g = toolMesh(body || null, {
              cut,
              item: { ...f, ...params, ops: editing && !embedded ? f.ops : [] },
            });
            if (canMerge) {
              touched = touchedTarget(g, targets, v.target);
              if (v.merge && touched >= 0) fields.target.value = touched;
            }
            if (cut && !editing) {
              const overlap = new T.Box3()
                .setFromBufferAttribute(g.attributes.position)
                .intersect(new T.Box3().setFromBufferAttribute(body.attributes.position));
              if (
                overlap.isEmpty() ||
                Math.min(...overlap.getSize(new T.Vector3()).toArray()) < 1e-7
              ) {
                g.dispose();
                throw Error(
                  "The cut misses the selected body. Check direction, position and depth.",
                );
              }
            }
          } catch (error) {
            problem = error.message;
          }
          if (!problem) {
            const mesh = new T.Mesh(g, previewMat);
            mesh.renderOrder = 3;
            const lines = new T.LineSegments(modelEdges(g), edgeMat);
            lines.renderOrder = 4;
            previewGroup.add(mesh, lines);
          }
        }
        ok.disabled = !!problem;
        info.classList.toggle("invalid", !!problem);
        info.textContent = problem || (surface
          ? "Pick another end to change it. Depth " + fmtLen(depth) + " " + activeUnit().len
          : through
            ? both ? "Through All in both directions." : "Through All · Click the arrow to reverse."
            : grown ? condition + " · Click the arrow to reverse."
              : canMerge && v.merge && touched < 0 ? "Touches no other body, so it becomes a body of its own."
              : "Drag the arrow to set depth. Click it to reverse.");
        render();
      },
      onCleanup: () => {
        setReferencePicker(null);
        clear();
        edgeMat.dispose();
        previewMat.dispose();
        depthHandle?.dispose();
        depthHandle = null;
        for (const mesh of around.values()) mesh?.geometry.dispose();
        if (sourceMesh) sourceMesh.visible = true;
        render();
      },
    },
  );
  pickFeatureTarget(targets, contours, (ref) => {
    const condition = conditions[+fields.endCondition.value],
      from = +fields.from.value;
    const ends = isSurfaceEnd(condition) ? "plane" : condition === "Up to Vertex" ? "point" : "";
    const begins = from === 1 ? "plane" : from === 2 ? "point" : "";
    if (condition === "Up to Body" && !(begins && !startPick)) {
      const index = endBodies.indexOf(ref.item);
      if (index < 0) return false;
      fields.endBody.value = index;
      propForm.oninput();
      return true;
    }
    // A missing start is picked first, then every pick sets the end.
    const first = begins && (!ends || !startPick || startPick.kept && endPick && !endPick.kept);
    const want = first ? begins : ends;
    if (!want) return false;
    const found = pickedReference(ref, want);
    if (!found) {
      notice(want === "point" ? "Choose a vertex or a circular edge." : "Choose a flat face.");
      return true;
    }
    if (want === "plane" && Math.abs(new T.Vector3().fromArray(found.where.matrix, 8).dot(z)) < 0.02) {
      notice("Choose a face that crosses the extrusion direction.");
      return true;
    }
    if (first) startPick = found;
    else endPick = found;
    propForm.oninput();
    return true;
  });
  if (!fields.depth.disabled) {
    fields.depth.focus();
    fields.depth.select();
  }
}
// Merge result joins the bodies a new feature touches. A feature that
// touches nothing stays a body of its own.
function touchedTarget(g, targets, chosen) {
  const box = new T.Box3().setFromBufferAttribute(g.attributes.position).expandByScalar(1e-4);
  const touches = (i) => {
    const mesh = model.children.find((o) => o.isMesh && o.userData.id === targets[i]);
    return mesh && box.intersectsBox(new T.Box3().setFromBufferAttribute(mesh.geometry.attributes.position));
  };
  return touches(chosen) ? chosen : targets.findIndex((_, i) => touches(i));
}
// Shared by extrusions, revolves and sweeps.
const thinTypes = ["One-Direction", "Mid-Plane", "Two-Direction"];
function thinFields(f, editing) {
  return {
    thinType: { label: "Type", options: thinTypes, value: f.thinType ?? 1 },
    thinWall: { internalLength: true, label: "Thickness", value: f.thinWall || 3, min: 0.001 },
    thinWall2: { internalLength: true, label: "Thickness 2", value: f.thinWall2 || f.thinWall || 3, min: 0.001 },
    thinReverse: { label: "Reverse wall side", type: "checkbox", value: !!f.thinReverse },
  };
}
const thinValues = (v) => v.thin
  ? { thinType: v.thinType, thinWall: v.thinWall, thinWall2: v.thinType === 2 ? v.thinWall2 : undefined,
      thinReverse: (!v.thinType && v.thinReverse) || undefined }
  : { thinWall: v.thinWall };
function showThin(fields, v, on) {
  for (const [key, used] of [["thinType", on], ["thinWall", on], ["thinWall2", on && v.thinType === 2],
    ["thinReverse", on && !v.thinType]]) {
    fields[key].closest(".pm-row").hidden = !used;
    fields[key].disabled = !used;
  }
}

function refreshSensors() {
  sensorValues = (doc.measureSensors || []).map(sensor =>
    sensorStatus(sensor, model, activeUnit()),
  );
}

function editSensor(sensor, index = -1) {
  const sensors = doc.measureSensors || [];
  let id = sensors.length + 1;
  while (sensors.some(s => s.name === "Measurement" + id)) id++;
  sensorDialog({
    sensor: { name: "Measurement" + id, ...sensor },
    model, unit: activeUnit(), escape, openModal,
    save(updated) {
      expandedNodes.add("sensors");
      change(() => {
        doc.measureSensors ??= [];
        if (index < 0) doc.measureSensors.push(updated);
        else doc.measureSensors[index] = updated;
      });
    },
    remove: index < 0 ? null : () => change(() => doc.measureSensors.splice(index, 1)),
  });
}

function stopMeasure() {
  measuring?.dispose();
  measuring = null;
}

function toggleMeasure() {
  if (measuring) {
    stopMeasure();
    ui();
    render();
    if (inSketchMode) notice("Editing sketch");
    return;
  }
  if (propOpen) return notice("Accept or cancel the current command before measuring.");
  stopPicking();
  closePopups();
  closeModifyDim();
  startupPicker.hidden = viewSelector.hidden = zoomBox.hidden = true;
  zoomAreaActive = false;
  zoomStart = downPos = null;
  cancelAnimationFrame(hoverRequest);
  const initial = selectedFace;
  clearFace();
  if (inSketchMode) {
    tool = "";
    points = [];
    dimPick = lastSnap = null;
    sketchSel = [];
    draw();
  }
  if (isDrawingDoc()) {
    drwTool = "";
    drwPts = [];
    sheetRefs = [];
    drwSel = -1;
    renderSheet2d();
  }
  measuring = openMeasure({
    viewport: area, canvas, draft, sheet: sheet2d, model, camera, scene,
    mode: isDrawingDoc() ? "sheet" : inSketchMode ? "sketch" : "model",
    pick, doc, download, initial: inSketchMode || isDrawingDoc() ? null : initial,
    sketch: activeSketch(), frame: sketchStart?.frame,
    sectionLayer, zonal: sectionState.zonal, unit: activeUnit(),
    ico, escape, notice, render, close: toggleMeasure, addSensor: editSensor,
  });
  ui();
}

function selectedMaterial() {
  const body = item();
  return body && !line(body)
    ? body.physicalMaterial || doc.material
    : modelMaterial(doc);
}

// Target actual bodies, even when the command was launched from a face.
function bodyTargets() {
  const bodies = doc.items.filter((o) => !line(o));
  const labels = [
    "Entire model",
    ...bodies.map((o, i) => i + 1 + ". " + o.name),
  ];
  return { bodies, labels, scope: bodies.indexOf(item()) + 1 };
}

function editBodyMaterial() {
  const { bodies, labels, scope } = bodyTargets();
  const initial =
    bodies.length === 1 &&
    !bodies[0].physicalMaterial &&
    doc.docType !== "Assembly"
      ? 0
      : scope;
  openModal(
    "Material — SOLIDWORKS Materials",
    `<div class="pm-row"><label for="mat-target">Apply to</label>
      <select id="mat-target" name="scope" style="width:240px">${labels
        .map(
          (name, i) =>
            `<option value="${i}" ${i === initial ? "selected" : ""}>${escape(name)}</option>`,
        )
        .join("")}</select></div>
    <div class="pm-row"><label for="mat-name">Material</label>
      <select id="mat-name" name="mat" required style="width:240px">
      <option value="" disabled>Choose a material</option>
      ${MATERIALS.map((m) => `<option value="${escape(m.name)}">${escape(m.name)} (${m.density} g/cm³)</option>`).join("")}
      </select></div>
    <label><input name="applyColor" type="checkbox" checked> Use material color and remove transparency</label>
    <p class="pm-info">Clear the checkbox to keep existing colors. Entire model replaces individual material assignments, including hidden bodies.</p>`,
    (frm) => {
      const chosen = frm.elements.mat.value;
      const index = +frm.elements.scope.value;
      const target = bodies[index - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            if (frm.elements.applyColor.checked) {
              delete body.color;
              body.transparent = false;
            } else {
              body.color ??= getMaterial(
                body.physicalMaterial || doc.material,
              ).color;
            }
            if (target) body.physicalMaterial = chosen;
            else delete body.physicalMaterial;
          }
          if (!target) doc.material = chosen;
        })
      )
        notice(`${labels[index]} — ${chosen}`);
    },
    { okText: "Apply" },
  );
  const fields = modalForm.elements;
  const refresh = () => {
    const target = bodies[+fields.scope.value - 1];
    const current = target
      ? target.physicalMaterial || doc.material
      : modelMaterial(doc);
    fields.mat.value = MATERIALS.some((m) => m.name === current) ? current : "";
  };
  fields.scope.onchange = refresh;
  refresh();
}

function editBodyAppearance() {
  const { bodies, labels, scope } = bodyTargets();
  if (!bodies.length) return notice("Create or open a body first.");
  clearFace();
  const colorOf = (body) =>
    body.color || getMaterial(body.physicalMaterial || doc.material).color;
  const initial = bodies[scope - 1] || bodies[0];
  const previews = model.children
    .filter((o) => o.isMesh && o.material.color)
    .map((o) => ({
      body: doc.items[o.userData.id],
      mat: o.material,
      color: o.material.color.clone(),
      opacity: o.material.opacity,
      transparent: o.material.transparent,
    }));
  function preview(v) {
    for (const { body, mat, color, opacity, transparent } of previews) {
      const active = v && (!v.scope || bodies[v.scope - 1] === body);
      if (active) mat.color.set(v.color);
      else mat.color.copy(color);
      mat.opacity = active
        ? v.transparent
          ? 1 - (body.sourceAppearance?.transparency || 0.52)
          : 1
        : opacity;
      const blend = active ? v.transparent : transparent;
      if (blend !== mat.transparent) {
        mat.transparent = blend;
        mat.needsUpdate = true;
      }
    }
    render();
  }
  openPropertyManager(
    "Appearances",
    [
      {
        title: "Color",
        fields: {
          scope: { label: "Apply to", options: labels, value: scope },
          color: {
            label: "Surface Color",
            type: "color",
            value: colorOf(initial),
          },
          transparent: {
            label: "Transparent",
            type: "checkbox",
            value: !!initial.transparent,
          },
        },
      },
    ],
    (v) => {
      const target = bodies[v.scope - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            body.color = v.color;
            body.transparent = v.transparent;
          }
        })
      )
        notice("Appearance applied to " + labels[v.scope]);
    },
    {
      icon: "Appearance",
      info: "Color and transparency affect the display only. Use Edit Material to change density. Use a shaded view to see colors.",
      onPreview: preview,
      onCleanup: () => preview(null),
    },
  );
  const fields = propForm.elements;
  fields.scope.oninput = () => {
    const body = bodies[+fields.scope.value - 1];
    if (!body) return;
    fields.color.value = colorOf(body);
    fields.transparent.checked = !!body.transparent;
  };
  fields.color.onchange = () => propForm.oninput?.();
}

// Everything a PropertyManager built by openWorkshop needs from the app.
const patternNames = ["Linear Pattern", "Circular Pattern", "Curve Driven Pattern",
  "Sketch Driven Pattern", "Fill Pattern", "Mirror"];
function workshopContext(command, f, index, edit) {
  const limit = rollbackIdx ?? doc.items.length;
  const pattern = patternNames.includes(command);
  return {
        doc,
        limit,
        orientation: selectedPlane
          ? Math.max(0, ["Top", "Front", "Right"].indexOf(plane))
          : 0,
        planes: (doc.planes || []).map((p) => ({ name: p.name, matrix: profileFrame({ plane: p.base, planeOffset: p.support ? 0 : p.offset, support: p.support }).toArray() })),
        unit: activeUnit(),
        camera,
        orbit,
        model,
        previewGroup,
        render,
        form: propForm,
        setReferencePicker,
        setFacePicker(fn) {
          setReferencePicker(fn && (({support, item}) => {
            if (!support || item !== f) return notice("Select a flat face on the active solid.");
            fn(support);
          }));
        },
        setEdgePicker: (fn) => {
          pickSheetEdge = fn;
        },
        fitPreview: () => {
          if (!pattern) return fit(undefined, previewGroup);
          const group = new T.Group();
          group.children = [
            ...previewGroup.children,
            ...model.children.filter((o) => o.visible),
          ];
          fit(undefined, group);
        },
        openPropertyManager,
        openModal,
        download,
        notice,
        clearFace,
        change,
        commit(result) {
          change(() => {
            rollbackIdx = null;
            // A cap set into a member shortens that member.
            for (const { item: body, set } of result.changes || []) Object.assign(body, set);
            // Connect picked faces, axes and sketches now that the edit is real.
            for (const { target, key, pick, sketch } of result.links || [])
              if (sketch) target[key].cadId = featureId(doc, sketch);
              else target[key] = linkPick(pick);
            if (result.inspect) {
              f.analysis = result.inspect;
              sel = index;
              expandedNodes.add("feat-" + sel);
            } else if (result.replaceBody) {
              doc.items[doc.items.indexOf(result.replaceBody)] = result.items[0];
              for (const used of result.absorb || []) used.hidden = true;
              if (result.items[0].type === "SheetMetal") expandedNodes.add("feat-" + doc.items.indexOf(result.items[0]));
              for (const used of [result.consume, ...(result.consumeMore || [])])
                if (used) removeItem(doc.items.indexOf(used));
              sel = doc.items.indexOf(result.items[0]);
            } else if (result.copies) {
              for (const part of result.items) {
                if(pattern) linkInstance(doc,f,part,command);
                else independentCopy(part);
                sel = doc.items.push(part) - 1;
              }
            } else if (edit || result.replace) {
              doc.items[index] = result.items[0];
              sel = index;
              for (const used of result.absorb || []) used.hidden = true;
              if (result.items[0].ops?.length) expandedNodes.add("feat-" + index);
              if (f.type === "SheetMetal") expandedNodes.add("feat-" + sel);
            } else {
              // Parents keep an id so that later edits to them reach this feature.
              for (const part of result.items)
                for (const parent of [part.source, part.other, part.path, part.guide, part.profile, part.tool, part.stock, part.section, ...(part.sections || []), ...(part.others || [])])
                  if (parent && doc.items.includes(parent)) featureId(doc, parent);
              const added = structuredClone(result.items);
              for (const source of result.hide || []) source.hidden = true;
              for (const part of added) {
                const prefix =
                  part.command === "Tooling Split"
                    ? part.upper
                      ? "Cavity"
                      : "Core"
                    : part.command === "Core" && part.piece === "rest" ? "Mold-Body"
                    : part.command === "Base Flange/Tab"
                      ? "Base-Flange"
                      : part.command.replace("/Base", "").replaceAll(" ", "-");
                part.name = nextFeatureName(prefix);
                if (isSurface(part)) part.color = "#87c5dc";
                if (part.upper) part.color = "#96bbce";
                sel = doc.items.push(part) - 1;
                if (part.type === "SheetMetal")
                  expandedNodes.add("feat-" + sel);
              }
            }
          }, !result.inspect);
          if (result.inspect)
            notice(
              command +
                " active · Choose Clear Analysis to return to normal shading.",
            );
        },
        };
}
// Patterns and shells, both new and already in the tree of a body.
function openFeaturePanel(command, opIndex = -1) {
  const limit = rollbackIdx ?? doc.items.length;
  const editing = opIndex >= 0, selected = item(), thin = sheetFeatureCommands.includes(command);
  if (thin && !editing)
    try {
      sel = doc.items.indexOf(featureBody(command, selected, doc.items.slice(0, limit)));
    } catch (error) {
      return notice(error.message);
    }
  const index = sel, f = item();
  numberOperations(doc);
  const before = editing
    ? evaluate({ ...f, ops: f.ops.slice(0, opIndex),
        edgeBlends: (f.edgeBlends || []).filter((e) => e.after <= opIndex) }).geometry
    : null;
  const prefix = { "Linear Pattern": "LPattern", "Circular Pattern": "CirPattern", "Curve Driven Pattern": "CrvPattern",
    "Sketch Driven Pattern": "Sketch-Pattern", "Fill Pattern": "Fill Pattern", Mirror: "Mirror", Shell: "Shell",
    Rip: "Rip", Vent: "Vent", "Forming Tool": "Forming Tool" }[command];
  const name = nextFeatureName(prefix);
  try {
    const panel = thin
      ? sheetFeaturePanel(command, f, { opIndex, name, items: doc.items.slice(0, limit), selected, face: selectedFace,
          thickness: f.type === "SheetMetal" ? f.thickness : f.shell || f.ops?.find((op) => op.item.type === "ShellFeature")?.item.thickness || 0 })
      : command === "Shell"
      ? shellCommand(f, selectedFace, { opIndex, name, unit: activeUnit() })
      : patternCommand(command, f, { size: size(f), box: bounds(f), datums: doc.datums, opIndex, name,
          sketches: doc.items.slice(0, limit).filter((s) => line(s) && !s.hidden) });
    return openWorkshop(command, {
      ...workshopContext(command, f, index, false), panel, before, item: f,
      items: doc.items.slice(0, limit), edit: false, face: selectedFace,
    });
  } catch (error) {
    before?.dispose();
    return notice(error.message);
  }
}

function act(n) {
  if (/^mate:/.test(n)) {
    if (propOpen || inSketchMode) return notice("Finish or cancel the current command first.");
    const [, id, action] = n.split(":");
    return tryAssembly(assembly.mateAction, id, action);
  }
  if (modal.open) return;
  if (isDrawingDoc() && sheetLabelDrag) return;
  if (isDrawingDoc() && !modifyDimEl.hidden) {
    if (n === "Finish") return $("#md-ok").click();
    if (n === "Cancel Sketch" || n === "Select") return $("#md-cancel").click();
    return notice("Accept or cancel the dimension first.");
  }
  lastEntityTap=null;
  dismissSize();
  faceBar.hidden = true;
  if (n === "Close") return closeDesign(activeDocument);
  if (!activeDocument && !["New","Open","Sample Part","New 2D Drawing","Options","Quick Help"].includes(n)) {
    showStartupPicker();
    return;
  }
  if (["New","Open","Sample Part"].includes(n) && !canLeaveDesign()) return;
  if (n === "Measure") return toggleMeasure();
  if (measuring) {
    if (/^id[0-9]+$/.test(n) && !inSketchMode && !isDrawingDoc())
      return measuring.treeItem(+n.slice(2));
    if (n === "Select") return toggleMeasure();
    const navigation = ["Zoom to Fit", "Zoom In", "Zoom Out", "Previous View",
      "NormalTo", "View", "Evaluate", "Isometric", "Front", "Top", "Right", "Back", "Left", "Bottom"];
    if (!navigation.includes(n) || (n === "View" && inSketchMode)) toggleMeasure();
  }
  if (n.startsWith("feature:")) {
    closePopups();
    return featureAction(n);
  }
  if (n === "What's Wrong?") {
    closePopups();
    return showIssues();
  }
  if (n.startsWith("sensor:")) {
    const i = +n.slice(7);
    return editSensor(doc.measureSensors[i], i);
  }
  if (n === "Face Sketch") {
    closePopups();
    return chooseSupport();
  }
  if (pickingPlane && pendingFeature && /^id[0-9]+$/.test(n) && line(doc.items[+n.slice(2)]))
    return useExistingProfile(+n.slice(2));
  if (
    pickingPlane &&
    !["Front", "Top", "Right"].includes(n) &&
    !n.startsWith("plane:")
  ) {
    stopPicking();
    pendingFeature = "";
  }
  if (activeDocument) startupPicker.hidden = true;
  closePopups();

  if (
    inSketchMode &&
    propOpen &&
    !["Finish", "Select", "Cancel Sketch"].includes(n)
  )
    return notice("Finish or cancel the current command first.");
  if (inSketchMode && n === "Zoom to Fit") return fit();
  if (
    inSketchMode &&
    (n === "Front" || n === "Top" || n === "Right" || n.startsWith("plane:"))
  )
    return notice("Exit the active sketch before selecting another plane.");
  if (
    propOpen &&
    [
      "Undo",
      "Redo",
      "Delete",
      "Edit Feature",
      "Edit Sketch",
      "Rebuild",
    ].includes(n)
  )
    return notice("Accept or cancel the current command first.");
  if (inSketchMode && (n === "Undo" || n === "Redo"))
    return stepSketch(n === "Undo");
  if (
    inSketchMode &&
    !propOpen &&
    (n === "Finish" || n === "Exit Sketch" || n === "Sketch")
  ) {
    if (points.length >= 2) finish();
    const next = pendingFeature;
    if (endSketch()) {
      tab = "Features";
      ui();
      if (next && line(item())) act(next);
    }
    return;
  }
  if (["Section Properties","Check Geometry","Mass Properties","Properties"].includes(n)) {
    if (propOpen) return notice("Accept or cancel the preview before evaluating the model.");
    return evaluateReport(n, {model, doc, selection:sel, support:selectedFace?.support,
      sketch:inSketchMode ? activeSketch() : line(item()) ? item() : null,
      section:sectionState,openModal,units:UNITS,escape,download,notice,
      showComMarker, setComMarker: (value) => {
        showComMarker = value;
        updateComMarker();
        render();
      }});
  }
  if (n === "Convert Entities"||n==="Convert Selected Edges") {
    if (!inSketchMode && selectedFace?.support) enterSketchMode();
    if (!sketchSupport?.loops.length)
      return notice(
        "Select a flat face and start a sketch to convert its edges.",
      );
    if(n==="Convert Selected Edges")return convertEdges();
    return commitSketchMutation((sk) => {
      for (const loop of sketchSupport.loops)
        sk.entities.push({ id: nextEntId(sk), ...profileFromLoop(loop) });
    });
  }
  if (n === "Finish") {
    if (propOpen) {
      if (propForm.querySelector(".pm-ok").disabled) return;
      propForm.requestSubmit();
      return;
    }
    if (isDrawingDoc()) {
      finishDrwChain();
      drwTool = "";
      ui();
      return;
    }
    if (points.length >= 2) finish();
    endSketch();
    return;
  }
  if (n === "Select" && propOpen) return closePropertyManager();
  if (n === "Select" && inSketchMode) {
    notice("Select sketch entities · Exit Sketch when finished");
    closeModifyDim();
    liveDimPill.hidden = true;
    lastSnap = null;
    tool = "";
    points = [];
    dimPick = null;
    draw(lastSketchCursor);
    ui();
    return;
  }
  if (n === "Cancel Sketch" || n === "Select") {
    liveDimPill.hidden = true;
    if (propOpen) return closePropertyManager();
    if (inSketchMode) return endSketch(true, true);
    if (isDrawingDoc()) {
      drwTool = "";
      drwPts = [];
      sheetRefs = [];
      drwSel = -1;
      ui();
      return;
    }
    endSketch();
    zoomAreaActive = false;
    sel = -1;
    rebuild();
    return;
  }
  if (n === "Rebuild") {
    if (isDrawingDoc()) {
      renderSheet2d();
      notice("Drawing sheet rebuilt cleanly");
      return;
    }
    rebuild();
    fit();
    notice("Model rebuilt cleanly (0 errors, 0 warnings)");
    return;
  }
  if (n === "Collapse Tree") {
    expandedNodes.clear();
    expandedNodes.add("root");
    tree();
    return;
  }

  // Standalone 2D Drawing entity selection from tree
  if (/^sheet:/.test(n)) return sheetAction(n.split(":")[2], +n.split(":")[1]);
  if (n === "Add Sheet") return sheetAction("add");
  if (n.startsWith("ent")) {
    drwSel = +n.slice(3);
    if (ensureDrawing().entities[drwSel]?.dimension && !propOpen)
      return editSheetDimension(drwSel, ...lastMouse);
    renderSheet2d();
    ui();
    return;
  }

  let editBlend,editHole;
  if(n.startsWith("hole:")){
    if(propOpen||inSketchMode)return notice("Finish the current command first.");
    const [,idx,k]=n.split(":");
    sel=+idx; editHole=+k;
    if(!item()?.ops?.[editHole]?.holeSpec||item().hidden)return notice("Show the original body to edit the hole.");
    clearFace();n="Hole Wizard";
  }
  if (n.startsWith("blend:")) {
    if (propOpen || inSketchMode) return notice("Finish or cancel the current command first.");
    const [, idx, k] = n.split(":");
    if (!model.children.some(o => o.userData.id === +idx))
      return notice("Show the body before editing the feature.");
    sel = +idx;
    editBlend = +k;
    n = item().edgeBlends[editBlend].round ? "Fillet" : "Chamfer";
    clearFace();
  }
  let weldEdit = -1;
  if (/^weld:/.test(n)) {
    weldEdit = +n.split(":")[1];
    n = "Weld Bead";
  }
  if (/^(flange|flat|fold|corner|break):/.test(n) && !propOpen && !inSketchMode) {
    const [kind, i, k] = n.split(":");
    sel = +i;
    clearFace();
    if (kind === "flat") return act("Flatten");
    if (kind === "corner") return act("Closed Corner");
    if (kind === "break") {
      act("Cross-Break");
      const which = propForm.elements.which;
      if (which) {
        which.value = +k + 1;
        which.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    if (kind === "fold") {
      const { folds } = item(), jog = folds[+k].kind;
      act(jog === "jog" ? "Jog" : "Sketched Bend");
      const which = propForm.elements.which;
      if (which) {
        which.value = folds.slice(0, +k + 1).filter((f) => f.kind === jog).length;
        which.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }
    const bend = item()?.bends?.[+k];
    if (bend?.miter) return act("Miter Flange");
    act(bend?.hem || bend?.angle === 180 ? "Hem" : "Edge Flange");
    const edge = propForm.elements.edge;
    if (edge) {
      edge.value = straightEdges(item()).indexOf(+k);
      edge.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return;
  }
  if (n.startsWith("edit-shell:")&&!propOpen&&!inSketchMode){
    sel=+n.split(":")[1];
    clearFace();
    return act("Shell");
  }
  if (n.startsWith("preset:") && !propOpen && !inSketchMode) {
    sel = +n.slice(7);
    return act("Edit Feature");
  }
  if (n.startsWith("profile:") || n.startsWith("operation:")) {
    if (inSketchMode || propOpen)
      return notice("Finish or cancel the current command first.");
    const [kind, idx, k] = n.split(":");
    sel = +idx;
    if (kind === "profile") return enterSketchMode(sel, "", +k);
    const op = item().ops[+k];
    if (isBodyFeature(op.item)) {
      if (item().hidden) return notice("Show the body before editing the feature.");
      clearFace();
      return openFeaturePanel(op.item.command || "Shell", +k);
    }
    if (op.item.revolve) return editRevolve(op.item, op.cut, true, +k);
    return editExtrusion(op.item, op.cut, true, +k);
  }
  if (n.startsWith("id") && inSketchMode)
    return notice("Finish or cancel the active sketch first.");
  if (n.startsWith("id")) {
    if (propOpen && solidSelection?.tree) return solidSelection.tree(+n.slice(2));
    if (propOpen) return;
    selectedPlane = false;
    sel = +n.slice(2);
    rebuild();
    return;
  }
  if (n.startsWith("datum:")) {
    if (inSketchMode || propOpen)
      return notice("Finish the active command first.");
    const index = +n.slice(6);
    return editDatum(!!doc.datums[index].direction, index);
  }
  if (n.startsWith("pick-plane:") && solidSelection?.tree) {
    const index = +n.split(":")[1];
    const cp = doc.planes?.[index - 3] || {base: ["Front", "Top", "Right"][index]};
    const frame = profileFrame({plane:cp.base,planeOffset:cp.offset,support:cp.support});
    const support = {matrix:frame.toArray(),loops:[],size:[100,100],planeName:cp.name};
    return solidSelection.tree(null, {support, hit:{point:new T.Vector3().setFromMatrixPosition(frame)}});
  }
  if (n.startsWith("edit-plane:")) {
    closePopups();
    if (propOpen || inSketchMode) return notice("Finish or cancel the current command first.");
    return createReferencePlane(+n.slice(11));
  }
  if (n.startsWith("plane:")) {
    const cp = (doc.planes || []).find((p) => p.name === n.slice(6));
    if (cp) return pickPlane(cp.name);
    return;
  }

  // Switch cleanly into Standalone 2D Engineering Drawing Mode
  if (n === "2D Drawing" || n === "New 2D Drawing") {
    if (inSketchMode && !endSketch()) return;
    if (isDrawingDoc() && n === "2D Drawing") return;
    if (n === "New 2D Drawing") {
      createNewDocument("Drawing", nextName("Drawing"), "A3 (ISO)");
      return;
    }
    doc.docType = "Drawing";
    ensureDrawing();
    autosave();
    tab = "Sketch";
    drwTool = "";
    ui();
    fitSheet2d();
    return;
  }

  // Switch tabs within the active document's CommandManager
  const rSet = activeRibbons();
  if (!isDrawingDoc() && n === "Sketch" && tab === "Sketch") {
    chooseSupport();
    return;
  }
  if (n in rSet) {
    if (propOpen) closePropertyManager();
    // Switching between Sketch & Features tabs while sketching keeps the active sketch open (just like SW 2014!)
    if (!isDrawingDoc() && n !== "Sketch" && n !== "Features" && n !== "Evaluate" && inSketchMode) {
      if (!endSketch()) return;
    }
    tab = n;
    ui();
    return;
  }
  if (n === "Grid Snap") {
    snap = !snap;
    if (isDrawingDoc()) ensureDrawing().showGrid = snap;
    ui();
    if (isDrawingDoc()) renderSheet2d();
    else if (inSketchMode) draw(lastSketchCursor);
    else render();
    return;
  }

  // Standalone 2D Engineering Drawing commands
  if (isDrawingDoc()) {
    if (n === "Break") return runSheet(() => sheetViews.breakTool(sheetApp()));
    if (DRW_TOOLS.includes(n)) {
      if (propOpen) closePropertyManager();
      dismissSize();
      liveDimPill.hidden = true;
      drwTool = drwTool === n ? "" : n;
      drwPts = [];
      sheetRefs = [];
      drwSel = -1;
      entityPaneDismissed = false;
      ui();
      if (drwTool) {
        notice(
          sheetViews.sheetPrompts[drwTool] || `2D Tool Active: ${drwTool} · Click on the sheet to draw, type numbers mid-draw, or enter values on left`,
        );
      }
      return;
    }
    if (n === "BOM Table") {
      const drw = ensureDrawing();
      const rows = sheetViews.bomRows(doc);
      if (!rows.length)
        return notice("A bill of materials requires a model. Switch to 2D Drawing from a part or assembly.");
      addDrawingEntity({
        type: "BOM Table",
        name: "BOM Table",
        ...sheetViews.tableAt(sheetApp(), 112),
        rows,
        linked: true,
      });
      return;
    }
    if (n === "Standard 3 View") return insertModelViews2d(true);
    if (n === "Model View") return insertModelViews2d(false);
    if (n === "Model Items") return runSheet(() => sheetViews.modelItems(sheetApp()));
    if (n === "Alternate Position View") return runSheet(() => sheetViews.alternatePosition(sheetApp(), ensureDrawing().entities[drwSel]));
    if (n === "Auto Balloon") return runSheet(() => sheetViews.autoBalloon(sheetApp(), ensureDrawing().entities[drwSel]));
    if (["Hole Table", "Revision Table", "General Table"].includes(n)) return runSheet(() => sheetViews.sheetTable(sheetApp(), n, ensureDrawing().entities[drwSel]));
    if (n === "Sheet Format") {
      const drw = ensureDrawing();
      const cp = doc.customProps || {};
      const fmtKeys = Object.keys(SHEET_FORMATS);
      return openPropertyManager(
        "Sheet Properties",
        [
          {
            title: "Sheet Format / Size",
            fields: {
              format: {
                label: "Standard Sheet Size",
                options: fmtKeys,
                value: Math.max(0, fmtKeys.indexOf(drw.format)),
              },
              scale: { label: "Drawing Scale", value: drw.scale || "1:1" },
            },
          },
          {
            title: "Title Block Fields",
            fields: {
              title: { label: "Title", value: doc.name },
              partNo: { label: "Drawing No.", value: cp.PartNo || "SW2014-DWG-01" },
              desc: { label: "Description", value: cp.Description || "" },
              drawnBy: { label: "Drawn By", value: cp.DrawnBy || "Engineer" },
              rev: { label: "Revision", value: cp.Revision || "A" },
            },
          },
        ],
        (v) => {
          change(() => {
            drw.format = fmtKeys[v.format];
            drw.scale = v.scale || "1:1";
            doc.name = v.title || doc.name;
            doc.customProps = {
              ...cp,
              PartNo: v.partNo,
              Description: v.desc,
              DrawnBy: v.drawnBy,
              Revision: v.rev,
            };
          });
          fitSheet2d();
        },
        { icon: "Sheet Format" },
      );
    }
    if (n === "Print") return printSheet();
    if (n === "Export PNG") {
      exportDrawingPng(doc, (blob) => download(blob, "png"));
      notice("Exported 2D engineering drawing sheet as PNG");
      return;
    }
    if (n === "Export SVG") {
      download(buildStandaloneSvg(doc), "svg");
      notice("Exported 2D engineering drawing sheet as vector SVG");
      return;
    }
    if (n === "Zoom to Fit") return fitSheet2d();
    if (n === "Zoom In" || n === "Zoom Out") {
      const f = n === "Zoom In" ? 0.8 : 1.25;
      const nw = drwCam.w * f,
        nh = drwCam.h * f;
      drwCam.x += (drwCam.w - nw) / 2;
      drwCam.y += (drwCam.h - nh) / 2;
      drwCam.w = nw;
      drwCam.h = nh;
      return renderSheet2d();
    }
    if (n === "Delete") {
      if (!ensureDrawing().entities[drwSel]) return notice("Select a drawing entity to delete.");
      change(() => {
        deleteSheetEntity(ensureDrawing().entities, drwSel);
        drwSel = -1;
      });
      renderSheet2d();
      return;
    }
    if (n === "Edit Feature" && drwSel >= 0) return editDrawingEntity(drwSel);
    if (n === "Model") {
      doc.docType = "Part";
      tab = "Features";
      drwTool = "";
      ui();
      fit("Isometric");
      return;
    }
    if (n === "Assembly") {
      doc.docType = "Assembly";
      tab = "Assembly";
      drwTool = "";
      ui();
      fit("Isometric");
      return;
    }
  }

  const in3d = line(item()) && item().space && !(item().curve && n === "Edit Feature");
  if (n === "3D Sketch" || (in3d && !item().curve && !inSketchMode && (n === "Edit Sketch" || n === "Edit Feature"))) {
    if (inSketchMode && !endSketch()) return;
    if (propOpen) closePropertyManager();
    if (exploded) return notice("Collapse the exploded view first.");
    return start3dSketch(n === "3D Sketch" ? null : item());
  }
  if (in3d && /^(Extruded|Revolved) (Boss\/Base|Cut|Surface)$/.test(n))
    return notice("Use a 2D sketch for this feature. A 3D sketch can be a sweep path, a pattern curve or the lines of structural members.");
  // Edit Sketch on any selected Sketch / Extrude / Revolve feature!
  if (n === "Edit Sketch" && inSketchMode) return;
  if (n === "Edit Sketch") {
    const inputs=inputSketches(item(),doc.items);
    if(inputs.length===1)return enterSketchMode(inputs[0]);
    if(inputs.length>1)return openPropertyManager("Edit Sketch",[{title:"Input sketches",fields:{profile:{label:"Sketch",options:inputs.map(i=>doc.items[i].name),value:0}}}],v=>enterSketchMode(inputs[v.profile]));
    if (sel >= 0 && doc.items[sel]?.type === "Sketch") {
      enterSketchMode(sel, "");
      return;
    }
    return notice("Select a Sketch, Boss-Extrude, or Revolve feature to Edit Sketch");
  }

  // Sketching & Parametric Detailing tools (stay inside persistent Edit Sketch Mode!)
  if (inSketchMode && (n === "Fillet" || n === "Chamfer")) n = "Sketch " + n;
  if (n === "Sketch Fillet" || n === "Sketch Chamfer") return startSketchCorners(n);
  const SKETCH_TOOLS = [
    "Line",
    "Centerline",
    "Circle",
    "Rectangle",
    "Center Rectangle",
    "Straight Slot",
    "3 Point Arc",
    "Polygon",
    ...Object.keys(sketchTools),
    "Extend Entities",
    "Split Entities",
    "Trim Entities",
  ];
  if (n === "Equation Driven Curve") return equationCurve();
  if (SKETCH_TOOLS.includes(n) || (n === "Smart Dimension" && inSketchMode)) {
    if (propOpen) closePropertyManager();
    closeModifyDim();
    dismissSize();
    liveDimPill.hidden = true;
    entityPaneDismissed = false;
    if (!inSketchMode) {
      if (selectedFace && !selectedFace.support) return chooseSupport();
      const existing = sel >= 0 && line(doc.items[sel]) && !doc.items[sel].space ? sel : -1;
      enterSketchMode(existing, n);
    } else {
      sketchSel = [];
      tool = tool === n ? "" : n;
      if (tool === "Smart Dimension") {
        sketchSel = [];
        dimMode = "auto";
        dimReference = false;
      }
      points = [];
      dimPick = null;
      draw(lastSketchCursor);
      ui();
    }
    return;
  }

  if (edits.includes(n)) return sketchEdit(n);
  if (n === "Construction Geometry") {
    if (!inSketchMode || !sketchSel.length) return sketchEdit(n);
    return commitSketchMutation(s => toggleConstruction(s.entities, sketchSel));
  }
  if (n === "Check Sketch for Feature") {
    const s = inSketchMode ? activeSketch() : item();
    if (!s || s.type !== "Sketch") return notice("Choose a sketch first.");
    const contours = extractSketchShapes(s);
    const holes = contours.reduce((n, c) => n + c.holes.length, 0);
    const issues=sketchIssues(s);
    const affected=[...new Set([...issues.values()].flatMap(set=>[...set]))];
    const ends = s.entities
      .filter(
        (e) =>
          !e.construction &&
          !e.closed &&
          ["line", "arc", "spline"].includes(e.kind),
      )
      .flatMap((e) => {
        const a = trace(e);
        return [a[0], a.at(-1)];
      });
    const gaps = ends.filter(
      (a) => ends.filter((b) => dist(a, b) < 1e-5).length === 1,
    );
    return openModal(
      n,
      "<p>" +
        contours.length +
        " closed profiles · " +
        holes +
        " inner loops · " +
        gaps.length +
        " open endpoints</p><p>" +
        (gaps.length
          ? "Open ends ("+activeUnit().len+") " +
            gaps
              .slice(0, 12)
              .map((a) => a.map(fmtLen).join(", "))
              .join(" / ")
          : "No isolated endpoints detected.") +
        "</p>"+[...issues].map(([reason,ids])=>"<p>"+reason+" · "+escape([...ids].slice(0,20).join(", "))+"</p>").join("")+
        "<p>Checks sampled curves and straight segments. Open chains may be used for thin features.</p>",
      () => {
        if(!affected.length)return;
        if(!inSketchMode)enterSketchMode(sel);
        act("Select");
        sketchSel=affected;
        draw();ui();
      },
      { okText: affected.length?"Select affected":"Close", cancelText: affected.length?"Close":"" },
    );
  }

  // Exiting sketch cleanly when invoking a 3D Feature command (Extrude / Revolve / Exit Sketch)
  if (inSketchMode) {
    if (points.length >= 2 && tool && tool !== "Smart Dimension") finish();
    if (!endSketch()) return;
  }

  let f = item();
  if ((!f || line(f) || f.hidden || isSurface(f)) && [
    "Shell", "Draft", "Dome", "Hole Wizard", "Linear Pattern", "Circular Pattern",
    "Sketch Driven Pattern", "Curve Driven Pattern", "Fill Pattern", "Mirror", "Split", "Intersect",
    "Split Line", "Flex", "Deform", "Indent", "Face Fillet",
  ].includes(n)) {
    if (propOpen) return notice("Finish or cancel the current command first.");
    const solids = model.children.filter(o => o.visible && o.isMesh && !o.geometry.userData.surface);
    if (solids.length > 1) return selectSourceBody(n, solids);
    if (!solids.length) return notice("Show or create a solid body first.");
    sel = solids[0].userData.id;
    f = item();
    clearFace();
  }
  if (
    isSurface(f) &&
    [
      "Combine",
      "Subtract",
      "Hole Wizard",
      "Fillet",
      "Chamfer",
      "Shell",
    ].includes(n)
  )
    return notice("Thicken the surface before applying a solid feature.");
  const pattern = patternNames.includes(n);
  if (n === "Fillet" || n === "Chamfer") {
    if (propOpen) return notice("Accept or cancel the current command first.");
    if (exploded) return notice("Collapse the exploded view first.");
    try {
      const picker = solidPicker({
        name: n, model, doc, selectedFace, sel, camera, pick, render, editBlend,
        previewGroup, form: propForm,
        commit(index, result) {
          change(() => {
            doc.items[index] = result;
            expandedNodes.add("feat-" + index);
            sel = index;
          });
        },
      });
      if (n === "Fillet" && editBlend == null)
        picker.faceFillet = () => setTimeout(() => {
          closePropertyManager();
          act("Face Fillet");
        });
      clearFace();
      solidSelection = openBlendPanel(n, picker, propForm, activeUnit(), openPropertyManager,
        () => { solidSelection = null; });
    } catch (error) {
      notice(error.message);
    }
    return;
  }
  const modifier = n === "Shell";
  if (sheetFeatureCommands.includes(n)) {
    if (propOpen) return notice("Accept or cancel the current command first.");
    if (exploded) return notice("Collapse the exploded view first.");
    return openFeaturePanel(n);
  }
  const primitiveEdit=n==="Edit Feature"&&["Block","Cylinder","Sphere"].includes(f?.type);
  if ((pattern || modifier) && (!f || line(f)))
    return notice("Select a solid body first.");
  if (
    primitiveEdit || bodyCommands.has(n) ||
    modifier ||
    pattern ||
    specialtyCommands.has(n) ||
    (n === "Edit Feature" && specialtyCommands.has(f?.command))
  ) {
    if (propOpen) return notice("Accept or cancel the current command first.");
    if (exploded) return notice("Collapse the exploded view first.");
    const edit = n === "Edit Feature";
    const command = primitiveEdit?f.type:edit ? f.command : n;
    const limit = rollbackIdx ?? doc.items.length;
    const index = sel;
    try {
      if (modifier || pattern) return openFeaturePanel(n);
      const before = edit && f.source && ["Draft", "Dome", "Split", "Rib", "Split Line", "Flex", "Deform", "Indent", "Face Fillet", "Projected Curve"].includes(f.command)
        ? evaluate(f.source).geometry : null;
      return openWorkshop(command, {
        panel: bodyCommands.has(command)
          ? bodyPanel(command, doc.items.slice(0, limit), f, bounds,edit)
          : null,
        before,
        item: f,
        items: doc.items.slice(0, limit),
        edit,
        face: selectedFace,
        ...workshopContext(command, f, index, edit),
      });
    } catch (error) {
      return notice(error.message);
    }
  }
  switch (n) {
    case "Model":
    case "Exit Sketch":
      if (propOpen) closePropertyManager();
      doc.docType = "Part";
      tab = "Features";
      ui();
      return;

    case "New": {
      let chosenType = "Part";
      openModal(
        "New SOLIDWORKS Document",
        `<div class="new-doc-grid">
          <button type="button" class="new-doc-card selected" data-dtype="Part">
            ${ico("PartDoc")}<span>Part</span><small>3D solid model</small>
          </button>
          <button type="button" class="new-doc-card" data-dtype="Assembly">
            ${ico("AssemblyDoc")}<span>Assembly</span><small>Parts &amp; mates</small>
          </button>
          <button type="button" class="new-doc-card" data-dtype="Drawing">
            ${ico("DrawingDoc")}<span>Drawing</span><small>2D engineering sheet</small>
          </button>
        </div>
        <div class="pm-row"><label>Document Name</label><input name="name" type="text" required value="${nextName("Part")}" style="width:210px"/></div>
        <div class="pm-row" id="new-fmt-row" hidden style="margin-top:6px"><label>Sheet Format</label><select name="format" style="width:210px">${Object.keys(SHEET_FORMATS)
          .map((fm) => `<option value="${escape(fm)}">${escape(fm)}</option>`)
          .join("")}</select></div>
        <section class="recent-panel"><strong>Recent Files</strong><div class="recent-list"></div></section>`,
        (frm) => {
          const nm = frm.elements.name.value.trim() || "Part1";
          const fmt = frm.elements.format?.value || "A3 (ISO)";
          createNewDocument(chosenType, nm, fmt);
        },
      );
      populateRecent(modalForm.querySelector(".recent-list"));
      modalForm.querySelectorAll(".new-doc-card").forEach((c) => {
        c.onclick = () => {
          modalForm
            .querySelectorAll(".new-doc-card")
            .forEach((x) => x.classList.remove("selected"));
          c.classList.add("selected");
          chosenType = c.dataset.dtype;
          modalForm.elements.name.value = nextName(chosenType);
          $("#new-fmt-row").hidden = chosenType !== "Drawing";
        };
      });
      return;
    }

    case "Sample Part":
      return openDesign(example());

    case "Rename":
      return openModal(
        "Rename Document",
        `<div class="pm-row"><label>Document Name</label><input name="name" type="text" required value="${escape(doc.name)}" style="width:220px"/></div>`,
        (frm) => change(() => (doc.name = frm.elements.name.value.trim() || doc.name)),
      );

    case "Undo":
      return historyStep(undo, redo);
    case "Redo":
      return historyStep(redo, undo);
    case "Save": {
      const project = doc;
      const save = () => {
        const data = webProject(project, project.name, resolveMeshSync);
        downloadBlob(new Blob([data]), project.name + ".scadweb");
        notice(`Saved ${project.name}.scadweb`);
      };
      if (project.items.some(f => f.meshRef && !f.positions && !resolveMeshSync(f.meshRef)))
        return hydrateDocFromDisk(project, {includeHidden:true}).then(save);
      return save();
    }
    case "Save As":
      return openSaveAsDialog();
    case "Print":
      return act("Make Drawing");
    case "Open":
    case "Insert Part":
      $("#file").dataset.mode = n;
      $("#file").click();
      return;

    case "Export Selected STL":
    case "Export STL": {
      const meshes = new T.Group();
      model.children
        .filter((o) => o.isMesh && o.visible && (n === "Export STL" || o.userData.id === sel))
        .forEach((o) => meshes.add(new T.Mesh(o.geometry)));
      if (!meshes.children.length)
        return notice("Create or show a solid body before exporting STL");
      return download(new STLExporter().parse(meshes, { binary: true }), "stl");
    }

    case "Quick Help":
      return openModal(
        "SOLIDWORKS 2014 Help & Quick Reference",
        `<p><b>Workflow:</b> Click a planar face and choose Sketch from its toolbar, or select a plane in the FeatureManager design tree → Switch to <b>Sketch</b> → Draw a Rectangle, Circle, Straight Slot, or Polygon → Select <b>Extruded Boss/Base</b> or <b>Revolved Boss/Base</b>.</p>
         <p><b>File Formats (Read &amp; Write):</b> Use <b>File → Save As</b> (Ctrl+Shift+S) to export standards-compliant files that open directly in Windows SOLIDWORKS: <b>STEP AP214/AP203 (.step)</b>, <b>Parasolid Text (.x_t)</b>, <b>IGES 5.3 (.igs)</b>, <b>ACIS (.sat)</b>, <b>STL</b>, <b>3MF</b>, <b>AMF</b>, <b>VRML</b>, <b>OBJ</b>, <b>PLY</b>, <b>glTF/GLB</b>, <b>COLLADA</b>, <b>USDZ</b>, <b>DXF</b>, <b>SVG</b>, <b>PDF</b>, <b>PNG/JPG/TIF/BMP</b>, and <b>eDrawings HTML</b>. Use <b>Ctrl+S</b> (<code>.scadweb</code>) to save full parametric sketches &amp; features for reopening here.</p>
         <p><b>Classic 2014 Controls:</b> Drag the <b>Blue Rollback Bar</b> or click ▲/▼ to step through feature history. Click <b>&raquo;</b> on the tree header to open the <b>Display Pane</b>. Press <b>Spacebar</b> for the <b>View Selector Cube</b>. Press <b>S</b> for the contextual <b>Shortcut Bar</b>. Right-click anywhere for the <b>Context Toolbar</b>.</p>
         <p>Press <b>M</b> for <b>Measure</b>. Pick a face, edge or vertex and then a second reference. Choose <b>Point-to-Point</b> to measure between arbitrary locations. Click empty space to clear or press Esc to close.</p>
         <p><b>Shortcuts:</b> F (Zoom to Fit), F9 (Toggle Tree), Ctrl+1..7 (Standard Views), Ctrl+8 (Normal To), Ctrl+O (Open), Ctrl+S (Save), Ctrl+Shift+S (Save As), Ctrl+Z/Y (Undo/Redo), Esc (Cancel).</p>`,
        null,
        { cancelText: "" },
      );

    case "FileProperties":
      return openTaskPane("CustomProperties");

    case "Options":
      return openModal(
        "System Options - General",
        `<div class="pm-group"><div class="pm-group-title"><span>Display &amp; Performance</span></div><div class="pm-group-content">
          <div class="pm-row"><label>RealView Graphics</label><input name="rv" type="checkbox" ${realView ? "checked" : ""}/></div>
          <div class="pm-row"><label>Shadows In Shaded Mode</label><input name="sh" type="checkbox" ${showShadows ? "checked" : ""}/></div>
          <div class="pm-row"><label>Show 3D Reference Planes</label><input name="pl" type="checkbox" ${showPlanes ? "checked" : ""}/></div>
          <div class="pm-row"><label>Show 3D Origin</label><input name="or" type="checkbox" ${showOrigin ? "checked" : ""}/></div>
          <div class="pm-row"><label>Unit System</label><select name="un">${Object.keys(UNITS)
            .map(
              (u) =>
                `<option value="${u}" ${doc.units === u ? "selected" : ""}>${u}</option>`,
            )
            .join("")}</select></div>
        </div></div>`,
        (frm) => {
          realView = frm.elements.rv.checked;
          showShadows = frm.elements.sh.checked;
          showPlanes = frm.elements.pl.checked;
          showOrigin = frm.elements.or.checked;
          doc.units = frm.elements.un.value;
          autosave();
          rebuild();
        },
      );

    case "Edit Material":
      if (propOpen) return notice("Finish or cancel the active command first.");
      return editBodyMaterial();

    case "Feature Tree":
      $("#filter input").value = "";
      mgrTab = "FeatureManager";
      ui();
      return;

    case "Zoom to Fit":
      return fit();
    case "Rotate View":
      leftRotates = !leftRotates;
      localStorage.setItem("leftRotates", leftRotates ? "1" : "");
      ui();
      return notice(leftRotates ? "Rotate View is on · Drag with the left button to rotate" : "Rotate View is off · Drag with the left button to select");
    case "Zoom to Area":
      zoomAreaActive = !zoomAreaActive;
      notice(
        zoomAreaActive
          ? "Zoom to Area: Drag a rectangle across the viewport"
          : "Zoom to Area canceled",
      );
      ui();
      return;
    case "Previous View": {
      const prev = viewHistory.pop();
      if (!prev) return notice("No previous view in history");
      camera.position.copy(prev.pos);
      orbit.target.copy(prev.target);
      camera.zoom = prev.zoom;
      view = prev.view;
      orbit.update();
      camera.updateProjectionMatrix();
      render();
      return;
    }
    case "Zoom In":
    case "Zoom Out":
      camera.zoom *= n === "Zoom In" ? 1.25 : 0.8;
      camera.updateProjectionMatrix();
      return render();

    case "Front":
    case "Top":
    case "Right":
      return pickPlane(n);
    case "NormalTo":
      return normalTo();
    case "Isometric":
    case "Trimetric":
    case "Dimetric":
    case "Back":
    case "Left":
    case "Bottom":
      return fit(n);
    case "Zoom to Selection": {
      const mesh = model.children.find((o) => o.isMesh && o.userData.id === sel);
      if (!mesh) return notice("Select a body or a face to zoom to.");
      // A stand-in parent, so that the body itself is measured.
      const only = new T.Group();
      only.children = [selectedFace?.patch ? new T.Mesh(new T.BufferGeometry().setFromPoints(selectedFace.patch.vertices)) : mesh];
      return fit(null, only);
    }
    case "Shaded With Edges":
    case "Shaded":
    case "Hidden Lines Removed":
    case "Hidden Lines Visible":
      displayStyle = { "Hidden Lines Removed": "HLR", "Hidden Lines Visible": "HLV" }[n] || n;
      ui();
      return rebuild();
    case "Shadows":
      showShadows = !showShadows;
      ui();
      return rebuild();
    case "Wireframe":
      if (displayStyle === "Wireframe") displayStyle = priorShading;
      else { priorShading=displayStyle; displayStyle="Wireframe"; }
      return rebuild();
    case "Edges":
      displayStyle =
        displayStyle === "Shaded With Edges" ? "Shaded" : "Shaded With Edges";
      return rebuild();
    case "Zebra Settings": {
      const before = {zebraMode, zebraSettings, displayStyle};
      const show = v => { zebraMode=true; zebraSettings=v; displayStyle="Shaded"; rebuild(); };
      return openPropertyManager(n,[{title:"Reflective stripes",fields:{
        direction:{label:"Direction (°)",value:zebraSettings.direction,min:-360,max:360},
        stripes:{label:"Stripe count",value:zebraSettings.stripes,min:1,max:100,step:1},
        thickness:{label:"Light band (%)",value:zebraSettings.thickness,min:1,max:99},
        invert:{label:"Invert colors",type:"checkbox",value:zebraSettings.invert},
      }}],show,{icon:"Zebra Stripes", onPreview:v=>{if(propForm.checkValidity())show(v);},
        onCleanup(){({zebraMode,zebraSettings,displayStyle}=before);rebuild();}});
    }
    case "Zebra Stripes":
      if (!zebraMode && displayStyle==="Wireframe") displayStyle=priorShading;
      zebraMode = !zebraMode;
      if (zebraMode) clearEvalOverlay();
      notice(
        zebraMode
          ? "Zebra Stripes curvature evaluation enabled (click again to turn off)"
          : "Zebra Stripes disabled",
      );
      return rebuild();

    case "Curvature": {
      const targetMeshes = model.children.filter((o) => o.isMesh);
      if (!targetMeshes.length)
        return notice("Create or show a 3D solid or surface body for Curvature Analysis");
      if (evalMode === "curvature") {
        clearEvalOverlay();
        render();
        ui();
        return notice("Curvature Analysis disabled");
      }
      clearEvalOverlay();
      const { group, stats } = buildCurvatureAnalysisOverlay(targetMeshes);
      evalGroup.add(group);
      evalMode = "curvature";
      render();
      ui();
      notice(
        `Curvature Analysis active — Min Radius: ${stats.minRadius ? fmtLen(stats.minRadius) + " " + activeUnit().len : "Flat (∞)"} · Navy = Flat, Blue → Green → Yellow → Red = Tightest Curvature (click Curvature again to clear)`,
      );
      return;
    }

    case "Interference Detection": {
      if (evalMode === "interference") {
        clearEvalOverlay();
        render();
        ui();
        return notice("Interference highlights cleared");
      }
      const solidMeshes = model.children.filter(
        (o) => o.isMesh && !o.geometry?.userData?.surface,
      );
      if (solidMeshes.length < 2) {
        return openModal(
          "Interference Detection",
          `<p>At least <b>2 visible solid bodies</b> are required to evaluate interference.</p>`,
          null,
          { okText: "Close", cancelText: "" },
        );
      }
      clearEvalOverlay();
      const found = evaluateInterference(solidMeshes, doc.items, { contact: true });
      const hits = found.filter((h) => h.geometry), touching = found.filter((h) => !h.geometry);
      const checkedPairs = (solidMeshes.length * (solidMeshes.length - 1)) / 2;
      if (hits.length) {
        const redMat = new T.MeshPhongMaterial({
          color: 0xe61919,
          emissive: 0x660808,
          transparent: true,
          opacity: 0.78,
          side: T.DoubleSide,
          depthTest: false,
        });
        for (const hit of hits) {
          const m = new T.Mesh(hit.geometry, redMat.clone());
          m.renderOrder = 80;
          evalGroup.add(m);
        }
        redMat.dispose();
        evalMode = "interference";
        render();
        ui();
      }
      const u = activeUnit();
      const vScale = Math.pow(u.factor, 3);
      const rows = hits.length
        ? hits
            .map(
              (hit, idx) =>
                `<tr><td>Interference ${idx + 1}</td><td><b>${escape(hit.nameA)} ∩ ${escape(hit.nameB)}</b></td><td style="color:#c91818;font-weight:bold">${(hit.volumeMm3 * vScale).toFixed(2)} ${u.len}³</td></tr>`,
            )
            .join("")
        : `<tr><td colspan="3" style="color:#1b7e34;font-weight:bold;text-align:center">✓ No Interferences Found (${checkedPairs} body pair${checkedPairs === 1 ? "" : "s"} checked)</td></tr>`;
      return openModal(
        "Interference Detection",
        `<p style="margin:0 0 8px;font-size:11.5px">Checked <b>${solidMeshes.length}</b> solid bodies (${checkedPairs} pair${checkedPairs === 1 ? "" : "s"}).${hits.length ? " Interfering volumes are highlighted in <b>bright red</b> in the viewport." : ""}</p>
         <table class="mp-table">
           <tr><th>#</th><th>Interfering Bodies</th><th>Overlap Volume</th></tr>
           ${rows}
         </table>${touching.length ? `<details><summary>Coincident faces (${touching.length}). These touch without overlapping.</summary>${touching.map((h) => `<div>${escape(h.nameA)} and ${escape(h.nameB)}</div>`).join("")}</details>` : ""}`,
        null,
        { okText: "Close", cancelText: "" },
      );
    }

    case "Check": {
      const solidMeshes = model.children.filter(
        (o) => o.isMesh && !o.geometry?.userData?.surface,
      );
      if (!solidMeshes.length)
        return notice("Create or show a 3D solid body before running Check");
      const reports = checkGeometry(solidMeshes, doc.items);
      const allValid = reports.every((r) => r.valid);
      const rows = reports
        .map(
          (r) =>
            `<tr>
              <td><b>${escape(r.name)}</b></td>
              <td style="color:${r.valid ? "#1b7e34" : "#b85c00"};font-weight:bold">${r.valid ? "✓ Valid Solid" : "⚠ Open / Check"}</td>
              <td>${r.triangles.toLocaleString()}</td>
              <td>${r.openEdges}</td>
              <td>${r.nonManifoldEdges}</td>
              <td>${r.degenerateFaces}</td>
              <td>${fmtLen(r.minEdge)} ${activeUnit().len}</td>
            </tr>`,
        )
        .join("");
      return openModal(
        "Check Entity — Geometry Analysis",
        `<p style="margin:0 0 8px;font-size:11.5px;color:${allValid ? "#1b7e34" : "#9c4a00"}"><b>${allValid ? "✓ All solid bodies succeeded geometry check (0 invalid faces, 0 open edges)." : "⚠ Some bodies have open edges or degenerate facets — inspect table below."}</b></p>
         <table class="mp-table">
           <tr><th>Body</th><th>Status</th><th>Faces</th><th>Open Edges</th><th>Non-Manifold</th><th>Degenerate</th><th>Min Edge</th></tr>
           ${rows}
         </table>`,
        null,
        { okText: "Close", cancelText: "" },
      );
    }

    case "Performance Evaluation": {
      const sorted = [...rebuildTimings].sort((a, b) => b.ms - a.ms);
      const totalTris = sorted.reduce((s, r) => s + r.triangles, 0);
      const totalVerts = sorted.reduce((s, r) => s + r.vertices, 0);
      const rows = sorted.length
        ? sorted
            .map((r) => {
              const pct = totalRebuildMs > 0 ? (r.ms / totalRebuildMs) * 100 : 0;
              return `<tr><td><b>${escape(r.name)}</b></td><td>${escape(r.type)}</td><td>${r.ms.toFixed(2)} ms</td><td>${pct.toFixed(1)}%</td><td>${r.triangles.toLocaleString()}</td></tr>`;
            })
            .join("")
        : `<tr><td colspan="5" style="text-align:center">No features in model.</td></tr>`;
      return openModal(
        "Performance Evaluation — Feature Statistics",
        `<div style="display:flex;gap:14px;margin-bottom:8px;font-size:11.5px;background:#eef4fb;border:1px solid #c2d4ea;padding:6px 10px;border-radius:3px">
           <span>Total Rebuild Time: <b>${totalRebuildMs.toFixed(2)} ms</b></span>
           <span>Bodies / Features: <b>${sorted.length}</b></span>
           <span>Graphics Triangles: <b>${totalTris.toLocaleString()}</b></span>
           <span>Vertices: <b>${totalVerts.toLocaleString()}</b></span>
         </div>
         <table class="mp-table">
           <tr><th>Feature</th><th>Type</th><th>Rebuild Time</th><th>% Time</th><th>Triangles</th></tr>
           ${rows}
         </table>`,
        null,
        { okText: "Close", cancelText: "" },
      );
    }
    case "Exploded View":
      if (propOpen) return notice("Accept or cancel the current command first.");
      if (!exploded && !doc.explode) return tryAssembly(assembly.openExplode);
      exploded = !exploded;
      notice(exploded ? "Exploded View active" : "Collapsed to normal view");
      return rebuild();
    case "Edit Exploded View":
      if (propOpen) return notice("Accept or cancel the current command first.");
      return tryAssembly(assembly.openExplode);
    case "Delete Exploded View":
      exploded = false;
      return change(() => { delete doc.explode; });
    case "Mate":
      if (propOpen) return notice("Accept or cancel the current command first.");
      if (exploded) return notice("Collapse the exploded view first.");
      return tryAssembly(assembly.openMate);
    case "Weld Bead":
      if (propOpen) return notice("Finish or cancel the current command first.");
      if (exploded) return notice("Collapse the exploded view first.");
      clearFace();
      return tryAssembly(weldCommand, weldGroup, weldEdit);
    case "Auto Dimension Scheme":
    case "Location Dimension":
    case "Size Dimension":
    case "Datum":
    case "Geometric Tolerance":
    case "Show Tolerance Status":
    case "Delete All Tolerances":
    case "Copy Scheme":
    case "TolAnalyst":
    case "Deviation Analysis":
    case "Hole Alignment":
      if (isDrawingDoc()) break;
      if (propOpen) return notice("Accept or cancel the current command first.");
      if (exploded) return notice("Collapse the exploded view first.");
      return tryAssembly({ TolAnalyst: tolAnalystCommand, "Deviation Analysis": deviationCommand, "Hole Alignment": alignmentCommand }[n] || dimxpertCommand, n);
    case "Sensor":
      return act("Measure");
    case "Clearance Verification":
      return showClearance();
    case "Bill of Materials":
      return showBom();
    case "New Motion Study":
      return openMotion();
    case "Fix":
    case "Float":
      return f && assembly.fixFloat(assemblyApp(), f, n === "Fix");

    case "Section View":
      if (sectionEditor) return closePropertyManager();
      if (sectionState.active)
        return change(() => { doc.sectionView = { ...sectionState, active: false }; });
      return editSection();
    case "Edit Section":
      return editSection();

    case "Reference Axis":
    case "Reference Point":
      return editDatum(n === "Reference Axis");
    case "Reference Plane":
      return createReferencePlane();

    case "Make Drawing": {
      if (!model.children.length) return notice("Show a solid part first");
      const mp = massProperties(
        model.children.filter((o) => o.isMesh),
        doc.material,
      );
      const cp = doc.customProps || {};
      const sheet = drawing(renderer, model, doc.name, {
        material: mp.material,
        massGrams: mp.massGrams,
        units: doc.units,
        partNo: cp.PartNo,
        description: cp.Description,
        drawnBy: cp.DrawnBy,
        revision: cp.Revision,
      });
      render();
      const popup = document.createElement("dialog");
      popup.id = "sheet";
      popup.innerHTML =
        `<section><b>${escape(doc.name)}.SLDDRW — Sheet1 (A3 ANSI/ISO)</b><button type="button" id="sh-edit">Edit in 2D Drawing</button><button type="button" id="sh-png">Save PNG</button><button type="button" id="sh-close">Close</button></section>`;
      popup.append(sheet);
      document.body.append(popup);
      popup.querySelector("#sh-edit").onclick = () => {
        popup.close();
        doc.docType = "Drawing";
        doc.drawing = createDefaultDrawing("A3 (ISO)");
        tab = "Annotation";
        insertModelViews2d(true);
        ui();
        fitSheet2d();
      };
      popup.querySelector("#sh-png").onclick = () =>
        sheet.toBlob((blob) => download(blob, "png"));
      popup.querySelector("#sh-close").onclick = () => popup.close();
      popup.onclose = () => popup.remove();
      popup.showModal();
      return;
    }

    case "Hole Wizard": {
      if (!f || line(f)) return notice("Select a solid body for Hole Wizard");
      const box = bounds(f);
      const c = box.getCenter(new T.Vector3());
      const sz = size(f);
      const previewMat = new T.MeshPhongMaterial({
        color: 0xffc824,
        transparent: true,
        opacity: 0.6,
        side: T.DoubleSide,
      });
      const saved=editHole==null?null:f.ops[editHole].holeSpec;
      let defaults=saved?.values||{};
      // Holes saved before the size tables used another list of sizes.
      if(saved&&!saved.tables&&defaults.isoSize){
        const old=f.ops[editHole],head=f.ops[editHole+1]?.item;
        defaults={...defaults,isoSize:0,diameter:old.item.radius*2,
          ...(head&&saved.count>1?{cboreDia:2*(head.radiusTop?head.radiusTop-0.01*Math.tan(T.MathUtils.degToRad(defaults.sinkAngle/2)):head.radius),
            ...(head.radiusTop?{}:{cboreDepth:head.height-0.01})}:{})};
      }
      const unit=activeUnit();
      const showLength=n=>+(n*unit.factor).toPrecision(10);
      let host = saved?.host||selectedFace?.support;
      if(saved?.host){
        // A transformed body carries the tool pose with it.
        const moved=profileFrame(f.ops[editHole].item).multiply(new T.Matrix4().fromArray(saved.toolFrame).invert());
        host={matrix:moved.multiply(new T.Matrix4().fromArray(saved.host.matrix)).toArray()};
      }
      let hostPatch = selectedFace?.patch;
      const hit = selectedFace?.point;
      let local = host
        ? new T.Matrix4().fromArray(host.matrix).invert()
        : null;
      const initial = host && hit ? hit.clone().applyMatrix4(local) : null;
      let extent = host
        ? throughDepth(
            model.children.find((o) => o.userData.id === sel),
            local.clone().invert(),
            true,
            0,
          )
        : sz.y + 1;
      const positions=structuredClone(saved?.positions||[]);
      function holeTools(v) {
        const locations = v.multi
          ? [...positions, { x: v.x, z: v.z }]
          : [{ x: v.x, z: v.z }];
        return locations.flatMap((pt) => holeAt({ ...v, ...pt }));
      }
      function holeAt(v) {
        // Cylinders run along local Y. Map it onto the picked face normal.
        return holeOps(v, extent, (obj, y) => {
          if (host) {
            const m = new T.Matrix4()
              .fromArray(host.matrix)
              .multiply(new T.Matrix4().makeTranslation(v.x, v.z, y))
              .multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
            obj.support = { matrix: m.toArray() };
          } else Object.assign(obj, { x: v.x, y: box.max.y + y, z: v.z });
          return obj;
        });
      }
      // Without a picked face the holes sit on the top of the body.
      const topFace = () => {
        const g = model.children.find((o) => o.userData.id === sel)?.geometry;
        return g && meshTriangles(g).some((t) => t.normal.y > 0.99999 && Math.abs(t.verts[0].y - box.max.y) < 1e-3)
          ? new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(c.x, box.max.y, c.z).toArray() : null;
      };
      const link = (ops) => {
        const face = host?.matrix || topFace();
        if (face)
          for (const op of ops)
            op.item.support = attach(doc, { matrix: op.item.support?.matrix || new T.Matrix4().toArray(), face }, f);
        return ops;
      };
      const placeHole = ({hit, support, patch, item, edge}) => {
        if (!support || item !== f) return notice("Pick a flat face on the active solid.");
        const controls = propForm.elements;
        if (hostPatch !== patch && !(host && support.matrix.every((x,i)=>Math.abs(x-host.matrix[i])<1e-5))) {
          if (controls.multi.checked && positions.length)
            return notice("Finish these holes or clear Keep previous positions before switching faces.");
          host = support;
          hostPatch = patch;
          positions.length = 0;
          local = new T.Matrix4().fromArray(host.matrix).invert();
          extent = throughDepth(hit.object, local.clone().invert(), true, 0);
          controls.x.previousElementSibling.textContent = "Face X ("+unit.len+")";
          controls.z.previousElementSibling.textContent = "Face Y ("+unit.len+")";
          clearFace();
          faceMark = faceOverlay(hit, patch, true, sectionLayer.planesFor(hit.object));
          scene.add(faceMark);
        } else if (controls.multi.checked) {
          if (positions.length >= 31) return notice("Accept these positions before adding more holes.");
          positions.push({ x: +controls.x.value/unit.factor, z: +controls.z.value/unit.factor });
        }
        // Clicking a circular edge centers the hole on it.
        const p = (edge?.ring?.center || hit.point).clone().applyMatrix4(local);
        controls.x.value = showLength(p.x);
        controls.z.value = showLength(p.y);
        propForm.oninput();
      };
      openPropertyManager(
        "Hole Specification",
        [
          {
            title: "Hole Specifications",
            fields: {
              holeType: { label: "Type", options: holeTypes, value: defaults.holeType??0 },
              isoSize: { label: "Size", options: sizeNames, value: defaults.isoSize??0 },
              pipeSize: { label: "Size", options: pipeNames, value: defaults.pipeSize??0 },
              fit: { label: "Fit", options: ["Close", "Normal", "Loose"], value: defaults.fit??1 },
              diameter: { internalLength:true, label: "Diameter", value: defaults.diameter??10, min: 0.01 },
              sinkAngle: {
                label: "Included angle (°)",
                value: defaults.sinkAngle??90,
                min: 10,
                max: 170,
              },
              cboreDia: { internalLength:true,label: "Head diameter", value: defaults.cboreDia??16, min: 0.01 },
              cboreDepth: { internalLength:true,label: "Head / Blind Depth", value: defaults.cboreDepth??6, min: 0.01 },
            },
          },
          {
            title: "End Condition",
            fields: {
              end: { label: "End", options: ["Through All", "Blind"], value: defaults.end??0 },
              depth: { internalLength:true,label: "Hole depth", value: defaults.depth??20, min: 0.01 },
              tip: { label: "Drill tip (°)", value: defaults.tip??(saved?180:118), min: 30, max: 180 },
              threadDepth: { internalLength:true,label: "Thread depth", value: defaults.threadDepth??15, min: 0.01 },
            },
          },
          {
            title: "Positions",
            fields: {
              multi: {
                label: "Keep previous positions", type: "checkbox", value: defaults.multi??false,
              },
              x: {
                internalLength:true,label: host ? "Face X" : "X Position",
                value: defaults.x??+(initial?.x ?? c.x).toFixed(5),
              },
              z: {
                internalLength:true,label: host ? "Face Y" : "Z Position",
                value: defaults.z??+(initial?.y ?? c.z).toFixed(5),
              },
            },
          },
        ],
        (v) =>
          change(() => {
            const ops=link(holeTools(v));
            ops[0].holeSpec={values:v,tables:true,label:holeLabel(v,1+(v.multi?positions.length:0)),positions:v.multi?positions:[],count:ops.length,
              host:host?{matrix:host.matrix}:null,toolFrame:profileFrame(ops[0].item).toArray()};
            if(saved){
              // Patterns find the edited hole by the same numbers.
              const old=f.ops.slice(editHole,editHole+saved.count);
              ops.forEach((op,i)=>{if(old[i]?.item.fid)op.item.fid=old[i].item.fid;});
              for(const op of f.ops)if(op.item.seeds?.includes(old[0].item.fid))
                op.item.seeds=op.item.seeds.filter(id=>!old.slice(ops.length).some(o=>o.item.fid===id));
              if(old[0].item.name&&!/ Hole$/.test(old[0].item.name))ops[0].item.name=old[0].item.name;
              f.ops.splice(editHole,saved.count,...ops);
              for(const blend of f.edgeBlends||[])
                if(blend.after>=editHole+saved.count)blend.after+=ops.length-saved.count;
            }else (f.ops??=[]).push(...ops);
            expandedNodes.add("feat-"+sel);
          }),
        {
          icon: "Hole Wizard",
          status: true,
          info: "Click a planar face to place the hole. Pick more positions on the same face with Keep previous positions.",
          onPreview: (v) => {
            previewGroup.traverse((o) => o.geometry?.dispose());
            previewGroup.clear();
            const controls = propForm.elements;
            const type = v.holeType, preset = !!v.isoSize;
            const show = (key, on, locked = false) => {
              controls[key].closest(".pm-row").hidden = !on;
              controls[key].disabled = !on || locked;
            };
            const size = holeSize(v);
            show("isoSize", type !== 5);
            show("pipeSize", type === 5);
            show("fit", type < 4 && preset);
            show("diameter", type < 4 && !preset);
            show("cboreDia", (type === 1 || type === 2) && !preset);
            show("cboreDepth", type === 3 || (type === 1 && !preset));
            show("sinkAngle", type === 2);
            show("end", type !== 0 && type !== 3);
            show("depth", !size.through && type !== 3);
            show("tip", !size.through);
            show("threadDepth", type === 4 && !size.through);
            const msg = propForm.querySelector(".work-status");
            let list=propForm.querySelector(".hole-list");
            if(!list){
              list=document.createElement("div");list.className="blend-list hole-list";
              controls.multi.closest(".pm-group-content").append(list);
            }
            list.hidden=!v.multi||!positions.length;
            list.replaceChildren(...positions.map(({x,z},index)=>{
              const row=document.createElement("button");row.type="button";
              row.textContent=(index+1)+" · "+fmtLen(x)+", "+fmtLen(z)+" "+unit.len;
              row.title="Remove position";
              row.onclick=()=>{positions.splice(index,1);propForm.oninput();};
              return row;
            }));
            const duplicate=v.multi&&positions.some(p=>Math.hypot(p.x-v.x,p.z-v.z)<1e-6);
            const problem = duplicate ? "Select a different hole position."
              : propForm.checkValidity() ? holeProblem(v) : "Enter a valid value in each highlighted field.";
            const valid = !problem;
            propForm.querySelector(".pm-ok").disabled = !valid;
            msg.classList.toggle("invalid", !valid);
            if (!valid) {
              msg.textContent = problem;
              return render();
            }
            const number = (v.multi ? positions.length : 0) + 1;
            msg.textContent =
              number + " × " + (size.thread ? size.thread.thread + " · tap drill " : "") + "Ø" +
              showLength(size.dia) + " " + unit.len +
              (type === 1 || type === 2 ? " · head Ø" + showLength(size.headDia) + " " + unit.len : "") +
              (size.through ? " · through" : " · depth " + showLength(size.depth) + " " + unit.len);
            previewMat.depthTest = false;
            previewMat.opacity = 0.48;
            for (const op of holeTools(v)) {
              const mesh = new T.Mesh(geometry(op.item), previewMat);
              mesh.renderOrder = 6;
              previewGroup.add(mesh);
            }
            render();
          },
          onCleanup: () => {
            setReferencePicker(null);
            clearFace();

            previewGroup.traverse((o) => o.geometry?.dispose());
            previewGroup.clear();
            previewMat.dispose();
            render();
          },
        },
      );
      setReferencePicker(placeHole);
      propForm.elements.isoSize.addEventListener("change", (e) => {
        const spec = screwSizes[+e.target.value - 1];
        if (spec) propForm.elements.sinkAngle.value = spec.angle;
        propForm.oninput();
      });
      return;
    }

    case "Revolved Cut":
    case "Revolved Boss/Base":
      if (!line(f)) return chooseSupport(n);
      return editRevolve(f, n === "Revolved Cut");

    case "Extruded Cut":
    case "Extruded Boss/Base": {
      if (!f || !line(f)) return chooseSupport(n);
      return editExtrusion(f, n === "Extruded Cut");
    }

    case "Appearance":
      return editBodyAppearance();
  }

  if (!f && n === "Smart Dimension") {
    const sketches = doc.items.filter(line);
    if (sketches.length === 1) return enterSketchMode(doc.items.indexOf(sketches[0]), n);
    return notice("Select a sketch or edit a sketch to add dimensions.");
  }
  if (!f)
    return notice("Select a body or feature in the FeatureManager design tree first");

  switch (n) {
    case "Delete":
      return change(() => {
        for (const i of boxed.length ? boxed.slice().sort((a, b) => b - a) : [sel]) removeItem(i);
        boxed = [];
        sel = -1;
      });
    case "Edit Sketch Plane":
      if (f?.type !== "Sketch") return notice("Select a sketch or an extruded feature.");
      return editSketchPlane(f, f);
    case "Suppress":
    case "Unsuppress":
      if (!f) return notice("Select a feature first.");
      // A suppressed body leaves the model the way a hidden one does.
      return change(() => {
        f.hidden = n === "Suppress";
        if (f.hidden) f.suppressed = true;
        else delete f.suppressed;
      });
    case "Hide/Show":
      return change(() => {
        const hide = !f.hidden;
        for (const x of boxed.length ? boxed.map((i) => doc.items[i]) : [f]) {
          x.hidden = hide;
          if (!hide) delete x.suppressed;
        }
      });

    case "Edit Feature":
    case "Smart Dimension": {
      if (f.type === "Sketch" && f.revolve && n === "Edit Feature")
        return editRevolve(f, false, true);
      if (f.type === "Sketch" && f.depth && !f.revolve && n === "Edit Feature")
        return editExtrusion(f, false, true);
      if (f.type === "Sketch")
        return enterSketchMode(sel, n === "Smart Dimension" ? n : "");

      const fields = { name: { value: f.name } };
      for (const k of [
        "width",
        "height",
        "depth",
        "radius",
        "length",
        "hole",
        "bore",
        "fillet",
        "chamfer",
        "draft",
      ]) {
        if (k in f) fields[k] = { value: f[k], min: k === "draft" ? -45 : 0 };
      }
      if (f.points && !f.radius) {
        const xs = f.points.map((p) => p[0]);
        const ys = f.points.map((p) => p[1]);
        const sx = Math.max(...xs) - Math.min(...xs);
        const sy = Math.max(...ys) - Math.min(...ys);
        if (sx) fields.spanX = { label: "Width (X)", value: +sx.toFixed(2), min: 0.1 };
        if (sy) fields.spanY = { label: "Height (Y)", value: +sy.toFixed(2), min: 0.1 };
      }
      return openPropertyManager(
        n === "Smart Dimension" ? "Modify Dimension" : `Edit ${f.name}`,
        [{ title: "Parameters", fields }],
        (v) =>
          change(() => {
            for (const [i, k] of ["spanX", "spanY"].entries()) {
              if (v[k] && fields[k]) {
                for (const p of f.points) {
                  p[i] =
                    f.points[0][i] +
                    ((p[i] - f.points[0][i]) * v[k]) / fields[k].value;
                }
                delete v[k];
              }
            }
            Object.assign(f, v);
          }, true),
        { icon: n },
      );
    }

    case "Duplicate":
      return change(() => {
        const copy = independentCopy(structuredClone(f));
        copy.name += "-" + (doc.items.length + 1);
        move(copy, "x", size(f).x + 10);
        sel = doc.items.push(copy) - 1;
      }, true);


  }
}

// ============================================================================
// GLOBAL CLICK DELEGATION, FILE IO & KEYBOARD SHORTCUTS
// ============================================================================
document.addEventListener("click", (e) => {
  const more = e.target.closest("[data-tools]");
  if (more) {
    const name = more.dataset.tools;
    if ($("#menu")?.dataset.group === name) return closePopups();
    const menu = openMenuPopover(
      flyouts[name],
      more.parentElement.getBoundingClientRect(),
    );
    menu.dataset.group = name;
    return;
  }
  const menuBtn = e.target.closest("[data-menu]");
  if (menuBtn) {
    e.stopPropagation();
    openMenuPopover(
      menus[menuBtn.dataset.menu].split(","),
      menuBtn.getBoundingClientRect(),
    );
    return;
  }

  const headsBtn = e.target.closest("[data-heads]");
  if (headsBtn) {
    const kind = headsBtn.dataset.heads;
    if (
      [
        "View Orientation",
        "Display Style",
        "Hide/Show Items",
        "Apply Scene",
        "View Settings",
      ].includes(kind)
    ) {
      e.stopPropagation();
      openHeadsDropdown(kind, headsBtn);
      return;
    }
  }

  const mgrBtn = e.target.closest("[data-mgr]");
  if (mgrBtn) {
    if (!dimensionPane.hidden && mgrBtn.dataset.mgr !== "PropertyManager") act("Select");
    if (propOpen && mgrBtn.dataset.mgr !== "PropertyManager") {
      closePropertyManager();
    }
    entityPaneDismissed = mgrBtn.dataset.mgr !== "PropertyManager";
    mgrTab = mgrBtn.dataset.mgr;
    ui();
    return;
  }

  const taskBtn = e.target.closest("[data-task]");
  if (taskBtn) {
    openTaskPane(taskBtn.dataset.task);
    return;
  }

  const twistyBtn = e.target.closest("[data-twisty]");
  if (twistyBtn) {
    const id = twistyBtn.dataset.twisty;
    if (expandedNodes.has(id)) expandedNodes.delete(id);
    else expandedNodes.add(id);
    tree();
    return;
  }

  // Display Pane per-feature quick toggles
  const dpHide = e.target.closest("[data-dp-hide]");
  if (dpHide) {
    const idx = +dpHide.dataset.dpHide;
    change(() => (doc.items[idx].hidden = !doc.items[idx].hidden));
    return;
  }
  const dpWire = e.target.closest("[data-dp-wire]");
  if (dpWire) {
    const idx = +dpWire.dataset.dpWire;
    change(
      () =>
        (doc.items[idx].displayStyle =
          doc.items[idx].displayStyle === "Wireframe" ? null : "Wireframe"),
    );
    return;
  }
  const dpCol = e.target.closest("[data-dp-col]");
  if (dpCol) {
    sel = +dpCol.dataset.dpCol;
    rebuild();
    act("Appearance");
    return;
  }
  const dpTrans = e.target.closest("[data-dp-trans]");
  if (dpTrans) {
    const idx = +dpTrans.dataset.dpTrans;
    change(() => (doc.items[idx].transparent = !doc.items[idx].transparent));
    return;
  }

  // Motion Study bottom tabs
  const mtab = e.target.closest("[data-mtab]");
  if (mtab) {
    closePopups();
    document
      .querySelectorAll(".mtab")
      .forEach((b) => b.classList.remove("active"));
    mtab.classList.add("active");
    if (mtab.dataset.mtab !== "Motion Study 1") motionStudy.close();
    if (mtab.dataset.mtab === "3D Views") toggleViewSelector(true);
    else if (mtab.dataset.mtab === "Motion Study 1") openMotion();
    return;
  }

  if (
    !e.target.closest("#menu") &&
    !e.target.closest("#ctx-menu") &&
    !e.target.closest("#view-selector") &&
    !e.target.closest("#s-bar")
  ) {
    closePopups();
  }
  if (
    !taskPinned &&
    activeTaskTab &&
    !e.target.closest("#task-drawer") &&
    !e.target.closest("#rail")
  ) {
    openTaskPane(activeTaskTab);
  }

  const actEl = e.target.closest("[data-act]");
  if (measuring && !isDrawingDoc() && !inSketchMode && actEl?.closest("#tree")) {
    const planeName = actEl.closest("[data-hover-plane]")?.dataset.hoverPlane;
    if (planeName) return measuring.addReference(planeName);
    if (actEl.dataset.act === "Isometric") return measuring.addReference("Origin");
  }
  if (actEl?.dataset.act === "Sketch" && !isDrawingDoc()) {
    if (actEl.closest("#tabs")) {
      tab = "Sketch";
      ui();
      return;
    }
    if (!inSketchMode) {
      if (measuring) toggleMeasure();
      tab = "Sketch";
      ui();
      return chooseSupport();
    }
  }
  if (actEl) act(actEl.dataset.act);
});

const sheetTab = (e) => isDrawingDoc() && e.target.closest('[data-act^="sheet:"]')?.dataset.act;
$("#motion-tabs").addEventListener("dblclick", (e) => sheetTab(e) && act(sheetTab(e) + ":rename"));
for (const el of [$("#motion-tabs"), $("#tree")])
  el.addEventListener("contextmenu", (e) => {
    const own = e.target.closest('#tree [data-act="Sheet Format"]') && isDrawingDoc() && "sheet:" + (ensureDrawing().active || 0);
    const key = sheetTab(e) || own;
    if (!key) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closePopups();
    const menu = document.createElement("div");
    menu.id = "ctx-menu";
    menu.innerHTML = [["Add Sheet", "Add Sheet", "Add Sheet"], ["Copy", "Duplicate", key + ":copy"], ["Rename", "Annotation", key + ":rename"], ["Move Left", "Undo", key + ":left"], ["Move Right", "Redo", key + ":right"], ["Delete", "Delete", key + ":delete"]]
      .map(([label, icon, action]) => `<button type="button" data-act="${action}">${ico(icon)}<span>${label}</span></button>`).join("");
    document.body.append(menu);
    menu.style.left = Math.min(window.innerWidth - menu.offsetWidth - 8, e.clientX) + "px";
    menu.style.top = Math.min(window.innerHeight - menu.offsetHeight - 8, e.clientY) + "px";
  }, true);
$("#tree").ondblclick = () => {
  if (measuring || modal.open || !modifyDimEl.hidden) return;
  if (isDrawingDoc()) {
    if (drwSel >= 0) editDrawingEntity(drwSel);
    return;
  }
  if (item() && !inSketchMode && !propOpen) act("Edit Feature");
};

function download(data, ext) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  downloadBlob(blob, `${doc.name}.${ext}`);
}

function downloadBlob(blob, fileName) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function captureExportCanvas(captureMode = "auto", source = doc) {
  if (isDrawingDoc()) {
    const svgText = buildStandaloneSvg(source);
    const fmt = SHEET_FORMATS[source.drawing.format] || SHEET_FORMATS["A3 (ISO)"];
    const scalePx = 5;
    const w = Math.round(fmt.w * scalePx);
    const h = Math.round(fmt.h * scalePx);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    const url = URL.createObjectURL(
      new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }),
    );
    try {
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, w, h);
          resolve();
        };
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return c;
  }

  if (captureMode === "sheet") {
    return drawing(renderer, model, doc.name, {
      material: modelMaterial(doc),
      units: doc.units,
      customProps: doc.customProps,
    });
  }

  // Current 3D Graphics Area with SolidWorks studio background composited behind WebGL canvas
  render();
  const c = document.createElement("canvas");
  c.width = Math.max(canvas.width, 640);
  c.height = Math.max(canvas.height, 400);
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  if (sceneName === "Dark Gradient") {
    grad.addColorStop(0, "#273242");
    grad.addColorStop(1, "#677a94");
  } else if (sceneName === "Plain White") {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#ffffff");
  } else {
    grad.addColorStop(0, "#9fb4d1");
    grad.addColorStop(0.35, "#d2dfee");
    grad.addColorStop(1, "#ffffff");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

function openSaveAsDialog(initialFormatId) {
  const defaultFmt =
    initialFormatId || (doc.docType === "Drawing" ? "dxf" : "step");
  const docUnitKey =
    doc.units === "IPS"
      ? "in"
      : doc.units === "CGS"
        ? "cm"
        : doc.units === "MKS"
          ? "m"
          : "mm";

  const categories = [...new Set(SAVE_FORMATS.map((f) => f.category))];
  const optionsHtml = categories
    .map((cat) => {
      const items = SAVE_FORMATS.filter((f) => f.category === cat);
      return `<optgroup label="${escape(cat)}">${items
        .map(
          (f) =>
            `<option value="${f.id}" ${f.id === defaultFmt ? "selected" : ""}>${escape(f.label)}</option>`,
        )
        .join("")}</optgroup>`;
    })
    .join("");

  const quickPicks = isDrawingDoc()
    ? ["dxf", "pdf", "svg", "png", "jpg", "tif", "bmp", "html", "scadweb"]
    : [
        "step",
        "step203",
        "x_t",
        "iges",
        "sat",
        "stl",
        "3mf",
        "obj",
        "glb",
        "dxf",
        "pdf",
        "png",
        "scadweb",
      ];

  const chipLabel = (f) =>
    f.id === "step"
      ? ".STEP 214"
      : f.id === "step203"
        ? ".STEP 203"
        : `.${f.ext}`;

  const bodyHtml = `
    <div class="saveas-wrap">
      <div class="saveas-chips" id="sa-chips">
        ${quickPicks
          .map((id) => {
            const f = SAVE_FORMATS.find((x) => x.id === id);
            return f
              ? `<button type="button" class="saveas-chip ${id === defaultFmt ? "active" : ""}" data-sa-fmt="${id}" title="${escape(f.label)}">${escape(chipLabel(f))}</button>`
              : "";
          })
          .join("")}
      </div>
      <div class="saveas-grid">
        <label for="sa-name">File name:</label>
        <input id="sa-name" name="fileName" type="text" required value="${escape(doc.name)}" autocomplete="off" />
        <label for="sa-type">Save as type:</label>
        <select id="sa-type" name="formatId">${optionsHtml}</select>
      </div>
      <div class="saveas-preview">
        <span>Output file:</span>
        <code id="sa-out-name">${escape(doc.name)}.${escape((SAVE_FORMATS.find((f) => f.id === defaultFmt) || SAVE_FORMATS[0]).ext)}</code>
      </div>
      <div class="saveas-desc" id="sa-desc"></div>
      <div style="font-size:10.5px;color:#27466b;background:#eef5fd;border:1px solid #b9d0ea;border-radius:3px;padding:5px 8px;line-height:1.4">
        <b>Windows SOLIDWORKS Tip:</b> Use <b>STEP AP214 (.STEP)</b>, <b>IGES (.IGS)</b>, <b>ACIS (.SAT)</b>, <b>STL</b>, <b>3MF</b>, <b>OBJ</b>, or <b>DXF</b> to open directly in desktop SOLIDWORKS. Use <b>.scadweb</b> to save full parametric sketches &amp; feature history for this web workspace.
      </div>
      <div class="saveas-opts" id="sa-opts">
        <div class="saveas-opts-title">Export Options</div>
        <div class="saveas-opt-row" id="sa-opt-round">
          <label><input name="restore" type="checkbox" checked /> Restore circular faces from older web exports</label>
        </div>
        <div class="saveas-opt-row" id="sa-opt-binary">
          <span>File encoding</span>
          <select name="binary">
            <option value="binary" selected>Binary (Compact, Recommended)</option>
            <option value="ascii">ASCII (Plain Text)</option>
          </select>
        </div>
        <div class="saveas-opt-row" id="sa-opt-units">
          <span>Output coordinate units</span>
          <select name="unit">
            ${Object.entries(UNIT_SCALES)
              .map(
                ([k, v]) =>
                  `<option value="${k}" ${k === docUnitKey ? "selected" : ""}>${escape(v.label)}</option>`,
              )
              .join("")}
          </select>
        </div>
        <div class="saveas-opt-row" id="sa-opt-capture">
          <span>Export view source</span>
          <select name="capture">
            <option value="viewport" selected>${isDrawingDoc() ? "2D Engineering Drawing Sheet" : "Current 3D Graphics Area"}</option>
            ${!isDrawingDoc() ? '<option value="sheet">4-View Engineering Drawing Sheet (A3)</option>' : ""}
          </select>
        </div>
      </div>
    </div>`;

  openModal(
    "Save As — SOLIDWORKS 2014",
    bodyHtml,
    (frm) => {
      const fileName = frm.elements.fileName.value.trim() || doc.name;
      const formatId = frm.elements.formatId.value;
      const unit = frm.elements.unit?.value || docUnitKey;
      const binary = (frm.elements.binary?.value || "binary") === "binary";
      const capture = frm.elements.capture?.value || "viewport";
      const fmtMeta = SAVE_FORMATS.find((f) => f.id === formatId);
      const meshes = model.children.filter((o) => o.isMesh);
      const massInfo = meshes.length ? massProperties(meshes, doc.material) : null;

      notice(`Exporting ${fileName}.${fmtMeta?.ext || formatId}...`);
      if (isDrawingDoc()) refreshAllSheets();
      exportDocument({
        formatId,
        fileName,
        doc,
        meshes,
        options: { unit, binary, capture, restore: frm.elements.restore.checked },
        captureCanvas: captureExportCanvas,
        massInfo,
      })
        .then(({ fileName: outName, blob }) => {
          downloadBlob(blob, outName);
          notice(`Saved ${outName} (${fmtMeta?.label || formatId})`);
        })
        .catch((err) => {
          if (err.name === "AbortError") return notice("Export cancelled.");
          notice(`Save As failed: ${err.message || err}`);
          openModal(
            "SOLIDWORKS Save As",
            `<p>${escape(err.message || String(err))}</p>`,
            null,
            { cancelText: "" },
          );
        });
    },
    { okText: "Save", cancelText: "Cancel", wide: true },
  );

  const nameEl = $("#sa-name");
  const typeEl = $("#sa-type");
  const outEl = $("#sa-out-name");
  const descEl = $("#sa-desc");
  const optsBox = $("#sa-opts");
  const optBin = $("#sa-opt-binary");
  const optUnit = $("#sa-opt-units");
  const optCap = $("#sa-opt-capture");

  const syncSaveAsUi = () => {
    const fmt = SAVE_FORMATS.find((f) => f.id === typeEl.value) || SAVE_FORMATS[0];
    const cleanBase =
      nameEl.value.trim().replace(/\.[^./\\]+$/, "") || doc.name || "Part1";
    outEl.textContent = `${cleanBase}.${fmt.ext}`;
    descEl.textContent = fmt.desc;
    const hasBin = fmt.options.includes("binary");
    const hasUnit = fmt.options.includes("units");
    const hasCap = fmt.options.includes("capture");
    optBin.style.display = hasBin ? "flex" : "none";
    optUnit.style.display = hasUnit ? "flex" : "none";
    optCap.style.display = hasCap ? "flex" : "none";
    const canRepair = legacyXT(doc) && ["x_t", "step", "step203"].includes(fmt.id);
    $("#sa-opt-round").style.display = canRepair ? "flex" : "none";
    if (canRepair) descEl.textContent = "This older web export stores curves as facets. The repair estimates circular dimensions from the rim points. Check the dimensions before manufacturing. Clear the box to keep the facets.";
    optsBox.style.display = canRepair || hasBin || hasUnit || hasCap ? "flex" : "none";
    modalForm.querySelectorAll("[data-sa-fmt]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.saFmt === fmt.id);
    });
  };

  typeEl.onchange = syncSaveAsUi;
  nameEl.oninput = () => {
    if (!isDrawingDoc() && /\.x_t$/i.test(nameEl.value.trim())) typeEl.value = "x_t";
    syncSaveAsUi();
  };
  modalForm.querySelectorAll("[data-sa-fmt]").forEach((btn) => {
    btn.onclick = () => {
      typeEl.value = btn.dataset.saFmt;
      syncSaveAsUi();
    };
  });
  syncSaveAsUi();
}

// What the assembly commands need from the open document and viewport.
function assemblyApp() {
  return {
    doc, model, camera, render, notice, change, openPropertyManager, setReferencePicker,
    form: propForm,
    overlay: evalGroup, clearOverlay: clearEvalOverlay, zoomOverlay: () => fit(undefined, evalGroup),
    unit: activeUnit,
    expand: (key) => { expandedNodes.add(key); tree(); },
    collapse() { if (exploded) { exploded = false; rebuild(); } },
    explode(on) { exploded = on; rebuild(); },
  };
}
function tryAssembly(command, ...args) {
  try {
    clearFace();
    return command(assemblyApp(), ...args);
  } catch (error) {
    notice(error.message);
  }
}
// Smallest gaps between components, or between the bodies of a part.
function showClearance() {
  const groups = assembly.components(doc).map((c) => ({
    name: c.name, meshes: model.children.filter((o) => o.isMesh && !o.geometry.userData.surface && c.items.includes(doc.items[o.userData.id])),
  })).filter((c) => c.meshes.length);
  if (groups.length < 2) return notice("Show at least two solid bodies.");
  const rows = [];
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length && rows.length < 200; j++)
      rows.push([groups[i].name, groups[j].name, Math.min(...groups[i].meshes.flatMap((a) => groups[j].meshes.map((b) => clearance(a.geometry, b.geometry))))]);
  rows.sort((a, b) => a[2] - b[2]);
  const u = activeUnit();
  openModal("Clearance Verification",
    `<label>Minimum acceptable clearance (${u.len}) <input id="clear-min" type="number" min="0" step="any" value="${+(1 * u.factor).toPrecision(4)}"/></label><table class="mp-table" id="clear-table"></table>`,
    null, { okText: "Close", cancelText: "", wide: true });
  const show = () => {
    const limit = +$("#clear-min").value / u.factor;
    $("#clear-table").innerHTML = "<tr><th>Component</th><th>Component</th><th>Clearance</th><th>Result</th></tr>" + rows.map(([a, b, d]) =>
      `<tr><td>${escape(a)}</td><td>${escape(b)}</td><td>${fmtLen(d)} ${u.len}</td><td>${d < 1e-3 ? "Touching or overlapping" : d < limit ? "⚠ Below minimum" : "✓ OK"}</td></tr>`).join("");
  };
  $("#clear-min").oninput = show;
  show();
}
function showBom() {
  const rows = assembly.billOfMaterials(doc);
  if (!rows.length) return notice("Insert a component first.");
  return openModal("Bill of Materials", '<table class="mp-table"><tr><th>Item No.</th><th>Part Number</th><th>Description</th><th>Qty.</th></tr>' +
    rows.map((r, i) => "<tr>" + [i + 1, r.number || r.name, r.description, r.qty].map((t) => "<td>" + escape(String(t)) + "</td>").join("") + "</tr>").join("") +
    "</table>", null, { okText: "Close", cancelText: "", wide: true });
}
function openMotion() {
  closePopups();
  document.querySelectorAll(".mtab").forEach((b) => b.classList.toggle("active", b.dataset.mtab === "Motion Study 1"));
  motionStudy.open(assemblyApp());
  notice("Motion Study 1 · Add a motor to a component, then press Play.");
}
function mateMenu(e, id) {
  e.preventDefault();
  closePopups();
  const m = doc.mates.find((x) => x.id === +id);
  const el = document.createElement("div");
  el.id = "ctx-menu";
  el.innerHTML = [["edit", "Edit Mate"], ["flip", "Flip Mate Alignment"],
    m.suppressed ? ["unsuppress", "Unsuppress"] : ["suppress", "Suppress"], ["delete", "Delete"]]
    .map(([a, t]) => `<button type="button" data-act="mate:${id}:${a}"><span>${t}</span></button>`).join("");
  document.body.append(el);
  el.style.left = Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top = Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}

function insertBodies(source) {
  if (doc.docType === "Assembly") return void assembly.insertComponent(doc, source);
  for (const body of source.items || []) {
    if (!line(body) && !body.physicalMaterial && source.material)
      body.physicalMaterial = source.material;
    doc.items.push(body);
  }
}

async function handleImportFile(selection, mode = "Open") {
  const files = Array.from(selection || []);
  const assembly = files.find((f) => /\.sldasm$/i.test(f.name));
  const file = assembly || files[0];
  if (!file || !canLeaveDesign()) return;
  // Keep assembly dependencies together. Independent documents open in their own tabs.
  if (
    files.length > 1 &&
    (!assembly || files.every((f) => /\.sldasm$/i.test(f.name)))
  ) {
    for (const f of files) {
      await handleImportFile([f], mode);
      if (modal.open)
        await new Promise((resolve) =>
          modal.addEventListener("close", resolve, { once: true }),
        );
    }
    return;
  }
  const destination = activeDocument;
  function receive(project, options) {
    if (mode === "Open") return openDesign(project, options);
    if (!destination || destination !== activeDocument || !canLeaveDesign())
      throw Error("Return to the original design to insert this part.");
    return change(() => {
      if (isDrawingDoc() && project.drawing?.entities?.length)
        ensureDrawing().entities.push(...project.drawing.entities);
      else {
        if (isDrawingDoc()) {
          doc.docType = "Part";
          tab = "Features";
        }
        sel = doc.items.length;
        insertBodies(project);
      }
    }, true);
  }
  const isOcct = /\.(ige?s|ste?p|bre?p)$/i.test(file.name);
  try {
    // 1. Prefer OpenCascade WASM B-Rep kernel for STEP, IGES, and BREP models
    if (isOcct) {
      try {
        const v = await openIges(file);
        if (v === null) return; // user cancelled
        if (v && Array.isArray(v.items) && v.items.length) {
          if (!receive({ ...blankDocument(), ...v })) return;
          notice(
            `Opened ${file.name} via OpenCascade B-Rep kernel (${v.items.length} solid${v.items.length > 1 ? "s" : ""})`,
          );
          return;
        }
      } catch {
        // Fall through to pure-JS STEP/IGES parser (handles faceted STEP & 2D IGES curves)
      }
    }

    // 2. Full SolidWorks 2014 multi-format reader (SLDPRT/SLDASM/SLDDRW, STEP, IGES, X_T, SAT, VDA, STL, 3MF, AMF, VRML, OBJ, PLY, GLB/GLTF, DAE, USDZ, FBX, OFF, XYZ, DXF, SVG)
    const res = await importFile(file, files);
    if (res.kind === "document") {
      const v = res.doc;
      const success = receive({ ...blankDocument(), ...v });
      if (!success)
        throw Error(
          "Could not display this document. Your previous model is still open.",
        );
      if (mode !== "Open" && isDrawingDoc()) fitSheet2d();
      notice(res.summary);
      const storageWarning = autosaveFailed
        ? "Browser autosave is unavailable for this model. Use File → Save to download a .scadweb project before closing."
        : "";
      const warning = [res.warning, storageWarning].filter(Boolean).join(" ");
      if (warning)
        openModal(
          (res.format || "SOLIDWORKS") + " Import",
          `<p>${escape(warning)}</p>`,
          null,
          { cancelText: "" },
        );
      return;
    }

    if (res.kind === "mesh") {
      const importedFeat = {
        type: "Imported",
        name: `${res.format}-${res.name}`,
        format: res.format,
        positions: res.positions,
        scale: 1,
      };
      const project = blankDocument("Part", res.name);
      project.customProps.Description = `Imported ${res.format} Solid`;
      project.customProps.PartNo = res.name;
      project.items.push(importedFeat);
      if (receive(project, { sel: 0 })) notice(res.summary);
      return;
    }

    if (res.kind === "2d") {
      if (isDrawingDoc()) {
        const project = blankDocument("Drawing", res.name);
        project.drawing.entities = [...res.drawingEnts];
        if (receive(project)) fitSheet2d();
      } else {
        const sk = {
          type: "Sketch",
          name: `Sketch-${res.name}`,
          plane: "Front",
          entities: res.sketchEnts,
          dimensions: [],
          relations: [],
        };
        solveSketch(sk);
        const project = blankDocument("Part", res.name);
        project.items.push(sk);
        project.customProps.Description = `Imported ${res.format} Sketch`;
        project.customProps.PartNo = res.name;
        if (receive(project, { sel: 0, tab: "Sketch" })) fit("Front");
      }
      notice(res.summary);
    }
  } catch (err) {
    if (err.name === "AbortError") return notice("Open cancelled.");
    const msg = err?.message || "Unable to read the selected CAD file.";
    notice(msg);
    openModal("SOLIDWORKS File Open", `<p>${escape(msg)}</p>`, null, {
      cancelText: "",
    });
  }
}

$("#file").onchange = async (e) => {
  const input = e.target;
  const files = Array.from(input.files || []);
  const mode = input.dataset.mode || "Open";
  input.dataset.mode = "Open";
  if (files.length) await handleImportFile(files, mode);
  input.value = "";
};

// Drag-and-drop CAD / Drawing file opening onto the workspace
let dragDepth = 0;
const dropOverlay = $("#drop-overlay");
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
  dragDepth++;
  dropOverlay.hidden = false;
});
window.addEventListener("dragover", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  e.preventDefault();
});
window.addEventListener("dragleave", (e) => {
  if (!e.dataTransfer?.types?.includes("Files")) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener("drop", async (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  await handleImportFile(e.dataTransfer.files, "Open");
});

window.onkeydown = (e) => {
  if (measuring && !modal.open && !e.target.matches("input, textarea")) {
    if (measuring.key(e)) {
      e.preventDefault();
      return;
    }
  }
  if (!modifyDimEl.hidden && e.key === "Escape") {
    e.preventDefault();
    $("#md-cancel").click();
    return;
  }
  if (isDrawingDoc() && !modifyDimEl.hidden) return;
  if (propOpen && e.key === "Escape") {
    e.preventDefault();
    closePropertyManager();
    return;
  }
  if (modal.open || e.target.matches("input, select, textarea")) return;
  if (
    !inSketchMode &&
    selectedFace?.support &&
    !e.ctrlKey &&
    !e.metaKey &&
    !propOpen
  ) {
    const shortcut = { l: "Line", r: "Rectangle", c: "Circle" }[
      e.key.toLowerCase()
    ];
    if (shortcut) {
      e.preventDefault();
      return act(shortcut);
    }
  }
  if (e.key.toLowerCase() === "m" && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    return act("Measure");
  }
  if (e.key === "F9") {
    e.preventDefault();
    $("#pane-collapse").click();
    return;
  }
  if (e.key === " ") {
    e.preventDefault();
    if (isDrawingDoc()) fitSheet2d();
    else toggleViewSelector();
    return;
  }
  if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    showShortcutBar();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    act("Save As");
    return;
  }
  if (e.ctrlKey && "12345678".includes(e.key) && !isDrawingDoc()) {
    e.preventDefault();
    const map = {
      1: "Front",
      2: "Back",
      3: "Left",
      4: "Right",
      5: "Top",
      6: "Bottom",
      7: "Isometric",
      8: plane,
    };
    if (inSketchMode) return;
    if (e.key === "8") normalTo();
    else fit(map[e.key]);
    return;
  }
  if (e.key === "Escape") {
    if (e.repeat) return;
    if (sketchWindow || sketchDrag || dimDrag) return draft.onpointercancel();
    stopPicking();
    if (!inSketchMode) pendingFeature = "";
    selectedPlane = false;
    zoomBox.hidden = true;
    zoomStart = null;
    startupPicker.hidden = true;
    closeModifyDim();
    dismissSize();
    liveDimPill.hidden = true;
    closePopups();
    if (propOpen) closePropertyManager();
    if (isDrawingDoc()) {
      if (drwPts.length) {
        endPlacement(true);
      } else {
        drwTool = "";
        drwSel = -1;
        ui();
      }
      return;
    }
    if (inSketchMode) {
      if (dimPick) {
        dimPick = null;
        draw(lastSketchCursor);
        return;
      }
      if (!tool) sketchSel = [];
      return act("Select");
    }
    zoomAreaActive = false;
    sel = -1;
    rebuild();
    return;
  }
  if (inSketchMode && !propOpen && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
    e.preventDefault();
    act("Select");
    sketchSel = activeSketch()?.entities.map((e) => e.id) || [];
    draw();
    ui();
    return;
  }
  if (!e.ctrlKey && !e.metaKey && (/^[0-9.]$/.test(e.key) || e.key === "Tab")) {
    if (canTypeSize(false)) {
      e.preventDefault();
      typeSize(e.key === "Tab" ? "" : e.key, false);
      return;
    }
    if (canTypeSize(true)) {
      e.preventDefault();
      typeSize(e.key === "Tab" ? "" : e.key, true);
      return;
    }
  }
  if (isDrawingDoc() && !propOpen && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "d") {
    e.preventDefault();
    if (drwTool !== "Smart Dimension") act("Smart Dimension");
    return;
  }
  if (inSketchMode && !e.ctrlKey && !e.metaKey) {
    const shortcut = {
      l: "Line",
      c: "Circle",
      r: "Rectangle",
      d: "Smart Dimension",
    }[e.key.toLowerCase()];
    if (shortcut) {
      e.preventDefault();
      if (tool !== shortcut) act(shortcut);
      return;
    }
  }
  if (propOpen && e.key === "Delete" && propForm.querySelector(".blend-list")) {
    e.preventDefault();
    propForm.querySelector(".blend-list button:last-child")?.click();
    return;
  }
  if (e.key === "Delete" && inSketchMode && !sketchSel.length) return;
  if (
    e.key === "Delete" &&
    inSketchMode &&
    sketchSel.length &&
    activeSketch()
  ) {
    e.preventDefault();
    commitSketchMutation((sk) => {
      sk.entities = sk.entities.filter((x) => !sketchSel.includes(x.id));
      sk.dimensions = sk.dimensions.filter(
        (d) => !sketchSel.includes(d.entityId) && !sketchSel.includes(d.entityB),
      );
      sk.relations = sk.relations.filter(
        (r) => !sketchSel.includes(r.a) && !sketchSel.includes(r.b),
      );
      sketchSel = [];
    });
    return;
  }
  if (e.key === "Enter" && propOpen) return propForm.requestSubmit();
  if (e.key === "Enter" && ((isDrawingDoc() && drwTool) || (inSketchMode && tool))) {
    if (e.target.matches("button:focus-visible")) return;
    e.preventDefault();
    if (e.repeat) return;
    if (isDrawingDoc() ? drwPts.length : points.length || dimPick) return endPlacement();
    return act("Select");
  }
  const action =
    e.ctrlKey || e.metaKey
      ? {
          o: "Open",
          s: "Save",
          z: "Undo",
          y: "Redo",
          b: "Rebuild",
          q: "Rebuild",
        }[e.key.toLowerCase()]
      : { Delete: "Delete", f: "Zoom to Fit", F1: "Quick Help" }[e.key];
  if (action) {
    e.preventDefault();
    act(action);
  }
};

// Boot SolidWorks 2014 workspace
setScene(sceneName);
resize();
rebuild();
if (isDrawingDoc()) fitSheet2d();
else fit("Isometric");
showStartupPicker();
new ResizeObserver(resize).observe(area);

requestPersistentStorage().then(() => refreshDiskBadge());
