// Starting, changing and leaving a sketch.
import * as T from "three";
import { profileFrame } from "../../features/extrusion";
import { attach, attachPlane, numberOperations, propagate } from "../../features/featureRefs";
import { geometry } from "../../features/model";
import { pushHistoryToDisk, restoreSnapshotSync, snapshotDoc } from "../../files/diskStore";
import { faceSnaps } from "../../geometry/faces";
import { inferRelations, sameRelation } from "../../sketch/sketchRelations";
import {
  ensureSketchEntities, extractSketchShapes, extractThinFeatureShapes, solveSketch,
} from "../../sketch/sketcher";
import { nextFeatureName } from "../bodies";
import { activeSketch, item, line } from "../currentDocument";
import { autosave } from "../documents";
import { canvas, draft, liveDimPill, notice } from "../dom";
import { closePropertyManager } from "../panels/propertyManager";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { clearFace, normalView } from "../viewport/picking";
import { rebuild } from "../viewport/rebuild";
import { camera, model, orbit } from "../viewport/scene";
import { closeModifyDim } from "./dimensionPanel";
import { draw } from "./sketchView";
import { dismissSize } from "./typedSize";

// A new sketch follows the face or reference plane it was started on.
function linkedSupport() {
  if (!state.sketchSupport) return undefined;
  const { planeName, ...support } = state.sketchSupport;
  const cp = planeName && state.doc.planes?.find((p) => p.name === planeName);
  if (cp) return attachPlane(state.doc, support, cp);
  return attach(state.doc, support, state.doc.items[support.bodyIndex]);
}
function getOrCreateActiveSketch() {
  if (state.activeSketchIdx >= 0 && state.doc.items[state.activeSketchIdx]) {
    const sk = activeSketch();
    ensureSketchEntities(sk);
    return sk;
  }
  const sk = {
    type: "Sketch",
    name: nextFeatureName("Sketch"),
    kind: "Rectangle",
    plane: state.plane,
    planeOffset: state.planeOffset,
    support: linkedSupport(),
    closed: false,
    points: [],
    entities: [],
    dimensions: [],
    relations: [],
  };
  state.rollbackIdx = null;
  state.activeSketchIdx = state.doc.items.push(sk) - 1;
  state.sel = state.activeSketchIdx;
  return sk;
}

