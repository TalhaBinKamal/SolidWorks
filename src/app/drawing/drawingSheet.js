// The open drawing sheet: display, views, entities and printing.
import * as T from "three";
import { placedByHand, settleMates } from "../../assembly/mates";
import {
  buildStandaloneSvg, collectSnapPoints, createDefaultDrawing, exportDrawingPng, previewMarkup,
  renderSheetSvgContent, sheetFormat, SHEET_FORMATS,
} from "../../drawing/drawing2d";
import * as sheetViews from "../../drawing/drawingCommands";
import {
  addSheet, copySheet, deleteSheet, moveSheet, openSheet, renameSheet, sheetDocs, sheetName,
  sheetsOf,
} from "../../drawing/drawingSheets";
import { annotation, balloonShapes } from "../../drawing/drawingSymbols";
import { attach as attachToView, dragged, midOf, viewAt } from "../../drawing/drawingViews";
import { drawing } from "../../drawing/previewSheet";
import {
  deleteSheetEntity, sheetDimensionEdit, sheetPreview, sheetSketch,
} from "../../drawing/sheetDimensions";
import {
  activeConfiguration, addConfiguration, configList, switchConfiguration,
} from "../../features/configurations";
import { featureId, place } from "../../features/featureLinks";
import { evaluate, massProperties } from "../../features/model";
import { isSurface } from "../../features/workshop";
import { modifyDimension } from "../../sketch/modifyDimension";
import { activeUnit, ensureDrawing, isDrawingDoc, line } from "../currentDocument";
import { autosave, change } from "../documents";
import { escape, liveDimPill, modifyDimEl, notice, sheet2d } from "../dom";
import { download } from "../fileCommands";
import { closePropertyManager, openPropertyManager } from "../panels/propertyManager";
import { ui } from "../shell/refresh";
import { closeModifyDim } from "../sketch/dimensionPanel";
import { updatePlacementButton } from "../sketch/sketchView";
import { dismissSize } from "../sketch/typedSize";
import { state } from "../state";
import { dims, fit, render } from "../viewport/camera";
import { model, renderer } from "../viewport/scene";

let sheetShift = false;

const DRW_TOOLS = [
  "Line",
  "Hidden Line",
  "Centerline",
  "Rectangle",
  "Center Rectangle",
  "Circle",
  "3 Point Arc",
  "Straight Slot",
  "Polygon",
  "Area Hatch",
  "Trim Entities",
  "Smart Dimension",
  "Note",
  "Balloon",
  "Center Mark",
  "Datum Feature",
  ...sheetViews.sheetTools,
];
let sheetPending = null,
  sheetState = "";
