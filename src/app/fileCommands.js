// Open, Save As, downloads and files dropped on the workspace.
import * as assembly from "../assembly/assembly";
import { buildStandaloneSvg, sheetFormat } from "../drawing/drawing2d";
import { drawing } from "../drawing/previewSheet";
import { modelMaterial } from "../features/materials";
import { massProperties } from "../features/model";
import { exportDocument } from "../files/exportDocument";
import { importFile } from "../files/importFile";
import { SAVE_FORMATS, UNIT_SCALES } from "../files/saveFormats";
import { openIges } from "../files/importOcct";
import { isNative } from "../files/solidworksImport";
import { legacyXT } from "../files/parasolid";
import { solveSketch } from "../sketch/sketcher";
import { ensureDrawing, isDrawingDoc, line } from "./currentDocument";
import { blankDocument } from "./documentTemplate";
import { canLeaveDesign, change, closeDesign, openDesign } from "./documents";
import { $, canvas, escape, modal, modalForm, notice } from "./dom";
import { fitSheet2d, refreshAllSheets } from "./drawing/drawingSheet";
import { openModal } from "./panels/propertyManager";
import { state } from "./state";
import { fit, render } from "./viewport/camera";
import { model, renderer } from "./viewport/scene";

export function download(data, ext) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  downloadBlob(blob, `${state.doc.name}.${ext}`);
}

