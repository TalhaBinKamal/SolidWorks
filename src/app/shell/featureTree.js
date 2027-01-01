// FeatureManager design tree, its flyout copy and the rollback bar.
import { bodyLabel } from "../../features/bodyNames";
import * as assembly from "../../assembly/assembly";
import { sheetName, sheetsOf } from "../../drawing/drawingSheets";
import { isBodyFeature } from "../../features/bodyFeatures";
import { activeConfiguration } from "../../features/configurations";
import { inputSketches } from "../../features/featureLinks";
import { getMaterial } from "../../features/materials";
import { isSurface, specialtyCommands } from "../../features/workshop";
import { foldName } from "../../sheetMetal/sheetCommands";
import { cornerName } from "../../sheetMetal/sheetFeaturePanels";
import { weldName } from "../../weldments/welds";
import { activeUnit, ensureDrawing, fmtLen, isDrawingDoc, line } from "../currentDocument";
import { $, escape, flyoutTree, ico, notice } from "../dom";
import { selectedMaterial } from "../panels/materials";
import { state } from "../state";
import { render } from "../viewport/camera";
import { rebuild } from "../viewport/rebuild";
import { rebuildHelpers } from "../viewport/referenceGeometry";

function featureIconName(f) {
  if (specialtyCommands.has(f.command)) return f.command;
  if (line(f)) return "SketchNode";
  if (f.type === "Imported") return "Imported";
  if (f.revolve) return "Revolved Boss/Base";
  if (f.type === "Rib") return "Rib";
  if (f.type === "Cylinder") return "Cylinder";
  if (f.type === "Sphere") return "Sphere";
  if (f.ops?.some((o) => o.cut)) return "Extruded Cut";
  return "Extruded Boss/Base";
}

