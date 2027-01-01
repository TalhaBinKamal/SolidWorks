// Open designs, their tabs, undo history, autosave and recent files.
import { placedByHand, settleMates } from "../assembly/mates";
import { motionStudy } from "../assembly/motionStudy";
import { numberOperations, propagate } from "../features/featureRefs";
import {
  deleteRecentProject, formatBytes, getDiskStats, internMeshFromItem, loadProjectFromDisk,
  offloadInactiveMeshes, pushHistoryToDisk, recentProjects, restoreSnapshotSync,
  saveProjectToDisk, snapshotDoc,
} from "../files/diskStore";
import { markSheets } from "../sheetMetal/sheetUnroll";
import { isDrawingDoc } from "./currentDocument";
import { blankDocument } from "./documentTemplate";
import {
  $, escape, ico, liveDimPill, modal, modifyDimEl, notice, startupPicker, zoomBox,
} from "./dom";
import { fitSheet2d } from "./drawing/drawingSheet";
import { openModal } from "./panels/propertyManager";
import { closePopups } from "./shell/popups";
import { openTaskPane } from "./shell/taskPane";
import { dismissSize } from "./sketch/typedSize";
import { showStartupPicker } from "./startupPicker";
import { state } from "./state";
import { fit, render } from "./viewport/camera";
import { stopPicking } from "./viewport/picking";
import { errorCount, rebuild } from "./viewport/rebuild";
import { camera, orbit } from "./viewport/scene";

let diskBadgeTimer = null;
export function refreshDiskBadge() {
  clearTimeout(diskBadgeTimer);
  diskBadgeTimer = setTimeout(async () => {
    const btn = $("#disk-btn");
    if (!btn) return;
    const st = await getDiskStats();
    if (!st.available) {
      btn.textContent = "Local Storage";
      return;
    }
    const diskBytes = st.diskMeshBytes || st.usage || 0;
    btn.textContent =
      st.diskMeshes > 0
        ? `Local Disk: ${formatBytes(diskBytes)} (${st.diskMeshes} mesh${st.diskMeshes === 1 ? "" : "es"})`
        : "Local Disk: Active";
  }, 120);
}

// Tabs own document data and history. Only the active tab has a WebGL scene.
const documents = [];
let tabMarkup = "";
const documentBar = $("#document-tabs");
const newKey = () =>
  "doc-" + Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
const iconFor = (type) =>
  ico(
    type === "Drawing"
      ? "DrawingDoc"
      : type === "Assembly"
        ? "AssemblyDoc"
        : "PartDoc",
  );

export function nextName(type) {
  const base = type === "Assembly" ? "Assem" : type;
  let n = 1;
  while (documents.some((t) => t.doc.name === base + n)) n++;
  return base + n;
}

