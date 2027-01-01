// The Measure tool and its sensors.
import { openMeasure } from "../../measure/measure";
import { sensorDialog, sensorStatus } from "../../measure/measureSensors";
import { activeSketch, activeUnit, isDrawingDoc } from "../currentDocument";
import { change } from "../documents";
import {
  area, canvas, draft, escape, ico, notice, sheet2d, startupPicker, viewSelector, zoomBox,
} from "../dom";
import { renderSheet2d } from "../drawing/drawingSheet";
import { download } from "../fileCommands";
import { closePopups } from "../shell/popups";
import { ui } from "../shell/refresh";
import { closeModifyDim } from "../sketch/dimensionPanel";
import { draw } from "../sketch/sketchView";
import { state } from "../state";
import { render } from "../viewport/camera";
import { clearFace, pick, stopPicking } from "../viewport/picking";
import { camera, model, scene, sectionLayer } from "../viewport/scene";
import { openModal } from "./propertyManager";

export function refreshSensors() {
  state.sensorValues = (state.doc.measureSensors || []).map(sensor =>
    sensorStatus(sensor, model, activeUnit()),
  );
}

export function editSensor(sensor, index = -1) {
  const sensors = state.doc.measureSensors || [];
  let id = sensors.length + 1;
  while (sensors.some(s => s.name === "Measurement" + id)) id++;
  sensorDialog({
    sensor: { name: "Measurement" + id, ...sensor },
    model, unit: activeUnit(), escape, openModal,
    save(updated) {
      state.expandedNodes.add("sensors");
      change(() => {
        state.doc.measureSensors ??= [];
        if (index < 0) state.doc.measureSensors.push(updated);
        else state.doc.measureSensors[index] = updated;
      });
    },
    remove: index < 0 ? null : () => change(() => state.doc.measureSensors.splice(index, 1)),
  });
}

export function stopMeasure() {
  state.measuring?.dispose();
  state.measuring = null;
}

export function toggleMeasure() {
  if (state.measuring) {
    stopMeasure();
    ui();
    render();
    if (state.inSketchMode) notice("Editing sketch");
    return;
  }
  if (state.propOpen) return notice("Accept or cancel the current command before measuring.");
  stopPicking();
  closePopups();
  closeModifyDim();
  startupPicker.hidden = viewSelector.hidden = zoomBox.hidden = true;
  state.zoomAreaActive = false;
  state.zoomStart = state.downPos = null;
  cancelAnimationFrame(state.hoverRequest);
  const initial = state.selectedFace;
  clearFace();
  if (state.inSketchMode) {
    state.tool = "";
    state.points = [];
    state.dimPick = state.lastSnap = null;
    state.sketchSel = [];
    draw();
  }
  if (isDrawingDoc()) {
    state.drwTool = "";
    state.drwPts = [];
    state.sheetRefs = [];
    state.drwSel = -1;
    renderSheet2d();
  }
  state.measuring = openMeasure({
    viewport: area, canvas, draft, sheet: sheet2d, model, camera, scene,
    mode: isDrawingDoc() ? "sheet" : state.inSketchMode ? "sketch" : "model",
    pick, doc: state.doc, download, initial: state.inSketchMode || isDrawingDoc() ? null : initial,
    sketch: activeSketch(), frame: state.sketchStart?.frame,
    sectionLayer, zonal: state.sectionState.zonal, unit: activeUnit(),
    ico, escape, notice, render, close: toggleMeasure, addSensor: editSensor,
  });
  ui();
}
