// Runs a command by name. Ribbon, menu, tree, search and shortcut commands all
// arrive at act().
import * as T from "three";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import * as assembly from "../assembly/assembly";
import { motionStudy } from "../assembly/motionStudy";
import { SHEET_FORMATS } from "../drawing/drawing2d";
import { alignmentCommand, deviationCommand } from "../evaluate/alignmentTools";
import { dimxpertCommand } from "../evaluate/dimxpert";
import { evaluateReport } from "../evaluate/evaluationReports";
import { tolAnalystCommand } from "../evaluate/tolAnalyst";
import { openBlendPanel } from "../features/blendPanel";
import { solidPicker } from "../features/blendPicker";
import { lookOf } from "../features/appearances";
import { bodyCommands, bodyPanel } from "../features/bodyCommands";
import { isBodyFeature } from "../features/bodyFeatures";
import { profileFrame } from "../features/extrusion";
import { independentCopy, inputSketches } from "../features/featureLinks";
import { evaluate, example } from "../features/model";
import { isSurface, specialtyCommands } from "../features/workshop";
import { openWorkshop } from "../features/workshopUI";
import { hydrateDocFromDisk, resolveMeshSync } from "../files/diskStore";
import { webProject } from "../files/exportDocument";
import { profileFromLoop } from "../geometry/faces";
import { sheetFeatureCommands } from "../sheetMetal/sheetFeaturePanels";
import { straightEdges } from "../sheetMetal/sheetMetal";
import { sketchTools } from "../sketch/sketchCurves";
import { edits, toggleConstruction } from "../sketch/sketchEdits";
import { connectedChain } from "../sketch/sketchInteraction";
import { nextEntId } from "../sketch/sketcher";
import { flyouts } from "../ui/partRibbon";
import { weldCommand } from "../weldments/welds";
import { assemblyApp, openMotion, showBom, showClearance, tryAssembly } from "./assemblyTools";
import { bounds, move, removeItem, size } from "./bodies";
import {
  activeSketch, activeUnit, ensureDrawing, isDrawingDoc, item, line,
} from "./currentDocument";
import { UNITS } from "./documentTemplate";
import {
  autosave, canLeaveDesign, change, closeDesign, createNewDocument, historyStep, nextName,
  openDesign, populateRecent,
} from "./documents";
import {
  $, dimensionPane, escape, faceBar, ico, liveDimPill, modal, modalForm, modifyDimEl, notice,
  propForm, startupPicker,
} from "./dom";
import {
  drawingCommand, editDrawingEntity, editSheetDimension, finishDrwChain, fitSheet2d,
  openDrawingPreview, renderSheet2d, sheetAction,
} from "./drawing/drawingSheet";
import { download, downloadBlob, openSaveAsDialog } from "./fileCommands";
import {
  checkBodies, detectInterference, showPerformance, toggleCurvature,
} from "./panels/evaluateTools";
import { editExtrusion, editRevolve } from "./panels/extrudeRevolve";
import {
  editFeature, openFeaturePanel, patternNames, workshopContext,
} from "./panels/featurePanel";
import { openHoleWizard } from "./panels/holeWizard";
import { editBodyAppearance, editBodyMaterial } from "./panels/materials";
import { editSensor, toggleMeasure } from "./panels/measureTools";
import { closePropertyManager, openModal, openPropertyManager } from "./panels/propertyManager";
import { activeRibbons, menus } from "./shell/commandManager";
import { editSketchPlane, featureAction, showIssues } from "./shell/contextMenus";
import { tree } from "./shell/featureTree";
import { openHeadsDropdown, toggleViewSelector } from "./shell/headsUpToolbar";
import { closePopups, openMenuPopover } from "./shell/popups";
import { ui } from "./shell/refresh";
import { openTaskPane } from "./shell/taskPane";
import { closeModifyDim } from "./sketch/dimensionPanel";
import {
  commitSketchMutation, deleteSketchSelection, endSketch, enterSketchMode, leaveSketchFor,
  stepSketch, switchSketch,
} from "./sketch/sketchSession";
import {
  checkSketch, convertEdges, equationCurve, finish, sketchEdit, startSketchCorners,
} from "./sketch/sketchTools";
import { draw, endPlacement } from "./sketch/sketchView";
import { dismissSize } from "./sketch/typedSize";
import { showStartupPicker } from "./startupPicker";
import { state } from "./state";
import { fit, render } from "./viewport/camera";
import { clearEvalOverlay, updateComMarker } from "./viewport/evaluationOverlays";
import {
  chooseSupport, clearFace, editSection, normalTo, pick, pickPlane, selectSourceBody,
  start3dSketch, stopPicking, useExistingProfile,
} from "./viewport/picking";
import { rebuild } from "./viewport/rebuild";
import { createReferencePlane, editDatum } from "./viewport/referenceGeometry";
import { camera, model, orbit, previewGroup, weldGroup } from "./viewport/scene";