// The bodies of another configuration, built beside the open one.
function configMeshes(name) {
  const copy = structuredClone(state.doc);
  if (name !== activeConfiguration(copy)) {
    if (!configList(copy).some((c) => c.name === name)) throw Error(`The configuration ${name} of an alternate position no longer exists.`);
    switchConfiguration(copy, name, (f) => featureId(copy, f));
  }
  return copy.items.flatMap((f, i) => {
    if (f.hidden || line(f) || isSurface(f)) return [];
    const mesh = new T.Mesh(evaluate(f).geometry);
    mesh.userData.id = i;
    return [mesh];
  });
}
// Save a moved component as a new configuration and return to the open one.
function newPosition(name, parts, move, turn) {
  const indices = parts.map((f) => state.doc.items.indexOf(f)), home = activeConfiguration(state.doc);
  const copy = structuredClone(state.doc), id = (f) => featureId(copy, f);
  addConfiguration(copy, name, "", id);
  const before = JSON.stringify(copy);
  const box = new T.Box3();
  for (const o of model.children) if (indices.includes(o.userData.id)) box.union(new T.Box3().setFromObject(o));
  const c = box.getCenter(new T.Vector3()), rad = turn.map(T.MathUtils.degToRad);
  const delta = new T.Matrix4().makeTranslation(...c.clone().add(new T.Vector3(...move)))
    .multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rad, "ZYX"))).multiply(new T.Matrix4().makeTranslation(...c.negate()));
  for (const i of indices) place(copy.items[i], delta);
  settleMates(copy, { pinned: placedByHand(before, copy) });
  if (copy.mates?.some((m) => m.error)) throw Error("The mates do not allow this position. Try another component or move.");
  switchConfiguration(copy, home, id);
  change(() => {
    state.doc.configurations = copy.configurations;
    state.doc.lastFeatureId = copy.lastFeatureId;
    copy.items.forEach((f, i) => { if (f.cadId) state.doc.items[i].cadId = f.cadId; });
  });
}
function showSheet(i) {
  openSheet(ensureDrawing(), i);
  state.drwSel = -1;
  state.drwTool = "";
  state.drwPts = [];
  sheetState = "";
  autosave();
  ui();
  fitSheet2d();
}
export function sheetAction(action, i) {
  if (state.propOpen) return notice("Finish or cancel the current command first.");
  const drw = ensureDrawing();
  if (!action) return i === (drw.active || 0) ? undefined : showSheet(i);
  if (action === "rename")
    return openPropertyManager("Rename Sheet", [{ title: "Sheet", fields: { name: { label: "Name", value: sheetName(drw, i) } } }],
      (v) => runSheet(() => { renameSheet(structuredClone(ensureDrawing()), i, v.name); change(() => renameSheet(ensureDrawing(), i, v.name)); }), { icon: "Sheet Format" });
  runSheet(() => {
    const run = { add: (d) => addSheet(d, createDefaultDrawing(d.format)), copy: (d) => copySheet(d, i), delete: (d) => deleteSheet(d, i), left: (d) => moveSheet(d, i, -1), right: (d) => moveSheet(d, i, 1) }[action];
    run(structuredClone(drw));
    change(() => run(ensureDrawing()));
    showSheet(ensureDrawing().active || 0);
  });
}
// Sheets that are not open may be out of date.
export function refreshAllSheets() {
  refreshDrawing();
  const drw = ensureDrawing();
  sheetsOf(drw).forEach((s, i) => { if (i !== (drw.active || 0)) sheetViews.refreshSheet(sheetApp(s)); });
}
export function sheetApp(drw = ensureDrawing()) {
  return {
    doc: state.doc, drw, pending: sheetPending, unit: activeUnit(), tol: state.drwCam.w * 0.007, notice,
    format: sheetFormat(drw),
    meshes: () => model.children.filter((o) => o.isMesh && o.visible),
    configMeshes, newPosition,
    commit(run) {
      change(run);
      renderSheet2d();
    },
    add: addDrawingEntity,
    panel(title, groups, done, opts) {
      // Drawing text may be left empty.
      for (const g of groups) for (const f of Object.values(g.fields)) f.optional = typeof f.value === "string";
      openPropertyManager(title, groups, done, opts);
    },
    start(tool, pending) {
      sheetPending = pending;
      state.drwTool = tool;
      state.drwPts = [];
      state.drwSel = -1;
      ui();
      notice(sheetViews.sheetPrompts[tool]);
    },
    finish() {
      sheetPending = null;
      state.drwTool = "";
    },
  };
}
// Bring the views up to date when the model changed since the last time.
export function refreshDrawing(force) {
  const drw = ensureDrawing();
  if (!drw.entities.some((e) => e.type === "Model View" || e.linked)) return;
  const signature = JSON.stringify([state.doc.items, drw.scale, state.doc.configurations]);
  if (signature === sheetState && !force) return;
  sheetState = signature;
  const problems = sheetViews.refreshSheet(sheetApp());
  if (problems.length) notice(problems[0]);
}

