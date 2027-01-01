// The manager tabs: ConfigurationManager, DimXpertManager and DisplayManager.
import { drawScheme, removeDim, schemeRows } from "../../evaluate/dimxpert";
import {
  activeConfiguration, addConfiguration, configList, deleteConfiguration, renameConfiguration,
  switchConfiguration,
} from "../../features/configurations";
import { featureId } from "../../features/featureLinks";
import { assemblyApp } from "../assemblyTools";
import { act } from "../commands";
import { isDrawingDoc, item } from "../currentDocument";
import { change } from "../documents";
import { $, dimensionPane, entityPane, escape, ico, managerAlt, notice } from "../dom";
import { selectedMaterial } from "../panels/materials";
import { openPropertyManager } from "../panels/propertyManager";
import { state } from "../state";
import { render, SCENES, setScene } from "../viewport/camera";
import { dimxpertGroup } from "../viewport/scene";
import { tree } from "./featureTree";
import { ui } from "./refresh";

// 5 Authentic SolidWorks 2014 Manager Tabs
const managerTabs = [
  ["FeatureManager", "FeatureManager Design Tree"],
  ["PropertyManager", "PropertyManager"],
  ["ConfigurationManager", "ConfigurationManager"],
  ["DimXpertManager", "DimXpertManager"],
  ["DisplayManager", "DisplayManager"],
];
export function renderManagersBar() {
  const activeTab =
    !dimensionPane.hidden || !entityPane.hidden ? "PropertyManager" : state.mgrTab;
  $("#managers").innerHTML = managerTabs
    .map(
      ([id, tip]) =>
        `<button type="button" class="${activeTab === id ? "active" : ""}" data-mgr="${id}" title="${tip}">${ico(id)}</button>`,
    )
    .join("");
  $("#dp-toggle").classList.toggle("active", state.displayPaneOpen);
}
export function showScheme() {
  const on = !isDrawingDoc() && !state.inSketchMode && !state.exploded && (state.tab === "DimXpert" || state.mgrTab === "DimXpertManager");
  if (state.schemeShown === on) return;
  state.schemeShown = on;
  drawScheme(assemblyApp(), dimxpertGroup, on);
  render();
}
const configId = (f) => featureId(state.doc, f);
function configAction(run) {
  if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the current command first.");
  let problem;
  change(() => {
    try { run(); } catch (error) { problem = error.message; }
  });
  if (problem) { act("Undo"); notice(problem); }
}
export function renderAltManager() {
  if (state.mgrTab === "ConfigurationManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>${escape(state.doc.name)} Configurations</h4>
        <div class="mgr-section-body">
          ${configList(state.doc)
            .map(({ name, description }) => {
              const on = name === activeConfiguration(state.doc);
              return `<div class="cfg-row"><button type="button" class="td-list-btn ${on ? "active" : ""}" data-cfg="${escape(name)}" title="${escape(description || "Show this configuration")}">${ico("ConfigurationManager")} ${escape(name)} ${on ? "(Active)" : ""}</button>` +
                `<button type="button" data-cfg-name="${escape(name)}" title="Rename">✎</button>${on ? "" : `<button type="button" data-cfg-del="${escape(name)}" title="Delete">✕</button>`}</div>`;
            })
            .join("")}
          <button type="button" class="td-list-btn" id="add-cfg">+ Add Configuration...</button>
          <p class="pm-info">Dimensions and suppression are kept for each configuration. Bodies added later start suppressed in the others.</p>
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-cfg]").forEach((b) => {
      b.onclick = () => b.dataset.cfg !== activeConfiguration(state.doc) && configAction(() => switchConfiguration(state.doc, b.dataset.cfg, configId));
    });
    managerAlt.querySelectorAll("[data-cfg-del]").forEach((b) => {
      b.onclick = () => configAction(() => deleteConfiguration(state.doc, b.dataset.cfgDel));
    });
    const ask = (title, value, done) => openPropertyManager(title, [{ title: "Configuration Properties", fields: {
      name: { label: "Configuration name", value }, ...(title === "Add Configuration" ? { description: { label: "Description", value: "-" } } : {}),
    } }], (v) => { state.mgrTab = "ConfigurationManager"; configAction(() => done(v)); ui(); }, { icon: "ConfigurationManager" });
    managerAlt.querySelectorAll("[data-cfg-name]").forEach((b) => {
      b.onclick = () => ask("Rename Configuration", b.dataset.cfgName, (v) => renameConfiguration(state.doc, b.dataset.cfgName, v.name.trim()));
    });
    $("#add-cfg").onclick = () => ask("Add Configuration", "Config" + (configList(state.doc).length + 1),
      (v) => addConfiguration(state.doc, v.name.trim(), v.description.replace(/^-$/, "").trim(), configId));
  } else if (state.mgrTab === "DimXpertManager") {
    const rows = schemeRows(assemblyApp());
    const text = { full: "Fully constrained", under: "Needs a size or location", over: "Over constrained" };
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>${escape(state.doc.name)} Scheme</h4>
        <div class="mgr-section-body">
          ${rows.map((f) => `<div class="dx-feature ${f.status}" title="${text[f.status]}"><b>${f.lost ? "⚠ " : ""}${escape(f.name)}</b>${f.dims
            .map((d) => `<div>${escape(d.text)} <button type="button" data-dx="${d.id}" title="Delete">✕</button></div>`).join("")}</div>`).join("")
            || '<p class="pm-info">No DimXpert dimensions yet. Auto Dimension Scheme adds them to every hole and flat face.</p>'}
          <button type="button" class="td-list-btn" data-act="Auto Dimension Scheme">${ico("Auto Dimension Scheme")} Auto Dimension Scheme</button>
          <button type="button" class="td-list-btn" data-act="Show Tolerance Status">${ico("Show Tolerance Status")} Show Tolerance Status</button>
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-dx]").forEach((b) => {
      b.onclick = () => removeDim(assemblyApp(), +b.dataset.dx);
    });
  } else if (state.mgrTab === "DisplayManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>Active Material &amp; Appearances</h4>
        <div class="mgr-section-body">
          <div>Material: <b>${escape(selectedMaterial())}</b></div>
          <button type="button" class="td-list-btn" data-act="Edit Material">${ico("Material")} Edit Material...</button>
          <button type="button" class="td-list-btn" data-act="Appearance">${ico("Appearance")} Edit Color Appearance...</button>
        </div>
      </div>
      <div class="mgr-section">
        <h4>Active Scene</h4>
        <div class="mgr-section-body">
          ${Object.keys(SCENES)
            .map(
              (s) =>
                `<button type="button" class="td-list-btn ${s === state.sceneName ? "active" : ""}" data-scene="${escape(s)}">${ico("Apply Scene")} ${escape(s)}</button>`,
            )
            .join("")}
        </div>
      </div>`;
    managerAlt.querySelectorAll("[data-scene]").forEach((b) => {
      b.onclick = () => setScene(b.dataset.scene);
    });
  } else if (state.mgrTab === "PropertyManager") {
    managerAlt.innerHTML = `
      <div class="mgr-section">
        <h4>PropertyManager</h4>
        <div class="mgr-section-body">
          <p class="pm-info">Select a feature command (Extruded Boss/Base, Fillet, Hole Wizard, Section View...) or double-click a feature in the tree to open its PropertyManager.</p>
          ${item() ? `<button type="button" class="td-list-btn" data-act="Edit Feature">${ico("Edit Feature")} Edit ${escape(item().name)}</button>` : ""}
        </div>
      </div>`;
  }
}

// Connects the page to the functions above. Called once at startup.
export function wireManagerPane() {
  $("#dp-toggle").onclick = () => {
    state.displayPaneOpen = !state.displayPaneOpen;
    $("#tree-columns").hidden = !state.displayPaneOpen;
    renderManagersBar();
    tree();
  };
}
