// CommandManager tabs, menus, toolbar buttons and command search.
import { specialtyTabs } from "../../features/workshop";
import { flyouts, partTabs } from "../../ui/partRibbon";
import { act } from "../commands";
import { gridSnap, isDrawingDoc, item } from "../currentDocument";
import { $, escape, ico } from "../dom";
import { state } from "../state";

let menuPinned = true;

const ribbons = {
  Features: partTabs.Features.flat().join(","),
  Sketch: partTabs.Sketch.flat().join(","),
  Evaluate:
    partTabs.Evaluate.flat().join(","),
  ...specialtyTabs,
  DimXpert: "Auto Dimension Scheme,|,Location Dimension,Size Dimension,Datum,Geometric Tolerance,|,Show Tolerance Status,Copy Scheme,Delete All Tolerances,|,TolAnalyst,|,Smart Dimension,Measure,Make Drawing",
  Assembly:
    "Insert Part,Mate,Linear Pattern,|,Move Component,Duplicate,Hide/Show,|,Extruded Cut,Reference Plane,Bill of Materials,|,Exploded View,Interference Detection,New Motion Study,Delete",
  Drawing: "New 2D Drawing:DrawingDoc,Make Drawing,|,Section View,Measure,Mass Properties,FileProperties",
  View: "Isometric,Trimetric,Dimetric,|,Front,Back,Left,Right,Top,Bottom,NormalTo,|,Zoom to Fit,Zoom to Area,Zoom to Selection,Previous View,Rotate View,Section View,|,Shaded With Edges:Edges,Shaded:PartDoc,Hidden Lines Removed:HLR,Hidden Lines Visible:HLV,Wireframe,Shadows,|,Hide/Show",
};

const drawingRibbons = {
  "View Layout":
    "Standard 3 View,Model View,Projected View,Auxiliary View,|,Section View:Section Line,Aligned Section,Broken-out Section,Break,Detail View,Crop View,Alternate Position View,|,Sheet Format,Add Sheet,FileProperties,|,Export PNG:Save,Export SVG:Export STL,Print",
  Annotation:
    "Smart Dimension,Model Items,Note,Balloon,Auto Balloon,|,Surface Finish,Weld Symbol,Hole Callout,|,Geometric Tolerance,Datum Feature,Datum Target,|,Area Hatch,Revision Symbol,Revision Cloud,|,Center Mark,Centerline,|,BOM Table,Hole Table,Revision Table,General Table,|,Select,Delete",
  Sketch:
    "Line,Hidden Line,Centerline,|,Rectangle,Center Rectangle,Circle,3 Point Arc,Straight Slot,Polygon,|,Area Hatch,Trim Entities,|,Smart Dimension,Grid Snap,Select",
  Evaluate:
    "Measure,Smart Dimension,Zoom to Fit,Zoom In:ZoomIn,Zoom Out:ZoomOut,|,Sheet Format,Save As,Export PNG:Save,Export SVG:Export STL",
};

export const activeRibbons = () => (isDrawingDoc() ? drawingRibbons : ribbons);

export const menus = {
  File: "New,Open,Close,Save,Save As,|,Rename,New 2D Drawing:DrawingDoc,Make Drawing,Export STL,|,FileProperties,Print,|,Sample Part",
  Edit: "Undo,Redo,|,Edit Feature,Duplicate,Delete,|,Rebuild",
  View: "Zoom to Fit,Zoom to Area,Previous View,|,Isometric,Front,Top,Right,NormalTo,|,Section View,Wireframe,Edges,|,Hide/Show",
  Insert:
    "Sketch,|,Extruded Boss/Base,Revolved Boss/Base,Extruded Cut,Hole Wizard,|,Fillet,Chamfer,Shell,|,Sheet Metal:Base Flange/Tab,Surfaces:Planar Surface,Mold Tools:Tooling Split,Structure System:Frame,Weldments:Structural Member,|,Reference Plane,|,Block,Cylinder,Sphere,Insert Part",
  Tools:
    "Measure,Mass Properties,Section Properties,|,Interference Detection,Draft Analysis,Curvature,Zebra Stripes,Check,Performance Evaluation,|,Appearance,Edit Material,Options",
  Window: "Tile View:Isometric,Feature Tree,Collapse Tree",
  Help: "Quick Help",
};