export function downloadBlob(blob, fileName) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function captureExportCanvas(captureMode = "auto", source = state.doc) {
  if (isDrawingDoc()) {
    const svgText = buildStandaloneSvg(source);
    const fmt = sheetFormat(source.drawing);
    const scalePx = 5;
    const w = Math.round(fmt.w * scalePx);
    const h = Math.round(fmt.h * scalePx);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    const url = URL.createObjectURL(
      new Blob([svgText], { type: "image/svg+xml;charset=utf-8" }),
    );
    try {
      await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, w, h);
          resolve();
        };
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
    return c;
  }

  if (captureMode === "sheet") {
    return drawing(renderer, model, state.doc.name, {
      material: modelMaterial(state.doc),
      units: state.doc.units,
      customProps: state.doc.customProps,
    });
  }

  // Current 3D Graphics Area with SolidWorks studio background composited behind WebGL canvas
  render();
  const c = document.createElement("canvas");
  c.width = Math.max(canvas.width, 640);
  c.height = Math.max(canvas.height, 400);
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  if (state.sceneName === "Dark Gradient") {
    grad.addColorStop(0, "#273242");
    grad.addColorStop(1, "#677a94");
  } else if (state.sceneName === "Plain White") {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(1, "#ffffff");
  } else {
    grad.addColorStop(0, "#9fb4d1");
    grad.addColorStop(0.35, "#d2dfee");
    grad.addColorStop(1, "#ffffff");
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

export function openSaveAsDialog(initialFormatId) {
  const defaultFmt =
    initialFormatId || (state.doc.docType === "Drawing" ? "dxf" : "step");
  const docUnitKey =
    state.doc.units === "IPS"
      ? "in"
      : state.doc.units === "CGS"
        ? "cm"
        : state.doc.units === "MKS"
          ? "m"
          : "mm";

  const categories = [...new Set(SAVE_FORMATS.map((f) => f.category))];
  const optionsHtml = categories
    .map((cat) => {
      const items = SAVE_FORMATS.filter((f) => f.category === cat);
      return `<optgroup label="${escape(cat)}">${items
        .map(
          (f) =>
            `<option value="${f.id}" ${f.id === defaultFmt ? "selected" : ""}>${escape(f.label)}</option>`,
        )
        .join("")}</optgroup>`;
    })
    .join("");

  const quickPicks = isDrawingDoc()
    ? ["dxf", "pdf", "svg", "png", "jpg", "tif", "bmp", "html", "scadweb"]
    : [
        "step",
        "step203",
        "x_t",
        "iges",
        "sat",
        "stl",
        "3mf",
        "obj",
        "glb",
        "dxf",
        "pdf",
        "png",
        "scadweb",
      ];

  const chipLabel = (f) =>
    f.id === "step"
      ? ".STEP 214"
      : f.id === "step203"
        ? ".STEP 203"
        : `.${f.ext}`;

  const bodyHtml = `
    <div class="saveas-wrap">
      <div class="saveas-chips" id="sa-chips">
        ${quickPicks
          .map((id) => {
            const f = SAVE_FORMATS.find((x) => x.id === id);
            return f
              ? `<button type="button" class="saveas-chip ${id === defaultFmt ? "active" : ""}" data-sa-fmt="${id}" title="${escape(f.label)}">${escape(chipLabel(f))}</button>`
              : "";
          })
          .join("")}
      </div>
      <div class="saveas-grid">
        <label for="sa-name">File name:</label>
        <input id="sa-name" name="fileName" type="text" required value="${escape(state.doc.name)}" autocomplete="off" />
        <label for="sa-type">Save as type:</label>
        <select id="sa-type" name="formatId">${optionsHtml}</select>
      </div>
      <div class="saveas-preview">
        <span>Output file:</span>
        <code id="sa-out-name">${escape(state.doc.name)}.${escape((SAVE_FORMATS.find((f) => f.id === defaultFmt) || SAVE_FORMATS[0]).ext)}</code>
      </div>
      <div class="saveas-desc" id="sa-desc"></div>
      <div style="font-size:10.5px;color:#27466b;background:#eef5fd;border:1px solid #b9d0ea;border-radius:3px;padding:5px 8px;line-height:1.4">
        <b>Windows SOLIDWORKS Tip:</b> Use <b>STEP AP214 (.STEP)</b>, <b>IGES (.IGS)</b>, <b>ACIS (.SAT)</b>, <b>STL</b>, <b>3MF</b>, <b>OBJ</b>, or <b>DXF</b> to open directly in desktop SOLIDWORKS. Use <b>.scadweb</b> to save full parametric sketches &amp; feature history for this web workspace.
      </div>
      <div class="saveas-opts" id="sa-opts">
        <div class="saveas-opts-title">Export Options</div>
        <div class="saveas-opt-row" id="sa-opt-round">
          <label><input name="restore" type="checkbox" checked /> Restore circular faces from older web exports</label>
        </div>
        <div class="saveas-opt-row" id="sa-opt-binary">
          <span>File encoding</span>
          <select name="binary">
            <option value="binary" selected>Binary (Compact, Recommended)</option>
            <option value="ascii">ASCII (Plain Text)</option>
          </select>
        </div>
        <div class="saveas-opt-row" id="sa-opt-units">
          <span>Output coordinate units</span>
          <select name="unit">
            ${Object.entries(UNIT_SCALES)
              .map(
                ([k, v]) =>
                  `<option value="${k}" ${k === docUnitKey ? "selected" : ""}>${escape(v.label)}</option>`,
              )
              .join("")}
          </select>
        </div>
        <div class="saveas-opt-row" id="sa-opt-capture">
          <span>Export view source</span>
          <select name="capture">
            <option value="viewport" selected>${isDrawingDoc() ? "2D Engineering Drawing Sheet" : "Current 3D Graphics Area"}</option>
            ${!isDrawingDoc() ? '<option value="sheet">4-View Engineering Drawing Sheet (A3)</option>' : ""}
          </select>
        </div>
      </div>
    </div>`;

  openModal(
    "Save As — SOLIDWORKS 2014",
    bodyHtml,
    (frm) => {
      const fileName = frm.elements.fileName.value.trim() || state.doc.name;
      const formatId = frm.elements.formatId.value;
      const unit = frm.elements.unit?.value || docUnitKey;
      const binary = (frm.elements.binary?.value || "binary") === "binary";
      const capture = frm.elements.capture?.value || "viewport";
      const fmtMeta = SAVE_FORMATS.find((f) => f.id === formatId);
      const meshes = model.children.filter((o) => o.isMesh);
      const massInfo = meshes.length ? massProperties(meshes, state.doc.material) : null;

      notice(`Exporting ${fileName}.${fmtMeta?.ext || formatId}...`);
      if (isDrawingDoc()) refreshAllSheets();
      exportDocument({
        formatId,
        fileName,
        doc: state.doc,
        meshes,
        options: { unit, binary, capture, restore: frm.elements.restore.checked },
        captureCanvas: captureExportCanvas,
        massInfo,
      })
        .then(({ fileName: outName, blob }) => {
          downloadBlob(blob, outName);
          notice(`Saved ${outName} (${fmtMeta?.label || formatId})`);
        })
        .catch((err) => {
          if (err.name === "AbortError") return notice("Export cancelled.");
          notice(`Save As failed: ${err.message || err}`);
          openModal(
            "SOLIDWORKS Save As",
            `<p>${escape(err.message || String(err))}</p>`,
            null,
            { cancelText: "" },
          );
        });
    },
    { okText: "Save", cancelText: "Cancel", wide: true },
  );

  const nameEl = $("#sa-name");
  const typeEl = $("#sa-type");
  const outEl = $("#sa-out-name");
  const descEl = $("#sa-desc");
  const optsBox = $("#sa-opts");
  const optBin = $("#sa-opt-binary");
  const optUnit = $("#sa-opt-units");
  const optCap = $("#sa-opt-capture");

  const syncSaveAsUi = () => {
    const fmt = SAVE_FORMATS.find((f) => f.id === typeEl.value) || SAVE_FORMATS[0];
    const cleanBase =
      nameEl.value.trim().replace(/\.[^./\\]+$/, "") || state.doc.name || "Part1";
    outEl.textContent = `${cleanBase}.${fmt.ext}`;
    descEl.textContent = fmt.desc;
    const hasBin = fmt.options.includes("binary");
    const hasUnit = fmt.options.includes("units");
    const hasCap = fmt.options.includes("capture");
    optBin.style.display = hasBin ? "flex" : "none";
    optUnit.style.display = hasUnit ? "flex" : "none";
    optCap.style.display = hasCap ? "flex" : "none";
    const canRepair = legacyXT(state.doc) && ["x_t", "step", "step203"].includes(fmt.id);
    $("#sa-opt-round").style.display = canRepair ? "flex" : "none";
    if (canRepair) descEl.textContent = "This older web export stores curves as facets. The repair estimates circular dimensions from the rim points. Check the dimensions before manufacturing. Clear the box to keep the facets.";
    optsBox.style.display = canRepair || hasBin || hasUnit || hasCap ? "flex" : "none";
    modalForm.querySelectorAll("[data-sa-fmt]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.saFmt === fmt.id);
    });
  };

  typeEl.onchange = syncSaveAsUi;
  nameEl.oninput = () => {
    if (!isDrawingDoc() && /\.x_t$/i.test(nameEl.value.trim())) typeEl.value = "x_t";
    syncSaveAsUi();
  };
  modalForm.querySelectorAll("[data-sa-fmt]").forEach((btn) => {
    btn.onclick = () => {
      typeEl.value = btn.dataset.saFmt;
      syncSaveAsUi();
    };
  });
  syncSaveAsUi();
}