export function renderDocuments() {
  if (state.activeDocument) state.activeDocument.doc = state.doc;
  const html = documents
    .map((t, i) => {
      const name = escape(t.doc.name);
      return `<div class="design-tab ${t === state.activeDocument ? "current" : ""}">
      <button type="button" role="tab" aria-selected="${t === state.activeDocument}" data-design="${i}" title="${name}">${iconFor(t.doc.docType)}<span>${name}</span></button>
      <button type="button" data-close-design="${i}" title="Close ${name}" aria-label="Close ${name}">×</button></div>`;
    })
    .join("");
  if (html === tabMarkup) return;
  tabMarkup = html;
  documentBar.innerHTML = html;
  documentBar
    .querySelector(".current")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function rememberWorkspace() {
  if (!state.activeDocument) return;
  Object.assign(state.activeDocument, {
    doc: state.doc,
    undo: state.undo,
    redo: state.redo,
    sel: state.sel,
    tab: state.tab,
    plane: state.plane,
    planeOffset: state.planeOffset,
    displayStyle: state.displayStyle,
    exploded: state.exploded,
    rollbackIdx: state.rollbackIdx,
    expandedNodes: state.expandedNodes,
    view: state.view,
    viewHistory: state.viewHistory,
    drwCam: state.drwCam,
    zebraMode: state.zebraMode,
    camera: {
      pos: camera.position.clone(),
      target: orbit.target.clone(),
      up: camera.up.clone(),
      zoom: camera.zoom,
      far: camera.far,
    },
  });
}

function useWorkspace(t) {
  motionStudy.close();
  state.activeDocument = t;
  state.doc = t?.doc || blankDocument();
  state.undo = t?.undo || [];
  state.redo = t?.redo || [];
  state.sel = t?.sel ?? -1;
  state.tab =
    t?.tab ||
    (isDrawingDoc()
      ? "Sketch"
      : state.doc.docType === "Assembly"
        ? "Assembly"
        : "Features");
  state.plane = t?.plane || "Front";
  state.planeOffset = t?.planeOffset || 0;
  state.displayStyle = t?.displayStyle || "Shaded With Edges";
  state.exploded = !!t?.exploded;
  state.zebraMode = !!t?.zebraMode;
  state.rollbackIdx = t?.rollbackIdx ?? null;
  state.expandedNodes = t?.expandedNodes || new Set(["root", "sheet1", "sensors"]);
  state.view = t?.view || "Isometric";
  state.viewHistory = t?.viewHistory || [];
  state.drwCam = t?.drwCam || { x: -20, y: -15, w: 460, h: 327 };
  state.drwTool = state.pendingFeature = "";
  state.drwPts = [];
  state.sheetRefs = [];
  state.drwSel = -1;
  state.drwCur = state.drwDragging = state.drwPanning = state.zoomStart = null;
  state.zoomAreaActive = state.selectedPlane = false;
  zoomBox.hidden = startupPicker.hidden = liveDimPill.hidden = true;
  state.mgrTab = "FeatureManager";
  $("#filter input").value = "";
  if (state.activeTaskTab) openTaskPane(state.activeTaskTab);
  closePopups();
  stopPicking();
  dismissSize();
  rebuild();
  if (t?.camera) {
    const pose = t.camera;
    camera.position.copy(pose.pos);
    camera.up.copy(pose.up);
    orbit.target.copy(pose.target);
    camera.zoom = pose.zoom;
    camera.far = pose.far;
    camera.updateProjectionMatrix();
    orbit.update();
    render();
  } else {
    if (isDrawingDoc()) fitSheet2d();
    else fit("Isometric");
    state.viewHistory = [];
  }
  if (!t) showStartupPicker();
}

export function canLeaveDesign() {
  if (state.propOpen || state.inSketchMode || state.sheetLabelDrag || !modifyDimEl.hidden || state.drwPts.length || state.sheetRefs.length) {
    notice("Finish or cancel the active command before changing documents.");
    return false;
  }
  return true;
}

function activateDesign(next) {
  if (!canLeaveDesign()) return false;
  const previous = state.activeDocument;
  rememberWorkspace();
  const isNew = !documents.includes(next);
  if (isNew) documents.push(next);
  try {
    useWorkspace(next);
  } catch (err) {
    if (isNew) documents.splice(documents.indexOf(next), 1);
    useWorkspace(previous);
    throw err;
  }
  autosave();
  return true;
}

export function openDesign(data, options = {}) {
  return activateDesign({ key: newKey(), doc: data, ...options });
}

export async function closeDesign(t) {
  if (!t || !canLeaveDesign()) return;
  closePopups();
  // A long-lived tab may have aged out of the recent list. Refresh it before closing.
  const saved = (t.saved = saveProjectToDisk(t.doc, t.key));
  if (!(await saved)) {
    openModal(
      "Close document",
      `<p>Could not save ${escape(t.doc.name)} in Recent Files. Cancel and use File → Save for a backup, or close and discard these changes.</p>`,
      () => {
        if (saved === t.saved) removeDesign(t);
      },
      { okText: "Discard and close" },
    );
    return;
  }
  if (saved === t.saved && canLeaveDesign()) removeDesign(t);
}

function removeDesign(t) {
  const index = documents.indexOf(t);
  if (index < 0) return;
  documents.splice(index, 1);
  if (state.activeDocument !== t) return renderDocuments();
  const next = documents[index] || documents[index - 1];
  useWorkspace(next || null);
  if (next) autosave();
}

// Migrate the single autosave used by older versions, without displaying it.
const migrated = (async () => {
  let legacy;
  try {
    legacy = localStorage.getItem("cad1");
  } catch {}
  // An empty index means the user deleted the last project.
  if (await recentProjects(null)) return;
  let old;
  try {
    old = JSON.parse(legacy);
  } catch {}
  if (!Array.isArray(old?.items))
    old = await loadProjectFromDisk("active_doc", false);
  if (old) await saveProjectToDisk(old, "active_doc");
})().catch(() => {});

export async function populateRecent(container) {
  await migrated;
  if (state.activeDocument) await state.activeDocument.saved;
  const entries = await recentProjects();
  if (!container?.isConnected) return;
  container.innerHTML = entries.length
    ? ""
    : "<p>No recent files on this device.</p>";
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.recent = entry.key;
    button.innerHTML = `${iconFor(entry.type)}<span>${escape(entry.name)}</span><small>${escape(entry.type)} · ${new Date(entry.savedAt).toLocaleString()}</small>`;
    button.onclick = async () => {
      if (!canLeaveDesign()) return;
      try {
        const opened = documents.find((t) => t.key === entry.key);
        const data = opened ? null : await loadProjectFromDisk(entry.key);
        if (!container?.isConnected || !container.getClientRects().length)
          return;
        if (!opened && !data)
          throw Error("Local copy unavailable. Open the original file.");
        if (modal.open) modal.close();
        if (opened) activateDesign(opened);
        else openDesign(data, { key: entry.key });
      } catch (e) {
        button.textContent = e.message;
      }
    };
    const row = document.createElement("div");
    row.className = "recent-row";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.dataset.deleteRecent = entry.key;
    remove.disabled = documents.some(t => t.key === entry.key);
    remove.textContent = remove.disabled ? "Close tab first" : "Delete";
    remove.title = remove.disabled
      ? "Close the design tab before deleting its local copy"
      : "Delete local copy of " + entry.name;
    remove.onclick = async () => {
      if (!confirm(`Delete “${entry.name}” from this browser? This cannot be undone. Files saved on your device are unchanged.`)) return;
      button.disabled = remove.disabled = true;
      try {
        rememberWorkspace();
        await deleteRecentProject(entry, documents);
        try {
          const key = localStorage.getItem("cad1Key");
          const legacy = !key && JSON.parse(localStorage.getItem("cad1"));
          if (key === entry.key || legacy?.name === entry.name &&
              entries.find(e => e.name === entry.name)?.key === entry.key) {
            localStorage.removeItem("cad1");
            localStorage.removeItem("cad1Key");
          }
        } catch {}
        refreshDiskBadge();
        await populateRecent(container);
      } catch (error) {
        button.disabled = remove.disabled = false;
        const message = document.createElement("p");
        message.textContent = error.message;
        row.after(message);
      }
    };
    row.append(button, remove);
    container.append(row);
  }
}