export function enterSketchMode(existingIdx = -1, initialTool = "", opIndex = -1) {
  if (state.inSketchMode) return;
  if (state.propOpen) closePropertyManager();
  closeModifyDim();
  numberOperations(state.doc);
  state.sketchStart = {
    doc: snapshotDoc(state.doc),
    sel: state.sel,
    existingIdx,
    opIndex,
    undo: [],
    redo: [],
    rollbackIdx: state.rollbackIdx,
  };
  state.tab = "Sketch";
  state.inSketchMode = true;
  state.sketchSel = [];
  state.points = [];
  state.dimPick = state.sketchDrag = state.lastSnap = null;
  state.panX = state.panY = 0;
  state.activeSketchIdx = existingIdx;
  if (existingIdx >= 0) {
    state.sel = existingIdx;
    const sk = activeSketch();
    ensureSketchEntities(sk);
    state.plane = sk.plane || "Front";
    state.planeOffset = sk.planeOffset || 0;
    state.sketchSupport = sk.support || null;
    solveSketch(sk);
  } else {
    state.sketchSupport = state.selectedFace?.support
      ? { ...state.selectedFace.support, bodyIndex: state.sel, bodyName: item().name }
      : state.selectedPlane?.matrix ? state.selectedPlane : null;
    if (state.sketchSupport) {
      state.plane = "Face";
      state.planeOffset = 0;
    } else if (state.plane === "Face") {
      state.plane = "Front";
      state.planeOffset = 0;
    }
  }
  state.selectedPlane = false;
  state.supportSnaps = faceSnaps(state.sketchSupport);
  clearFace();
  state.tool = initialTool;
  orbit.enabled = false;
  if (state.sketchSupport) {
    normalView(state.sketchSupport);
    state.scale = T.MathUtils.clamp(camera.zoom, 0.05, 150);
  } else {
    state.scale = 4;
  }
  // The sketch and its backing CAD model use the same orthographic frame.
  const sk = activeSketch();
  const transform = profileFrame(
    sk || { plane: state.plane, planeOffset: state.planeOffset, support: state.sketchSupport },
  );
  state.sketchStart.frame = transform;
  model.children.forEach((o) => {
    if (o.userData.id === existingIdx && line(item())) o.visible = false;
  });
  canvas.style.opacity = state.sketchSupport ? ".76" : ".34";
  draft.style.display = "block";
  draw();
  ui();
  notice(
    state.sketchSupport
      ? "Sketch on " +
          state.sketchSupport.bodyName +
          " · Snap to edges or use Convert Entities"
      : "Choose a sketch tool · Esc returns to Select",
  );
}
export function endSketch(discardEmpty = true, cancel = false) {
  if (!state.inSketchMode) return true;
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
    (state.doc.items[state.activeSketchIdx]?.edgeBlends?.length || sk?.contours?.length)
  ) {
    try {
      geometry(state.doc.items[state.activeSketchIdx]).dispose();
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
  const { doc: before, sel: original, rollbackIdx: rb } = state.sketchStart;
  if (cancel || (discardEmpty && !sk?.entities?.length)) {
    state.doc = restoreSnapshotSync(before);
    state.sel = original;
    state.rollbackIdx = rb;
  } else {
    solveSketch(sk);
    if (state.doc.items[state.activeSketchIdx]?.cadId) {
      const draftState = snapshotDoc(state.doc);
      try {
        for (const child of propagate(state.doc, before)) {
          const g = geometry(child);
          const empty = !g.attributes.position?.count;
          g.dispose();
          if (empty) throw Error("Edit leaves " + child.name + " empty.");
        }
      } catch (e) {
        state.doc = restoreSnapshotSync(draftState);
        notice("Cannot rebuild dependent feature · " + e.message);
        return false;
      }
    }
    state.sel = state.activeSketchIdx;
    if (snapshotDoc(state.doc) !== before) {
      state.undo.push(before);
      pushHistoryToDisk(before, state.activeDocument?.key);
      if (state.undo.length > 60) state.undo.shift();
      state.redo = [];
    }
  }
  autosave();
  state.inSketchMode = false;
  state.activeSketchIdx = -1;
  state.tool = "";
  state.points = [];
  state.sketchStart = null;
  state.sketchWindow = state.lastEntityTap = null;
  state.pendingFeature = "";
  state.sketchSupport = null;
  state.supportSnaps = [];
  state.dimPick = state.sketchDrag = state.sketchPan = state.lastSnap = null;
  state.sketchSel = [];
  if (state.plane === "Face") {
    state.plane = "Front";
    state.planeOffset = 0;
  }
  liveDimPill.hidden = true;
  draft.style.display = "none";
  canvas.style.opacity = "";
  orbit.enabled = true;
  rebuild();
  return true;
}
export function saveSketchStep(prev) {
  if (!state.sketchStart || prev === snapshotDoc(state.doc)) return;
  state.sketchStart.undo.push(prev);
  if (state.sketchStart.undo.length > 60) state.sketchStart.undo.shift();
  state.sketchStart.redo = [];
  if (
    !state.doc.items[state.activeSketchIdx]?.cadId &&
    !state.doc.items[state.activeSketchIdx]?.edgeBlends?.length &&
    !activeSketch()?.contours?.length
  )
    autosave();
}
export function stepSketch(back) {
  const a = back ? state.sketchStart.undo : state.sketchStart.redo;
  const b = back ? state.sketchStart.redo : state.sketchStart.undo;
  if (!a.length) return;
  b.push(snapshotDoc(state.doc));
  state.doc = restoreSnapshotSync(a.pop());
  state.activeSketchIdx = state.sketchStart.existingIdx;
  if (
    state.activeSketchIdx < 0 &&
    state.doc.items.length > JSON.parse(state.sketchStart.doc).items.length
  )
    state.activeSketchIdx = state.doc.items.length - 1;
  state.sel = state.activeSketchIdx;
  state.sketchSel = [];
  state.points = [];
  state.dimPick = state.sketchDrag = state.lastSnap = null;
  dismissSize();
  liveDimPill.hidden = true;
  closeModifyDim();
  if (
    !state.doc.items[state.activeSketchIdx]?.cadId &&
    !state.doc.items[state.activeSketchIdx]?.edgeBlends?.length &&
    !activeSketch()?.contours?.length
  )
    autosave();
  draw();
  ui();
}
// drawn: the tool that created new geometry, so touching points, midpoints,
// curves and tangents become relations. Holding Alt while clicking skips this.
export function commitSketchMutation(fn, drawn = "") {
  const prev = snapshotDoc(state.doc);
  const sk = getOrCreateActiveSketch();
  const known = new Set(sk.entities.map((e) => e.id));
  const conflicted = !!sk._conflicts;
  fn(sk);
  if (drawn && !state.inferOff)
    for (const e of sk.entities) if (!known.has(e.id)) captureRelations(sk, e, drawn);
  solveSketch(sk);
  if (sk._conflicts && !conflicted)
    notice("Sketch is over defined. Delete or change the dimensions and relations shown in red.");
  saveSketchStep(prev);
  draw(state.lastSketchCursor);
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
