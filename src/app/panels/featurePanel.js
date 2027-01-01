// Opens the PropertyManager of every other feature command.
import * as T from "three";
import { profileFrame } from "../../features/extrusion";
import { copyAlong, featureId, independentCopy, linkInstance } from "../../features/featureLinks";
import { nextPart, siblings } from "../../assembly/assembly";
import { patternCommand, shellCommand } from "../../features/featurePanels";
import { numberOperations } from "../../features/featureRefs";
import { evaluate } from "../../features/model";
import { isSurface } from "../../features/workshop";
import { openWorkshop } from "../../features/workshopUI";
import {
  featureBody, sheetFeatureCommands, sheetFeaturePanel,
} from "../../sheetMetal/sheetFeaturePanels";
import { bounds, nextFeatureName, removeItem, size } from "../bodies";
import { activeUnit, item, line } from "../currentDocument";
import { change } from "../documents";
import { notice, propForm } from "../dom";
import { download } from "../fileCommands";
import { enterSketchMode } from "../sketch/sketchSession";
import { state } from "../state";
import { fit, render } from "../viewport/camera";
import { clearFace, setReferencePicker } from "../viewport/picking";
import { linkPick } from "../viewport/referenceGeometry";
import { camera, model, orbit, previewGroup } from "../viewport/scene";
import { editExtrusion, editRevolve } from "./extrudeRevolve";
import { openModal, openPropertyManager } from "./propertyManager";

// Everything a PropertyManager built by openWorkshop needs from the app.
export const patternNames = ["Linear Pattern", "Circular Pattern", "Curve Driven Pattern",
  "Sketch Driven Pattern", "Fill Pattern", "Mirror"];
export function workshopContext(command, f, index, edit) {
  const limit = state.rollbackIdx ?? state.doc.items.length;
  const pattern = patternNames.includes(command);
  return {
        doc: state.doc,
        limit,
        orientation: state.selectedPlane
          ? Math.max(0, ["Top", "Front", "Right"].indexOf(state.plane))
          : 0,
        planes: (state.doc.planes || []).map((p) => ({ name: p.name, matrix: profileFrame({ plane: p.base, planeOffset: p.support ? 0 : p.offset, support: p.support }).toArray() })),
        unit: activeUnit(),
        camera,
        orbit,
        model,
        previewGroup,
        render,
        form: propForm,
        setReferencePicker,
        setFacePicker(fn) {
          setReferencePicker(fn && (({support, item}) => {
            if (!support || item !== f) return notice("Select a flat face on the active solid.");
            fn(support);
          }));
        },
        setEdgePicker: (fn) => {
          state.pickSheetEdge = fn;
        },
        fitPreview: () => {
          if (!pattern) return fit(undefined, previewGroup);
          const group = new T.Group();
          group.children = [
            ...previewGroup.children,
            ...model.children.filter((o) => o.visible),
          ];
          fit(undefined, group);
        },
        openPropertyManager,
        openModal,
        download,
        notice,
        clearFace,
        change,
        commit(result) {
          change(() => {
            state.rollbackIdx = null;
            // A cap set into a member shortens that member.
            for (const { item: body, set } of result.changes || []) Object.assign(body, set);
            // Connect picked faces, axes and sketches now that the edit is real.
            for (const { target, key, pick, sketch } of result.links || [])
              if (sketch) target[key].cadId = featureId(state.doc, sketch);
              else target[key] = linkPick(pick);
            if (result.inspect) {
              f.analysis = result.inspect;
              state.sel = index;
              state.expandedNodes.add("feat-" + state.sel);
            } else if (result.moved) {
              const at = result.moved.map((body) => state.doc.items.indexOf(body));
              at.forEach((i, k) => (state.doc.items[i] = result.items[k]));
              state.sel = at[0];
            } else if (result.replaceBody) {
              state.doc.items[state.doc.items.indexOf(result.replaceBody)] = result.items[0];
              for (const used of result.absorb || []) used.hidden = true;
              if (result.items[0].type === "SheetMetal") state.expandedNodes.add("feat-" + state.doc.items.indexOf(result.items[0]));
              for (const used of [result.consume, ...(result.consumeMore || [])])
                if (used) removeItem(state.doc.items.indexOf(used));
              state.sel = state.doc.items.indexOf(result.items[0]);
            } else if (result.copies) {
              // A component is copied with all of its bodies.
              // A new block has no seed.
              const seed = result.source || (pattern ? f : null);
              const bodies = seed ? siblings(state.doc, seed) : [null];
              for (const made of result.items) {
                const part = seed?.part && nextPart(state.doc, seed.part);
                for (const body of bodies) {
                  const copy = body === seed ? made : copyAlong(seed, made, body);
                  if (pattern) linkInstance(state.doc, body, copy, command);
                  else independentCopy(copy);
                  delete copy.fixed;
                  if (part) copy.part = part;
                  state.sel = state.doc.items.push(copy) - 1;
                }
              }
            } else if (edit || result.replace) {
              state.doc.items[index] = result.items[0];
              state.sel = index;
              for (const used of result.absorb || []) used.hidden = true;
              if (result.items[0].ops?.length) state.expandedNodes.add("feat-" + index);
              if (f.type === "SheetMetal") state.expandedNodes.add("feat-" + state.sel);
            } else {
              // Parents keep an id so that later edits to them reach this feature.
              for (const part of result.items)
                for (const parent of [part.source, part.other, part.path, part.guide, part.profile, part.tool, part.stock, part.section, ...(part.sections || []), ...(part.others || [])])
                  if (parent && state.doc.items.includes(parent)) featureId(state.doc, parent);
              const added = structuredClone(result.items);
              for (const source of result.hide || []) source.hidden = true;
              for (const part of added) {
                const prefix =
                  part.command === "Tooling Split"
                    ? part.upper
                      ? "Cavity"
                      : "Core"
                    : part.command === "Core" && part.piece === "rest" ? "Mold-Body"
                    : part.command === "Base Flange/Tab"
                      ? "Base-Flange"
                      : part.command.replace("/Base", "").replaceAll(" ", "-");
                part.name = nextFeatureName(prefix);
                if (isSurface(part)) part.color = "#87c5dc";
                if (part.upper) part.color = "#96bbce";
                state.sel = state.doc.items.push(part) - 1;
                if (part.type === "SheetMetal")
                  state.expandedNodes.add("feat-" + state.sel);
              }
            }
          }, !result.inspect);
          if (result.inspect)
            notice(
              command +
                " active · Choose Clear Analysis to return to normal shading.",
            );
        },
        };
}
// Patterns and shells, both new and already in the tree of a body.
export function openFeaturePanel(command, opIndex = -1) {
  const limit = state.rollbackIdx ?? state.doc.items.length;
  const editing = opIndex >= 0, selected = item(), thin = sheetFeatureCommands.includes(command);
  if (thin && !editing)
    try {
      state.sel = state.doc.items.indexOf(featureBody(command, selected, state.doc.items.slice(0, limit)));
    } catch (error) {
      return notice(error.message);
    }
  const index = state.sel, f = item();
  numberOperations(state.doc);
  const before = editing
    ? evaluate({ ...f, ops: f.ops.slice(0, opIndex),
        edgeBlends: (f.edgeBlends || []).filter((e) => e.after <= opIndex) }).geometry
    : null;
  const prefix = { "Linear Pattern": "LPattern", "Circular Pattern": "CirPattern", "Curve Driven Pattern": "CrvPattern",
    "Sketch Driven Pattern": "Sketch-Pattern", "Fill Pattern": "Fill Pattern", Mirror: "Mirror", Shell: "Shell",
    Rip: "Rip", Vent: "Vent", "Forming Tool": "Forming Tool" }[command];
  const name = nextFeatureName(prefix);
  try {
    const panel = thin
      ? sheetFeaturePanel(command, f, { opIndex, name, items: state.doc.items.slice(0, limit), selected, face: state.selectedFace,
          thickness: f.type === "SheetMetal" ? f.thickness : f.shell || f.ops?.find((op) => op.item.type === "ShellFeature")?.item.thickness || 0 })
      : command === "Shell"
      ? shellCommand(f, state.selectedFace, { opIndex, name, unit: activeUnit() })
      : patternCommand(command, f, { size: size(f), box: bounds(f), datums: state.doc.datums, opIndex, name,
          sketches: state.doc.items.slice(0, limit).filter((s) => line(s) && !s.hidden) });
    return openWorkshop(command, {
      ...workshopContext(command, f, index, false), panel, before, item: f,
      items: state.doc.items.slice(0, limit), edit: false, face: state.selectedFace,
    });
  } catch (error) {
    before?.dispose();
    return notice(error.message);
  }
}

