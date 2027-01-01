// Elements of index.html that several modules use, and helpers for writing markup.
import { icons } from "lucide";
import { swIcon } from "../ui/icons";

export const $ = (s) => document.querySelector(s);
export const canvas = $("#gl");
export const area = $("#viewport");
export const draft = $("#draft");
export const sheet2dWrap = $("#sheet2d-wrap");
export const sheet2d = $("#sheet2d");
export const startupPicker = $("#startup-picker");
export const modifyDimEl = $("#modify-dim");
export const modal = $("#modal");
export const modalForm = $("#modal-form");
export const propPane = $("#prop-pane");
export const propForm = $("#prop-form");
export const treeView = $("#tree-view");
export const managerAlt = $("#manager-alt");
export const flyoutTree = $("#flyout-tree");
export const taskDrawer = $("#task-drawer");
export const viewSelector = $("#view-selector");
export const sBar = $("#s-bar");
export const zoomBox = $("#zoom-box");

export const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const fallbackPic = (n) =>
  '<svg class="sw-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">' +
  (icons[n] || icons.Box)
    .map(
      ([k, v]) =>
        "<" +
        k +
        " " +
        Object.entries(v)
          .map(([a, b]) => a + '="' + b + '"')
          .join(" ") +
        "/>",
    )
    .join("") +
  "</svg>";

export const ico = (name) =>
  swIcon(name === "Face Sketch" ? "Sketch" : name, fallbackPic);

export function notice(s) {
  $("#hint").textContent = s;
}

export const dimensionPane = $("#dimension-pane");
export const entityPane = $("#sketch-entity-pane");
export const liveDimPill = $("#live-dim-pill");
export const faceBar = $("#face-bar"),
  planeChooser = $("#plane-chooser");
