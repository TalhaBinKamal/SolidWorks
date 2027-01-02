// Mouse and touch input on the open sketch.
import * as T from "three";
import { restoreSnapshotSync, snapshotDoc } from "../../files/diskStore";
import { pickReference, resolveReference } from "../../sketch/dimensions";
import { sketchTools, transformEntity } from "../../sketch/sketchCurves";
import { windowSelection } from "../../sketch/sketchInteraction";
import { copyInto } from "../../sketch/sketchEdits";
import { inferRelations, sameRelation } from "../../sketch/sketchRelations";
import { collectSketchSnaps, hitTestSketchEntity, solveSketch } from "../../sketch/sketcher";
import { act } from "../commands";
import { activeSketch, activeUnit, fmtLen } from "../currentDocument";
import { autosave } from "../documents";
import { $, draft, liveDimPill, modifyDimEl, notice } from "../dom";
import { showSketchMenu, showToolMenu } from "../shell/contextMenus";
import { closePopups } from "../shell/popups";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { dimensionClick, openModifyDimension } from "./dimensionPanel";
import {
  commitSketchMutation, otherSketchAt, saveSketchStep, switchSketch,
} from "./sketchSession";
import {
  dragReference, drawEntity, editSketchEntity, finish, finishLine, modifyEdge,
} from "./sketchTools";
import {
  arcNext, dist, draw, endPlacement, followChain, placementLabel, sketchCursor,
} from "./sketchView";
import { canTypeSize, dismissSize, sizeBox, updateLiveDimPill } from "./typedSize";

let powerTrimActive = false,
  secondTap = null,
  blankTap = null, // last click on empty space in Select
  dragDraw = null, // a press that becomes a drawn shape if it is dragged
  ignoreClick = false,
  ignoreDimensionClick = false;

// Tools that act on single clicks only.
const dragless = ["Smart Dimension", "Trim Entities", "Extend Entities", "Split Entities", "Jog Line",
  "Point", "Polygon"];
const selectionOf = (sk, ids) => ({
  entities: sk.entities.filter((e) => ids.includes(e.id)), relations: sk.relations,
});

export const pickRadius = (e) => (e.pointerType === "touch" ? 15 : 8);

// Places one point of the active tool.
function place(p, e) {
  if (sketchTools[state.tool]) return drawEntity(p);
  if (state.tool === "Smart Dimension") return dimensionClick(p, e);

  // Polygon (multi-click until clicking first point or Enter)
  if (state.tool === "Polygon") {
    if (state.points.length >= 3 && dist(state.points[0], p) < 8 / state.scale) {
      finish();
      return;
    }
    state.points.push(p);
    draw(p);
    return;
  }

  // A tangent arc in a line chain. The next segment is a line again.
  if (arcNext()) {
    const { tool } = state, count = activeSketch().entities.length;
    state.tool = "Tangent Arc";
    const closes = state.lastSnap?.kind === "endpoint";
    drawEntity(p);
    state.tool = tool;
    if (activeSketch().entities.length > count) state.points = closes ? [] : [p];
    draw(p);
    return ui();
  }

  // Continuous Line / Centerline chaining (just like real SolidWorks 2014!)
  if (state.tool === "Line" || state.tool === "Centerline") {
    state.points.push(p);
    if (state.points.length === 2) finishLine(state.points[0], state.points[1], !state.inferOff);
    draw(p);
    updateLiveDimPill(p, false);
    return;
  }

  // Two-click entities
  if (state.points.length && dist(state.points.at(-1), p) < 0.001) return;
  state.points.push(p);
  if (
    state.points.length === 2 &&
    ["Circle", "Rectangle", "Center Rectangle"].includes(state.tool)
  ) {
    finish();
  } else {
    draw(p);
    updateLiveDimPill(p, false);
  }
}

// A point that the dragged end can join: a point of a shape that is not moving.
function joinAt(p, tol) {
  const { ids, ref, from, originals } = state.sketchDrag;
  if (!from) return null;
  const still = originals.filter((e) => !ids.includes(e.id) && !touches(e, from));
  let best = null;
  for (const s of collectSketchSnaps({ entities: still })) {
    if (!["endpoint", "origin", "center"].includes(s.kind) || dist(s.pt, from) < 1e-3) continue;
    const d = dist(s.pt, p);
    if (d < tol) [best, tol] = [s, d];
  }
  return ref ? best : null;
}
const touches = (e, p) => collectSketchSnaps({ entities: [e] }).slice(1)
  .some((s) => s.kind === "endpoint" && dist(s.pt, p) < 1e-3);

