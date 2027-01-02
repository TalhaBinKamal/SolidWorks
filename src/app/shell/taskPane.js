// Task Pane on the right edge.
import { APPEARANCES } from "../../features/appearances";
import { presets } from "../../features/model";
import { add } from "../bodies";
import { docExt, item, line } from "../currentDocument";
import { change, openDesign } from "../documents";
import { $, escape, ico, notice, taskDrawer } from "../dom";
import { applyAppearance, filterLibrary, lookBall } from "../panels/materials";
import { state } from "../state";
import { fit, SCENES, setScene } from "../viewport/camera";
import { ui } from "./refresh";

// Task Pane right strip
const taskTabs = [
  ["Resources", "SOLIDWORKS Resources"],
  ["DesignLibrary", "Design Library"],
  ["FileExplorer", "File Explorer"],
  ["ViewPalette", "View Palette"],
  ["Appearance", "Appearances, Scenes, and Decals"],
  ["CustomProperties", "Custom Properties"],
];

// Folders of the appearance library, closed until they are needed.
function appearanceTree() {
  const branch = (title, html) => `<details><summary>${escape(title)}</summary>${html}</details>`;
  const tile = (a) =>
    `<button type="button" class="swatch-tile" data-appearance="${escape(a.name)}" data-find="${escape([a.name, a.group, a.folder].join(" ").toLowerCase())}" title="${escape(a.name)}">${lookBall(a)}<span>${escape(a.name)}</span></button>`;
  const grouped = (list, key) => {
    const groups = new Map();
    for (const a of list) groups.set(a[key], [...(groups.get(a[key]) || []), a]);
    return [...groups];
  };
  return grouped(APPEARANCES, "folder")
    .map(([folder, all]) =>
      branch(folder, grouped(all, "group")
        .map(([group, list]) => branch(group, `<div class="swatch-grid">${list.map(tile).join("")}</div>`))
        .join("")))
    .join("");
}

export function renderRail() {
  $("#rail").innerHTML = taskTabs
    .map(
      ([id, tip]) =>
        `<button type="button" class="${state.activeTaskTab === id ? "active" : ""}" data-task="${id}" title="${tip}">${ico(id)}</button>`,
    )
    .join("");
}

