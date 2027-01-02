// Heads-up view toolbar, its dropdowns and the view selector cube.
import { gridSnap, isDrawingDoc } from "../currentDocument";
import { $, ico, viewSelector } from "../dom";
import { draw } from "../sketch/sketchView";
import { state } from "../state";
import { fit, SCENES, setScene } from "../viewport/camera";
import { rebuild } from "../viewport/rebuild";
import { closePopups, openMenuPopover } from "./popups";

export function renderHeadsUp() {
  if (isDrawingDoc()) {
    const drwHeads = [
      ["Zoom to Fit", "Fit Sheet (F)", false],
      ["Zoom In", "Zoom In", false, "ZoomIn"],
      ["Zoom Out", "Zoom Out", false, "ZoomOut"],
      ["|"],
      ["Grid Snap", "Toggle Drafting Grid & Snap", false],
      ["Sheet Format", "Sheet Format & Title Block", false],
      ["|"],
      ["Export PNG", "Save Sheet as PNG", false, "Save"],
      ["Export SVG", "Export Vector SVG", false, "Export STL"],
    ];
    $("#heads").innerHTML = drwHeads
      .map((entry) => {
        if (entry[0] === "|") return '<i class="sep"></i>';
        const [actName, tip, , iconOverride] = entry;
        const on = actName === "Grid Snap" && gridSnap();
        return `<button type="button" class="${on ? "active" : ""}" data-act="${actName}" title="${tip}">${ico(iconOverride || actName)}</button>`;
      })
      .join("");
    return;
  }

  const headsItems = [
    ["Zoom to Fit", "Zoom to Fit", false],
    ["Zoom to Area", "Zoom to Area", false],
    ["Previous View", "Previous View", false],
    ["Section View", "Section View", false],
    ["|"],
    ["View Orientation", "View Orientation", true],
    ["Display Style", "Display Style", true],
    ["Hide/Show Items", "Hide/Show Items", true],
    ["|"],
    ["Appearance", "Edit Appearance", false],
    ["Apply Scene", "Apply Scene", true],
    ["View Settings", "View Settings", true],
  ];
  $("#heads").innerHTML = headsItems
    .map((entry) => {
      if (entry[0] === "|") return '<i class="sep"></i>';
      const [actName, tip, hasDrop] = entry;
      const on =
        (actName === "Section View" && state.sectionState.active) ||
        (actName === "Zoom to Area" && state.zoomAreaActive);
      return `<button type="button" class="${on ? "active" : ""}" data-heads="${actName}" data-act="${actName}" title="${tip}">${ico(actName)}${hasDrop ? '<span class="caret">▾</span>' : ""}</button>`;
    })
    .join("");
}

export function toggleViewSelector(force) {
  const show = force !== undefined ? force : viewSelector.hidden;
  closePopups();
  viewSelector.hidden = !show;
  if (!show) return;
  viewSelector.innerHTML = `
    <div class="vs-title">
      <span>Orientation (Spacebar)</span>
      <button type="button" id="vs-close">×</button>
    </div>
    <div class="vs-grid">
      <button type="button" data-vs="Front">${ico("Front")} Front</button>
      <button type="button" data-vs="Back">${ico("Front")} Back</button>
      <button type="button" data-vs="Top">${ico("Top")} Top</button>
      <button type="button" data-vs="Bottom">${ico("Top")} Bottom</button>
      <button type="button" data-vs="Left">${ico("Right")} Left</button>
      <button type="button" data-vs="Right">${ico("Right")} Right</button>
      <button type="button" data-vs="Isometric">${ico("Isometric")} Isometric</button>
      <button type="button" data-vs="Trimetric">${ico("Isometric")} Trimetric</button>
      <button type="button" data-vs="Dimetric">${ico("Isometric")} Dimetric</button>
    </div>
    <div class="vs-cube-wrap">
      <div class="vs-cube-hint">View Selector Cube — Click a face or corner</div>
      <svg width="144" height="122" viewBox="0 0 144 122">
        <polygon data-vs="Top" points="72,10 124,34 72,58 20,34" fill="#d8ebff" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <polygon data-vs="Front" points="20,34 72,58 72,110 20,86" fill="#9cc6f2" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <polygon data-vs="Right" points="72,58 124,34 124,86 72,110" fill="#6ca3de" stroke="#245a9e" stroke-width="1.3" style="cursor:pointer"/>
        <circle data-vs="Isometric" cx="72" cy="58" r="8" fill="#ffd666" stroke="#855a0c" stroke-width="1.2" style="cursor:pointer"/>
        <text x="72" y="38" text-anchor="middle" font-size="10" font-weight="bold" fill="#163861" pointer-events="none">TOP</text>
        <text x="45" y="75" text-anchor="middle" font-size="10" font-weight="bold" fill="#163861" pointer-events="none">FRONT</text>
        <text x="98" y="75" text-anchor="middle" font-size="10" font-weight="bold" fill="#ffffff" pointer-events="none">RIGHT</text>
      </svg>
      <button type="button" class="td-list-btn" data-act="NormalTo" style="justify-content:center;margin-top:3px">${ico("NormalTo")} Normal To (${state.plane} Plane)</button>
    </div>`;
  $("#vs-close").onclick = () => (viewSelector.hidden = true);
  viewSelector.querySelectorAll("[data-vs]").forEach((el) => {
    el.onclick = () => {
      fit(el.dataset.vs);
      viewSelector.hidden = true;
    };
  });
}