let priorShading = "Shaded With Edges";

export function act(n) {
  if (/^mate:/.test(n)) {
    if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the current command first.");
    const [, id, action] = n.split(":");
    return tryAssembly(assembly.mateAction, id, action);
  }
  if (modal.open) return;
  if (isDrawingDoc() && state.sheetLabelDrag) return;
  if (isDrawingDoc() && !modifyDimEl.hidden) {
    if (n === "Finish") return $("#md-ok").click();
    if (n === "Cancel Sketch" || n === "Select") return $("#md-cancel").click();
    return notice("Accept or cancel the dimension first.");
  }
  state.lastEntityTap=null;
  dismissSize();
  faceBar.hidden = true;
  if (n === "Close") return closeDesign(state.activeDocument);
  if (!state.activeDocument && !["New","Open","Sample Part","New 2D Drawing","Options","Quick Help"].includes(n)) {
    showStartupPicker();
    return;
  }
  if (["New","Open","Sample Part"].includes(n) && !canLeaveDesign()) return;
  if (n === "Measure") return toggleMeasure();
  if (state.measuring) {
    if (/^id[0-9]+$/.test(n) && !state.inSketchMode && !isDrawingDoc())
      return state.measuring.treeItem(+n.slice(2));
    if (n === "Select") return toggleMeasure();
    const navigation = ["Zoom to Fit", "Zoom In", "Zoom Out", "Previous View",
      "NormalTo", "View", "Evaluate", "Isometric", "Front", "Top", "Right", "Back", "Left", "Bottom"];
    if (!navigation.includes(n) || (n === "View" && state.inSketchMode)) toggleMeasure();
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
    return editSensor(state.doc.measureSensors[i], i);
  }
  if (n === "Face Sketch") {
    closePopups();
    return chooseSupport();
  }
  if (state.pickingPlane && state.pendingFeature && /^id[0-9]+$/.test(n) && line(state.doc.items[+n.slice(2)]))
    return useExistingProfile(+n.slice(2));
  if (
    state.pickingPlane &&
    !["Front", "Top", "Right"].includes(n) &&
    !n.startsWith("plane:")
  ) {
    stopPicking();
    state.pendingFeature = "";
  }
  if (state.activeDocument) startupPicker.hidden = true;
  closePopups();

  if (
    state.inSketchMode &&
    state.propOpen &&
    !["Finish", "Select", "Cancel Sketch"].includes(n)
  )
    return notice("Finish or cancel the current command first.");
  if (state.inSketchMode && n === "Delete") return deleteSketchSelection();
  if (state.inSketchMode && n.startsWith("open-sketch:")) return switchSketch(+n.slice(12));
  if (state.inSketchMode && n.startsWith("delete-item:")) {
    const index = leaveSketchFor(+n.slice(12));
    return index < 0 ? undefined : change(() => {
      removeItem(index);
      state.sel = -1;
    });
  }
  if (state.inSketchMode && n === "Zoom to Fit") return fit();
  if (
    state.inSketchMode &&
    (n === "Front" || n === "Top" || n === "Right" || n.startsWith("plane:"))
  )
    return notice("Exit the active sketch before selecting another plane.");
  if (
    state.propOpen &&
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
  if (state.inSketchMode && (n === "Undo" || n === "Redo"))
    return stepSketch(n === "Undo");
  if (
    state.inSketchMode &&
    !state.propOpen &&
    (n === "Finish" || n === "Exit Sketch" || n === "Sketch")
  ) {
    if (state.points.length >= 2) finish();
    const next = state.pendingFeature;
    if (endSketch()) {
      state.tab = "Features";
      ui();
      if (next && line(item())) act(next);
    }
    return;
  }
  if (["Section Properties","Check Geometry","Mass Properties","Properties"].includes(n)) {
    if (state.propOpen) return notice("Accept or cancel the preview before evaluating the model.");
    return evaluateReport(n, {model, doc: state.doc, selection:state.sel, support:state.selectedFace?.support,
      sketch:state.inSketchMode ? activeSketch() : line(item()) ? item() : null,
      section:state.sectionState,openModal,units:UNITS,escape,download,notice,
      showComMarker: state.showComMarker, setComMarker: (value) => {
        state.showComMarker = value;
        updateComMarker();
        render();
      }});
  }
  if (n === "Convert Entities"||n==="Convert Selected Edges") {
    if (!state.inSketchMode && state.selectedFace?.support) enterSketchMode();
    if (!state.sketchSupport?.loops.length)
      return notice(
        "Select a flat face and start a sketch to convert its edges.",
      );
    if(n==="Convert Selected Edges")return convertEdges();
    return commitSketchMutation((sk) => {
      for (const loop of state.sketchSupport.loops)
        sk.entities.push({ id: nextEntId(sk), ...profileFromLoop(loop) });
    });
  }
  if (n === "Finish") {
    if (state.propOpen) {
      if (propForm.querySelector(".pm-ok").disabled) return;
      propForm.requestSubmit();
      return;
    }
    if (isDrawingDoc()) {
      finishDrwChain();
      state.drwTool = "";
      ui();
      return;
    }
    if (state.points.length >= 2) finish();
    endSketch();
    return;
  }
  if (n === "Select" && state.propOpen) return closePropertyManager();
  if (n === "Select" && state.inSketchMode) {
    notice("Select sketch entities · Exit Sketch when finished");
    closeModifyDim();
    liveDimPill.hidden = true;
    state.lastSnap = null;
    state.tool = "";
    state.points = [];
    state.dimPick = null;
    draw(state.lastSketchCursor);
    ui();
    return;
  }
  if (n === "Cancel Sketch" || n === "Select") {
    liveDimPill.hidden = true;
    if (state.propOpen) return closePropertyManager();
    if (state.inSketchMode) return endSketch(true, true);
    if (isDrawingDoc()) {
      state.drwTool = "";
      state.drwPts = [];
      state.sheetRefs = [];
      state.drwSel = -1;
      ui();
      return;
    }
    endSketch();
    state.zoomAreaActive = false;
    state.sel = -1;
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
    state.expandedNodes.clear();
    state.expandedNodes.add("root");
    tree();
    return;
  }

  // Standalone 2D Drawing entity selection from tree
  if (/^sheet:/.test(n)) return sheetAction(n.split(":")[2], +n.split(":")[1]);
  if (n === "Add Sheet") return sheetAction("add");
  if (n.startsWith("ent")) {
    state.drwSel = +n.slice(3);
    if (ensureDrawing().entities[state.drwSel]?.dimension && !state.propOpen)
      return editSheetDimension(state.drwSel, ...state.lastMouse);
    renderSheet2d();
    ui();
    return;
  }

  let editBlend,editHole;
  if(n.startsWith("hole:")){
    if(state.propOpen||state.inSketchMode)return notice("Finish the current command first.");
    const [,idx,k]=n.split(":");
    state.sel=+idx; editHole=+k;
    if(!item()?.ops?.[editHole]?.holeSpec||item().hidden)return notice("Show the original body to edit the hole.");
    clearFace();n="Hole Wizard";
  }
  if (n.startsWith("blend:")) {
    if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the current command first.");
    const [, idx, k] = n.split(":");
    if (!model.children.some(o => o.userData.id === +idx))
      return notice("Show the body before editing the feature.");
    state.sel = +idx;
    editBlend = +k;
    n = item().edgeBlends[editBlend].round ? "Fillet" : "Chamfer";
    clearFace();
  }
  let weldEdit = -1;
  if (/^weld:/.test(n)) {
    weldEdit = +n.split(":")[1];
    n = "Weld Bead";
  }
  if (/^(flange|flat|fold|corner|break):/.test(n) && !state.propOpen && !state.inSketchMode) {
    const [kind, i, k] = n.split(":");
    state.sel = +i;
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
  if (n.startsWith("edit-shell:")&&!state.propOpen&&!state.inSketchMode){
    state.sel=+n.split(":")[1];
    clearFace();
    return act("Shell");
  }
  if (n.startsWith("preset:") && !state.propOpen && !state.inSketchMode) {
    state.sel = +n.slice(7);
    return act("Edit Feature");
  }
  if (n.startsWith("profile:") || n.startsWith("operation:")) {
    if (state.inSketchMode || state.propOpen)
      return notice("Finish or cancel the current command first.");
    const [kind, idx, k] = n.split(":");
    state.sel = +idx;
    if (kind === "profile") return enterSketchMode(state.sel, "", +k);
    const op = item().ops[+k];
    if (isBodyFeature(op.item)) {
      if (item().hidden) return notice("Show the body before editing the feature.");
      clearFace();
      return openFeaturePanel(op.item.command || "Shell", +k);
    }
    if (op.item.revolve) return editRevolve(op.item, op.cut, true, +k);
    return editExtrusion(op.item, op.cut, true, +k);
  }
  if (n.startsWith("id") && state.inSketchMode)
    return notice("Finish or cancel the active sketch first.");
  if (n.startsWith("id")) {
    if (state.propOpen && state.solidSelection?.tree) return state.solidSelection.tree(+n.slice(2));
    if (state.propOpen) return;
    state.selectedPlane = false;
    state.sel = +n.slice(2);
    rebuild();
    return;
  }
  if (n.startsWith("datum:")) {
    if (state.inSketchMode || state.propOpen)
      return notice("Finish the active command first.");
    const index = +n.slice(6);
    return editDatum(!!state.doc.datums[index].direction, index);
  }
  if (n.startsWith("pick-plane:") && state.solidSelection?.tree) {
    const index = +n.split(":")[1];
    const cp = state.doc.planes?.[index - 3] || {base: ["Front", "Top", "Right"][index]};
    const frame = profileFrame({plane:cp.base,planeOffset:cp.offset,support:cp.support});
    const support = {matrix:frame.toArray(),loops:[],size:[100,100],planeName:cp.name};
    return state.solidSelection.tree(null, {support, hit:{point:new T.Vector3().setFromMatrixPosition(frame)}});
  }
  if (n.startsWith("edit-plane:")) {
    closePopups();
    if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the current command first.");
    return createReferencePlane(+n.slice(11));
  }
  if (n.startsWith("plane:")) {
    const cp = (state.doc.planes || []).find((p) => p.name === n.slice(6));
    if (cp) return pickPlane(cp.name);
    return;
  }

  // Switch cleanly into Standalone 2D Engineering Drawing Mode
  if (n === "2D Drawing" || n === "New 2D Drawing") {
    if (state.inSketchMode && !endSketch()) return;
    if (isDrawingDoc() && n === "2D Drawing") return;
    if (n === "New 2D Drawing") {
      createNewDocument("Drawing", nextName("Drawing"), "A3 (ISO)");
      return;
    }
    state.doc.docType = "Drawing";
    ensureDrawing();
    autosave();
    state.tab = "Sketch";
    state.drwTool = "";
    ui();
    fitSheet2d();
    return;
  }

  // Switch tabs within the active document's CommandManager
  const rSet = activeRibbons();
  if (!isDrawingDoc() && n === "Sketch" && state.tab === "Sketch") {
    chooseSupport();
    return;
  }
  if (n in rSet) {
    if (state.propOpen) closePropertyManager();
    // Switching between Sketch & Features tabs while sketching keeps the active sketch open (just like SW 2014!)
    if (!isDrawingDoc() && n !== "Sketch" && n !== "Features" && n !== "Evaluate" && state.inSketchMode) {
      if (!endSketch()) return;
    }
    state.tab = n;
    ui();
    return;
  }
  if (n === "Grid Snap") {
    if (isDrawingDoc()) ensureDrawing().showGrid = state.snap = !state.snap;
    else state.sketchSnap = !state.sketchSnap;
    ui();
    if (isDrawingDoc()) renderSheet2d();
    else if (state.inSketchMode) draw(state.lastSketchCursor);
    else render();
    return;
  }

  // Standalone 2D Engineering Drawing commands
  if (isDrawingDoc() && drawingCommand(n) !== false) return;

  const in3d = line(item()) && item().space && !(item().curve && n === "Edit Feature");
  if (n === "3D Sketch" || (in3d && !item().curve && !state.inSketchMode && (n === "Edit Sketch" || n === "Edit Feature"))) {
    if (state.inSketchMode && !endSketch()) return;
    if (state.propOpen) closePropertyManager();
    if (state.exploded) return notice("Collapse the exploded view first.");
    return start3dSketch(n === "3D Sketch" ? null : item());
  }
  if (in3d && /^(Extruded|Revolved) (Boss\/Base|Cut|Surface)$/.test(n))
    return notice("Use a 2D sketch for this feature. A 3D sketch can be a sweep path, a pattern curve or the lines of structural members.");
  // Edit Sketch on any selected Sketch / Extrude / Revolve feature!
  if (n === "Edit Sketch" && state.inSketchMode) return;
  if (n === "Edit Sketch") {
    const inputs=inputSketches(item(),state.doc.items);
    if(inputs.length===1)return enterSketchMode(inputs[0]);
    if(inputs.length>1)return openPropertyManager("Edit Sketch",[{title:"Input sketches",fields:{profile:{label:"Sketch",options:inputs.map(i=>state.doc.items[i].name),value:0}}}],v=>enterSketchMode(inputs[v.profile]));
    if (state.sel >= 0 && state.doc.items[state.sel]?.type === "Sketch") {
      enterSketchMode(state.sel, "");
      return;
    }
    return notice("Select a Sketch, Boss-Extrude, or Revolve feature to Edit Sketch");
  }

  // Sketching & Parametric Detailing tools (stay inside persistent Edit Sketch Mode!)
  if (state.inSketchMode && (n === "Fillet" || n === "Chamfer")) n = "Sketch " + n;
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
  if (n === "End Chain") return endPlacement();
  if (n === "Select Chain" && state.inSketchMode) {
    state.sketchSel = connectedChain(activeSketch(), state.sketchSel);
    draw();
    return ui();
  }
  if (SKETCH_TOOLS.includes(n) || (n === "Smart Dimension" && state.inSketchMode)) {
    state.lastTool = n;
    if (state.propOpen) closePropertyManager();
    closeModifyDim();
    dismissSize();
    liveDimPill.hidden = true;
    state.entityPaneDismissed = false;
    if (!state.inSketchMode) {
      if (state.selectedFace && !state.selectedFace.support) return chooseSupport();
      const existing = state.sel >= 0 && line(state.doc.items[state.sel]) && !state.doc.items[state.sel].space ? state.sel : -1;
      enterSketchMode(existing, n);
    } else {
      state.sketchSel = [];
      state.tool = state.tool === n ? "" : n;
      if (state.tool === "Smart Dimension") {
        state.sketchSel = [];
        state.dimMode = "auto";
        state.dimReference = false;
      }
      state.points = [];
      state.dimPick = null;
      draw(state.lastSketchCursor);
      ui();
    }
    return;
  }

  if (edits.includes(n)) return sketchEdit(n);
  if (n === "Construction Geometry") {
    if (!state.inSketchMode || !state.sketchSel.length) return sketchEdit(n);
    return commitSketchMutation(s => toggleConstruction(s.entities, state.sketchSel));
  }
  if (n === "Check Sketch for Feature") return checkSketch(n);

  // Exiting sketch cleanly when invoking a 3D Feature command (Extrude / Revolve / Exit Sketch)
  if (state.inSketchMode) {
    if (state.points.length >= 2 && state.tool && state.tool !== "Smart Dimension") finish();
    if (!endSketch()) return;
  }

  let f = item();
  if ((!f || line(f) || f.hidden || isSurface(f)) && [
    "Shell", "Draft", "Dome", "Hole Wizard", "Linear Pattern", "Circular Pattern",
    "Sketch Driven Pattern", "Curve Driven Pattern", "Fill Pattern", "Mirror", "Split", "Intersect",
    "Split Line", "Flex", "Deform", "Indent", "Face Fillet",
  ].includes(n)) {
    if (state.propOpen) return notice("Finish or cancel the current command first.");
    const solids = model.children.filter(o => o.visible && o.isMesh && !o.geometry.userData.surface);
    if (solids.length > 1) return selectSourceBody(n, solids);
    if (!solids.length) return notice("Show or create a solid body first.");
    state.sel = solids[0].userData.id;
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
    if (state.propOpen) return notice("Accept or cancel the current command first.");
    if (state.exploded) return notice("Collapse the exploded view first.");
    try {
      const picker = solidPicker({
        name: n, model, doc: state.doc, selectedFace: state.selectedFace, sel: state.sel, camera, pick, render, editBlend,
        previewGroup, form: propForm,
        commit(index, result) {
          change(() => {
            state.doc.items[index] = result;
            state.expandedNodes.add("feat-" + index);
            state.sel = index;
          });
        },
      });
      if (n === "Fillet" && editBlend == null)
        picker.faceFillet = () => setTimeout(() => {
          closePropertyManager();
          act("Face Fillet");
        });
      clearFace();
      state.solidSelection = openBlendPanel(n, picker, propForm, activeUnit(), openPropertyManager,
        () => { state.solidSelection = null; });
    } catch (error) {
      notice(error.message);
    }
    return;
  }
  const modifier = n === "Shell";
  if (sheetFeatureCommands.includes(n)) {
    if (state.propOpen) return notice("Accept or cancel the current command first.");
    if (state.exploded) return notice("Collapse the exploded view first.");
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
    if (state.propOpen) return notice("Accept or cancel the current command first.");
    if (state.exploded) return notice("Collapse the exploded view first.");
    const edit = n === "Edit Feature";
    const command = primitiveEdit?f.type:edit ? f.command : n;
    const limit = state.rollbackIdx ?? state.doc.items.length;
    const index = state.sel;
    try {
      if (modifier || pattern) return openFeaturePanel(n);
      const before = edit && f.source && ["Draft", "Dome", "Split", "Rib", "Split Line", "Flex", "Deform", "Indent", "Face Fillet", "Projected Curve"].includes(f.command)
        ? evaluate(f.source).geometry : null;
      return openWorkshop(command, {
        panel: bodyCommands.has(command)
          ? bodyPanel(command, state.doc.items.slice(0, limit), f, bounds,edit)
          : null,
        before,
        item: f,
        items: state.doc.items.slice(0, limit),
        edit,
        face: state.selectedFace,
        ...workshopContext(command, f, index, edit),
      });
    } catch (error) {
      return notice(error.message);
    }
  }
  switch (n) {
    case "Model":
    case "Exit Sketch":
      if (state.propOpen) closePropertyManager();
      state.doc.docType = "Part";
      state.tab = "Features";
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
        `<div class="pm-row"><label>Document Name</label><input name="name" type="text" required value="${escape(state.doc.name)}" style="width:220px"/></div>`,
        (frm) => change(() => (state.doc.name = frm.elements.name.value.trim() || state.doc.name)),
      );

    case "Undo":
      return historyStep(state.undo, state.redo);
    case "Redo":
      return historyStep(state.redo, state.undo);
    case "Save": {
      const project = state.doc;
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
        .filter((o) => o.isMesh && o.visible && (n === "Export STL" || o.userData.id === state.sel))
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
          <div class="pm-row"><label>RealView Graphics</label><input name="rv" type="checkbox" ${state.realView ? "checked" : ""}/></div>
          <div class="pm-row"><label>Shadows In Shaded Mode</label><input name="sh" type="checkbox" ${state.showShadows ? "checked" : ""}/></div>
          <div class="pm-row"><label>Show 3D Reference Planes</label><input name="pl" type="checkbox" ${state.showPlanes ? "checked" : ""}/></div>
          <div class="pm-row"><label>Show 3D Origin</label><input name="or" type="checkbox" ${state.showOrigin ? "checked" : ""}/></div>
          <div class="pm-row"><label>Unit System</label><select name="un">${Object.keys(UNITS)
            .map(
              (u) =>
                `<option value="${u}" ${state.doc.units === u ? "selected" : ""}>${u}</option>`,
            )
            .join("")}</select></div>
        </div></div>`,
        (frm) => {
          state.realView = frm.elements.rv.checked;
          state.showShadows = frm.elements.sh.checked;
          state.showPlanes = frm.elements.pl.checked;
          state.showOrigin = frm.elements.or.checked;
          state.doc.units = frm.elements.un.value;
          autosave();
          rebuild();
        },
      );

    case "Edit Material":
      if (state.propOpen) return notice("Finish or cancel the active command first.");
      return editBodyMaterial();

    case "Feature Tree":
      $("#filter input").value = "";
      state.mgrTab = "FeatureManager";
      ui();
      return;

    case "Zoom to Fit":
      return fit();
    case "Rotate View":
      state.leftRotates = !state.leftRotates;
      localStorage.setItem("leftRotates", state.leftRotates ? "1" : "");
      ui();
      return notice(state.leftRotates ? "Rotate View is on · Drag with the left button to rotate" : "Rotate View is off · Drag with the left button to select");
    case "Zoom to Area":
      state.zoomAreaActive = !state.zoomAreaActive;
      notice(
        state.zoomAreaActive
          ? "Zoom to Area: Drag a rectangle across the viewport"
          : "Zoom to Area canceled",
      );
      ui();
      return;
    case "Previous View": {
      const prev = state.viewHistory.pop();
      if (!prev) return notice("No previous view in history");
      camera.position.copy(prev.pos);
      orbit.target.copy(prev.target);
      camera.zoom = prev.zoom;
      state.view = prev.view;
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
      const mesh = model.children.find((o) => o.isMesh && o.userData.id === state.sel);
      if (!mesh) return notice("Select a body or a face to zoom to.");
      // A stand-in parent, so that the body itself is measured.
      const only = new T.Group();
      only.children = [state.selectedFace?.patch ? new T.Mesh(new T.BufferGeometry().setFromPoints(state.selectedFace.patch.vertices)) : mesh];
      return fit(null, only);
    }
    case "Shaded With Edges":
    case "Shaded":
    case "Hidden Lines Removed":
    case "Hidden Lines Visible":
      state.displayStyle = { "Hidden Lines Removed": "HLR", "Hidden Lines Visible": "HLV" }[n] || n;
      ui();
      return rebuild();
    case "Shadows":
      state.showShadows = !state.showShadows;
      ui();
      return rebuild();
    case "Wireframe":
      if (state.displayStyle === "Wireframe") state.displayStyle = priorShading;
      else { priorShading=state.displayStyle; state.displayStyle="Wireframe"; }
      return rebuild();
    case "Edges":
      state.displayStyle =
        state.displayStyle === "Shaded With Edges" ? "Shaded" : "Shaded With Edges";
      return rebuild();
    case "Zebra Settings": {
      const before = {zebraMode: state.zebraMode, zebraSettings: state.zebraSettings, displayStyle: state.displayStyle};
      const show = v => { state.zebraMode=true; state.zebraSettings=v; state.displayStyle="Shaded"; rebuild(); };
      return openPropertyManager(n,[{title:"Reflective stripes",fields:{
        direction:{label:"Direction (°)",value:state.zebraSettings.direction,min:-360,max:360},
        stripes:{label:"Stripe count",value:state.zebraSettings.stripes,min:1,max:100,step:1},
        thickness:{label:"Light band (%)",value:state.zebraSettings.thickness,min:1,max:99},
        invert:{label:"Invert colors",type:"checkbox",value:state.zebraSettings.invert},
      }}],show,{icon:"Zebra Stripes", onPreview:v=>{if(propForm.checkValidity())show(v);},
        onCleanup(){({zebraMode: state.zebraMode,zebraSettings: state.zebraSettings,displayStyle: state.displayStyle}=before);rebuild();}});
    }
    case "Zebra Stripes":
      if (!state.zebraMode && state.displayStyle==="Wireframe") state.displayStyle=priorShading;
      state.zebraMode = !state.zebraMode;
      if (state.zebraMode) clearEvalOverlay();
      notice(
        state.zebraMode
          ? "Zebra Stripes curvature evaluation enabled (click again to turn off)"
          : "Zebra Stripes disabled",
      );
      return rebuild();

    case "Curvature":
      return toggleCurvature();

    case "Interference Detection":
      return detectInterference();

    case "Check":
      return checkBodies();

    case "Performance Evaluation":
      return showPerformance();
    case "Exploded View":
      if (state.propOpen) return notice("Accept or cancel the current command first.");
      if (!state.exploded && !state.doc.explode) return tryAssembly(assembly.openExplode);
      state.exploded = !state.exploded;
      notice(state.exploded ? "Exploded View active" : "Collapsed to normal view");
      return rebuild();
    case "Edit Exploded View":
      if (state.propOpen) return notice("Accept or cancel the current command first.");
      return tryAssembly(assembly.openExplode);
    case "Delete Exploded View":
      state.exploded = false;
      return change(() => { delete state.doc.explode; });
    case "Mate":
      if (state.propOpen) return notice("Accept or cancel the current command first.");
      if (state.exploded) return notice("Collapse the exploded view first.");
      return tryAssembly(assembly.openMate);
    case "Weld Bead":
      if (state.propOpen) return notice("Finish or cancel the current command first.");
      if (state.exploded) return notice("Collapse the exploded view first.");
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
      if (state.propOpen) return notice("Accept or cancel the current command first.");
      if (state.exploded) return notice("Collapse the exploded view first.");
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
      if (state.sectionEditor) return closePropertyManager();
      if (state.sectionState.active)
        return change(() => { state.doc.sectionView = { ...state.sectionState, active: false }; });
      return editSection();
    case "Edit Section":
      return editSection();

    case "Reference Axis":
    case "Reference Point":
      return editDatum(n === "Reference Axis");
    case "Reference Plane":
      return createReferencePlane();

    case "Make Drawing":
      return openDrawingPreview();

    case "Hole Wizard":
      return openHoleWizard(f, editHole);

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
    const sketches = state.doc.items.filter(line);
    if (sketches.length === 1) return enterSketchMode(state.doc.items.indexOf(sketches[0]), n);
    return notice("Select a sketch or edit a sketch to add dimensions.");
  }
  if (!f)
    return notice("Select a body or feature in the FeatureManager design tree first");

  switch (n) {
    case "Delete":
      return change(() => {
        for (const i of state.boxed.length ? state.boxed.slice().sort((a, b) => b - a) : [state.sel]) removeItem(i);
        state.boxed = [];
        state.sel = -1;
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
        for (const x of state.boxed.length ? state.boxed.map((i) => state.doc.items[i]) : [f]) {
          x.hidden = hide;
          if (!hide) delete x.suppressed;
        }
      });

    case "Edit Feature":
    case "Smart Dimension":
      return editFeature(n, f);

    case "Duplicate":
      return change(() => {
        const part = f.part && assembly.nextPart(state.doc, f.part), step = size(f).x + 10;
        for (const body of assembly.siblings(state.doc, f)) {
          const copy = independentCopy(structuredClone(body));
          if (part) copy.part = part;
          else copy.name += "-" + (state.doc.items.length + 1);
          delete copy.fixed;
          move(copy, "x", step);
          state.sel = state.doc.items.push(copy) - 1;
        }
      }, true);


  }
}

const sheetTab = (e) => isDrawingDoc() && e.target.closest('[data-act^="sheet:"]')?.dataset.act;

// Runs on the second click. The first one redraws the tree, and browsers send
// no dblclick for a row that was replaced.
function treeDoubleClick(row, actEl) {
  if (state.measuring || modal.open || !modifyDimEl.hidden || state.propOpen) return;
  if (isDrawingDoc()) {
    if (state.drwSel >= 0) editDrawingEntity(state.drwSel);
    return;
  }
  if (!/^id\d+$/.test(actEl?.dataset.act)) return;
  const index = +row.dataset.itemIdx, f = state.doc.items[index];
  if (!state.inSketchMode) return item() && act("Edit Feature");
  if (line(f) && !f.space && index !== state.activeSketchIdx) act("open-sketch:" + index);
}

// Connects the page to the functions above. Called once at startup.
export function wireCommands() {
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
      if (state.propOpen && mgrBtn.dataset.mgr !== "PropertyManager") {
        closePropertyManager();
      }
      state.entityPaneDismissed = mgrBtn.dataset.mgr !== "PropertyManager";
      state.mgrTab = mgrBtn.dataset.mgr;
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
      if (state.expandedNodes.has(id)) state.expandedNodes.delete(id);
      else state.expandedNodes.add(id);
      tree();
      return;
    }

    // Display Pane per-feature quick toggles
    const dpHide = e.target.closest("[data-dp-hide]");
    if (dpHide) {
      const idx = +dpHide.dataset.dpHide;
      change(() => (state.doc.items[idx].hidden = !state.doc.items[idx].hidden));
      return;
    }
    const dpWire = e.target.closest("[data-dp-wire]");
    if (dpWire) {
      const idx = +dpWire.dataset.dpWire;
      change(
        () =>
          (state.doc.items[idx].displayStyle =
            state.doc.items[idx].displayStyle === "Wireframe" ? null : "Wireframe"),
      );
      return;
    }
    const dpCol = e.target.closest("[data-dp-col]");
    if (dpCol) {
      state.sel = +dpCol.dataset.dpCol;
      rebuild();
      act("Appearance");
      return;
    }
    const dpTrans = e.target.closest("[data-dp-trans]");
    if (dpTrans) {
      const idx = +dpTrans.dataset.dpTrans;
      change(() => (state.doc.items[idx].transparent = !lookOf(state.doc.items[idx], state.doc).transparency));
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
      !state.taskPinned &&
      state.activeTaskTab &&
      !e.target.closest("#task-drawer") &&
      !e.target.closest("#rail")
    ) {
      openTaskPane(state.activeTaskTab);
    }

    const actEl = e.target.closest("[data-act]");
    if (state.measuring && !isDrawingDoc() && !state.inSketchMode && actEl?.closest("#tree")) {
      const planeName = actEl.closest("[data-hover-plane]")?.dataset.hoverPlane;
      if (planeName) return state.measuring.addReference(planeName);
      if (actEl.dataset.act === "Isometric") return state.measuring.addReference("Origin");
    }
    if (actEl?.dataset.act === "Sketch" && !isDrawingDoc()) {
      if (actEl.closest("#tabs")) {
        state.tab = "Sketch";
        ui();
        return;
      }
      if (!state.inSketchMode) {
        if (state.measuring) toggleMeasure();
        state.tab = "Sketch";
        ui();
        return chooseSupport();
      }
    }
    const row = e.detail === 2 && e.target.closest("#tree .tree-row");
    if (actEl) act(actEl.dataset.act);
    if (row) treeDoubleClick(row, actEl);
  });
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
}
