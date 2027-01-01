// Mouse and touch input on the drawing sheet.
import * as T from "three";
import { hitTestEntity } from "../../drawing/drawing2d";
import * as sheetViews from "../../drawing/drawingCommands";
import { attach as attachToView, byId, dragged } from "../../drawing/drawingViews";
import {
  deleteSheetEntity, referenceView, sheetPick, sheetSketch,
} from "../../drawing/sheetDimensions";
import { act } from "../commands";
import { ensureDrawing, fmtLen } from "../currentDocument";
import { autosave, change } from "../documents";
import { $, liveDimPill, modifyDimEl, notice, sheet2d } from "../dom";
import { openModal } from "../panels/propertyManager";
import { openMenuPopover } from "../shell/popups";
import { ui } from "../shell/refresh";
import { dist, endPlacement } from "../sketch/sketchView";
import { dismissSize, sizeBox, updateLiveDimPill } from "../sketch/typedSize";
import { state } from "../state";
import {
  addDrawingEntity, editDrawingEntity, editSheetDimension, finishDrwChain, refreshDrawing,
  renderSheet2d, sheetApp, sheetPointFromEvent,
} from "./drawingSheet";

// Selecting redraws the sheet, and a browser sends no dblclick when the
// clicked element was replaced. Two quick presses in one place count as well.
let sheetPress = { t: 0 };
function sheetDoubleClick() {
  if (!modifyDimEl.hidden) return;
  if (state.drwTool) {
    if (state.drwPts.length && ["Line", "Hidden Line", "Centerline", "Polygon"].includes(state.drwTool)) endPlacement();
    return;
  }
  if (state.drwSel >= 0) editDrawingEntity(state.drwSel);
}