export function fitSheet2d() {
  const drw = ensureDrawing();
  const fmt = sheetFormat(drw);
  const [vw, vh] = dims();
  const aspect = vw / Math.max(vh, 1);
  const pad = 22;
  const needW = fmt.w + pad * 2;
  const needH = fmt.h + pad * 2;
  if (needW / needH > aspect) {
    state.drwCam.w = needW;
    state.drwCam.h = needW / aspect;
  } else {
    state.drwCam.h = needH;
    state.drwCam.w = needH * aspect;
  }
  state.drwCam.x = (fmt.w - state.drwCam.w) / 2;
  state.drwCam.y = (fmt.h - state.drwCam.h) / 2;
  refreshDrawing();
  renderSheet2d();
}

export function renderSheet2d() {
  if (!isDrawingDoc()) return;
  const u = activeUnit();
  updatePlacementButton();
  const preview = !modifyDimEl.hidden
    ? ""
    : state.drwTool === "Smart Dimension"
      ? sheetPreview(
          sheetSketch(ensureDrawing().entities, false, true),
          state.sheetRefs,
          state.drwCur,
          state.doc.units,
          sheetShift,
          state.drwCam.w * 0.007,
        )
      : (state.drwTool && sheetViews.sheetPreviewView(sheetApp(), state.drwTool, state.drwPts, state.drwCur)) || previewMarkup(state.drwTool, state.drwPts, state.drwCur, u.factor, u.len);
  const visibleDoc = state.sheetPreviewItems
    ? { ...state.doc, drawing: { ...state.doc.drawing, entities: state.sheetPreviewItems } }
    : state.doc;
  const { inner } = renderSheetSvgContent(visibleDoc, {
    selId: state.drwSel,
    preview,
  });
  sheet2d.classList.toggle("drawing-tool", !!state.drwTool);
  sheet2d.setAttribute(
    "viewBox",
    `${state.drwCam.x.toFixed(2)} ${state.drwCam.y.toFixed(2)} ${state.drwCam.w.toFixed(2)} ${state.drwCam.h.toFixed(2)}`,
  );
  sheet2d.innerHTML = `<g class="paper-shadow">${inner}</g>`;
  state.measuring?.render();
}

export function sheetPointFromEvent(e) {
  const rect = sheet2d.getBoundingClientRect();
  let x = state.drwCam.x + ((e.clientX - rect.left) / Math.max(rect.width, 1)) * state.drwCam.w;
  let y = state.drwCam.y + ((e.clientY - rect.top) / Math.max(rect.height, 1)) * state.drwCam.h;

  if (state.drwTool === "Smart Dimension") {
    sheetShift = e.shiftKey;
    return [x, y];
  }
  // Snap to existing entity vertices/centers first
  const drw = ensureDrawing();
  const snapPts = collectSnapPoints(drw.entities || []);
  const tol = Math.max(2.5, state.drwCam.w * 0.008);
  let snapped = false;
  for (const sp of snapPts) {
    if (Math.hypot(sp[0] - x, sp[1] - y) <= tol) {
      x = sp[0];
      y = sp[1];
      snapped = true;
      break;
    }
  }
  // A cutting line lines up with hole centers and the middle of the view.
  if (!snapped && state.drwTool === "Section View" && state.drwPts.length < 2) {
    for (const v of drw.entities) {
      if (v.type !== "Model View" || !v.lines || x < v.x - 30 || x > v.x + v.w + 30 || y < v.y - 30 || y > v.y + v.h + 30) continue;
      for (const [cx, cy] of [...v.circles.map((c) => [v.x + c.x, v.y + c.y]), midOf(v)]) {
        if (Math.abs(x - cx) < tol * 0.7) [x, snapped] = [cx, true];
        else if (Math.abs(y - cy) < tol * 0.7) [y, snapped] = [cy, true];
        if (snapped) break;
      }
      if (snapped) break;
    }
  }
  // H/V inference from last point
  if (!snapped && state.drwPts.length) {
    const last = state.drwPts[state.drwPts.length - 1];
    if (Math.abs(y - last[1]) < tol * 0.7) y = last[1];
    if (Math.abs(x - last[0]) < tol * 0.7) x = last[0];
  }
  if (!snapped && state.snap) {
    x = Math.round(x / 5) * 5;
    y = Math.round(y / 5) * 5;
  } else if (!snapped) {
    x = Math.round(x * 2) / 2;
    y = Math.round(y * 2) / 2;
  }
  return [x, y];
}