// Opens the PropertyManager that made a feature, or its sketch.
export function editFeature(n, f) {
  if (f.type === "Sketch" && f.revolve && n === "Edit Feature")
    return editRevolve(f, false, true);
  if (f.type === "Sketch" && f.depth && !f.revolve && n === "Edit Feature")
    return editExtrusion(f, false, true);
  if (f.type === "Sketch")
    return enterSketchMode(state.sel, n === "Smart Dimension" ? n : "");

  const fields = { name: { value: f.name } };
  for (const k of [
    "width",
    "height",
    "depth",
    "radius",
    "length",
    "hole",
    "bore",
    "fillet",
    "chamfer",
    "draft",
  ]) {
    if (k in f) fields[k] = { value: f[k], min: k === "draft" ? -45 : 0 };
  }
  if (f.points && !f.radius) {
    const xs = f.points.map((p) => p[0]);
    const ys = f.points.map((p) => p[1]);
    const sx = Math.max(...xs) - Math.min(...xs);
    const sy = Math.max(...ys) - Math.min(...ys);
    if (sx) fields.spanX = { label: "Width (X)", value: +sx.toFixed(2), min: 0.1 };
    if (sy) fields.spanY = { label: "Height (Y)", value: +sy.toFixed(2), min: 0.1 };
  }
  return openPropertyManager(
    n === "Smart Dimension" ? "Modify Dimension" : `Edit ${f.name}`,
    [{ title: "Parameters", fields }],
    (v) =>
      change(() => {
        for (const [i, k] of ["spanX", "spanY"].entries()) {
          if (v[k] && fields[k]) {
            for (const p of f.points) {
              p[i] =
                f.points[0][i] +
                ((p[i] - f.points[0][i]) * v[k]) / fields[k].value;
            }
            delete v[k];
          }
        }
        Object.assign(f, v);
      }, true),
    { icon: n },
  );
}
