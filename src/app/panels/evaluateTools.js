// Evaluate commands that inspect the whole model: curvature, interference, check and performance.
import * as T from "three";
import {
  buildCurvatureAnalysisOverlay, checkGeometry, evaluateInterference,
} from "../../evaluate/bodyChecks";
import { activeUnit, fmtLen } from "../currentDocument";
import { escape, notice } from "../dom";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { render } from "../viewport/camera";
import { clearEvalOverlay } from "../viewport/evaluationOverlays";
import { evalGroup, model } from "../viewport/scene";
import { openModal } from "./propertyManager";

// Evaluate > Curvature: colors the bodies, or clears the colors.
export function toggleCurvature() {
  const targetMeshes = model.children.filter((o) => o.isMesh);
  if (!targetMeshes.length)
    return notice("Create or show a 3D solid or surface body for Curvature Analysis");
  if (state.evalMode === "curvature") {
    clearEvalOverlay();
    render();
    ui();
    return notice("Curvature Analysis disabled");
  }
  clearEvalOverlay();
  const { group, stats } = buildCurvatureAnalysisOverlay(targetMeshes);
  evalGroup.add(group);
  state.evalMode = "curvature";
  render();
  ui();
  notice(
    `Curvature Analysis active — Min Radius: ${stats.minRadius ? fmtLen(stats.minRadius) + " " + activeUnit().len : "Flat (∞)"} · Navy = Flat, Blue → Green → Yellow → Red = Tightest Curvature (click Curvature again to clear)`,
  );
  return;
}

