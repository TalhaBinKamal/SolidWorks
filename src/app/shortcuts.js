// Keyboard shortcuts.
import { act } from "./commands";
import { activeSketch, isDrawingDoc } from "./currentDocument";
import { $, draft, liveDimPill, modal, modifyDimEl, propForm, startupPicker, zoomBox } from "./dom";
import { fitSheet2d } from "./drawing/drawingSheet";
import { closePropertyManager } from "./panels/propertyManager";
import { showShortcutBar } from "./shell/contextMenus";
import { toggleViewSelector } from "./shell/headsUpToolbar";
import { closePopups } from "./shell/popups";
import { ui } from "./shell/refresh";
import { closeModifyDim } from "./sketch/dimensionPanel";
import { copyPaste } from "./sketch/sketchSession";
import { draw, endPlacement, toggleChainArc } from "./sketch/sketchView";
import { canTypeSize, dismissSize, typeSize } from "./sketch/typedSize";
import { flyouts } from "../ui/partRibbon";
import { state } from "./state";
import { fit } from "./viewport/camera";
import { normalTo, stopPicking } from "./viewport/picking";
import { rebuild } from "./viewport/rebuild";

const toolStyles = Object.fromEntries(
  ["Line", "Rectangle", "Straight Slot", "Circle", "3 Point Arc", "Ellipse", "Polygon"]
    .flatMap((group) => flyouts[group].map((name) => [name, true])),
);

// Connects the page to the functions above. Called once at startup.
export function wireShortcuts() {
  window.onkeydown = (e) => {
    // The delete key of a Mac keyboard reports Backspace.
    const isDelete = e.key === "Delete" || e.key === "Backspace";
    if (state.measuring && !modal.open && !e.target.matches("input, textarea")) {
      if (state.measuring.key(e)) {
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
    if (state.propOpen && e.key === "Escape") {
      e.preventDefault();
      closePropertyManager();
      return;
    }
    if (modal.open || e.target.matches("input, select, textarea")) return;
    if (
      !state.inSketchMode &&
      state.selectedFace?.support &&
      !e.ctrlKey &&
      !e.metaKey &&
      !state.propOpen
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
        8: state.plane,
      };
      if (state.inSketchMode) return;
      if (e.key === "8") normalTo();
      else fit(map[e.key]);
      return;
    }
    if (e.key === "Escape") {
      if (e.repeat) return;
      if (state.sketchWindow || state.sketchDrag || state.dimDrag) return draft.onpointercancel();
      stopPicking();
      if (!state.inSketchMode) state.pendingFeature = "";
      state.selectedPlane = false;
      zoomBox.hidden = true;
      state.zoomStart = null;
      startupPicker.hidden = true;
      closeModifyDim();
      dismissSize();
      liveDimPill.hidden = true;
      closePopups();
      if (state.propOpen) closePropertyManager();
      if (isDrawingDoc()) {
        if (state.drwPts.length) {
          endPlacement(true);
        } else {
          state.drwTool = "";
          state.drwSel = -1;
          ui();
        }
        return;
      }
      if (state.inSketchMode) {
        if (state.dimPick) {
          state.dimPick = null;
          draw(state.lastSketchCursor);
          return;
        }
        if (!state.tool) state.sketchSel = [];
        return act("Select");
      }
      state.zoomAreaActive = false;
      state.sel = -1;
      rebuild();
      return;
    }
    if (state.inSketchMode && !state.propOpen && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
      e.preventDefault();
      act("Select");
      state.sketchSel = activeSketch()?.entities.map((e) => e.id) || [];
      draw();
      ui();
      return;
    }
    if (state.inSketchMode && !state.propOpen && !state.tool && (e.ctrlKey || e.metaKey) && !e.shiftKey &&
        "cv".includes(e.key.toLowerCase()) && copyPaste(e.key.toLowerCase() === "v"))
      return e.preventDefault();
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
    if (isDrawingDoc() && !state.propOpen && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      if (state.drwTool !== "Smart Dimension") act("Smart Dimension");
      return;
    }
    if (state.inSketchMode && !e.ctrlKey && !e.metaKey) {
      const shortcut = {
        l: "Line",
        c: "Circle",
        r: "Rectangle",
        d: "Smart Dimension",
      }[e.key.toLowerCase()];
      if (shortcut) {
        e.preventDefault();
        if (state.tool !== shortcut) act(shortcut);
        return;
      }
      if (e.key.toLowerCase() === "a" && state.tool && !state.propOpen) {
        e.preventDefault();
        // Between a line and a tangent arc, or to the next style of the tool.
        if (toggleChainArc()) return draw(state.lastSketchCursor);
        const styles = Object.values(flyouts).find((list) => list.includes(state.tool));
        if (!state.points.length && styles && state.tool in toolStyles)
          act(styles[(styles.indexOf(state.tool) + 1) % styles.length]);
        return;
      }
    }
    if (state.propOpen && isDelete && propForm.querySelector(".blend-list")) {
      e.preventDefault();
      propForm.querySelector(".blend-list button:last-child")?.click();
      return;
    }
    // Deleting a shape also closes the panel that edits it.
    if (isDelete && state.inSketchMode && state.editedEntity) closePropertyManager();
    if (e.key === "Enter" && state.propOpen) return propForm.requestSubmit();
    if (e.key === "Enter" && state.inSketchMode && !state.tool && !state.propOpen && state.lastTool) {
      if (e.target.matches("button:focus-visible") || e.repeat) return;
      e.preventDefault();
      return act(state.lastTool);
    }
    if (e.key === "Enter" && ((isDrawingDoc() && state.drwTool) || (state.inSketchMode && state.tool))) {
      if (e.target.matches("button:focus-visible")) return;
      e.preventDefault();
      if (e.repeat) return;
      if (isDrawingDoc() ? state.drwPts.length : state.points.length || state.dimPick) return endPlacement();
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
        : { Delete: "Delete", Backspace: "Delete", f: "Zoom to Fit", F1: "Quick Help" }[e.key];
    if (action) {
      e.preventDefault();
      act(action);
    }
  };
}