// Connects the page to the functions above. Called once at startup.
export function wireSheetPointer() {
  // Pointer handlers for 2D Engineering Drawing SVG Canvas
  sheet2d.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = sheet2d.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(rect.width, 1);
    const ry = (e.clientY - rect.top) / Math.max(rect.height, 1);
    const factor = e.deltaY < 0 ? 0.86 : 1.16;
    const nw = T.MathUtils.clamp(state.drwCam.w * factor, 40, 1400);
    const nh = T.MathUtils.clamp(state.drwCam.h * factor, 30, 1000);
    state.drwCam.x += (state.drwCam.w - nw) * rx;
    state.drwCam.y += (state.drwCam.h - nh) * ry;
    state.drwCam.w = nw;
    state.drwCam.h = nh;
    renderSheet2d();
  });

  sheet2d.addEventListener("pointerdown", (e) => {
    if (!modifyDimEl.hidden || state.propOpen) return;
    const label = e.target.closest(".sw-dim[data-dim-idx]");
    if (label && !state.sheetRefs.length && e.button === 0 && (!state.drwTool || state.drwTool === "Smart Dimension")) {
      e.preventDefault();
      const index = +label.closest("[data-ent]").dataset.ent;
      if (ensureDrawing().entities[index].type === "Model Dimension") {
        state.drwSel = index;
        return ui();
      }
      state.sheetLabelDrag = { index, x: e.clientX, y: e.clientY, pointer: e.pointerId };
      sheet2d.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      state.drwPanning = {
        sx: e.clientX,
        sy: e.clientY,
        cx: state.drwCam.x,
        cy: state.drwCam.y,
      };
      return;
    }
    if (e.button !== 0) return;
    dismissSize();

    const pt = sheetPointFromEvent(e);
    const drw = ensureDrawing();

    // Select & drag mode when no tool is active
    if (!state.drwTool) {
      const hit = hitTestEntity(drw.entities || [], pt, Math.max(3, state.drwCam.w * 0.01));
      state.drwSel = hit;
      if (hit >= 0) {
        state.entityPaneDismissed = false;
        state.drwDragging = { idx: hit, start: pt, orig: structuredClone(drw.entities[hit]) };
      }
      ui();
      return;
    }

    // Tools that work on model views
    let pending = null;
    const before = state.drwTool;
    try {
      pending = sheetViews.sheetClick(sheetApp(), state.drwTool, state.drwPts, pt);
    } catch (error) {
      notice(error.message);
      pending = [];
    }
    if (pending) {
      state.drwPts = pending;
      if (before !== state.drwTool) ui();
      renderSheet2d();
      return;
    }

    // Single-click tools
    if (state.drwTool === "Trim Entities") {
      const hit = hitTestEntity(drw.entities || [], pt, Math.max(4, state.drwCam.w * 0.012));
      if (hit >= 0) {
        const left = sheetViews.trimmed(drw.entities, hit, pt);
        change(() => {
          if (left.length) drw.entities.splice(hit, 1, ...left);
          else deleteSheetEntity(drw.entities, hit);
          state.drwSel = -1;
        });
        renderSheet2d();
      }
      return;
    }

    if (state.drwTool === "Area Hatch") {
      const hit = hitTestEntity(drw.entities || [], pt, 5);
      if (
        hit >= 0 &&
        ["Rectangle", "Center Rectangle", "Circle", "Straight Slot", "Polygon"].includes(
          drw.entities[hit].type,
        )
      ) {
        change(() => {
          drw.entities[hit].hatched = !drw.entities[hit].hatched;
          state.drwSel = hit;
        });
        renderSheet2d();
      } else {
        notice("Click inside a closed Rectangle, Circle, Slot, or Polygon to toggle ANSI31 Hatch");
      }
      return;
    }

    if (state.drwTool === "Center Mark") {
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

    if (state.drwTool === "Datum Feature") {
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

    if (state.drwTool === "Note") {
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

    if (state.drwTool === "Smart Dimension") {
      const sk = sheetSketch(drw.entities, false, true);
      const result = sheetPick(sk, state.sheetRefs, pt, state.drwCam.w * 0.007, e.shiftKey);
      if (result.entity) {
        state.drwPts = [];
        state.sheetRefs = [];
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
        state.sheetRefs = result.refs;
        state.drwPts = [pt];
        notice(state.sheetRefs.length === 1 ? "Select a second reference or click to place the dimension." : "Click to place the dimension. Hold Shift for aligned length.");
      }
      renderSheet2d();
      return;
    }

    if (state.drwPts.length && dist(state.drwPts.at(-1), pt) < 0.001) {
      if (["Line", "Hidden Line", "Centerline"].includes(state.drwTool) ||
          (state.drwTool === "Polygon" && state.drwPts.length >= 3)) endPlacement();
      return;
    }

    // 3-Point Arc (3 clicks)
    if (state.drwTool === "3 Point Arc") {
      state.drwPts.push(pt);
      if (state.drwPts.length === 3) {
        const [p1, p2, p3] = state.drwPts;
        state.drwPts = [];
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
    if (state.drwTool === "Polygon") {
      if (state.drwPts.length >= 3 && Math.hypot(state.drwPts[0][0] - pt[0], state.drwPts[0][1] - pt[1]) < 4) {
        finishDrwChain();
        return;
      }
      state.drwPts.push(pt);
      renderSheet2d();
      return;
    }

    // Line / Hidden Line / Centerline (chaining segments; every click commits segment cleanly)
    if (["Line", "Hidden Line", "Centerline"].includes(state.drwTool)) {
      state.drwPts.push(pt);
      if (state.drwPts.length === 2) {
        const seg = state.drwPts.slice();
        addDrawingEntity({
          type: state.drwTool,
          name: state.drwTool + (drw.entities.length + 1),
          points: seg,
        });
        state.drwPts = [pt]; // continue chaining smoothly; Esc/Right-click ends chain
      }
      renderSheet2d();
      return;
    }

    // 2-Click Tools: Rectangle, Center Rectangle, Circle, Straight Slot, Balloon, Section Line, Detail View
    state.drwPts.push(pt);
    if (state.drwPts.length === 2) {
      const [a, b] = state.drwPts;
      state.drwPts = [];
      if (state.drwTool === "Rectangle") {
        addDrawingEntity({
          type: "Rectangle",
          name: "Rectangle" + (drw.entities.length + 1),
          x1: a[0],
          y1: a[1],
          x2: b[0],
          y2: b[1],
        });
      } else if (state.drwTool === "Center Rectangle") {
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
      } else if (state.drwTool === "Circle") {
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
      } else if (state.drwTool === "Straight Slot") {
        addDrawingEntity({
          type: "Straight Slot",
          name: "Slot" + (drw.entities.length + 1),
          p1: a,
          p2: b,
          r: 8,
        });
      } else if (state.drwTool === "Balloon") {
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
    if (!state.sheetLabelDrag && !state.drwDragging && !state.drwPanning && !state.sheetRefs.length &&
        state.drwTool === "Smart Dimension" && e.target.closest(".sw-dim[data-dim-idx]")) return;
    if (!modifyDimEl.hidden) return;
    if (state.sheetLabelDrag) {
      const { index, x, y, pointer } = state.sheetLabelDrag;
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
      state.sheetPreviewItems = items;
      renderSheet2d();
      return;
    }
    if (state.drwPanning) {
      if (!state.drwPanning.moved && Math.hypot(e.clientX - state.drwPanning.sx, e.clientY - state.drwPanning.sy) < 4) return;
      state.drwPanning.moved = true;
      const rect = sheet2d.getBoundingClientRect();
      const dx = ((e.clientX - state.drwPanning.sx) / Math.max(rect.width, 1)) * state.drwCam.w;
      const dy = ((e.clientY - state.drwPanning.sy) / Math.max(rect.height, 1)) * state.drwCam.h;
      state.drwCam.x = state.drwPanning.cx - dx;
      state.drwCam.y = state.drwPanning.cy - dy;
      renderSheet2d();
      return;
    }
    const pt = sheetPointFromEvent(e);
    state.drwCur = pt;
    $("#coords").textContent = `X: ${fmtLen(pt[0])}  Y: ${fmtLen(pt[1])}  (Sheet)`;

    if (state.drwDragging) {
      const dx = pt[0] - state.drwDragging.start[0];
      const dy = pt[1] - state.drwDragging.start[1];
      const o = state.drwDragging.orig;
      const ent = ensureDrawing().entities[state.drwDragging.idx];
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
      dragged(ensureDrawing().entities, state.drwDragging.idx);
      renderSheet2d();
      return;
    }
    if (state.drwTool === "Smart Dimension" || (state.drwTool && state.drwPts.length)) {
      if (sizeBox.hidden) {
        renderSheet2d();
        updateLiveDimPill(pt, true);
      }
    } else {
      liveDimPill.hidden = true;
    }
  });

  sheet2d.addEventListener("pointercancel", () => {
    if (!state.sheetLabelDrag) return;
    state.sheetLabelDrag = state.sheetPreviewItems = null;
    renderSheet2d();
  });

  window.addEventListener("pointerup", (e) => {
    if (state.sheetLabelDrag?.pointer === e.pointerId) {
      const { index } = state.sheetLabelDrag;
      const moved = state.sheetPreviewItems;
      state.sheetLabelDrag = state.sheetPreviewItems = null;
      if (moved) change(() => { ensureDrawing().entities = moved; });
      else if (ensureDrawing().entities[index]?.on) { state.drwSel = index; ui(); renderSheet2d(); }
      else editSheetDimension(index, e.clientX, e.clientY);
      return;
    }
    const rightClick = e.button === 2 && state.drwPanning && !state.drwPanning.moved;
    state.drwPanning = null;
    if (rightClick && state.drwTool && !state.propOpen) {
      if (state.drwPts.length) endPlacement();
      else act("Select");
    }
    if (state.drwDragging) {
      const moved = ensureDrawing().entities[state.drwDragging.idx];
      state.drwDragging = null;
      if (["Section Line", "Detail View"].includes(moved?.type) && moved.on) refreshDrawing(true), renderSheet2d();
      autosave();
    }
  });
  sheet2d.addEventListener("pointerup", (e) => {
    const now = performance.now(), last = sheetPress;
    sheetPress = { t: now, x: e.clientX, y: e.clientY };
    if (state.drwTool || e.button || now - last.t > 450 || Math.hypot(e.clientX - last.x, e.clientY - last.y) > 4) return;
    sheetPress = { t: 0 };
    setTimeout(() => { if (!state.propOpen && !state.drwTool) sheetDoubleClick(); });
  });
  sheet2d.addEventListener("dblclick", () => { if (!state.propOpen) sheetDoubleClick(); });

  sheet2d.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    // Handle right-click on release so dragging to pan preserves the chain.
    if (state.drwTool || state.propOpen) return;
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
}