export function addDrawingEntity(ent) {
  const drw = ensureDrawing();
  // Annotations belong to the view they point at.
  if (!ent.on && (annotation[ent.type] || ["Note", "Balloon", "Datum Feature"].includes(ent.type)) && ent.type !== "Table") {
    const at = viewAt(drw.entities, ent.p1 || (ent.lx != null ? [ent.lx, ent.ly] : ent.tx != null ? [ent.tx, ent.ty] : [ent.x, ent.y]), 2);
    if (at >= 0) attachToView(ent, drw.entities[at], drw.entities);
  }
  liveDimPill.hidden = true;
  state.entityPaneDismissed = false;
  change(() => {
    drw.entities.push(ent);
    state.drwSel = drw.entities.length - 1;
  });
  renderSheet2d();
}

export function finishDrwChain() {
  if (
    state.drwPts.length >= 2 &&
    ["Line", "Hidden Line", "Centerline", "Polygon"].includes(state.drwTool)
  ) {
    if (state.drwTool === "Polygon" && state.drwPts.length >= 3) {
      addDrawingEntity({
        type: "Polygon",
        name: "Polygon" + (ensureDrawing().entities.length + 1),
        points: state.drwPts.slice(),
      });
    } else if (state.drwTool !== "Polygon") {
      addDrawingEntity({
        type: state.drwTool,
        name: state.drwTool + (ensureDrawing().entities.length + 1),
        points: state.drwPts.slice(),
      });
    }
  }
  state.drwPts = [];
  state.sheetRefs = [];
  renderSheet2d();
}

export function editSheetDimension(target, x, y, proposal) {
  const drawing = ensureDrawing();
  const edit = sheetDimensionEdit(drawing.entities, target, proposal);
  if (!edit)
    return notice(
      "The reference geometry is missing. Select the geometry again.",
    );
  state.drwPts = [];
  state.sheetRefs = [];
  state.drwCur = null;
  liveDimPill.hidden = true;
  modifyDimension({
    el: modifyDimEl,
    sk: edit.sk,
    index: edit.index,
    proposed: edit.proposed,
    x,
    y,
    unit: activeUnit(),
    preview(copy) {
      state.sheetPreviewItems = copy ? edit.result(copy) : null;
      renderSheet2d();
    },
    finish(result) {
      const items = state.sheetPreviewItems;
      state.sheetPreviewItems = null;
      closeModifyDim();
      if (!result) return renderSheet2d();
      change(() => {
        if (result === "delete") {
          deleteSheetEntity(drawing.entities, edit.target);
          state.drwSel = -1;
        } else {
          drawing.entities = items;
          state.drwSel = edit.target;
        }
      });
      if (state.drwTool === "Smart Dimension")
        notice("Pick another dimension or click a value to edit it.");
    },
  });
}