export function openHeadsDropdown(kind, btn) {
  const rect = btn.getBoundingClientRect();
  if (kind === "View Orientation") {
    toggleViewSelector();
    return;
  }
  if (kind === "Display Style") {
    const styles = [
      ["Shaded With Edges", "Edges", "Shaded With Edges"],
      ["Shaded", "PartDoc", "Shaded"],
      ["HLR", "Wireframe", "Hidden Lines Removed"],
      ["HLV", "Wireframe", "Hidden Lines Visible"],
      ["Wireframe", "Wireframe", "Wireframe"],
    ];
    const pop = openMenuPopover(
      styles.map(([id, icon, label]) => ({
        id,
        icon,
        label: (state.displayStyle === id ? "✓ " : "   ") + label,
      })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        state.displayStyle = b.dataset.popFn;
        pop.remove();
        rebuild();
      };
    });
    return;
  }
  if (kind === "Hide/Show Items") {
    const items = [
      ["planes", "Plane", `${state.showPlanes ? "✓ " : "   "}View Planes`],
      ["origin", "Origin", `${state.showOrigin ? "✓ " : "   "}View Origins`],
      ["sketches", "SketchNode", `${state.showSketches ? "✓ " : "   "}View Sketches`],
      ["relations", "Add Relation", `${state.showRelations ? "✓ " : "   "}View Sketch Relations`],
    ];
    const pop = openMenuPopover(
      items.map(([id, icon, label]) => ({ id, icon, label })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.popFn === "planes") state.showPlanes = !state.showPlanes;
        if (b.dataset.popFn === "origin") state.showOrigin = !state.showOrigin;
        if (b.dataset.popFn === "sketches") state.showSketches = !state.showSketches;
        if (b.dataset.popFn === "relations") state.showRelations = !state.showRelations;
        pop.remove();
        if (state.inSketchMode) draw(state.lastSketchCursor);
        else rebuild();
      };
    });
    return;
  }
  if (kind === "Apply Scene") {
    const pop = openMenuPopover(
      Object.keys(SCENES).map((s) => ({
        id: s,
        icon: "Apply Scene",
        label: (state.sceneName === s ? "✓ " : "   ") + s,
      })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        setScene(b.dataset.popFn);
        pop.remove();
      };
    });
    return;
  }
  if (kind === "View Settings") {
    const items = [
      ["realview", "View Settings", `${state.realView ? "✓ " : "   "}RealView Graphics`],
      ["shadows", "Apply Scene", `${state.showShadows ? "✓ " : "   "}Shadows In Shaded Mode`],
      ["zebra", "Zebra Stripes", `${state.zebraMode ? "✓ " : "   "}Zebra Stripes`],
    ];
    const pop = openMenuPopover(
      items.map(([id, icon, label]) => ({ id, icon, label })),
      rect,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        if (b.dataset.popFn === "realview") state.realView = !state.realView;
        if (b.dataset.popFn === "shadows") state.showShadows = !state.showShadows;
        if (b.dataset.popFn === "zebra") state.zebraMode = !state.zebraMode;
        pop.remove();
        rebuild();
      };
    });
  }
}
