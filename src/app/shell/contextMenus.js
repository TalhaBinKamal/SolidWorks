// Shortcut bar and right-click menus.
import { profileFrame } from "../../features/extrusion";
import { dependents, editHistory } from "../../features/featureHistory";
import { attach, attachPlane } from "../../features/featureRefs";
import { mateMenu } from "../assemblyTools";
import { act } from "../commands";
import { isDrawingDoc, item, line } from "../currentDocument";
import { change } from "../documents";
import { $, escape, ico, notice, propForm, sBar } from "../dom";
import { openModal, openPropertyManager } from "../panels/propertyManager";
import { state } from "../state";
import { setReferencePicker } from "../viewport/picking";
import { rebuild } from "../viewport/rebuild";
import { closePopups } from "./popups";

// S-Key Contextual Shortcut Toolbar
export function showShortcutBar() {
  closePopups();
  const cmds = isDrawingDoc()
    ? [
        "Line",
        "Hidden Line",
        "Centerline",
        "Rectangle",
        "Circle",
        "Smart Dimension",
        "Note",
        "Balloon",
      ]
    : state.tool
      ? [
          "Smart Dimension",
          "Line",
          "Rectangle",
          "Center Rectangle",
          "Circle",
          "Straight Slot",
          "Polygon",
          "Extruded Boss/Base",
        ]
      : [
          "Sketch",
          "Extruded Boss/Base",
          "Extruded Cut",
          "Hole Wizard",
          "Fillet",
          "Chamfer",
          "Measure",
          "Section View",
        ];
  sBar.innerHTML = cmds
    .map(
      (c) =>
        `<button type="button" data-act="${c}" title="${c}">${ico(c)}</button>`,
    )
    .join("");
  sBar.hidden = false;
  sBar.style.left =
    Math.min(window.innerWidth - 140, Math.max(8, state.lastMouse[0] - 20)) + "px";
  sBar.style.top =
    Math.min(window.innerHeight - 90, Math.max(40, state.lastMouse[1] - 20)) + "px";
}

// Each row is a label, an icon and a command.
function showRows(e, rows) {
  closePopups();
  const el = document.createElement("div");
  el.id = "ctx-menu";
  el.innerHTML = rows
    .map((row) => row === "|" ? "<hr/>"
      : `<button type="button" data-act="${escape(row[2])}">${ico(row[1])}<span>${escape(row[0])}</span></button>`)
    .join("");
  document.body.append(el);
  el.style.left = Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top = Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}

// Right-click while a sketch is open: hit is a selected shape of it, other a
// shape of another sketch.
export function showSketchMenu(e, hit, other) {
  if (!hit && !other) return;
  showRows(e, hit
    ? [["Select Chain", "Select", "Select Chain"],
      ["Delete", "Delete", "Delete"],
      ["Construction Geometry", "Construction Geometry", "Construction Geometry"],
      ["Smart Dimension", "Smart Dimension", "Smart Dimension"],
      "|", ["Exit Sketch", "Exit Sketch", "Exit Sketch"]]
    : otherItemRows(other.index));
}
// Right-click while drawing. end names what ending the placement does.
export function showToolMenu(e, end) {
  showRows(e, [
    ...(end ? [[end, "Line", "End Chain"]] : []),
    ["Select", "Select", "Select"],
    "|", ["Exit Sketch", "Exit Sketch", "Exit Sketch"],
  ]);
}
function otherItemRows(index) {
  const f = state.doc.items[index];
  return [
    ...(line(f) && !f.space ? [["Edit " + f.name, "Edit Sketch", "open-sketch:" + index]] : []),
    ["Delete " + f.name, "Delete", "delete-item:" + index],
  ];
}