export function renderButtons(list, mode = "") {
  return list
    .split(",")
    .map((entry) => {
      if (entry === "|") return '<i class="sep"></i>';
      const [rawName, iconOverride] = entry.split(":");
      const actName = rawName;
      const iconName = iconOverride || rawName;
      const isOn =
        actName === state.tab ||
        actName === state.tool ||
        (isDrawingDoc() && actName === state.drwTool) ||
        (actName === "Grid Snap" && gridSnap()) ||
        (actName === "Edges" && state.displayStyle === "Shaded With Edges") ||
        (actName === "Wireframe" && state.displayStyle === "Wireframe") ||
        (actName === state.displayStyle) ||
        (actName === "Hidden Lines Removed" && state.displayStyle === "HLR") ||
        (actName === "Hidden Lines Visible" && state.displayStyle === "HLV") ||
        (actName === "Shadows" && state.showShadows) ||
        (actName === "Flatten" && item()?.flat) ||
        (actName === item()?.analysis?.command) ||
        (actName === "Measure" && !!state.measuring) ||
        (actName === "Section View" && state.sectionState.active) ||
        (actName === "Zebra Stripes" && state.zebraMode) ||
        (actName === "Curvature" && state.evalMode === "curvature") ||
        (actName === "Interference Detection" && state.evalMode === "interference") ||
        (actName === "Exploded View" && state.exploded) ||
        (actName === "Rotate View" && state.leftRotates) ||
        (actName === "Zoom to Area" && state.zoomAreaActive);
      const label =
        mode === "icon"
          ? ""
          : mode === "large"
            ? actName.replace(" ", "<br>")
            : actName;
      return `<button type="button" class="${isOn ? "active" : ""}" title="${escape(actName)}" data-act="${escape(actName)}">${ico(iconName)}${label}</button>`;
    })
    .join("");
}

// Search Commands autocomplete
const allCommands = [
  ...new Set(
    [
      ...Object.values(ribbons),
      ...Object.values(flyouts).flat(),
      ...Object.values(menus),
      "Edit Material",
      "Options",
      "Mass Properties",
      "Fillet",
      "Chamfer",
      "Shell",
      "Section View",
      "Exploded View",
      "Reference Plane",
    ]
      .join(",")
      .split(",")
      .map((v) => v.split(":")[0])
      .filter((v) => v !== "|"),
  ),
];

function runSearch() {
  const input = $("#search");
  const q = input.value.toLowerCase().trim();
  const match =
    allCommands.find((x) => x.toLowerCase() === q) ||
    allCommands.find((x) => x.toLowerCase().includes(q));
  if (q && match) {
    input.blur();
    input.value = "";
    act(match);
  }
}

// Connects the page to the functions above. Called once at startup.
export function wireCommandManager() {
  // Static top bar initialization
  $("#sw-badge").innerHTML = ico("SWLogo");
  $("#menus").innerHTML = Object.keys(menus)
    .map(
      (m) =>
        `<button type="button" data-menu="${m}">${m}</button>`,
    )
    .join("");
  $("#pin-menu").classList.add("pinned");
  $("#pin-menu").onclick = () => {
    menuPinned = !menuPinned;
    $("#pin-menu").classList.toggle("pinned", menuPinned);
    $("#menus").classList.toggle("unpinned", !menuPinned);
  };
  $("#brand").onmouseenter = () => {
    if (!menuPinned) $("#menus").classList.remove("unpinned");
  };
  $("#menubar").onmouseleave = () => {
    if (!menuPinned) $("#menus").classList.add("unpinned");
  };

  $("#quick").innerHTML = renderButtons(
    "New,Open,Save,Save As,Print,|,Undo,Redo,|,Select,Rebuild,FileProperties,Options",
    "icon",
  );
  $("#help").onclick = () => act("Quick Help");
  $("#commands").innerHTML = allCommands
    .map((c) => `<option value="${escape(c)}"></option>`)
    .join("");
  $("#search").onkeydown = (e) => {
    if (e.key === "Enter") runSearch();
  };
  $("#search-go").onclick = runSearch;
}