function insertBodies(source) {
  if (state.doc.docType === "Assembly") return void assembly.insertComponent(state.doc, source);
  for (const body of source.items || []) {
    if (!line(body) && !body.physicalMaterial && source.material)
      body.physicalMaterial = source.material;
    state.doc.items.push(body);
  }
}

const isAssemblyFile = (f) => /\.(sldasm|asmdot)$/i.test(f.name);
// Files that SOLIDWORKS and macOS keep beside the real ones.
const isLeftover = (f) => /^(~\$|\._|\.DS_Store)/.test(f.name);

// An assembly is opened, but some of its parts are in files that were not
// selected. Browsers cannot look for them, so the user picks them.
function askForParts(asm, files, res, opened) {
  const names = res.missing.slice(0, 6).join(", ") + (res.missing.length > 6 ? ` and ${res.missing.length - 6} more` : "");
  openModal(
    "Find Missing Parts",
    `<p>${escape(asm.name)} uses files that were not selected: ${escape(names)}.</p>
     <p>Choose them, or choose the folder that holds the assembly. Nothing is uploaded.</p>
     ${opened ? "" : "<p>None of its parts can be shown without them. If you do not have them, save the assembly as STEP (.step) in SOLIDWORKS.</p>"}
     ${opened && res.warning ? `<details><summary>Details</summary><p>${escape(res.warning)}</p></details>` : ""}
     <div class="find-parts"><button type="button" data-find="files">Choose files…</button> <button type="button" data-find="folder">Choose folder…</button></div>`,
    null,
    { okText: opened ? "Leave them out" : "Cancel", cancelText: "" },
  );
  modalForm.querySelectorAll("[data-find]").forEach((button) => {
    button.onclick = () => {
      const input = document.createElement("input");
      input.type = "file";
      input.multiple = true;
      input.webkitdirectory = button.dataset.find === "folder";
      input.onchange = async () => {
        modal.close();
        const more = Array.from(input.files).filter((f) => isNative(f.name) && !isLeftover(f) && !(f.name === asm.name && f.size === asm.size));
        // The complete assembly takes the place of the incomplete one.
        if (await handleImportFile([asm, ...files.filter((f) => f !== asm), ...more], "Open", { top: true }))
          if (opened && state.activeDocument !== opened) closeDesign(opened);
      };
      input.click();
    };
  });
}

