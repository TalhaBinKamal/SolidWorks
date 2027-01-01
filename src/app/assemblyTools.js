// What the assembly code needs from the workspace, and the windows it opens.
import * as assembly from "../assembly/assembly";
import { motionStudy } from "../assembly/motionStudy";
import { clearance } from "../molds/molds";
import { activeUnit, fmtLen } from "./currentDocument";
import { change } from "./documents";
import { $, escape, notice, propForm } from "./dom";
import { openModal, openPropertyManager } from "./panels/propertyManager";
import { tree } from "./shell/featureTree";
import { closePopups } from "./shell/popups";
import { state } from "./state";
import { fit, render } from "./viewport/camera";
import { clearEvalOverlay } from "./viewport/evaluationOverlays";
import { clearFace, setReferencePicker } from "./viewport/picking";
import { rebuild } from "./viewport/rebuild";
import { camera, evalGroup, model } from "./viewport/scene";

// What the assembly commands need from the open document and viewport.
export function assemblyApp() {
  return {
    doc: state.doc, model, camera, render, notice, change, openPropertyManager, setReferencePicker,
    form: propForm,
    overlay: evalGroup, clearOverlay: clearEvalOverlay, zoomOverlay: () => fit(undefined, evalGroup),
    unit: activeUnit,
    expand: (key) => { state.expandedNodes.add(key); tree(); },
    collapse() { if (state.exploded) { state.exploded = false; rebuild(); } },
    explode(on) { state.exploded = on; rebuild(); },
  };
}
export function tryAssembly(command, ...args) {
  try {
    clearFace();
    return command(assemblyApp(), ...args);
  } catch (error) {
    notice(error.message);
  }
}
// Smallest gaps between components, or between the bodies of a part.
export function showClearance() {
  const groups = assembly.components(state.doc).map((c) => ({
    name: c.name, meshes: model.children.filter((o) => o.isMesh && !o.geometry.userData.surface && c.items.includes(state.doc.items[o.userData.id])),
  })).filter((c) => c.meshes.length);
  if (groups.length < 2) return notice("Show at least two solid bodies.");
  const rows = [];
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length && rows.length < 200; j++)
      rows.push([groups[i].name, groups[j].name, Math.min(...groups[i].meshes.flatMap((a) => groups[j].meshes.map((b) => clearance(a.geometry, b.geometry))))]);
  rows.sort((a, b) => a[2] - b[2]);
  const u = activeUnit();
  openModal("Clearance Verification",
    `<label>Minimum acceptable clearance (${u.len}) <input id="clear-min" type="number" min="0" step="any" value="${+(1 * u.factor).toPrecision(4)}"/></label><table class="mp-table" id="clear-table"></table>`,
    null, { okText: "Close", cancelText: "", wide: true });
  const show = () => {
    const limit = +$("#clear-min").value / u.factor;
    $("#clear-table").innerHTML = "<tr><th>Component</th><th>Component</th><th>Clearance</th><th>Result</th></tr>" + rows.map(([a, b, d]) =>
      `<tr><td>${escape(a)}</td><td>${escape(b)}</td><td>${fmtLen(d)} ${u.len}</td><td>${d < 1e-3 ? "Touching or overlapping" : d < limit ? "⚠ Below minimum" : "✓ OK"}</td></tr>`).join("");
  };
  $("#clear-min").oninput = show;
  show();
}
export function showBom() {
  const rows = assembly.billOfMaterials(state.doc);
  if (!rows.length) return notice("Insert a component first.");
  return openModal("Bill of Materials", '<table class="mp-table"><tr><th>Item No.</th><th>Part Number</th><th>Description</th><th>Qty.</th></tr>' +
    rows.map((r, i) => "<tr>" + [i + 1, r.number || r.name, r.description, r.qty].map((t) => "<td>" + escape(String(t)) + "</td>").join("") + "</tr>").join("") +
    "</table>", null, { okText: "Close", cancelText: "", wide: true });
}
export function openMotion() {
  closePopups();
  document.querySelectorAll(".mtab").forEach((b) => b.classList.toggle("active", b.dataset.mtab === "Motion Study 1"));
  motionStudy.open(assemblyApp());
  notice("Motion Study 1 · Add a motor to a component, then press Play.");
}
export function mateMenu(e, id) {
  e.preventDefault();
  closePopups();
  const m = state.doc.mates.find((x) => x.id === +id);
  const el = document.createElement("div");
  el.id = "ctx-menu";
  el.innerHTML = [["edit", "Edit Mate"], ["flip", "Flip Mate Alignment"],
    m.suppressed ? ["unsuppress", "Unsuppress"] : ["suppress", "Suppress"], ["delete", "Delete"]]
    .map(([a, t]) => `<button type="button" data-act="mate:${id}:${a}"><span>${t}</span></button>`).join("");
  document.body.append(el);
  el.style.left = Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top = Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}