export function tree() {
  if (!state.activeDocument) {
    $("#tree").textContent = "";
    return;
  }
  const q = $("#filter input").value.toLowerCase().trim();
  $("#filter-clear").hidden = !q;

  if (isDrawingDoc()) {
    const drw = ensureDrawing();
    const row2d = (label, iconName, actName, { cls = "", indent = 0, twisty = "", twistyId = "" } = {}) =>
      `<div class="tree-row ${cls} ${indent ? "indent-" + indent : ""}">
        ${twistyId ? `<button type="button" class="twisty" data-twisty="${twistyId}">${twisty}</button>` : `<span class="twisty">${twisty}</span>`}
        <button type="button" class="tree-btn" data-act="${escape(actName)}">${ico(iconName)}<span>${escape(label)}</span></button>
      </div>`;
    const rootOpen = state.expandedNodes.has("root");
    const sheetOpen = state.expandedNodes.has("sheet1");
    let html = row2d(`${state.doc.name}.SLDDRW`, "DrawingDoc", "Rename", {
      cls: "root",
      twisty: rootOpen ? "▾" : "▸",
      twistyId: "root",
    });
    if (rootOpen) {
      html += row2d("Annotations", "Folder", "Annotation", { indent: 1 });
      const at = drw.active || 0, all = sheetsOf(drw);
      const others = (from, to) => all.slice(from, to).map((s, k) => row2d(`${sheetName(drw, from + k)} (${s.format})`, "Sheet Format", "sheet:" + (from + k), { indent: 1 })).join("");
      html += others(0, at);
      html += row2d(`${sheetName(drw, at)} (${drw.format})`, "Sheet Format", "Sheet Format", {
        indent: 1,
        twisty: sheetOpen ? "▾" : "▸",
        twistyId: "sheet1",
      });
      if (sheetOpen) {
        html += row2d("Sheet Format1 (Title Block)", "FileProperties", "Sheet Format", {
          indent: 2,
        });
        (drw.entities || []).forEach((e, i) => {
          const nm = e.name || `${e.type}${i + 1}`;
          if (q && !nm.toLowerCase().includes(q)) return;
          html += row2d(nm, e.type === "Dimension" ? "Smart Dimension" : e.type, "ent" + i, {
            indent: 2,
            cls: state.drwSel === i ? "active" : "",
          });
        });
      }
      html += others(at + 1);
    }
    $("#tree").innerHTML = html;
    return;
  }

  const limit = state.rollbackIdx === null ? state.doc.items.length : state.rollbackIdx;

  const makeRow = (
    label,
    iconName,
    actName,
    {
      cls = "",
      indent = 0,
      twisty = "",
      twistyId = "",
      dpIndex = -1,
      hoverP = "",
      feature = "",
      title = "",
    } = {},
  ) => {
    const f = dpIndex >= 0 ? state.doc.items[dpIndex] : null;
    const dpHtml =
      state.displayPaneOpen && f
        ? `<div class="tree-dp">
            <button type="button" data-dp-hide="${dpIndex}" title="Hide/Show">${f.hidden ? "○" : "👁"}</button>
            <button type="button" data-dp-wire="${dpIndex}" title="Display Mode">${f.displayStyle === "Wireframe" ? "◇" : "◼"}</button>
            <button type="button" data-dp-col="${dpIndex}" title="Appearance"><span class="swatch" style="background:${f.color || getMaterial(f.physicalMaterial || state.doc.material).color}"></span></button>
            <button type="button" data-dp-trans="${dpIndex}" title="Transparency">${f.transparent ? "◌" : "●"}</button>
          </div>`
        : "";
    return `<div class="tree-row ${cls} ${indent ? "indent-" + indent : ""}" ${hoverP ? `data-hover-plane="${hoverP}"` : ""} ${dpIndex >= 0 ? `data-item-idx="${dpIndex}"` : ""} ${feature ? `data-feature="${feature}"` : ""} ${title ? `title="${escape(title)}"` : ""}>
      ${twistyId ? `<button type="button" class="twisty" data-twisty="${twistyId}">${twisty}</button>` : `<span class="twisty">${twisty}</span>`}
      <button type="button" class="tree-btn" data-act="${escape(actName)}">${ico(iconName)}<span>${escape(label)}</span></button>
      ${dpHtml}
    </div>`;
  };

  const solids = state.doc.items.filter((f, i) => i < limit && !line(f) && !isSurface(f));
  const surfaces = state.doc.items.filter((f, i) => i < limit && isSurface(f));
  const rootOpen = state.expandedNodes.has("root");
  let html = makeRow(
    `${state.doc.name} (${activeConfiguration(state.doc)})`,
    state.doc.docType === "Assembly" ? "AssemblyDoc" : "PartDoc",
    "Rename",
    { cls: "root", twisty: rootOpen ? "▾" : "▸", twistyId: "root" },
  );

  if (rootOpen) {
    html += makeRow("History", "Folder", "Feature Tree", { indent: 1 });
    const sensors = state.doc.measureSensors || [];
    const sensorsOpen = state.expandedNodes.has("sensors");
    html += makeRow("Sensors", "Sensors", "Measure", {
      indent: 1,
      twistyId: sensors.length ? "sensors" : "",
      twisty: sensors.length ? (sensorsOpen ? "▾" : "▸") : "",
    });
    if (sensorsOpen) sensors.forEach((sensor, i) => {
      const status = state.sensorValues[i];
      html += makeRow(
        (status?.warning ? "⚠ " : "") + sensor.name + " = " + (status?.text || "Unavailable"),
        "Sensors", "sensor:" + i,
        { indent: 2, cls: status?.warning ? "sensor-warning" : "" },
      );
    });
    html += makeRow("Annotations", "Folder", "FileProperties", { indent: 1 });

    if (surfaces.length) {
      const open = state.expandedNodes.has("surfaces");
      html += makeRow(
        `Surface Bodies(${surfaces.length})`,
        "Folder",
        "Zoom to Fit",
        { indent: 1, twisty: open ? "▾" : "▸", twistyId: "surfaces" },
      );
      if (open)
        state.doc.items.forEach((f, i) => {
          if (i < limit && isSurface(f))
            html += makeRow(f.name, featureIconName(f), "id" + i, {
              indent: 2,
              cls: state.sel === i ? "active" : "",
            });
        });
    }
    const members = solids.filter((f) => f.type === "Member");
    if (members.length)
      html += makeRow(`Cut List(${members.length})`, "Cut List", "Cut List", {
        indent: 1,
      });
    if (state.doc.welds?.length) {
      const open = state.expandedNodes.has("welds");
      html += makeRow("Weld Folder(" + state.doc.welds.length + ")", "Folder", "Weld Bead", { indent: 1, twisty: open ? "▾" : "▸", twistyId: "welds" });
      if (open)
        state.doc.welds.forEach((w, i) => {
          const made = state.weldState[i];
          html += makeRow(
            (made?.error ? "⚠ " : w.hidden ? "(Hidden) " : "") + w.name + (made?.length ? " (" + weldName(made) + " " + fmtLen(w.size) + " " + activeUnit().len + ", length " + fmtLen(made.length) + " " + activeUnit().len + ")" : ""),
            "Weld Bead", "weld:" + i,
            { indent: 2, cls: made?.error ? "feature-error" : "", title: made?.error || "" },
          );
        });
    }
    const solidsOpen = state.expandedNodes.has("solids");
    html += makeRow(
      `Solid Bodies(${solids.length})`,
      "Folder",
      "Zoom to Fit",
      {
        indent: 1,
        twisty: solidsOpen ? "▾" : "▸",
        twistyId: "solids",
      },
    );
    if (solidsOpen) {
      state.doc.items.forEach((f, i) => {
        if (i >= limit || line(f) || isSurface(f)) return;
        html += makeRow(f.name, "PartDoc", "id" + i, {
          indent: 2,
          cls: state.sel === i ? "active" : "",
        });
      });
    }

    html += makeRow(`Material <${selectedMaterial()}>`, "Material", "Edit Material", {
      indent: 1,
    });

    for (const pName of ["Front", "Top", "Right"]) {
      html += makeRow(pName + " Plane", "Plane", pName, {
        indent: 1,
        cls:
          (state.selectedPlane || state.inSketchMode) &&
          state.plane === pName &&
          !state.planeOffset &&
          !state.sketchSupport
            ? "active"
            : "",
        hoverP: pName,
      });
    }
    for (const cp of state.doc.planes || []) {
      html += makeRow(
        ((cp.support?.lost || cp.ref1?.lost || cp.ref2?.lost || cp.ref3?.lost) ? "⚠ " : "") +
          (cp.how && cp.how !== "Offset" ? `${cp.name} (${cp.how})`
            : `${cp.name} (${cp.base} ${cp.offset < 0 ? "" : "+"}${fmtLen(cp.offset)} ${activeUnit().len})`),
        "Plane",
        "plane:" + cp.name,
        { indent: 1, hoverP: cp.name },
      );
    }

    (state.doc.datums || []).forEach((ref, i) => {
      const name = ref.direction ? "Reference Axis" : "Reference Point";
      html += makeRow(
        (ref.hidden ? "(Hidden) " : "") + name + " " + (i + 1),
        name,
        "datum:" + i,
        { indent: 1 },
      );
    });
    html += makeRow("Origin", "Origin", "Isometric", { indent: 1 });

    const marks = assembly.componentMarks(state.doc);
    state.doc.items.forEach((f, i) => {
      if (q && !f.name.toLowerCase().includes(q)) return;
      const suppressed = i >= limit || f.suppressed;
      const issues = state.bodyIssues[i] || [];
      const featureRow = (kind, k) => {
        const part = kind === "op" ? f.ops[k] : f.edgeBlends[k];
        const issue = issues.find((x) => x[kind] === k);
        return {
          indent: 2,
          feature: i + ":" + kind + ":" + k,
          cls: (part.suppressed ? "suppressed " : "") + (issue ? "feature-error" : ""),
          title: issue?.message || "",
          mark: issue ? "⚠ " : "",
        };
      };
      const inputs=inputSketches(f,state.doc.items);
      const hasKids = !line(f) && (inputs.length || f.shell>0 || f.sketchName || f.ops?.length || f.edgeBlends?.length || f.type==="SheetMetal" || f.analysis);
      const kidKey = "feat-" + i;
      const kidsOpen = state.expandedNodes.has(kidKey);
      html += makeRow(
        (issues.length ? "⚠ " : "") + (f.hidden && !f.suppressed ? "(Hidden) " : "") + (marks.get(f) || "") + bodyLabel(f) + (f.instance?" · "+f.instance.command:""),
        featureIconName(f),
        "id" + i,
        {
          indent: 1,
          cls: (state.sel === i ? "active " : "") + (suppressed ? "suppressed " : "") + (issues.length ? "feature-error" : ""),
          title: issues.map((x) => x.name + ": " + x.message).join("\n"),
          twisty: hasKids ? (kidsOpen ? "▾" : "▸") : "",
          twistyId: hasKids ? kidKey : "",
          dpIndex: i,
        },
      );
      if (hasKids && kidsOpen) {
        for(const input of inputs)html+=makeRow(state.doc.items[input].name,"SketchNode","profile:"+input+":-1",{indent:2});
        if(f.shell>0)html+=makeRow("Shell ("+fmtLen(f.shell)+" "+activeUnit().len+")","Shell","edit-shell:"+i,{indent:2});
        if (f.analysis)
          html += makeRow(f.analysis.command, f.analysis.command, "id" + i, {
            indent: 2,
          });
        if (f.type === "SheetMetal") {
          f.bends.forEach((bend, k) => {
            if (bend)
              html += makeRow(
                (bend.miter ? "Miter-Flange" : bend.hem || bend.angle === 180 ? "Hem" : "Edge-Flange") +
                  (k + 1) +
                  " (" +
                  bend.angle +
                  "°)" +
                  (bend.unfolded ? " · Unfolded" : ""),
                bend.miter ? "Miter Flange" : bend.hem || bend.angle === 180 ? "Hem" : "Edge Flange",
                "flange:" + i + ":" + k,
                { indent: 2 },
              );
          });
          f.folds?.forEach((fold, k) => {
            html += makeRow(
              foldName(f.folds, k) + " (" + fold.angle + "°)" + (fold.unfolded ? " · Unfolded" : ""),
              fold.kind === "jog" ? "Jog" : "Sketched Bend",
              "fold:" + i + ":" + k,
              { indent: 2 },
            );
          });
          for (const k of Object.keys(f.corners || {}))
            html += makeRow("Closed Corner (" + cornerName(f, +k) + ")", "Closed Corner", "corner:" + i + ":" + k, { indent: 2 });
          f.breaks?.forEach((_, k) => {
            html += makeRow("Cross Break" + (k + 1), "Cross-Break", "break:" + i + ":" + k, { indent: 2 });
          });
          html += makeRow(
            "Flat-Pattern" + (f.flat ? "" : " (Suppressed)"),
            "Flatten",
            "flat:" + i,
            { indent: 2 },
          );
        }
        if (f.sketchName) {
          html += makeRow(
            f.sketchName,
            "SketchNode",
            f.type === "Sketch" ? "profile:" + i + ":-1" : "preset:" + i,
            { indent: 2 },
          );
        }
        const edgeFeatures = after => {
          (f.edgeBlends || []).forEach((op, k) => {
            if (op.after !== after) return;
            const name = op.round ? "Fillet" : "Chamfer";
            const row = featureRow("blend", k);
            html += makeRow(row.mark + (op.name || name + (k + 1)) + " (" + (op.full ? "full round" : op.corner ? "vertex" : fmtLen(op.size) + " " + activeUnit().len) + ")",
              name, "blend:" + i + ":" + k, row);
          });
        };
        edgeFeatures(0);
        let holeEnd=0;
        (f.ops || []).forEach((op, oi) => {
          if(oi<holeEnd){edgeFeatures(oi+1);return;}
          if(op.holeSpec){
            const spec=op.holeSpec;
            holeEnd=oi+spec.count;
            const row=featureRow("op",oi);
            html+=makeRow(row.mark+op.item.name+" ("+(spec.label||(1+spec.positions.length)+" × Ø"+fmtLen(op.item.radius*2)+" "+activeUnit().len)+")","Hole Wizard","hole:"+i+":"+oi,row);
            edgeFeatures(oi+1);
            return;
          }
          const bodyFeature = isBodyFeature(op.item);
          const editable =
            op.item.type === "Sketch" && (op.item.depth || op.item.revolve);
          const row = featureRow("op", oi);
          html += makeRow(
            row.mark + (op.item.name || (op.cut ? "Cut-Extrude" : "Combine") + (oi + 1)),
            bodyFeature
              ? op.item.command || "Shell"
              : op.item.revolve
              ? op.cut
                ? "Revolved Cut"
                : "Revolved Boss/Base"
              : op.cut
                ? "Extruded Cut"
                : "Combine",
            editable || bodyFeature ? "operation:" + i + ":" + oi : "id" + i,
            row,
          );
          if (editable)
            html += makeRow(
              op.item.sketchName || "Sketch",
              "SketchNode",
              "profile:" + i + ":" + oi,
              { indent: 3 },
            );
          edgeFeatures(oi + 1);
        });
      }
    });
    if (state.doc.mates?.length) {
      const open = state.expandedNodes.has("mates");
      const bad = state.doc.mates.some((m) => m.error);
      html += makeRow((bad ? "⚠ " : "") + "Mates", "Mate", "Mate", { indent: 1, twisty: open ? "▾" : "▸", twistyId: "mates", cls: bad ? "feature-error" : "" });
      if (open) for (const m of state.doc.mates) {
        const names = m.refs.map((r) => state.doc.items.find((f) => f.cadId === r.body)).filter(Boolean).map(assembly.componentName);
        html += makeRow((m.error ? "⚠ " : "") + m.name + " (" + [...new Set(names)].join(", ") + ")", "Mate", "mate:" + m.id + ":edit",
          { indent: 2, title: m.error || "", cls: (m.suppressed ? "suppressed " : "") + (m.error ? "feature-error" : "") });
      }
    }
    if (state.doc.explode) {
      html += makeRow("Exploded View (" + state.doc.explode.steps.length + ")", "Exploded View", "Edit Exploded View", { indent: 1 });
    }
  }

  $("#tree").innerHTML = html;
}