// Dropping an end on another point keeps them together.
function joinDragged(sk) {
  const { ref, from, originals, join } = state.sketchDrag;
  const still = originals.filter((e) => e.id !== ref.id && !touches(e, from));
  const moved = dragReference(originals.find((e) => e.id === ref.id), ref, [0, 1].map((k) => join.pt[k] - from[k]), join.pt);
  const found = inferRelations({ ...sk, entities: [...still, moved] }, moved, { curves: false })
    .filter((r) => r.ra?.type === "vertex" && r.ra.i === ref.i && !sk.relations.some((t) => sameRelation(t, r)));
  if (!found.length) return;
  const before = structuredClone({ entities: sk.entities, relations: sk.relations });
  const conflicted = !!sk._conflicts;
  sk.relations.push(...found);
  solveSketch(sk);
  if (sk._conflicts && !conflicted) {
    Object.assign(sk, before);
    solveSketch(sk);
  }
}

// Connects the page to the functions above. Called once at startup.
export function wireSketchPointer() {
  draft.onpointerleave = () => state.cornerPicker?.move(null);
  draft.onpointerdown = (e) => {
    if (state.sketchEditPick && e.button === 0)
      return state.sketchEditPick(sketchCursor(e), pickRadius(e) / state.scale);
    if (state.cornerPicker && e.button === 0)
      return state.cornerPicker.select(sketchCursor(e), pickRadius(e) / state.scale);
    if (state.propOpen) return;
    ignoreDimensionClick = ignoreClick = false;
    dragDraw = null;
    if ($("#ctx-menu")) {
      // This press only closes the menu.
      closePopups();
      ignoreClick = true;
      if (e.button === 0) return;
    }
    dismissSize();
    if (!modifyDimEl.hidden && e.button === 0) {
      ignoreDimensionClick = true;
      $("#md-cancel").click();
      return;
    }
    const label = e.target.closest?.("[data-dim-idx]");
    if (e.button === 0 && label && (!state.tool || state.tool === "Smart Dimension")) {
      state.dimPick = null;
      ignoreDimensionClick = true;
      const center = label.querySelector("text").getScreenCTM();
      state.dimDrag = {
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
      state.sketchPan = { x: e.clientX, y: e.clientY, panX: state.panX, panY: state.panY, moved: false };
      draft.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const p = sketchCursor(e);
    state.lastSketchCursor = p;
    const sk = activeSketch();
    if (state.tool && !state.points.length && !dragless.includes(state.tool))
      dragDraw = { p, x: e.clientX, y: e.clientY, drawing: false };

    if (
      ["Trim Entities", "Extend Entities", "Split Entities"].includes(state.tool) &&
      sk
    ) {
      powerTrimActive = state.tool === "Trim Entities";
      state.lastTrim = null;
      return modifyEdge(p);
    }

    if (!state.tool && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const tol = pickRadius(e) / state.scale;
      const other = !(sk && hitTestSketchEntity(sk, p, tol)) && otherSketchAt(p, tol);
      if (other) return switchSketch(other.index, other);
    }

    // Live entity dragging when in Select mode inside active sketch (under-defined blue entities move smoothly!)
    if (!state.tool && sk) {
      const hit = hitTestSketchEntity(sk, p, pickRadius(e) / state.scale);
      const add = e.shiftKey || e.ctrlKey || e.metaKey;
      let fixed = false;
      secondTap = null;
      if (hit) {
        blankTap = null;
        const id = hit.entity.id;
        // Redrawing the SVG removes the original pointer target, so some
        // browsers do not dispatch a native double-click on that element.
        const previous = state.lastEntityTap;
        state.lastEntityTap = add ? null : { id, p, time: e.timeStamp };
        if (
          !add &&
          previous?.id === id &&
          e.timeStamp - previous.time < 400 &&
          dist(previous.p, p) * state.scale < 5
        ) {
          // Opens on release, so that a drag right after a click still drags.
          state.lastEntityTap = null;
          secondTap = { id, x: e.clientX, y: e.clientY };
        }
        if (add)
          state.sketchSel = state.sketchSel.includes(id)
            ? state.sketchSel.filter((k) => k !== id)
            : [...state.sketchSel, id];
        else {
          if (!state.sketchSel.includes(id)) state.sketchSel = [id];
          state.entityPaneDismissed = false;
        }
        const parts = sk.entities.filter((ent) => state.sketchSel.includes(ent.id));
        if (e.ctrlKey || e.metaKey) {
          // Ctrl + drag copies, a plain Ctrl + click only selects.
          state.sketchDrag = { copy: true, start: p, ids: [...new Set([...parts.map((x) => x.id), id])] };
          draft.setPointerCapture(e.pointerId);
        }
        fixed = !add && parts.every((ent) => ent._defined);
        if (!add && !fixed) {
          // A single entity can be reshaped by its endpoint, corner, side or rim.
          let ref = parts.length === 1 ? pickReference({ ...sk, entities: parts, handles: true }, p, pickRadius(e) / state.scale) : null;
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
          state.sketchDrag = {
            start: p,
            ref,
            ids: parts.map((ent) => ent.id),
            originals: structuredClone(sk.entities),
            last: null,
            before: snapshotDoc(state.doc),
            conflicted: !!sk._conflicts,
            single: id,
            from: ref?.type === "vertex" ? resolveReference(sk, ref).a : null,
          };
          draft.setPointerCapture(e.pointerId);
        }
      } else {
        state.lastEntityTap = null;
        blankTap = {
          x: e.clientX, y: e.clientY, time: e.timeStamp,
          double: !add && !!blankTap && !blankTap.double && e.timeStamp - blankTap.time < 400 &&
            Math.hypot(e.clientX - blankTap.x, e.clientY - blankTap.y) < 5,
        };
        if (!add) state.sketchSel = [];
        state.sketchWindow = { start: p, original: state.sketchSel.slice() };
        draft.setPointerCapture(e.pointerId);
      }
      draw(p);
      ui();
      if (fixed) notice("Fully defined, so it cannot be dragged. Change or delete a dimension or relation first.");
    }
  };

  draft.onpointermove = (e) => {
    if (state.cornerPicker)
      return state.cornerPicker.move(sketchCursor(e), pickRadius(e) / state.scale);
    if (state.sketchEditPick) return;
    if (!sizeBox.hidden || !modifyDimEl.hidden) return;
    if (state.dimDrag) {
      if (
        Math.hypot(e.clientX - state.dimDrag.x, e.clientY - state.dimDrag.y) > 3 ||
        state.dimDrag.point
      ) {
        const [tx, ty] = sketchCursor(e);
        state.dimDrag.point = {
          tx: tx + state.dimDrag.dx / state.scale,
          ty: ty - state.dimDrag.dy / state.scale,
        };
        state.dimPreviewSketch = structuredClone(activeSketch());
        Object.assign(state.dimPreviewSketch.dimensions[state.dimDrag.index], state.dimDrag.point);
        draw();
      }
      return;
    }
    if (
      !state.sketchPan &&
      !state.sketchDrag &&
      !state.dimPick &&
      (!state.tool || state.tool === "Smart Dimension") &&
      e.target.closest?.("[data-dim-idx]")
    )
      return;
    if (state.sketchPan) {
      const dx = e.clientX - state.sketchPan.x, dy = e.clientY - state.sketchPan.y;
      if (!state.sketchPan.moved && Math.hypot(dx, dy) < 4) return;
      state.sketchPan.moved = true;
      state.panX = state.sketchPan.panX + dx;
      state.panY = state.sketchPan.panY + dy;
      draw();
      return;
    }
    const p = sketchCursor(e);
    state.lastSketchCursor = p;
    $("#coords").textContent =
      `X: ${fmtLen(p[0])}  Y: ${fmtLen(p[1])}  Z: ${fmtLen(state.planeOffset)}`;

    if (state.sketchWindow && activeSketch()) {
      if (dist(p, state.sketchWindow.start) * state.scale < 4 && !state.sketchWindow.end) return;
      state.sketchWindow.end = p;
      const hits = windowSelection(
        activeSketch().entities,
        state.sketchWindow.start,
        p,
      );
      state.sketchSel = [...new Set([...state.sketchWindow.original, ...hits])];
      notice(
        (p[0] < state.sketchWindow.start[0] ? "Crossing" : "Window") +
          " · " +
          hits.length +
          " entities",
      );
      return draw(p);
    }
    if (dragDraw && !dragDraw.drawing && Math.hypot(e.clientX - dragDraw.x, e.clientY - dragDraw.y) > 5) {
      dragDraw.drawing = true;
      place(dragDraw.p, e);
      draft.setPointerCapture(e.pointerId);
    }
    if (!dragDraw?.drawing) followChain(p);
    if (powerTrimActive && state.tool === "Trim Entities") modifyEdge(p);

    // Drag under-defined sketch entity live
    if (state.sketchDrag && activeSketch()) {
      const dx = p[0] - state.sketchDrag.start[0];
      const dy = p[1] - state.sketchDrag.start[1];
      if (!state.sketchDrag.moved && Math.hypot(dx, dy) * state.scale < 3) return;
      state.sketchDrag.moved = true;
      state.lastEntityTap = null;
      const step = state.sketchSnap && !e.altKey ? 5 : 0.001;
      let delta = [dx, dy].map((n) => Math.round(n / step) * step);
      const sk = activeSketch();
      if (state.sketchDrag.copy) {
        state.sketchDrag.delta = delta;
        state.dimPreviewSketch = structuredClone(sk);
        copyInto(state.dimPreviewSketch, selectionOf(sk, state.sketchDrag.ids), delta);
        return draw(p);
      }
      const join = state.sketchDrag.join = e.altKey ? null : joinAt(p, 8 / state.scale);
      state.lastSnap = join;
      if (join) delta = [0, 1].map((k) => join.pt[k] - state.sketchDrag.from[k]);
      const { ids, ref, originals } = state.sketchDrag;
      sk.entities = structuredClone(originals);
      for (const [i, ent] of sk.entities.entries())
        if (ids.includes(ent.id))
          sk.entities[i] = ref
            ? dragReference(ent, ref, delta, p)
            : transformEntity(ent, ([x, y]) => [x + delta[0], y + delta[1]]);
      solveSketch(sk, { drag: { ids, ref } });
      // Geometry that cannot follow the pointer stays at its last valid place.
      if (sk._conflicts && !state.sketchDrag.conflicted) {
        sk.entities = structuredClone(state.sketchDrag.last || originals);
        delete sk._conflicts;
        solveSketch(sk, { drag: { ids, ref } });
      } else state.sketchDrag.last = structuredClone(sk.entities);
      draw(p);
      return;
    }

    draw(p);
    updateLiveDimPill(p, false);
    if (canTypeSize(false)) {
      notice(
        state.tool === "Circle"
          ? "Click to set radius, or type a diameter (Tab for radius) and press Enter"
          : ["Line", "Centerline", "Midpoint Line"].includes(state.tool)
            ? state.tool === "Midpoint Line" ? "Click end point or type a length"
              : "Click next point or type a length · A for a tangent arc · Double-click or Enter to end chain · Esc to Select"
            : ["Rectangle", "Center Rectangle"].includes(state.tool)
              ? "Click opposite corner, or type width, Tab, height, Enter"
              : "Click to place, or type an exact dimension and press Enter",
      );
      return;
    }
    if (state.tool === "Smart Dimension") {
      notice(
        !state.dimPick
          ? "Smart Dimension · Select a point, edge, arc or circle. Drag a dimension to move it."
          : state.dimPick.length === 1
            ? "Select another reference or click to place. Hold Shift for aligned length or to switch radius and diameter."
            : "Move to choose the dimension direction. Click to place. Shift locks aligned length.",
      );
    } else if (sketchTools[state.tool]) {
      notice(
        state.tool +
          " · " +
          (sketchTools[state.tool][state.points.length] || sketchTools[state.tool][0]) +
          " · Esc to Select",
      );
    } else if (state.tool) {
      notice(
        `Editing ${activeSketch()?.name || "Sketch"} (${state.plane} Plane) · Tool: ${state.tool} · (${fmtLen(p[0])}, ${fmtLen(p[1])}) ${activeUnit().len} · Esc to Select · Exit Sketch or Extrude when ready`,
      );
    }
  };

  window.addEventListener("pointerup", (event) => {
    if (state.dimDrag && activeSketch()) {
      const { index, point } = state.dimDrag;
      state.dimDrag = state.dimPreviewSketch = null;
      if (point)
        commitSketchMutation((s) => Object.assign(s.dimensions[index], point));
      else openModifyDimension(index, event.clientX, event.clientY);
      return;
    }
    powerTrimActive = false;
    const drawn = dragDraw;
    dragDraw = null;
    if (drawn?.drawing && state.tool) {
      const p = sketchCursor(event);
      place(p, event);
      // Dragging draws single lines, clicking draws a chain.
      if (["Line", "Centerline"].includes(state.tool)) {
        state.points = [];
        liveDimPill.hidden = true;
      }
      ignoreClick = true;
      draw(p);
      return ui();
    }
    const rightClick = event.button === 2 && state.sketchPan && !state.sketchPan.moved;
    state.sketchPan = null;
    if (rightClick && state.tool && !state.propOpen) {
      return showToolMenu(event, placementLabel(state.tool, state.dimPick?.length || state.points.length));
    }
    if (rightClick && !state.tool && !state.propOpen && !state.cornerPicker && !state.sketchEditPick) {
      const p = sketchCursor(event), tol = pickRadius(event) / state.scale;
      const hit = activeSketch() && hitTestSketchEntity(activeSketch(), p, tol);
      if (hit && !state.sketchSel.includes(hit.entity.id)) {
        state.sketchSel = [hit.entity.id];
        draw(p);
        ui();
      }
      return showSketchMenu(event, hit, hit ? null : otherSketchAt(p, tol));
    }
    if (state.sketchWindow) {
      const exit = blankTap?.double && !state.sketchWindow.end;
      state.sketchWindow = null;
      if (exit) {
        blankTap = null;
        // After the click events of this press, so that they stay in the sketch.
        setTimeout(() => state.inSketchMode && !state.propOpen && act("Exit Sketch"));
        return;
      }
      draw();
      ui();
    }
    if (state.sketchDrag?.copy) {
      const { ids, delta } = state.sketchDrag;
      state.sketchDrag = state.dimPreviewSketch = null;
      if (delta)
        commitSketchMutation((sk) => {
          state.sketchSel = copyInto(sk, selectionOf(sk, ids), delta);
        });
      return;
    }
    if (state.sketchDrag && activeSketch()) {
      if (!state.sketchDrag.moved) {
        state.sketchSel = [state.sketchDrag.single];
        draw();
      }
      else {
        solveSketch(activeSketch());
        if (state.sketchDrag.join) joinDragged(activeSketch());
        state.lastSnap = null;
        draw();
      }
      saveSketchStep(state.sketchDrag.before);
      state.sketchDrag = null;
      autosave();
      ui();
    }
    const tap = secondTap;
    secondTap = null;
    if (tap && state.inSketchMode && !state.propOpen &&
        Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 5)
      editSketchEntity(tap.id);
  });

  draft.onpointercancel = () => {
    if (state.sketchWindow) state.sketchSel = state.sketchWindow.original;
    if (state.sketchDrag?.copy) state.dimPreviewSketch = null;
    else if (state.sketchDrag) state.doc = restoreSnapshotSync(state.sketchDrag.before);
    if (dragDraw?.drawing) state.points = [];
    dragDraw = state.lastSnap = null;
    state.sketchWindow = state.sketchDrag = state.sketchPan = state.dimDrag = null;
    if (!state.propOpen) state.dimPreviewSketch = null;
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
      state.scale * Math.exp(-0.0015 * e.deltaY),
      0.05,
      150,
    );
    state.panX = x - ((x - state.panX) * next) / state.scale;
    state.panY = y - ((y - state.panY) * next) / state.scale;
    state.scale = next;
    draw(state.lastSketchCursor);
  };

  draft.ondblclick = (e) => {
    if (!modifyDimEl.hidden||state.propOpen) return;
    if (!state.tool && activeSketch() && !e.target.closest?.("[data-dim-idx]")) {
      const hit=hitTestSketchEntity(activeSketch(),sketchCursor(e),pickRadius(e)/state.scale);
      if(hit)return editSketchEntity(hit.entity.id);
    }
    if (state.points.length && ["Line", "Centerline", "Polygon", "Spline"].includes(state.tool))
      endPlacement();
  };

  draft.onclick = (e) => {
    if (state.propOpen) return;
    if (ignoreDimensionClick || ignoreClick || !modifyDimEl.hidden) return;
    const p = sketchCursor(e);
    state.lastSketchCursor = p;

    if (
      !state.tool ||
      ["Trim Entities", "Split Entities", "Extend Entities"].includes(state.tool)
    )
      return;
    // Redrawing the SVG can suppress dblclick. Handle the repeated
    // endpoint here as well, including a second tap on a touch screen.
    if (["Line", "Centerline", "Polygon", "Spline"].includes(state.tool) &&
        state.points.length && dist(state.points.at(-1), p) < 0.001) {
      if (state.tool === "Polygon" && state.points.length < 3) return;
      if (state.tool === "Spline" && state.points.length < 2) return;
      return endPlacement();
    }
    if (e.detail === 2 && !state.points.length && state.tool !== "Smart Dimension") return;
    place(p, e);
  };
}