// Files in dropped folders, with their paths inside the folder.
async function droppedFiles(transfer) {
  const entries = Array.from(transfer.items || [], (i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return Array.from(transfer.files);
  const found = [];
  const walk = async (entry) => {
    if (found.length > 5000) return;
    if (entry.isFile) {
      const file = await new Promise((done, fail) => entry.file(done, fail));
      if (isLeftover(file) || !isNative(file.name)) return;
      file.path = entry.fullPath.slice(1);
      return found.push(file);
    }
    const reader = entry.createReader();
    for (let batch; (batch = await new Promise((done, fail) => reader.readEntries(done, fail))).length; )
      for (const child of batch) await walk(child);
  };
  for (const entry of entries) await walk(entry);
  return found;
}

// Returns true once a document has been opened.
async function handleImportFile(selection, mode = "Open", { top = false } = {}) {
  let files = Array.from(selection || []);
  if (files.length > 1) files = files.filter((f) => !isLeftover(f));
  const assembly = top ? files[0] : files.find(isAssemblyFile);
  // Drawings picked along with an assembly open in their own tabs.
  const drawings = assembly && !top ? files.filter((f) => /\.(slddrw|drwdot)$/i.test(f.name)) : [];
  if (drawings.length) {
    const opened = await handleImportFile(files.filter((f) => !drawings.includes(f)), mode);
    await modalClosed();
    for (const f of drawings) {
      await handleImportFile([f], mode);
      await modalClosed();
    }
    return opened;
  }
  const file = assembly || files[0];
  if (!file || !canLeaveDesign()) return;
  // Keep assembly dependencies together. Independent documents open in their own tabs.
  if (
    files.length > 1 &&
    !top &&
    (!assembly || files.every(isAssemblyFile))
  ) {
    for (const f of files) {
      await handleImportFile([f], mode);
      await modalClosed();
    }
    return true;
  }
  const destination = state.activeDocument;
  function receive(project, options) {
    if (mode === "Open") return openDesign(project, options);
    if (!destination || destination !== state.activeDocument || !canLeaveDesign())
      throw Error("Return to the original design to insert this part.");
    return change(() => {
      if (isDrawingDoc() && project.drawing?.entities?.length)
        ensureDrawing().entities.push(...project.drawing.entities);
      else {
        if (isDrawingDoc()) {
          state.doc.docType = "Part";
          state.tab = "Features";
        }
        state.sel = state.doc.items.length;
        insertBodies(project);
      }
    }, true);
  }
  const isOcct = /\.(ige?s|ste?p|bre?p)$/i.test(file.name);
  try {
    // 1. Prefer OpenCascade WASM B-Rep kernel for STEP, IGES, and BREP models
    if (isOcct) {
      try {
        const v = await openIges(file);
        if (v === null) return; // user cancelled
        if (v && Array.isArray(v.items) && v.items.length) {
          if (!receive({ ...blankDocument(), ...v })) return;
          notice(
            `Opened ${file.name} via OpenCascade B-Rep kernel (${v.items.length} solid${v.items.length > 1 ? "s" : ""})`,
          );
          return;
        }
      } catch {
        // Fall through to pure-JS STEP/IGES parser (handles faceted STEP & 2D IGES curves)
      }
    }

    // 2. Full SolidWorks 2014 multi-format reader (SLDPRT/SLDASM/SLDDRW, STEP, IGES, X_T, SAT, VDA, STL, 3MF, AMF, VRML, OBJ, PLY, GLB/GLTF, DAE, USDZ, FBX, OFF, XYZ, DXF, SVG)
    const res = await importFile(file, files, { top });
    if (res.kind === "document") {
      const v = res.doc;
      if (res.missing?.length && !v.items.length) return void askForParts(file, files, res, null);
      const success = receive({ ...blankDocument(), ...v });
      if (!success)
        throw Error(
          "Could not display this document. Your previous model is still open.",
        );
      if (mode !== "Open" && isDrawingDoc()) fitSheet2d();
      notice(res.summary);
      const storageWarning = state.autosaveFailed
        ? "Browser autosave is unavailable for this model. Use File → Save to download a .scadweb project before closing."
        : "";
      const warning = [res.warning, storageWarning].filter(Boolean).join(" ");
      if (res.missing?.length && mode === "Open") askForParts(file, files, { ...res, warning }, state.activeDocument);
      else if (warning)
        openModal(
          (res.format || "SOLIDWORKS") + " Import",
          `<p>${escape(warning)}</p>`,
          null,
          { cancelText: "" },
        );
      return true;
    }

    if (res.kind === "mesh") {
      const importedFeat = {
        type: "Imported",
        name: `${res.format}-${res.name}`,
        format: res.format,
        positions: res.positions,
        scale: 1,
      };
      const project = blankDocument("Part", res.name);
      project.customProps.Description = `Imported ${res.format} Solid`;
      project.customProps.PartNo = res.name;
      project.items.push(importedFeat);
      if (receive(project, { sel: 0 })) notice(res.summary);
      return;
    }

    if (res.kind === "2d") {
      if (isDrawingDoc()) {
        const project = blankDocument("Drawing", res.name);
        project.drawing.entities = [...res.drawingEnts];
        if (receive(project)) fitSheet2d();
      } else {
        const sk = {
          type: "Sketch",
          name: `Sketch-${res.name}`,
          plane: "Front",
          entities: res.sketchEnts,
          dimensions: [],
          relations: [],
        };
        solveSketch(sk);
        const project = blankDocument("Part", res.name);
        project.items.push(sk);
        project.customProps.Description = `Imported ${res.format} Sketch`;
        project.customProps.PartNo = res.name;
        if (receive(project, { sel: 0, tab: "Sketch" })) fit("Front");
      }
      notice(res.summary);
    }
  } catch (err) {
    if (err.name === "AbortError") return notice("Open cancelled.");
    const msg = err?.message || "Unable to read the selected CAD file.";
    notice(msg);
    openModal("SOLIDWORKS File Open", `<p>${escape(msg)}</p>`, null, {
      cancelText: "",
    });
  }
}

function modalClosed() {
  if (modal.open)
    return new Promise((resolve) => modal.addEventListener("close", resolve, { once: true }));
}

// Drag-and-drop CAD / Drawing file opening onto the workspace
let dragDepth = 0;
const dropOverlay = $("#drop-overlay");

// Connects the page to the functions above. Called once at startup.
export function wireFileCommands() {
  $("#file").onchange = async (e) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    const mode = input.dataset.mode || "Open";
    input.dataset.mode = "Open";
    if (files.length) await handleImportFile(files, mode);
    input.value = "";
  };
  window.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth++;
    dropOverlay.hidden = false;
  });
  window.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  window.addEventListener("drop", async (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    const files = await droppedFiles(e.dataTransfer);
    if (files.length) await handleImportFile(files, "Open");
    else notice("The folder holds no SOLIDWORKS files.");
  });
}