// Evaluate > Interference Detection.
export function detectInterference() {
  if (state.evalMode === "interference") {
    clearEvalOverlay();
    render();
    ui();
    return notice("Interference highlights cleared");
  }
  const solidMeshes = model.children.filter(
    (o) => o.isMesh && !o.geometry?.userData?.surface,
  );
  if (solidMeshes.length < 2) {
    return openModal(
      "Interference Detection",
      `<p>At least <b>2 visible solid bodies</b> are required to evaluate interference.</p>`,
      null,
      { okText: "Close", cancelText: "" },
    );
  }
  clearEvalOverlay();
  const found = evaluateInterference(solidMeshes, state.doc.items, { contact: true });
  const hits = found.filter((h) => h.geometry), touching = found.filter((h) => !h.geometry);
  const checkedPairs = (solidMeshes.length * (solidMeshes.length - 1)) / 2;
  if (hits.length) {
    const redMat = new T.MeshPhongMaterial({
      color: 0xe61919,
      emissive: 0x660808,
      transparent: true,
      opacity: 0.78,
      side: T.DoubleSide,
      depthTest: false,
    });
    for (const hit of hits) {
      const m = new T.Mesh(hit.geometry, redMat.clone());
      m.renderOrder = 80;
      evalGroup.add(m);
    }
    redMat.dispose();
    state.evalMode = "interference";
    render();
    ui();
  }
  const u = activeUnit();
  const vScale = Math.pow(u.factor, 3);
  const rows = hits.length
    ? hits
        .map(
          (hit, idx) =>
            `<tr><td>Interference ${idx + 1}</td><td><b>${escape(hit.nameA)} ∩ ${escape(hit.nameB)}</b></td><td style="color:#c91818;font-weight:bold">${(hit.volumeMm3 * vScale).toFixed(2)} ${u.len}³</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="3" style="color:#1b7e34;font-weight:bold;text-align:center">✓ No Interferences Found (${checkedPairs} body pair${checkedPairs === 1 ? "" : "s"} checked)</td></tr>`;
  return openModal(
    "Interference Detection",
    `<p style="margin:0 0 8px;font-size:11.5px">Checked <b>${solidMeshes.length}</b> solid bodies (${checkedPairs} pair${checkedPairs === 1 ? "" : "s"}).${hits.length ? " Interfering volumes are highlighted in <b>bright red</b> in the viewport." : ""}</p>
         <table class="mp-table">
           <tr><th>#</th><th>Interfering Bodies</th><th>Overlap Volume</th></tr>
           ${rows}
         </table>${touching.length ? `<details><summary>Coincident faces (${touching.length}). These touch without overlapping.</summary>${touching.map((h) => `<div>${escape(h.nameA)} and ${escape(h.nameB)}</div>`).join("")}</details>` : ""}`,
    null,
    { okText: "Close", cancelText: "" },
  );
}

// Evaluate > Check: open edges and broken faces of each body.
export function checkBodies() {
  const solidMeshes = model.children.filter(
    (o) => o.isMesh && !o.geometry?.userData?.surface,
  );
  if (!solidMeshes.length)
    return notice("Create or show a 3D solid body before running Check");
  const reports = checkGeometry(solidMeshes, state.doc.items);
  const allValid = reports.every((r) => r.valid);
  const rows = reports
    .map(
      (r) =>
        `<tr>
              <td><b>${escape(r.name)}</b></td>
              <td style="color:${r.valid ? "#1b7e34" : "#b85c00"};font-weight:bold">${r.valid ? "✓ Valid Solid" : "⚠ Open / Check"}</td>
              <td>${r.triangles.toLocaleString()}</td>
              <td>${r.openEdges}</td>
              <td>${r.nonManifoldEdges}</td>
              <td>${r.degenerateFaces}</td>
              <td>${fmtLen(r.minEdge)} ${activeUnit().len}</td>
            </tr>`,
    )
    .join("");
  return openModal(
    "Check Entity — Geometry Analysis",
    `<p style="margin:0 0 8px;font-size:11.5px;color:${allValid ? "#1b7e34" : "#9c4a00"}"><b>${allValid ? "✓ All solid bodies succeeded geometry check (0 invalid faces, 0 open edges)." : "⚠ Some bodies have open edges or degenerate facets — inspect table below."}</b></p>
         <table class="mp-table">
           <tr><th>Body</th><th>Status</th><th>Faces</th><th>Open Edges</th><th>Non-Manifold</th><th>Degenerate</th><th>Min Edge</th></tr>
           ${rows}
         </table>`,
    null,
    { okText: "Close", cancelText: "" },
  );
}

// Evaluate > Performance Evaluation: rebuild time of each body.
export function showPerformance() {
  const sorted = [...state.rebuildTimings].sort((a, b) => b.ms - a.ms);
  const totalTris = sorted.reduce((s, r) => s + r.triangles, 0);
  const totalVerts = sorted.reduce((s, r) => s + r.vertices, 0);
  const rows = sorted.length
    ? sorted
        .map((r) => {
          const pct = state.totalRebuildMs > 0 ? (r.ms / state.totalRebuildMs) * 100 : 0;
          return `<tr><td><b>${escape(r.name)}</b></td><td>${escape(r.type)}</td><td>${r.ms.toFixed(2)} ms</td><td>${pct.toFixed(1)}%</td><td>${r.triangles.toLocaleString()}</td></tr>`;
        })
        .join("")
    : `<tr><td colspan="5" style="text-align:center">No features in model.</td></tr>`;
  return openModal(
    "Performance Evaluation — Feature Statistics",
    `<div style="display:flex;gap:14px;margin-bottom:8px;font-size:11.5px;background:#eef4fb;border:1px solid #c2d4ea;padding:6px 10px;border-radius:3px">
           <span>Total Rebuild Time: <b>${state.totalRebuildMs.toFixed(2)} ms</b></span>
           <span>Bodies / Features: <b>${sorted.length}</b></span>
           <span>Graphics Triangles: <b>${totalTris.toLocaleString()}</b></span>
           <span>Vertices: <b>${totalVerts.toLocaleString()}</b></span>
         </div>
         <table class="mp-table">
           <tr><th>Feature</th><th>Type</th><th>Rebuild Time</th><th>% Time</th><th>Triangles</th></tr>
           ${rows}
         </table>`,
    null,
    { okText: "Close", cancelText: "" },
  );
}