export function renderFlyoutTree() {
  const open = state.expandedNodes.has("flyout");
  flyoutTree.innerHTML =
    `<div class="fly-head" id="fly-toggle">${open ? "▾" : "▸"} ${ico("PartDoc")} <span>${escape(state.doc.name)}</span></div>` +
    (open
      ? `<div class="fly-list">` +
        ["Front", "Top", "Right", ...(state.doc.planes || []).map(cp => cp.name)]
          .map((p, i) => {
            const label = i < 3 ? p + " Plane" : p;
            const action = state.solidSelection?.tree ? "pick-plane:" + i : (i < 3 ? p : "plane:" + p);
            return `<button type="button" data-act="${escape(action)}">${ico("Plane")} ${escape(label)}</button>`;
          }).join("") +
        state.doc.items
          .map(
            (f, i) =>
              `<button type="button" data-act="id${i}">${ico(featureIconName(f))} ${escape(f.name)}</button>`,
          )
          .join("") +
        `</div>`
      : "");
  $("#fly-toggle").onclick = () => {
    if (state.expandedNodes.has("flyout")) state.expandedNodes.delete("flyout");
    else state.expandedNodes.add("flyout");
    renderFlyoutTree();
  };
}

// Connects the page to the functions above. Called once at startup.
export function wireFeatureTree() {
  // Rollback bar controls
  $("#rb-up").onclick = () => {
    if (!state.doc.items.length) return;
    const cur = state.rollbackIdx === null ? state.doc.items.length : state.rollbackIdx;
    state.rollbackIdx = Math.max(0, cur - 1);
    rebuild();
    notice(`Rolled back to ${state.rollbackIdx} of ${state.doc.items.length} features`);
  };
  $("#rb-down").onclick = () => {
    if (state.rollbackIdx === null) return;
    state.rollbackIdx = state.rollbackIdx + 1 >= state.doc.items.length ? null : state.rollbackIdx + 1;
    rebuild();
    notice(
      state.rollbackIdx === null
        ? "Rollback bar at end of FeatureManager design tree"
        : `Rolled forward to ${state.rollbackIdx} of ${state.doc.items.length} features`,
    );
  };

  $("#filter input").oninput = tree;
  $("#filter-clear").onclick = () => {
    $("#filter input").value = "";
    tree();
  };
  // Hovering a plane in the FeatureManager previews that 3D plane!
  $("#tree").addEventListener("pointerover", (e) => {
    const row = e.target.closest("[data-hover-plane]");
    const next = row ? row.dataset.hoverPlane : "";
    if (next !== state.hoverPlane) {
      state.hoverPlane = next;
      rebuildHelpers();
      render();
    }
  });
  $("#tree").addEventListener("pointerleave", () => {
    if (state.hoverPlane) {
      state.hoverPlane = "";
      rebuildHelpers();
      render();
    }
  });
}