export function openTaskPane(id) {
  if (state.activeTaskTab === id) {
    state.activeTaskTab = "";
    taskDrawer.hidden = true;
    renderRail();
    return;
  }
  state.activeTaskTab = id;
  taskDrawer.hidden = false;
  renderRail();

  const titles = Object.fromEntries(taskTabs);
  let body = "";
  if (id === "Resources") {
    body = `
      <div class="td-card">
        <h5>Getting Started</h5>
        <button type="button" class="td-list-btn" data-act="New">${ico("New")} New Document...</button>
        <button type="button" class="td-list-btn" data-act="Open">${ico("Open")} Open Document...</button>
        <button type="button" class="td-list-btn" data-act="Quick Help">${ico("FileProperties")} SOLIDWORKS 2014 Tutorials</button>
      </div>
      <div class="td-card">
        <h5>Sample Parts Library</h5>
        ${Object.keys(presets)
          .map(
            (k) =>
              `<button type="button" class="td-list-btn" data-preset="${escape(k)}">${ico("PartDoc")} ${escape(k)}</button>`,
          )
          .join("")}
      </div>
      <div class="td-card">
        <h5>Keyboard Shortcuts</h5>
        <div style="font-size:10.5px;line-height:1.55;color:#33465e">
          <b>Space</b>: View Orientation / Cube<br>
          <b>S</b>: Contextual Shortcut Bar<br>
          <b>F</b>: Zoom to Fit · <b>F9</b>: Toggle Tree<br>
          <b>Ctrl+1..7</b>: Front/Back/Left/Right/Top/Bottom/Iso<br>
          <b>Ctrl+8</b>: Normal To Plane
        </div>
      </div>`;
  } else if (id === "DesignLibrary") {
    body = `
      <div class="td-card">
        <h5>Toolbox Standard Parts</h5>
        <button type="button" class="td-list-btn" data-act="Block">${ico("Block")} Rectangular Block</button>
        <button type="button" class="td-list-btn" data-act="Cylinder">${ico("Cylinder")} Shaft / Cylinder</button>
        <button type="button" class="td-list-btn" data-act="Sphere">${ico("Sphere")} Ball / Sphere</button>
        <button type="button" class="td-list-btn" data-lib="Flange">${ico("Circular Pattern")} 6-Bolt Pipe Flange</button>
        <button type="button" class="td-list-btn" data-lib="HexNut">${ico("Fillet")} M16 Hex Nut</button>
      </div>`;
  } else if (id === "FileExplorer") {
    body = `
      <div class="td-card">
        <h5>Active Document</h5>
        <div style="font-size:11px;margin-bottom:6px"><b>${escape(state.doc.name + docExt())}</b></div>
        <button type="button" class="td-list-btn" data-act="Save">${ico("Save")} Save Web Project (.scadweb)</button>
        <button type="button" class="td-list-btn" data-act="Save As">${ico("Save As")} Save As (STEP / X_T / IGES / STL...)</button>
        <button type="button" class="td-list-btn" data-act="Open">${ico("Open")} Open / Import CAD File...</button>
        <button type="button" class="td-list-btn" data-act="Insert Part">${ico("Insert Part")} Insert Part / CAD into Assembly</button>
        <button type="button" class="td-list-btn" data-act="Export STL">${ico("Export STL")} Quick Export Binary STL</button>
        <button type="button" class="td-list-btn" data-act="Make Drawing">${ico("Make Drawing")} Make Drawing from Part</button>
      </div>
      <div class="td-card">
        <h5>Verified CAD Formats</h5>
        <div style="font-size:10px;line-height:1.5;color:#39506b">
          <b>Windows SOLIDWORKS:</b> STEP (AP214/AP203), IGES, ACIS (SAT), STL, 3MF, AMF, VRML, OBJ, PLY, DXF<br>
          <b>3D Mesh &amp; AR:</b> glTF/GLB, COLLADA, USDZ, OFF, XYZ (+ FBX &amp; BREP import)<br>
          <b>2D, Docs &amp; Web:</b> SVG, PDF, PNG, JPEG, TIFF, BMP, eDrawings HTML, Web Project (.scadweb)
        </div>
      </div>`;
  } else if (id === "ViewPalette") {
    body = `
      <div class="td-card">
        <h5>Standard Views</h5>
        <div class="vs-grid">
          ${["Front", "Back", "Top", "Bottom", "Left", "Right", "Isometric", "Trimetric", "Dimetric"]
            .map(
              (v) =>
                `<button type="button" data-view="${v}">${v}</button>`,
            )
            .join("")}
        </div>
      </div>
      <div class="td-card">
        <h5>Drawing</h5>
        <button type="button" class="td-list-btn" data-act="Make Drawing">${ico("Make Drawing")} Generate 4-View Sheet</button>
      </div>`;
  } else if (id === "Appearance") {
    body = `
      <div class="td-card">
        <button type="button" class="td-list-btn" data-act="Edit Material">${ico("Material")} Edit Material…</button>
        <button type="button" class="td-list-btn" data-act="Appearance">${ico("Appearance")} Edit Color &amp; Transparency…</button>
        <button type="button" class="td-list-btn" data-appearance="">${ico("Cancel Sketch")} Remove Appearance</button>
        <label class="td-target">Apply to <select id="appearance-target"><option value="">Selected face or body</option><option value="body">Whole body</option></select></label>
      </div>
      <div class="td-card" id="appearance-library">
        <h5>Appearances</h5>
        <input type="search" id="appearance-search" placeholder="Search appearances" aria-label="Search appearances" autocomplete="off">
        ${appearanceTree()}
      </div>
      <div class="td-card">
        <h5>Studio Scenes</h5>
        ${Object.keys(SCENES)
          .map(
            (s) =>
              `<button type="button" class="td-list-btn ${s === state.sceneName ? "active" : ""}" data-scene="${escape(s)}">${ico("Apply Scene")} ${escape(s)}</button>`,
          )
          .join("")}
      </div>`;
  } else if (id === "CustomProperties") {
    const cp = state.doc.customProps || {};
    body = `
      <div class="td-card">
        <h5>Document Summary Properties</h5>
        <div class="pm-group-content" style="padding:0">
          <div class="pm-row"><label>Part No.</label><input id="cp-partno" type="text" value="${escape(cp.PartNo || "")}"/></div>
          <div class="pm-row"><label>Description</label><input id="cp-desc" type="text" value="${escape(cp.Description || "")}"/></div>
          <div class="pm-row"><label>Drawn By</label><input id="cp-drawn" type="text" value="${escape(cp.DrawnBy || "")}"/></div>
          <div class="pm-row"><label>Revision</label><input id="cp-rev" type="text" value="${escape(cp.Revision || "A")}"/></div>
          <button type="button" class="pm-ok" id="cp-save" style="margin-top:4px">Apply Properties</button>
        </div>
      </div>`;
  }

  taskDrawer.innerHTML = `
    <div class="td-head">
      <span>${escape(titles[id] || id)}</span>
      <span>
        <button type="button" id="td-pin" title="Pin Task Pane">${state.taskPinned ? "Pinned" : "Pin"}</button>
        <button type="button" id="td-close" title="Close">×</button>
      </span>
    </div>
    <div class="td-body">${body}</div>`;

  $("#td-pin").onclick = () => {
    state.taskPinned = !state.taskPinned;
    $("#td-pin").textContent = state.taskPinned ? "Pinned" : "Pin";
  };
  $("#td-close").onclick = () => openTaskPane(state.activeTaskTab);

  taskDrawer.querySelectorAll("[data-preset]").forEach((b) => {
    b.onclick = () => {
      if (state.propOpen || state.inSketchMode)
        return notice("Finish or cancel the active command first.");
      const sample = presets[b.dataset.preset]();
      const sampleTab = {
          "Sheet Metal Tray": "Sheet Metal",
          "Lofted Surface": "Surfaces",
          "Split Mold": "Mold Tools",
          "Welded Frame": "Structure System",
        }[b.dataset.preset];
      openDesign(sample,{tab:sampleTab || "Features", sel:sampleTab && sample.items.length === 1 ? 0 : -1});
      if (state.tab === "Sheet Metal") { state.expandedNodes.add("feat-0"); ui(); }
    };
  });
  taskDrawer.querySelectorAll("[data-lib]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.lib === "Flange") {
        add({
          type: "Flange",
          name: "Flange" + (state.doc.items.length + 1),
          radius: 46,
          bore: 16,
          height: 12,
          boltRadius: 34,
          hole: 4.5,
          holes: 6,
        });
      } else if (b.dataset.lib === "HexNut") {
        add({
          type: "HexNut",
          name: "HexNut" + (state.doc.items.length + 1),
          radius: 14,
          bore: 7.5,
          height: 11,
        });
      }
    };
  });
  taskDrawer.querySelectorAll("[data-view]").forEach((b) => {
    b.onclick = () => fit(b.dataset.view);
  });
  taskDrawer.querySelectorAll("[data-appearance]").forEach((b) => {
    b.onclick = () => applyAppearance(b.dataset.appearance, $("#appearance-target").value === "body");
  });
  const search = $("#appearance-search");
  if (search) search.oninput = () => filterLibrary($("#appearance-library"), search.value);
  taskDrawer.querySelectorAll("[data-scene]").forEach((b) => {
    b.onclick = () => setScene(b.dataset.scene);
  });
  const cpSave = $("#cp-save");
  if (cpSave) {
    cpSave.onclick = () => {
      change(() => {
        state.doc.customProps = {
          PartNo: $("#cp-partno").value,
          Description: $("#cp-desc").value,
          DrawnBy: $("#cp-drawn").value,
          Revision: $("#cp-rev").value,
        };
      });
      notice("Custom Properties updated (will appear on Drawing title block)");
    };
  }
}