export function autosave() {
  const current = state.activeDocument;
  if (!current) return;
  current.doc = state.doc;
  renderDocuments();
  // Intern large meshes into deduplicated compact binary TypedArrays on IndexedDB
  for (const it of state.doc.items || []) internMeshFromItem(it);
  const totalFloats = (state.doc.items || []).reduce(
    (sum, f) => sum + (f.positions?.length || 0),
    0,
  );
  // Always persist the full project (including huge assemblies) to local IndexedDB disk
  const project = state.doc;
  const pending = current.saved = saveProjectToDisk(project,current.key);
  pending.then(ok => {
    if (state.activeDocument !== current || state.doc !== project || current.saved !== pending) return;
    state.autosaveFailed = !ok;
    if (ok) {
      offloadInactiveMeshes(project).catch(() => {});
      refreshDiskBadge();
    } else notice("Recent Files unavailable. Use File → Save to keep your changes.");
  });

  // Mirror the last small document for compatibility with existing local projects.
  // large models write only a lightweight disk pointer to localStorage and live on IndexedDB.
  try {
    if (totalFloats > 150000) {
      localStorage.setItem(
        "cad1",
        JSON.stringify({
          _diskBacked: true,
          name: state.doc.name,
          docType: state.doc.docType || "Part",
          savedAt: Date.now(),
        }),
      );
    } else {
      localStorage.setItem(
        "cad1",
        JSON.stringify(state.doc, (_, v) => (ArrayBuffer.isView(v) ? Array.from(v) : v)),
      );
    }
    localStorage.setItem("cad1Key", current.key);
    state.autosaveFailed = false;
  } catch {
    try {
      localStorage.setItem(
        "cad1",
        JSON.stringify({
          _diskBacked: true,
          name: state.doc.name,
          docType: state.doc.docType || "Part",
          savedAt: Date.now(),
        }),
      );
      localStorage.setItem("cad1Key", current.key);
      state.autosaveFailed = false;
    } catch {
      state.autosaveFailed = true;
      notice("Local disk autosave active (IndexedDB). Use File → Save for portable backups.");
    }
  }
}

export function change(fn, zoom = false) {
  const priorDoc = state.doc;
  numberOperations(state.doc);
  markSheets(state.doc);
  const prev = snapshotDoc(state.doc);
  try {
    fn();
    markSheets(state.doc);
    if (state.doc === priorDoc) propagate(state.doc, prev, state.doc.mates?.length ? (d) => settleMates(d, { pinned: placedByHand(prev, d) }) : undefined);
    const known = errorCount();
    rebuild();
    if (errorCount() > known) notice("A feature has a problem. Right-click it in the tree and choose What's Wrong?");
    if (zoom) fit();
    autosave();
    state.undo.push(prev);
    pushHistoryToDisk(prev, state.activeDocument?.key);
    if (state.undo.length > 60) state.undo.shift();
    state.redo = [];
    return true;
  } catch (e) {
    state.doc = restoreSnapshotSync(prev);
    state.sel = -1;
    rebuild();
    notice(
      "Rebuild Error: Cannot apply this feature. Verify sketch geometry or dimensions.",
    );
    console.error(e);
  }
}

export function historyStep(a, b) {
  if (!a.length) return;
  b.push(snapshotDoc(state.doc));
  state.doc = restoreSnapshotSync(a.pop());
  state.sel = -1;
  state.rollbackIdx = null;
  autosave();
  rebuild();
  fit();
}

export function createNewDocument(docType, name, sheetFormat = "A3 (ISO)") {
  const fresh = blankDocument(docType, name || nextName(docType), sheetFormat);
  fresh.units = state.doc.units || "MMGS";
  openDesign(fresh);
}

// Connects the page to the functions above. Called once at startup.
export function wireDocuments() {
  documentBar.onclick = (e) => {
    const button = e.target.closest("button");
    if (!button) return;
    if (button.dataset.closeDesign != null)
      return closeDesign(documents[button.dataset.closeDesign]);
    const next = documents[button.dataset.design];
    if (next && next !== state.activeDocument) activateDesign(next);
  };
}
