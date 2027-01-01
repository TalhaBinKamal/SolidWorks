// Redraws the ribbon, tabs, tree and status bar after a change.
import { sheetName, sheetsOf } from "../../drawing/drawingSheets";
import { partRibbon, partTabs, splitButtons } from "../../ui/partRibbon";
import {
  activeSketch, activeUnit, docExt, ensureDrawing, isDrawingDoc, item,
} from "../currentDocument";
import { renderDocuments } from "../documents";
import {
  $, dimensionPane, entityPane, escape, flyoutTree, ico, liveDimPill, managerAlt, notice,
  propPane, sheet2dWrap, treeView,
} from "../dom";
import { renderSheet2d } from "../drawing/drawingSheet";
import { openModal } from "../panels/propertyManager";
import { showDimensionPanel } from "../sketch/dimensionPanel";
import { shouldShowEntityPane, showEntityPanel } from "../sketch/entityPanel";
import { endPlacement, updatePlacementButton } from "../sketch/sketchView";
import { state } from "../state";
import { activeRibbons, renderButtons } from "./commandManager";
import { renderFlyoutTree, tree } from "./featureTree";
import { renderHeadsUp } from "./headsUpToolbar";
import { renderAltManager, renderManagersBar, showScheme } from "./managerPane";
import { renderRail } from "./taskPane";

function isSolidWorksMesh(f) {
  return f.type === "Imported" && (f.format === "SLDASM" || f.format === "SLDPRT");
}