// Right-Click Context Toolbar + Context Menu (Viewport & FeatureManager Tree)
function showFeatureMenu(e, key) {
  e.preventDefault();
  closePopups();
  const [i, kind, k] = key.split(":");
  const f = state.doc.items[i],
    part = kind === "op" ? f.ops[k] : f.edgeBlends[k];
  state.sel = +i;
  rebuild();
  const edit = e.target.closest("[data-feature]").querySelector(".tree-btn").dataset.act;
  const rows = [
    ...(/^(operation|hole|blend):/.test(edit) ? [["Edit Feature", "Edit Feature", edit]] : []),
    ...(part.item?.support && part.item.type === "Sketch"
      ? [["Edit Sketch Plane", "Plane", "feature:" + key + ":plane"]] : []),
    "|",
    part.suppressed
      ? ["Unsuppress", "Hide/Show", "feature:" + key + ":unsuppress"]
      : ["Suppress", "Hide/Show", "feature:" + key + ":suppress"],
    ["Rename", "Annotation", "feature:" + key + ":rename"],
    ...(kind === "op"
      ? [["Move up", "Undo", "feature:" + key + ":up"], ["Move down", "Redo", "feature:" + key + ":down"]]
      : []),
    ["What's Wrong?", "Check Geometry", "What's Wrong?"],
    "|",
    ["Delete", "Delete", "feature:" + key + ":delete"],
  ];
  showRows(e, rows);
}
export function featureAction(key) {
  if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the current command first.");
  const [, i, kind, k, action] = key.split(":");
  const f = state.doc.items[i],
    part = kind === "op" ? f?.ops?.[k] : f?.edgeBlends?.[k];
  if (!part) return;
  state.sel = +i;
  if (action === "plane") return editSketchPlane(part.item, f);
  const name = part.item?.name || part.name || (part.round ? "Fillet" : "Chamfer") + (+k + 1);
  if (action === "rename")
    return openPropertyManager("Rename", [{ title: "Feature name", fields: { name: { label: "Name", value: name } } }],
      (v) => change(() => {
        const text = v.name.trim();
        if (text) (part.item || part).name = text;
      }), { icon: "Edit Feature" });
  const orphans = kind === "op" && action === "delete" ? dependents(f, +k) : [];
  change(() => {
    if (editHistory(f, kind, +k, action) === -1) notice("This feature is already " + (action === "up" ? "first." : "last."));
  });
  if (orphans.length) notice(orphans.join(", ") + " used this feature. Edit or delete it next.");
}
export function showIssues() {
  const list = state.bodyIssues.flatMap((issues, i) => (issues || []).map((x) => ({ body: state.doc.items[i].name, ...x })));
  return openModal(
    "What's Wrong",
    list.length
      ? '<table class="mp-table"><tr><th>Type</th><th>Feature</th><th>Body</th><th>Description</th></tr>' +
        list.map((x) => "<tr>" + [x.error ? "Error" : "Warning", x.name, x.body, x.message]
          .map((t) => "<td>" + escape(t) + "</td>").join("") + "</tr>").join("") + "</table>"
      : "<p>No errors or warnings in this part.</p>",
    null, { okText: "Close", cancelText: "", wide: true },
  );
}
// Move a sketch, with the feature made from it, onto another face or plane.
export function editSketchPlane(sk, home) {
  let target = null;
  const name = sk.support?.planeId
    ? state.doc.planes?.find((p) => p.id === sk.support.planeId)?.name || "Plane"
    : sk.support ? "Face" : (sk.plane || "Front") + " Plane";
  openPropertyManager("Sketch Plane", [{ title: "Sketch Plane / Face", fields: {
    plane: { label: "Plane", options: [name + " (current)", "Front Plane", "Top Plane", "Right Plane",
      ...(state.doc.planes || []).map((p) => p.name), "Picked face"], value: 0 },
  } }], (v) => {
    if (!v.plane) return;
    change(() => {
      delete sk.support;
      sk.planeOffset = 0;
      for (const k of ["x", "y", "z", "rx", "ry", "rz"]) delete sk[k];
      if (v.plane <= 3) sk.plane = ["Front", "Top", "Right"][v.plane - 1];
      else {
        const cp = state.doc.planes?.[v.plane - 4];
        sk.plane = "Face";
        sk.support = cp
          ? attachPlane(state.doc, { matrix: profileFrame({ plane: cp.base, planeOffset: cp.offset, support: cp.support }).toArray(), loops: [], size: [100, 100] }, cp)
          : attach(state.doc, target.support, target.item);
      }
    });
  }, {
    icon: "Reference Plane", info: "Pick a flat face or choose a plane for this sketch.",
    onPreview(v) {
      propForm.querySelector(".pm-ok").disabled = v.plane === 4 + (state.doc.planes?.length || 0) && !target;
    },
    onCleanup() { setReferencePicker(null); },
  });
  setReferencePicker(({ support, item }) => {
    if (!support) return notice("Choose a flat face.");
    if (item === home && sk === home)
      return notice("Pick a face of another body.");
    target = { support, item };
    propForm.elements.plane.value = 4 + (state.doc.planes?.length || 0);
    propForm.oninput();
  });
}

