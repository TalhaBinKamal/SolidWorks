// Menu bar popovers, local storage window, units and tags.
import {
  clearHistoryOnDisk, clearUnusedDiskMeshes, formatBytes, getDiskStats, offloadInactiveMeshes,
} from "../../files/diskStore";
import { activeUnit } from "../currentDocument";
import { UNITS } from "../documentTemplate";
import { autosave, refreshDiskBadge } from "../documents";
import { $, escape, ico, modal, notice, sBar, viewSelector } from "../dom";
import { refreshSensors } from "../panels/measureTools";
import { openModal } from "../panels/propertyManager";
import { state } from "../state";
import { ui } from "./refresh";

export function closePopups() {
  viewSelector.hidden = true;
  $("#menu")?.remove();
  $("#ctx-menu")?.remove();
  sBar.hidden = true;
}

export function openMenuPopover(items, anchorRect, alignRight = false) {
  closePopups();
  const el = document.createElement("div");
  el.id = "menu";
  el.innerHTML = items
    .map((entry) => {
      if (entry === "|") return "<hr/>";
      if (typeof entry === "object") {
        return `<button type="button" data-pop-fn="${entry.id}">${entry.icon ? ico(entry.icon) : ""}<span>${escape(entry.label)}</span></button>`;
      }
      const [n, iconOverride] = entry.split(":");
      return `<button type="button" data-act="${escape(n)}">${ico(iconOverride || n)}<span>${escape(n)}</span></button>`;
    })
    .join("");
  document.body.append(el);
  const x = alignRight ? anchorRect.right - el.offsetWidth : anchorRect.left;
  const maxX = window.innerWidth - el.offsetWidth - 6;
  const maxY = window.innerHeight - el.offsetHeight - 6;
  const y = anchorRect.bottom <= maxY ? anchorRect.bottom : anchorRect.top - el.offsetHeight;
  el.style.left = Math.max(6, Math.min(maxX, x)) + "px";
  el.style.top = Math.max(6, Math.min(maxY, y)) + "px";
  return el;
}

async function openLocalDiskDialog() {
  const st = await getDiskStats();
  const body = `
    <div style="font-size:11.5px;line-height:1.6;min-width:340px">
      <div style="display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:6px 8px;background:#f4f7fb;border:1px solid #c5d4e6;margin-bottom:8px">
        <span>Storage Engine</span><b>${st.available ? "IndexedDB (Device Local Disk)" : "Unavailable"}</b>
        <span>Persistent Storage</span><b>${st.persistent ? "Granted (Protected)" : "Standard Browser Quota"}</b>
        <span>Deduplicated Meshes on Disk</span><b>${st.diskMeshes} (${formatBytes(st.diskMeshBytes)})</b>
        <span>Active Mesh RAM Cache</span><b>${st.ramMeshCount} (${formatBytes(st.ramBytes)})</b>
        <span>Disk Undo Snapshots</span><b>${st.historyCount}</b>
        ${st.quota ? `<span>Device Browser Storage</span><b>${formatBytes(st.usage)} / ${formatBytes(st.quota)}</b>` : ""}
      </div>
      <p style="margin:0 0 8px;color:#3d536c">Large imported meshes, autosaves, and undo history are stored directly on your device's local disk (IndexedDB) instead of duplicating full copies in RAM. Hidden parts are automatically offloaded from RAM and reloaded on demand.</p>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button type="button" id="ld-offload" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Offload Hidden Parts to Disk</button>
        <button type="button" id="ld-prune" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Prune Unused Disk Meshes</button>
        <button type="button" id="ld-clear" style="padding:4px 9px;border:1px solid #8ea6c1;background:linear-gradient(#fff,#dce6f4);border-radius:2px;cursor:pointer">Clear Undo Cache</button>
      </div>
    </div>`;
  openModal("Local Disk Storage (IndexedDB)", body, null, false);
  const offBtn = $("#ld-offload");
  if (offBtn) {
    offBtn.onclick = async () => {
      const freed = await offloadInactiveMeshes(state.doc);
      refreshDiskBadge();
      notice(
        freed > 0
          ? `Offloaded ${formatBytes(freed)} of hidden mesh buffers from RAM to local disk.`
          : "All hidden parts are already offloaded to local disk.",
      );
      modal.close();
    };
  }
  const pruneBtn = $("#ld-prune");
  if (pruneBtn) {
    pruneBtn.onclick = async () => {
      const removed = await clearUnusedDiskMeshes(state.doc);
      refreshDiskBadge();
      notice(`Removed ${removed} unused mesh buffer${removed === 1 ? "" : "s"} from local disk.`);
      modal.close();
    };
  }
  const clearBtn = $("#ld-clear");
  if (clearBtn) {
    clearBtn.onclick = async () => {
      await clearHistoryOnDisk();
      refreshDiskBadge();
      notice("Cleared cached undo snapshots. Recent Files are preserved.");
      modal.close();
    };
  }
}

// Connects the page to the functions above. Called once at startup.
export function wirePopups() {
  if ($("#disk-btn")) $("#disk-btn").onclick = () => openLocalDiskDialog();

  $("#unit-btn").onclick = (e) => {
    e.stopPropagation();
    if(state.propOpen)return notice("Finish the command before changing document units.");
    const rect = $("#unit-btn").getBoundingClientRect();
    const pop = openMenuPopover(
      Object.keys(UNITS).map((k) => ({
        id: k,
        label:
          (state.doc.units === k ? "● " : "   ") +
          k +
          ` (${UNITS[k].len}, ${UNITS[k].mass}, s)`,
      })),
      rect,
      true,
    );
    pop.querySelectorAll("[data-pop-fn]").forEach((b) => {
      b.onclick = () => {
        state.doc.units = b.dataset.popFn;
        state.measuring?.setUnit(activeUnit());
        refreshSensors();
        autosave();
        pop.remove();
        ui();
        notice(`Document unit system set to ${state.doc.units}`);
      };
    });
  };

  $("#tags-btn").onclick = () => {
    notice(
      `Tags: ${state.doc.docType}, ${state.doc.material}, ${state.doc.units}, ${state.doc.items.length} features`,
    );
  };
}