export function editDrawingEntity(idx) {
  const drw = ensureDrawing();
  const e = drw.entities[idx];
  if (!e) return;
  if (annotation[e.type]) return sheetViews.editAnnotation(sheetApp(), e);
  if (e.type === "Model View" && e.view) return sheetViews.editView(sheetApp(), e);
  if (e.type === "Model Dimension") return notice("This dimension comes from the model. Edit it in the model and the drawing follows.");
  const onView = e.dimension && e.on;
  if (e.dimension && !onView) return editSheetDimension(idx, ...state.lastMouse);
  const fields = { name: { value: e.name || e.type } };
  if (e.type === "Note") {
    fields.text = { label: "Note Text", value: e.text || "" };
    fields.fontSize = { label: "Font Size (mm)", value: e.fontSize || 4.2, min: 2, max: 20, step: 0.5 };
  } else if (e.type === "Circle" || e.type === "Detail View") {
    fields.r = { label: "Radius (mm)", value: +e.r.toFixed(2), min: 1 };
  } else if (e.type === "Rectangle" || e.type === "Center Rectangle") {
    fields.width = { label: "Width (mm)", value: +Math.abs(e.x2 - e.x1).toFixed(2), min: 1 };
    fields.height = { label: "Height (mm)", value: +Math.abs(e.y2 - e.y1).toFixed(2), min: 1 };
  } else if (e.type === "Dimension") {
    fields.label = { label: "Dimension Text", value: e.label || "" };
  } else if (e.type === "Balloon") {
    fields.num = { label: "Item Number", value: String(e.num || 1) };
    fields.shape = { label: "Style", options: balloonShapes, value: e.shape || 0 };
  } else if (e.type === "Datum Feature" || e.type === "Section Line") {
    fields.letter = { label: "Label Letter", value: e.letter || "A" };
  } else if (e.type === "Model View") {
    fields.label = { label: "View Label", value: e.label || "" };
    fields.w = { label: "Width (mm)", value: +e.w.toFixed(1), min: 20 };
  }
  openPropertyManager(
    `Edit ${e.type}`,
    [{ title: "Entity Properties", fields }],
    (v) => {
      change(() => {
        e.name = v.name;
        if (e.type === "Note") {
          e.text = v.text;
          e.fontSize = v.fontSize;
        } else if (e.type === "Circle" || e.type === "Detail View") {
          e.r = v.r;
          if (e.on) {
            dragged(drw.entities, idx);
            refreshDrawing(true);
          }
        } else if (e.type === "Rectangle" || e.type === "Center Rectangle") {
          const minX = Math.min(e.x1, e.x2),
            minY = Math.min(e.y1, e.y2);
          e.x1 = minX;
          e.y1 = minY;
          e.x2 = minX + v.width;
          e.y2 = minY + v.height;
        } else if (e.type === "Dimension") {
          e.label = v.label;
        } else if (e.type === "Balloon") {
          e.num = v.num;
          e.shape = v.shape;
        } else if (e.type === "Datum Feature" || e.type === "Section Line") {
          e.letter = v.letter;
          const view = e.type === "Section Line" && drw.entities.find((x) => x.source && x.source === e.sheetId);
          if (view) Object.assign(view, { name: `Section View ${v.letter}-${v.letter}`, caption: `SECTION ${v.letter}-${v.letter}` });
        } else if (e.type === "Model View") {
          const ratio = e.h / Math.max(e.w, 1);
          e.label = v.label;
          e.w = v.w;
          e.h = v.w * ratio;
        }
      });
      renderSheet2d();
    },
    { icon: e.type === "Dimension" ? "Smart Dimension" : e.type },
  );
}

// Print the entire sheet without the zoom transform, grid or selection.
async function printSheet() {
  refreshAllSheets();
  const pages = sheetDocs(state.doc).map((sheet, i) => {
    const fmt = sheetFormat(sheet.drawing), image = new Image();
    image.src = URL.createObjectURL(new Blob([buildStandaloneSvg(sheet)], {type:"image/svg+xml"}));
    image.id = "print-sheet" + (i || "");
    image.className = "print-sheet";
    return { image, rule: `@page sheet${i} { size: ${fmt.w}mm ${fmt.h}mm; margin: 0; } #${image.id} { page: sheet${i}; }` };
  });
  const style = document.createElement("style");
  style.textContent = pages.map((p) => p.rule).join("\n");
  try {
    await Promise.all(pages.map((p) => p.image.decode()));
    document.body.append(...pages.map((p) => p.image), style);
    window.print();
  } catch {
    notice("Could not print the sheet. Export SVG or PNG instead.");
  } finally {
    for (const { image } of pages) {
      image.remove();
      URL.revokeObjectURL(image.src);
    }
    style.remove();
  }
}