export function ui() {
  $("#import-info").hidden = !state.doc.items.some(isSolidWorksMesh);
  renderDocuments();
  const fullTitle = state.activeDocument ? `SOLIDWORKS 2014 - [${state.doc.name}${docExt()}]` : "SOLIDWORKS 2014";
  document.title = fullTitle;
  $("#title").textContent = fullTitle;

  const rSet = activeRibbons();
  if (!(state.tab in rSet)) state.tab = Object.keys(rSet)[0];

  $("#ribbon").innerHTML =
    !isDrawingDoc() && partTabs[state.tab]
      ? partRibbon(state.tab, renderButtons, state.tool)
      : isDrawingDoc()
        ? renderButtons(rSet[state.tab], "large")
        : rSet[state.tab].split(",").map((n) => splitButtons(renderButtons, state.tool)(n, "large")).join("");
  $("#tabs").innerHTML = Object.keys(rSet)
    .map(
      (t) =>
        `<button type="button" class="${t === state.tab ? "active" : ""}" data-act="${t}">${t}</button>`,
    )
    .join("");

  const currentTab = $("#tabs .active");
  if (currentTab && $("#tabs").scrollWidth > $("#tabs").clientWidth)
    currentTab.scrollIntoView({ block: "nearest", inline: "nearest" });
  // Toggle 3D canvas vs Standalone 2D Engineering Drawing viewport
  const inDrw = isDrawingDoc();
  sheet2dWrap.hidden = !inDrw;
  $("#section-edit").hidden = !state.sectionState.active || inDrw || state.propOpen || state.inSketchMode;
  $("#axis").style.display = inDrw ? "none" : "";
  $("#viewname").hidden = inDrw;
  $("#rollback-bar").hidden = inDrw || !state.activeDocument;
  if (inDrw) renderSheet2d();

  dimensionPane.hidden = state.propOpen || !state.inSketchMode || state.tool !== "Smart Dimension";
  if (!dimensionPane.hidden) showDimensionPanel();
  entityPane.hidden = !shouldShowEntityPane();
  if (!entityPane.hidden) showEntityPanel();
  else {
    state.entityPaneKey = "";
    entityPane.innerHTML = "";
  }
  if ((!state.inSketchMode || !state.points.length) && (!inDrw || !state.drwPts.length)) {
    liveDimPill.hidden = true;
  }
  renderHeadsUp();
  renderManagersBar();
  renderRail();

  // Confirmation corner (top-right of viewport)
  $("#corner").innerHTML =
    state.inSketchMode || state.tool || state.propOpen || (inDrw && state.drwTool)
      ? renderButtons("Finish,Cancel Sketch", "icon")
      : "";

  if (!state.propOpen && ((state.inSketchMode && state.tool) || (inDrw && state.drwTool))) {
    $("#corner").insertAdjacentHTML("beforeend", `
      <button type="button" class="tool-action" id="end-chain" hidden></button>
      <button type="button" class="tool-action" data-act="Select" title="Stop the tool and keep completed geometry (Esc)">Select</button>`);
    $("#end-chain").onclick = () => endPlacement();
    updatePlacementButton();
  }

  // Bottom quick document / mode buttons (the checks select these)
  $("#modes").innerHTML = [
    ["Model", "PartDoc", !inDrw && state.tab === "Features"],
    ["Sketch", "Sketch", !inDrw && (state.tab === "Sketch" || state.inSketchMode)],
    ["Assembly", "AssemblyDoc", !inDrw && state.tab === "Assembly"],
    ["2D Drawing", "DrawingDoc", inDrw],
    ["Make Drawing", "Make Drawing", false],
  ]
    .map(
      ([n, ic, isAct]) =>
        `<button type="button" class="${isAct ? "active" : ""}" data-act="${n}">${ico(ic)}${n}</button>`,
    )
    .join("");

  // Bottom-right sheet / motion study tabs
  $("#motion-tabs").innerHTML = inDrw
    ? sheetsOf(ensureDrawing()).map((s, i) => `<button type="button" class="mtab ${i === (ensureDrawing().active || 0) ? "active" : ""}" data-act="sheet:${i}" title="Double-click to rename. Right-click for more.">${escape(sheetName(ensureDrawing(), i))}</button>`).join("")
      + '<button type="button" class="mtab" data-act="Add Sheet" title="Add Sheet">+</button>'
    : `<button type="button" class="mtab active" data-mtab="Model">Model</button>
       <button type="button" class="mtab" data-mtab="3D Views">3D Views</button>
       <button type="button" class="mtab" data-mtab="Motion Study 1">Motion Study 1</button>`;

  // Status Bar (authentic SolidWorks 2014 Fully Defined / Under Defined indicator)
  const skSt = state.inSketchMode
    ? activeSketch()?._status || "Under Defined"
    : "";
  const statusEl = $("#status");
  statusEl.classList.remove("fully-defined", "under-defined", "over-defined");
  if (state.inSketchMode) {
    statusEl.textContent = `${skSt}  |  Editing ${activeSketch()?.name || "Sketch"}`;
    if (skSt === "Fully Defined") statusEl.classList.add("fully-defined");
    else if (skSt === "Over Defined") statusEl.classList.add("over-defined");
    else statusEl.classList.add("under-defined");
  } else {
    statusEl.textContent = inDrw
      ? `Editing ${sheetName(ensureDrawing(), ensureDrawing().active || 0)}  |  Scale ${ensureDrawing().scale}`
      : state.tab === "Assembly" || state.doc.docType === "Assembly"
        ? "Editing Assembly"
        : "Editing Part";
  }
  $("#unit-btn").textContent = activeUnit().label + " ▴";

  if (!state.activeDocument) {
    statusEl.textContent = "No document";
    notice("Create a design or open a recent file.");
  } else if (state.measuring) {
    state.measuring.status();
  } else if (state.propOpen) {
    notice("Adjust the parameters · Green check to accept · Esc to cancel");
  } else if (!state.inSketchMode && !state.tool && !inDrw) {
    notice(
      item()
        ? `${item().name} selected · Double-click to edit · Right-click for Edit Sketch · Space for View Selector`
        : "Click a face or drag a box to select · Middle-drag or Alt + drag to rotate · Ctrl + middle-drag to pan · Space for views · S for shortcuts",
    );
  } else if (inDrw && !state.drwTool) {
    notice(
      state.drwSel >= 0
        ? `Selected ${ensureDrawing().entities[state.drwSel]?.type || "Entity"} · Edit parameters on left or double-click · Delete to remove`
        : "2D Engineering Drawing Ready · Pick Sketch or Annotation tools above · Right-drag to pan · Scroll to zoom",
    );
  }

  // Left pane visibility depending on active manager tab
  treeView.hidden =
    !dimensionPane.hidden ||
    !entityPane.hidden ||
    state.propOpen ||
    state.mgrTab !== "FeatureManager";
  propPane.hidden = !state.propOpen;
  managerAlt.hidden =
    !dimensionPane.hidden ||
    !entityPane.hidden ||
    state.propOpen ||
    state.mgrTab === "FeatureManager";
  if (!managerAlt.hidden) renderAltManager();

  // Flyout FeatureManager in viewport top-left when PropertyManager is open
  flyoutTree.hidden = !state.propOpen;
  if (state.propOpen) renderFlyoutTree();

  tree();
  showScheme();
}

// Connects the page to the functions above. Called once at startup.
export function wireRefresh() {
  $("#import-info").onclick = () => {
    const count = state.doc.items.filter(isSolidWorksMesh).length;
    const material = state.doc.items.some(o => isSolidWorksMesh(o) && (o.physicalMaterial || state.doc.material) === "Unspecified")
      ? "<p>Physical material is unspecified. Use Edit Material to assign a density before relying on mass estimates.</p>"
      : "";
    openModal("SOLIDWORKS Import", `<p>${count} imported display mesh${count === 1 ? "" : "es"}.</p>
    <p>Measurements are approximate because the viewer uses saved display triangles. Native features and mates are unavailable.</p>${material}`,
      null, { cancelText: "" });
  };
}
