// Smart Dimension: its PropertyManager and the Modify box.
import { pickReference, proposeDimension, sameDimension } from "../../sketch/dimensions";
import { modifyDimension } from "../../sketch/modifyDimension";
import { overdefines } from "../../sketch/sketchSolver";
import { activeSketch, activeUnit, fmtLen } from "../currentDocument";
import { $, dimensionPane, escape, ico, modifyDimEl, notice } from "../dom";
import { state } from "../state";
import { commitSketchMutation } from "./sketchSession";
import { draw } from "./sketchView";

export function closeModifyDim() {
  state.dimPreviewSketch = state.dimDrag = null;
  modifyDimEl.onkeydown = null;
  modifyDimEl.hidden = true;
  modifyDimEl.innerHTML = "";
}

export function showDimensionPanel() {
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
          <label class="sec-check"><input id="dim-reference" type="checkbox" ${state.dimReference ? "checked" : ""}> Driven (reference)</label>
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
  $("#dim-mode").value = state.dimMode;
  $("#dim-mode").onchange = (e) => {
    state.dimMode = e.target.value;
    draw(state.lastSketchCursor);
  };
  $("#dim-reference").onchange = (e) => {
    state.dimReference = e.target.checked;
    draw(state.lastSketchCursor);
  };
  $("#dim-clear").onclick = () => {
    closeModifyDim();
    state.dimPick = null;
    draw(state.lastSketchCursor);
  };
  dimensionPane.querySelectorAll("[data-dim-edit]").forEach((b) => {
    b.onclick = (e) =>
      openModifyDimension(+b.dataset.dimEdit, e.clientX + 90, e.clientY);
  });
  updateDimensionPanel();
}

export function updateDimensionPanel(d) {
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
    state.dimPick?.map(label).join("  /  ") || "Select geometry";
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

export function openModifyDimension(index, x, y, proposed) {
  const sk = activeSketch();
  if (!sk) return;
  state.dimPick = null;
  modifyDimension({
    el: modifyDimEl,
    sk,
    index,
    proposed,
    x,
    y,
    unit: activeUnit(),
    preview(copy) {
      state.dimPreviewSketch = copy;
      draw(state.lastSketchCursor);
    },
    finish(result) {
      closeModifyDim();
      if (!result) return draw(state.lastSketchCursor);
      commitSketchMutation((s) => {
        if (result === "delete") s.dimensions.splice(index, 1);
        else s.dimensions[index] = result;
      });
    },
  });
}

export function dimensionClick(p, e) {
  const sk = activeSketch();
  if (!sk) return notice("Draw sketch geometry before adding a dimension.");
  const ref = pickReference(sk, p, 8 / state.scale, state.sketchSupport?.loops);
  if (!state.dimPick) {
    if (!ref) return notice("Select an edge, arc, circle, endpoint or origin.");
    state.dimPick = [ref];
    draw(p);
    return;
  }
  if (
    ref &&
    state.dimPick.length === 1 &&
    JSON.stringify(ref) !== JSON.stringify(state.dimPick[0])
  ) {
    const pair = [state.dimPick[0], ref];
    if (proposeDimension(sk, pair, p, e.shiftKey)) {
      state.dimPick = pair;
      draw(p);
      return;
    }
  }
  const d = proposeDimension(sk, state.dimPick, p, e.shiftKey, state.dimMode);
  if (!d)
    return notice("Select a second point or edge to measure the distance.");
  const index = sk.dimensions.findIndex((q) => sameDimension(q, d));
  if (index !== -1) return openModifyDimension(index, e.clientX, e.clientY);
  let id = sk.dimensions.length + 1;
  while (sk.dimensions.some((q) => q.name === "D" + id + "@" + sk.name)) id++;
  d.name = "D" + id + "@" + sk.name;
  if (state.dimReference) d.driven = true;
  else if (!d.driven && !sk._conflicts && overdefines(sk, d)) {
    d.driven = true;
    notice("This dimension would over define the sketch, so it was added as Driven.");
  }
  openModifyDimension(sk.dimensions.length, e.clientX, e.clientY, d);
}