function insertModelViews2d(allThree = true) {
  if (!model.children.some(o => o.isMesh && o.visible)) {
    return notice(
      "No 3D part in this document yet. Draw directly with Sketch/Annotation tools or open a 3D Part first.",
    );
  }
  runSheet(() => (allThree ? sheetViews.standardViews(sheetApp()) : sheetViews.modelView(sheetApp())));
}
function runSheet(run) {
  try {
    run();
  } catch (error) {
    notice(error.message);
  }
}

// Make Drawing: a quick third-angle sheet of the model, to save as a picture.
export function openDrawingPreview() {
  if (!model.children.length) return notice("Show a solid part first");
  const mp = massProperties(
    model.children.filter((o) => o.isMesh),
    state.doc.material,
  );
  const cp = state.doc.customProps || {};
  const sheet = drawing(renderer, model, state.doc.name, {
    material: mp.material,
    massGrams: mp.massGrams,
    units: state.doc.units,
    partNo: cp.PartNo,
    description: cp.Description,
    drawnBy: cp.DrawnBy,
    revision: cp.Revision,
  });
  render();
  const popup = document.createElement("dialog");
  popup.id = "sheet";
  popup.innerHTML =
    `<section><b>${escape(state.doc.name)}.SLDDRW — Sheet1 (A3 ANSI/ISO)</b><button type="button" id="sh-edit">Edit in 2D Drawing</button><button type="button" id="sh-png">Save PNG</button><button type="button" id="sh-close">Close</button></section>`;
  popup.append(sheet);
  document.body.append(popup);
  popup.querySelector("#sh-edit").onclick = () => {
    popup.close();
    state.doc.docType = "Drawing";
    state.doc.drawing = createDefaultDrawing("A3 (ISO)");
    state.tab = "Annotation";
    insertModelViews2d(true);
    ui();
    fitSheet2d();
  };
  popup.querySelector("#sh-png").onclick = () =>
    sheet.toBlob((blob) => download(blob, "png"));
  popup.querySelector("#sh-close").onclick = () => popup.close();
  popup.onclose = () => popup.remove();
  popup.showModal();
  return;
}

