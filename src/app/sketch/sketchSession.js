// Starting, changing and leaving a sketch.
import * as T from "three";
import { profileFrame } from "../../features/extrusion";
import { attach, attachPlane, numberOperations, propagate } from "../../features/featureRefs";
import { geometry } from "../../features/model";
import { pushHistoryToDisk, restoreSnapshotSync, snapshotDoc } from "../../files/diskStore";
import { faceSnaps } from "../../geometry/faces";
import { trace } from "../../sketch/sketchCurves";
import { copyInto } from "../../sketch/sketchEdits";
import { inferRelations, sameRelation } from "../../sketch/sketchRelations";
import {
  ensureSketchEntities, extractSketchShapes, extractThinFeatureShapes, hitTestSketchEntity,
  solveSketch,
} from "../../sketch/sketcher";
import { nextFeatureName, removeItem } from "../bodies";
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
import { draw, drawnSketches } from "./sketchView";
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
// One undo step of the document covers a whole visit to a sketch.
function saveSketchUndo(before) {
  state.undo.push(before);
  pushHistoryToDisk(before, state.activeDocument?.key);
  if (state.undo.length > 60) state.undo.shift();
  state.redo = [];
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
  const { doc: before, sel: original, rollbackIdx: rb, existingIdx } = state.sketchStart;
  const empty = discardEmpty && !sk?.entities?.length;
  if (cancel || (empty && existingIdx < 0)) {
    state.doc = restoreSnapshotSync(before);
    state.sel = original;
    state.rollbackIdx = rb;
  } else if (empty) {
    // Everything in an existing sketch was deleted, so the sketch goes too.
    removeItem(state.activeSketchIdx);
    state.sel = -1;
    saveSketchUndo(before);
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
    if (snapshotDoc(state.doc) !== before) saveSketchUndo(before);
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
// Exits the open sketch. Returns where the given item is afterwards, because an
// empty sketch is removed on exit, or -1 if the item or the exit is gone.
export function leaveSketchFor(index) {
  const active = state.activeSketchIdx, count = state.doc.items.length;
  if (!endSketch()) return -1;
  if (state.doc.items.length === count || index < active) return index;
  return index === active ? -1 : index - 1;
}

// A shape of another sketch under the pointer: one drawn in gray, or one on
// the same face.
export function otherSketchAt(p, tol) {
  const drawn = drawnSketches();
  const point = new T.Vector3();
  for (let index = state.doc.items.length - 1; index >= 0; index--) {
    const f = state.doc.items[index];
    if (index === state.activeSketchIdx || !line(f) || f.hidden || f.space) continue;
    let at = p;
    if (!drawn.includes(f)) {
      const shift = profileFrame(f).invert().multiply(state.sketchStart.frame), m = shift.elements;
      if ([m[0], m[5], m[10]].some((v) => v < 1 - 1e-6) || Math.abs(m[14]) > 1e-3) continue;
      point.set(p[0], p[1], 0).applyMatrix4(shift);
      at = [point.x, point.y];
    }
    const hit = hitTestSketchEntity(f, at, tol);
    if (hit) return { index, id: hit.entity.id, name: f.name, shift: [at[0] - p[0], at[1] - p[1]] };
  }
  return null;
}

// Opens another sketch in place of the current one, without moving the view
// when both lie on the same plane.
export function switchSketch(index, { id, shift } = {}) {
  const { scale, panX, panY, pendingFeature } = state;
  const target = leaveSketchFor(index);
  if (target < 0) return;
  enterSketchMode(target);
  state.pendingFeature = pendingFeature;
  if (id) {
    state.scale = scale;
    state.panX = panX - shift[0] * scale;
    state.panY = panY + shift[1] * scale;
    state.sketchSel = [id];
    state.entityPaneDismissed = false;
    draw();
    ui();
  }
  notice(`Now editing ${activeSketch().name}`);
}

// Copies the selection, or pastes the last copy at the pointer.
export function copyPaste(paste) {
  if (!paste) {
    const entities = activeSketch()?.entities.filter((e) => state.sketchSel.includes(e.id));
    if (!entities?.length) return false;
    const pts = entities.flatMap(trace);
    const mid = [0, 1].map((k) => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2);
    state.sketchClipboard = structuredClone({ entities, relations: activeSketch().relations, mid });
    notice("Copied · Move the pointer and press Ctrl+V to paste");
    return true;
  }
  const clip = state.sketchClipboard;
  if (!clip) return false;
  const [x, y] = state.lastSketchCursor;
  commitSketchMutation((sk) => {
    state.sketchSel = copyInto(sk, clip, [x - clip.mid[0], y - clip.mid[1]]);
  });
  return true;
}

export function deleteSketchSelection() {
  const gone = new Set(state.sketchSel);
  if (!activeSketch()?.entities.some((e) => gone.has(e.id)))
    return notice("Select the sketch entities to delete first.");
  // A chain must not continue from a deleted segment.
  state.points = [];
  liveDimPill.hidden = true;
  commitSketchMutation((sk) => {
    sk.entities = sk.entities.filter((e) => !gone.has(e.id));
    sk.dimensions = sk.dimensions.filter((d) => !gone.has(d.entityId) && !gone.has(d.entityB));
    sk.relations = sk.relations.filter((r) => ![r.a, r.b, r.c].some((id) => gone.has(id)));
    state.sketchSel = [];
  });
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