export function showContextMenu(e, itemIdx = -1) {
  e.preventDefault();
  closePopups();
  if (state.inSketchMode) {
    if (itemIdx >= 0 && itemIdx !== state.activeSketchIdx && !state.propOpen)
      showRows(e, otherItemRows(itemIdx));
    return;
  }
  if (itemIdx >= 0) {
    state.sel = itemIdx;
    rebuild();
  }
  const el = document.createElement("div");
  el.id = "ctx-menu";
  const quickRow = item()
    ? state.selectedFace?.support
      ? [
          "Face Sketch",
          "NormalTo",
          "Extruded Boss/Base",
          "Extruded Cut",
          "Edit Feature",
        ]
      : ["Edit Feature", "Edit Sketch", "Hide/Show", "Appearance", "Delete"]
    : ["Sketch", "Isometric", "Zoom to Fit", "Section View", "Measure"];
  const listRows = item()
    ? [
        ...(state.selectedFace?.support
          ? [
              "Face Sketch",
              "NormalTo",
              "Extruded Boss/Base",
              "Extruded Cut",
              "|",
            ]
          : []),
        "Edit Feature",
        "Edit Sketch",
        ...(item().type === "Sketch" ? ["Edit Sketch Plane"] : []),
        "Smart Dimension",
        "|",
        item().suppressed ? "Unsuppress" : "Suppress",
        ...(state.bodyIssues[state.sel]?.length ? ["What's Wrong?"] : []),
        "Hide/Show",
        "Edit Material",
        "Appearance",
        "Fillet",
        "Chamfer",
        "Shell",
        "|",
        ...(state.doc.docType === "Assembly" && !line(item()) ? [item().fixed ? "Float" : "Fix", "Mate", "|"] : []),
        "Duplicate",
        "Delete",
      ]
    : [
        "Sketch",
        "Extruded Boss/Base",
        "|",
        "Isometric",
        "NormalTo",
        "Zoom to Fit",
        "|",
        "Section View",
        "Mass Properties",
      ];
  el.innerHTML =
    `<div class="ctx-toolbar">${quickRow.map((n) => `<button type="button" data-act="${n}" title="${n}">${ico(n)}</button>`).join("")}</div>` +
    listRows
      .map((n) =>
        n === "|"
          ? "<hr/>"
          : `<button type="button" data-act="${n}">${ico(n)}<span>${n}</span></button>`,
      )
      .join("");
  document.body.append(el);
  el.style.left =
    Math.min(window.innerWidth - el.offsetWidth - 8, e.clientX) + "px";
  el.style.top =
    Math.min(window.innerHeight - el.offsetHeight - 8, e.clientY) + "px";
}

// Connects the page to the functions above. Called once at startup.
export function wireContextMenus() {
  $("#tree").addEventListener("contextmenu", (e) => {
    if (e.target.closest('[data-act="Edit Material"]')) {
      e.preventDefault();
      return act("Edit Material");
    }
    const cp = e.target.closest("[data-hover-plane]")?.dataset.hoverPlane;
    const planeIndex = state.doc.planes?.findIndex((p) => p.name === cp) ?? -1;
    if (planeIndex >= 0) {
      e.preventDefault();
      return act("edit-plane:" + planeIndex);
    }
    const mate = e.target.closest('[data-act^="mate:"]');
    if (mate) return mateMenu(e, mate.dataset.act.split(":")[1]);
    const child = e.target.closest("[data-feature]");
    if (child) return showFeatureMenu(e, child.dataset.feature);
    const row = e.target.closest("[data-item-idx]");
    showContextMenu(e, row ? +row.dataset.itemIdx : -1);
  });
}
