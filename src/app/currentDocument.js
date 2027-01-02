// Short questions about the open document: its type, units, sketch and selection.
import { createDefaultDrawing } from "../drawing/drawing2d";
import { UNITS } from "./documentTemplate";
import { state } from "./state";

export const isDrawingDoc = () => state.doc.docType === "Drawing";
export const ensureDrawing = () => (state.doc.drawing ??= createDefaultDrawing("A3 (ISO)"));
export const activeSketch = () => {
  const parent = state.doc.items[state.activeSketchIdx];
  return state.sketchStart?.opIndex >= 0
    ? parent?.ops?.[state.sketchStart.opIndex]?.item
    : parent;
};
export const item = () => state.doc.items[state.sel];
export const line = (f) => f && f.type === "Sketch" && !f.depth && !f.revolve;
export const gridSnap = () => (isDrawingDoc() ? state.snap : state.sketchSnap);
export const activeUnit = () => UNITS[state.doc.units] || UNITS.MMGS;
export const fmtLen = (mm) => (mm * activeUnit().factor).toFixed(2);
export const docExt = () =>
  state.doc.docType === "Assembly"
    ? ".SLDASM"
    : state.doc.docType === "Drawing"
      ? ".SLDDRW"
      : ".SLDPRT";
