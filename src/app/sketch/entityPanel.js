// PropertyManager of the selected sketch or drawing entity.
import {
  applyDrawingEntityParam, applyEntityParam, createDrawingEntityFromValues,
  createSketchEntityFromValues, getCreateToolSpec, getDrawingEntityParams, getEntityParams,
} from "../../sketch/sketchParams";
import { parseDimensionExpr } from "../../sketch/sketcher";
import { act } from "../commands";
import { activeSketch, activeUnit, ensureDrawing, fmtLen, isDrawingDoc } from "../currentDocument";
import { change } from "../documents";
import { $, dimensionPane, entityPane, escape, ico, notice } from "../dom";
import { addDrawingEntity, renderSheet2d } from "../drawing/drawingSheet";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { commitSketchMutation } from "./sketchSession";
import { endPlacement } from "./sketchView";
import { dismissSize } from "./typedSize";

let entityAddDim = true;

function getEntityPanelTarget() {
  if (state.propOpen || !dimensionPane.hidden || state.entityPaneDismissed) return null;
  if (state.inSketchMode) {
    const sk = activeSketch();
    if (state.sketchSel.length === 1 && sk) {
      const ent = sk.entities.find((e) => e.id === state.sketchSel[0]);
      const spec = getEntityParams(ent);
      if (spec) return { mode: "edit-3d", sk, ent, spec };
    }
    const createSpec = getCreateToolSpec(state.tool, false);
    if (createSpec) return { mode: "create-3d", tool: state.tool, spec: createSpec };
    return null;
  }
  if (isDrawingDoc()) {
    const drw = ensureDrawing();
    if (state.drwSel >= 0 && drw.entities[state.drwSel]) {
      const ent = drw.entities[state.drwSel];
      const spec = getDrawingEntityParams(ent);
      if (spec) return { mode: "edit-2d", drw, idx: state.drwSel, ent, spec };
    }
    const createSpec = getCreateToolSpec(state.drwTool, true);
    if (createSpec) return { mode: "create-2d", tool: state.drwTool, spec: createSpec };
  }
  return null;
}

export function shouldShowEntityPane() {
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

export function showEntityPanel() {
  const target = getEntityPanelTarget();
  if (!target) {
    entityPane.hidden = true;
    state.entityPaneKey = "";
    return;
  }
  const nextKey =
    target.mode === "edit-3d"
      ? `edit-3d:${state.activeSketchIdx}:${target.ent.id}:${state.doc.units}`
      : target.mode === "edit-2d"
        ? `edit-2d:${target.idx}:${target.ent.type}:${state.doc.units}`
        : `${target.mode}:${target.tool}:${state.doc.units}`;

  // Preserve active input focus if the same entity/tool is already rendered
  if (state.entityPaneKey === nextKey && entityPane.contains(document.activeElement)) {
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
  state.entityPaneKey = nextKey;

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
                  (is3D && state.tool && getCreateToolSpec(state.tool, false)) ||
                  (!is3D && state.drwTool && getCreateToolSpec(state.drwTool, true))
                    ? `<button type="button" class="sep-btn" id="sep-new-shape">+ New ${escape(is3D ? state.tool : state.drwTool)} by Value</button>`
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
        state.entityPaneKey = "";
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
      state.points = [];
      dismissSize();
      commitSketchMutation((sk) => {
        const ent = createSketchEntityFromValues(sk, target.tool, vals, {
          addDim: entityAddDim,
          construction,
        });
        if (ent) state.sketchSel = [ent.id];
      });
      state.entityPaneDismissed = false;
      state.entityPaneKey = "";
      ui();
      return;
    }
    if (target.mode === "create-2d") {
      state.drwPts = [];
      dismissSize();
      const ent = createDrawingEntityFromValues(ensureDrawing(), target.tool, vals);
      if (ent) {
        addDrawingEntity(ent);
        state.entityPaneDismissed = false;
        state.entityPaneKey = "";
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
    state.entityPaneDismissed = true;
    ui();
  };
  const sdBtn = $("#sep-smart-dim");
  if (sdBtn) sdBtn.onclick = () => act("Smart Dimension");
  const newBtn = $("#sep-new-shape");
  if (newBtn) {
    newBtn.onclick = () => {
      state.entityPaneKey = "";
      endPlacement(true);
    };
  }
}