// Commands of the drawing document. Returns false for a command it does not know.
export function drawingCommand(n) {
  if (n === "Break") return runSheet(() => sheetViews.breakTool(sheetApp()));
  if (DRW_TOOLS.includes(n)) {
    if (state.propOpen) closePropertyManager();
    dismissSize();
    liveDimPill.hidden = true;
    state.drwTool = state.drwTool === n ? "" : n;
    state.drwPts = [];
    state.sheetRefs = [];
    state.drwSel = -1;
    state.entityPaneDismissed = false;
    ui();
    if (state.drwTool) {
      notice(
        sheetViews.sheetPrompts[state.drwTool] || `2D Tool Active: ${state.drwTool} · Click on the sheet to draw, type numbers mid-draw, or enter values on left`,
      );
    }
    return;
  }
  if (n === "BOM Table") {
    const drw = ensureDrawing();
    const rows = sheetViews.bomRows(state.doc);
    if (!rows.length)
      return notice("A bill of materials requires a model. Switch to 2D Drawing from a part or assembly.");
    addDrawingEntity({
      type: "BOM Table",
      name: "BOM Table",
      ...sheetViews.tableAt(sheetApp(), 112),
      rows,
      linked: true,
    });
    return;
  }
  if (n === "Standard 3 View") return insertModelViews2d(true);
  if (n === "Model View") return insertModelViews2d(false);
  if (n === "Model Items") return runSheet(() => sheetViews.modelItems(sheetApp()));
  if (n === "Alternate Position View") return runSheet(() => sheetViews.alternatePosition(sheetApp(), ensureDrawing().entities[state.drwSel]));
  if (n === "Auto Balloon") return runSheet(() => sheetViews.autoBalloon(sheetApp(), ensureDrawing().entities[state.drwSel]));
  if (["Hole Table", "Revision Table", "General Table"].includes(n)) return runSheet(() => sheetViews.sheetTable(sheetApp(), n, ensureDrawing().entities[state.drwSel]));
  if (n === "Sheet Format") {
    const drw = ensureDrawing();
    const cp = state.doc.customProps || {};
    // A sheet from a SOLIDWORKS file can keep its own size and title block.
    const fmtKeys = [...(drw.ownFormat ? ["Saved"] : []), ...Object.keys(SHEET_FORMATS)];
    return openPropertyManager(
      "Sheet Properties",
      [
        {
          title: "Sheet Format / Size",
          fields: {
            format: {
              label: "Standard Sheet Size",
              options: fmtKeys.map((k) => (k === "Saved" ? `As saved (${+drw.size.w.toFixed(1)} × ${+drw.size.h.toFixed(1)} mm)` : k)),
              value: Math.max(0, fmtKeys.indexOf(drw.format)),
            },
            scale: { label: "Drawing Scale", value: drw.scale || "1:1" },
          },
        },
        {
          title: "Title Block Fields",
          fields: {
            title: { label: "Title", value: state.doc.name },
            partNo: { label: "Drawing No.", value: cp.PartNo || "SW2014-DWG-01" },
            desc: { label: "Description", value: cp.Description || "" },
            drawnBy: { label: "Drawn By", value: cp.DrawnBy || "Engineer" },
            rev: { label: "Revision", value: cp.Revision || "A" },
          },
        },
      ],
      (v) => {
        change(() => {
          drw.format = fmtKeys[v.format];
          if (drw.format !== "Saved") {
            delete drw.size;
            delete drw.ownFormat;
          }
          drw.scale = v.scale || "1:1";
          state.doc.name = v.title || state.doc.name;
          state.doc.customProps = {
            ...cp,
            PartNo: v.partNo,
            Description: v.desc,
            DrawnBy: v.drawnBy,
            Revision: v.rev,
          };
        });
        fitSheet2d();
      },
      { icon: "Sheet Format" },
    );
  }
  if (n === "Print") return printSheet();
  if (n === "Export PNG") {
    exportDrawingPng(state.doc, (blob) => download(blob, "png"));
    notice("Exported 2D engineering drawing sheet as PNG");
    return;
  }
  if (n === "Export SVG") {
    download(buildStandaloneSvg(state.doc), "svg");
    notice("Exported 2D engineering drawing sheet as vector SVG");
    return;
  }
  if (n === "Zoom to Fit") return fitSheet2d();
  if (n === "Zoom In" || n === "Zoom Out") {
    const f = n === "Zoom In" ? 0.8 : 1.25;
    const nw = state.drwCam.w * f,
      nh = state.drwCam.h * f;
    state.drwCam.x += (state.drwCam.w - nw) / 2;
    state.drwCam.y += (state.drwCam.h - nh) / 2;
    state.drwCam.w = nw;
    state.drwCam.h = nh;
    return renderSheet2d();
  }
  if (n === "Delete") {
    if (!ensureDrawing().entities[state.drwSel]) return notice("Select a drawing entity to delete.");
    change(() => {
      deleteSheetEntity(ensureDrawing().entities, state.drwSel);
      state.drwSel = -1;
    });
    renderSheet2d();
    return;
  }
  if (n === "Edit Feature" && state.drwSel >= 0) return editDrawingEntity(state.drwSel);
  if (n === "Model") {
    state.doc.docType = "Part";
    state.tab = "Features";
    state.drwTool = "";
    ui();
    fit("Isometric");
    return;
  }
  if (n === "Assembly") {
    state.doc.docType = "Assembly";
    state.tab = "Assembly";
    state.drwTool = "";
    ui();
    fit("Isometric");
    return;
  }
  return false;
}
