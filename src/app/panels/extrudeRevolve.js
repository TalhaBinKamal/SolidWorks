// PropertyManagers of Extrude and Revolve, for bosses and cuts.
import * as T from "three";
import {
  contourControls, createHandle, profileFrame, throughDepth,
} from "../../features/extrusion";
import { bodyLabel } from "../../features/bodyNames";
import { featureId } from "../../features/featureLinks";
import { extrudeEnds } from "../../features/featureRefs";
import { evaluate, geometry, toolMesh } from "../../features/model";
import { isSurface } from "../../features/workshop";
import { modelEdges } from "../../geometry/modelEdges";
import {
  extractSketchShapes, extractThinFeatureShapes, getSketchBoundsX,
} from "../../sketch/sketcher";
import { combine, nextFeatureName } from "../bodies";
import { activeUnit, fmtLen, line } from "../currentDocument";
import { change } from "../documents";
import { $, notice, propForm } from "../dom";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { fit, render } from "../viewport/camera";
import { pick, presentFace, setReferencePicker } from "../viewport/picking";
import { linkPick, pickedReference } from "../viewport/referenceGeometry";
import { camera, model, previewGroup } from "../viewport/scene";
import { openPropertyManager } from "./propertyManager";

function pickFeatureTarget(targets, contours, endFace) {
  if (!propForm.elements.target && !contours && !endFace) return;
  setReferencePicker((ref) => {
    const { item } = ref;
    if (endFace?.(ref)) return;
    if (!propForm.elements.target) return;
    const index = targets.indexOf(state.doc.items.indexOf(item));
    if (index < 0) return notice("Pick a target solid.");
    const fields = propForm.elements;
    fields.target.value = index;
    if (fields.merge) fields.merge.checked = true;
    propForm.oninput();
  }, true);
  if (contours) {
    const select = state.solidSelection.select;
    state.solidSelection.select = (e,tol) => {
      if (!contours.pick(pick(e).ray.ray, propForm)) select(e,tol);
    };
  }
}

export function editRevolve(f, cut, editing = false, opIndex = -1) {
  const index = state.sel;
  const targets = state.doc.items
    .map((_, i) => i)
    .filter(
      (i) =>
        i !== index &&
        !state.doc.items[i].hidden &&
        !line(state.doc.items[i]) &&
        !isSurface(state.doc.items[i]),
    );
  if (!editing && cut && !targets.length)
    return notice("Create a target body for the revolved cut.");
  const box = getSketchBoundsX(f);
  if (!box) return notice("Select a closed sketch to revolve.");
  const axes = [...f.entities.filter((e) => e.kind === "centerline"), ...f.entities.filter((e) => e.kind === "line")];
  const contours = contourControls(f, extractSketchShapes(f), profileFrame(f));
  const u = activeUnit(),
    axisX = editing ? f.axisX : box.minX - 10;
  const canMerge = !editing && !cut && targets.length;
  const owner = targets.findIndex((i) => state.doc.items[i].cadId && state.doc.items[i].cadId === f.support?.body);
  const open = !extractSketchShapes(f).length;
  const fields = {
    axis: {
      label: "Axis",
      options: [
        "Vertical",
        "Horizontal",
        ...axes.map((e, i) => (e.kind === "line" ? "Line " : "Centerline ") +
          (i + 1 - (e.kind === "line" ? axes.findIndex((a) => a.kind === "line") : 0))),
      ],
      value: editing
        ? f.axisKind === 2
          ? 2 + (f.axisId ? Math.max(0, axes.findIndex((e) => e.id === f.axisId)) : f.axisIndex)
          : f.axisKind || 0
        : axes[0]?.kind === "centerline"
          ? 2
          : 0,
    },
    axisX: {
      label: "Axis offset (" + u.len + ")",
      value: +(axisX * u.factor).toFixed(6),
    },
    angle: { label: "Angle (°)", value: f.angle || 360, min: 0.1, max: 360 },
    angle2: { label: "Direction 2 angle (°)", value: f.angle2 || 0, min: 0, max: 359.9 },
    reverse: {
      label: "Reverse direction",
      type: "checkbox",
      value: !!f.reverse,
    },
    midTurn: { label: "Mid plane", type: "checkbox", value: !!f.midTurn },
    ...(canMerge
      ? { merge: { label: "Merge result", type: "checkbox", value: true } }
      : {}),
    ...(!editing && targets.length
      ? {
          target: {
            label: "Target body",
            options: targets.map((i) => bodyLabel(state.doc.items[i])),
            value: Math.max(0, owner),
          },
        }
      : {}),
  };
  const params = (v) => ({
    revolve: true,
    contours: contours?.indices(v),
    axisX: v.axisX / u.factor,
    axisKind: Math.min(v.axis, 2),
    axisIndex: Math.max(0, v.axis - 2),
    axisId: v.axis >= 2 ? axes[v.axis - 2].id : undefined,
    angle: v.angle,
    angle2: v.midTurn || v.angle >= 360 ? 0 : v.angle2,
    thin: v.thin,
    ...thinValues(v),
    reverse: v.reverse,
    midTurn: v.midTurn,
  });
  if (!editing) fit("Isometric");
  const source = model.children.find((o) => o.userData.id === index);
  if (editing && source && opIndex < 0) source.visible = false;
  const mat = new T.MeshPhongMaterial({
    color: 0xffc824,
    transparent: true,
    opacity: 0.68,
    side: T.DoubleSide,
    depthTest: !cut,
  });
  const clear = () => {
    previewGroup.traverse((o) => o.geometry?.dispose());
    previewGroup.clear();
  };
  let touched = -1;
  openPropertyManager(
    cut ? "Cut-Revolve" : "Revolve",
    [{ title: "Axis of Revolution and Direction", fields },
      { title: "Thin Feature", fields: { thin: { label: "Thin Feature", type: "checkbox", value: f.revolve ? !!f.thin : open }, ...thinFields(f) } },
      ...(contours ? [contours.group] : [])],
    (v) => {
      const values = params(v);
      if (editing) change(() => Object.assign(f, values), true);
      else {
        const profile = {
          ...f,
          ...values,
          sketchName: f.name,
          name: nextFeatureName(cut ? "Cut-Revolve" : "Revolve"),
        };
        if (cut || (v.merge && touched >= 0)) combine(targets[cut ? v.target : touched], index, cut, profile);
        else change(() => Object.assign(f, profile), true);
      }
      state.tab = "Features";
      ui();
      fit();
    },
    {
      icon: cut ? "Revolved Cut" : "Revolved Boss/Base",
      status: true,
      onPreview(v) {
        clear();
        const msg = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        propForm.elements.axisX.disabled = v.axis >= 2;
        propForm.elements.reverse.disabled = v.midTurn;
        propForm.elements.angle2.disabled = v.midTurn || v.angle >= 360;
        showThin(propForm.elements, v, v.thin);
        if (contours) propForm.elements.pickContours.closest(".pm-group").hidden = v.thin;
        if (canMerge) propForm.elements.target.disabled = !v.merge;
        try {
          if (!propForm.checkValidity())
            throw Error("Check the axis and angle.");
          const made = geometry({ ...f, ...params(v), ops: editing&&opIndex<0?f.ops:[] });
          previewGroup.add(new T.Mesh(made, mat));
          if (canMerge) {
            touched = touchedTarget(made, targets, v.target);
            if (v.merge && touched >= 0) propForm.elements.target.value = touched;
          }
          ok.disabled = false;
          msg.textContent =
            (v.angle + (v.midTurn ? 0 : v.angle2)) +
            "° · " +
            (v.angle === 360 ? "Full revolution" : "Closed end faces");
        } catch (e) {
          ok.disabled = true;
          msg.textContent = e.message;
        }
        msg.classList.toggle("invalid", ok.disabled);
        render();
      },
      onCleanup() {
        setReferencePicker(null);
        clear();
        mat.dispose();
        if (source) source.visible = true;
        render();
      },
    },
  );
  pickFeatureTarget(targets, contours);
}

export function editExtrusion(f, cut, editing = false, opIndex = -1) {
  const sourceIndex = state.sel;
  const embedded = opIndex >= 0;
  const targets = state.doc.items
    .map((v, i) => i)
    .filter(
      (i) =>
        i !== sourceIndex &&
        !line(state.doc.items[i]) &&
        !isSurface(state.doc.items[i]) &&
        !state.doc.items[i].hidden,
    );
  const names = targets.map((i) => bodyLabel(state.doc.items[i]));
  if (!editing && cut && !names.length)
    return notice("Select a visible solid body for the cut.");
  const owner = targets.findIndex(
    (i) =>
      i === f.support?.bodyIndex && state.doc.items[i].name === f.support.bodyName,
  );
  const fallback = names.indexOf(f.support?.bodyName);
  const match = owner >= 0 ? owner : fallback;
  const canMerge = !editing && !cut && targets.length > 0;
  const frame = profileFrame(f);
  const z = new T.Vector3().setFromMatrixColumn(frame, 2);
  const base = geometry({
    ...f,
    ops: [],
    edgeBlends: [],
    shell: 0,
    depth: 0,
    faceOffset: 0,
  });
  const center = new T.Box3()
    .setFromBufferAttribute(base.attributes.position)
    .getCenter(new T.Vector3());
  base.dispose();
  const previewMat = new T.MeshBasicMaterial({
    color: 0xffc827,
    transparent: true,
    opacity: cut ? 0.32 : 0.5,
    side: T.DoubleSide,
    depthTest: !cut,
    depthWrite: false,
  });
  const edgeMat = new T.LineBasicMaterial({
    color: 0x815100,
    transparent: true,
    opacity: 0.88,
    depthTest: !cut,
  });
  const clear = () => {
    previewGroup.traverse((o) => o.geometry?.dispose());
    previewGroup.clear();
  };
  const conditions = ["Blind", "Through All", "Through All - Both", "Up to Next", "Up to Vertex",
    "Up to Surface", "Offset from Surface", "Up to Body", "Mid Plane"];
  const starts = ["Sketch Plane", "Surface/Face/Plane", "Vertex", "Offset"];
  const contours = contourControls(f, extractSketchShapes(f), frame);
  const isSurfaceEnd = (condition) =>
    condition === "Up to Surface" || condition === "Offset from Surface";
  const keep = (ref) => ref && { where: ref, kept: true };
  let startPick = keep(f.startRef), endPick = keep(f.endRef);
  // The body as it was when this feature was added.
  const earlier = embedded
    ? { ...state.doc.items[sourceIndex], ops: state.doc.items[sourceIndex].ops.slice(0, opIndex),
        edgeBlends: (state.doc.items[sourceIndex].edgeBlends || []).filter((e) => e.after <= opIndex) }
    : null;
  const around = new Map();
  const bodyMesh = (index) => {
    if (!around.has(index)) {
      const part = embedded ? earlier : state.doc.items[index];
      around.set(index, part ? { geometry: evaluate(part).geometry, matrixWorld: new T.Matrix4() } : null);
    }
    return around.get(index);
  };
  const ends = state.doc.items.filter((v, i) => i !== sourceIndex && !v.hidden && !line(v) && !isSurface(v));
  const endBodies = f.until && !ends.some((v) => v.cadId === f.until.cadId) ? [f.until, ...ends] : ends;
  const groups = [
    {
      title: "From",
      fields: {
        from: {
          label: "Start",
          options: starts,
          value: f.startRef ? (f.startRef.kind ? 2 : 1) : f.faceOffset ? 3 : 0,
        },
        offset: {
          internalLength: true,
          label: "Offset",
          value: f.startRef ? 0 : f.faceOffset || 0,
        },
      },
    },
    {
      title: "Direction 1",
      fields: {
        endCondition: {
          label: "End Condition",
          options: conditions,
          value: Math.max(0, conditions.indexOf(f.endCondition)),
        },
        depth: {
          internalLength: true,
          label: "Depth D1",
          value: f.depth || 25,
          min: 0.001,
        },
        clearance: {
          internalLength: true,
          label: "Offset distance",
          value: f.clearance || 0,
        },
        ...(endBodies.length
          ? { endBody: { label: "End body", options: endBodies.map(bodyLabel),
              value: Math.max(0, endBodies.findIndex((v) => v.cadId && v.cadId === f.until?.cadId)) } }
          : {}),
        reverse: {
          label: "Reverse Direction",
          type: "checkbox",
          value: editing ? !!f.reverse : !!(cut && f.support),
        },
        ...(cut ? { flipSide: { label: "Flip side to cut", type: "checkbox", value: !!f.flipSide } } : {}),
        draft: { label: "Draft (°)", value: f.draft || 0, min: -80, max: 80 },
        draftOut: { label: "Draft outward", type: "checkbox", value: !!f.draftOut },
        ...(canMerge
          ? {
              merge: {
                label: "Merge result",
                type: "checkbox",
                value: true,
              },
            }
          : {}),
        ...(!editing && (cut || canMerge)
          ? {
              target: {
                label: "Target Body",
                options: names,
                value: Math.max(0, match),
              },
            }
          : {}),
      },
    },
    {
      title: "Direction 2",
      fields: {
        end2: { label: "End Condition", options: ["Blind", "Through All"], value: f.end2 === "Through All" ? 1 : 0 },
        depth2: {
          internalLength: true,
          label: "Depth D2",
          value: f.endCondition === "Through All - Both" || f.end2 ? 0 : f.depth2 || 0,
          min: 0,
        },
        draft2: { label: "Draft (°)", value: f.draft2 ?? f.draft ?? 0, min: -80, max: 80 },
        draft2Out: { label: "Draft outward", type: "checkbox", value: !!(f.draft2 == null ? f.draftOut : f.draft2Out) },
      },
    },
    {
      title: "Thin Feature",
      fields: {
        thin: {
          label: "Thin Feature",
          type: "checkbox",
          value: f.thin ?? !f.closed,
        },
        ...thinFields(f, editing),
      },
    },
  ];
  if (contours) groups.push(contours.group);
  const parameters = (v, link = false) => {
    const target = editing ? sourceIndex : targets[v.target];
    const endCondition = conditions[v.endCondition];
    const through = endCondition.startsWith("Through All");
    const both = endCondition === "Through All - Both";
    const surface = isSurfaceEnd(endCondition), vertex = endCondition === "Up to Vertex";
    const store = (pick) => pick && (link ? linkPick(pick)
      : pick.kind && pick.kind !== "plane" ? { ...pick.where, kind: pick.kind } : pick.where);
    const mid = endCondition === "Mid Plane";
    const params = {
      endCondition,
      contours: contours?.indices(v),
      clearance: endCondition === "Offset from Surface" ? v.clearance : undefined,
      flipSide: v.flipSide || undefined,
      depth: v.depth,
      depth2: mid ? 0 : v.depth2,
      end2: v.end2 && !both && !mid ? "Through All" : undefined,
      draft: v.draft,
      draftOut: v.draftOut || undefined,
      draft2: !mid && (v.draft2 !== v.draft || v.draft2Out !== v.draftOut) ? v.draft2 : undefined,
      draft2Out: v.draft2Out || undefined,
      thin: v.thin,
      ...thinValues(v),
      reverse: v.reverse,
      faceOffset: v.from === 3 ? v.offset : 0,
      startRef: undefined, endRef: undefined, endPlane: undefined, endZ: undefined, until: undefined,
    };
    if (v.from === 1 || v.from === 2) {
      if (!startPick || (v.from === 2) !== (startPick.kind === "point" || startPick.kind === "axis" || !!startPick.where.kind))
        throw Error(v.from === 1 ? "Pick the face where the extrusion starts." : "Pick the vertex where the extrusion starts.");
      params.startRef = store(startPick);
      Object.assign(params, extrudeEnds({ ...f, ...params }));
    }
    if (surface || vertex) {
      const point = endPick && (endPick.kind ? endPick.kind !== "plane" : !!endPick.where.kind);
      if (!endPick || point !== vertex) {
        // Files saved before end faces were stored keep their measured end.
        if (!surface || f.endZ == null || endPick)
          throw Error(vertex ? "Pick an end vertex." : "Pick an end face in the graphics area.");
        params.endZ = f.endZ;
        params.reverse = f.endZ < params.faceOffset;
        params.depth = Math.abs(f.endZ - params.faceOffset) - (params.clearance || 0);
      } else {
        params.endRef = store(endPick);
        Object.assign(params, extrudeEnds({ ...f, ...params }));
      }
    }
    if (through || params.end2) {
      const mesh = editing && !embedded ? null : bodyMesh(target);
      if (!mesh) throw Error("Through All needs another body. Choose another end condition.");
      const reach = (reverse) => throughDepth(mesh, frame, reverse, params.faceOffset);
      if (both) params.depth = params.depth2 = Math.max(reach(false), reach(true));
      else if (through) params.depth = reach(v.reverse);
      if (params.end2) params.depth2 = reach(!params.reverse);
    }
    if (endCondition === "Up to Next" && !embedded && !(cut || v.merge)) {
      const body = editing ? f.until : state.doc.items[target];
      if (!body) throw Error("Up to Next needs another body. Choose another end condition.");
      if (link && !editing) featureId(state.doc, body);
      params.until = structuredClone(body);
    }
    if (endCondition === "Up to Body") {
      const body = endBodies[v.endBody];
      if (!body) throw Error("Up to Body needs another body. Choose another end condition.");
      if (!editing && (cut || v.merge) && body === state.doc.items[target])
        throw Error("Pick an end body other than the target body.");
      if (link && state.doc.items.includes(body)) featureId(state.doc, body);
      params.until = structuredClone(body);
    }
    return params;
  };
  if (!editing) fit("Isometric");
  const name = cut ? "Cut-Extrude" : "Boss-Extrude";
  const sourceMesh = model.children.find((o) => o.userData.id === sourceIndex);
  if (editing && !embedded && sourceMesh) sourceMesh.visible = false;
  const fields = propForm.elements;
  const targetOf = (v) => (editing ? sourceIndex : targets[v.target]);
  let touched = canMerge ? Math.max(0, match) : -1;
  openPropertyManager(
    name,
    groups,
    (v) => {
      if (editing) {
        change(() => {
          Object.assign(f, parameters(v, true));
          state.sel = -1;
        });
      } else {
        const build = () => ({
          ...f,
          ...parameters(v, true),
          sketchName: f.name,
          name: nextFeatureName(name),
        });
        if (cut || (v.merge && touched >= 0)) {
          combine(targets[cut ? v.target : touched], sourceIndex, cut, build);
          state.expandedNodes.add("feat-" + state.sel);
          presentFace({}, null, null);
        } else change(() => Object.assign(f, build()), true);
      }
      state.tab = "Features";
      ui();
      fit();
    },
    {
      icon: cut ? "Extruded Cut" : "Extruded Boss/Base",
      info: "Drag the arrow to set depth. Click it to reverse.",
      onPreview: (v) => {
        clear();
        const info = propForm.querySelector(".pm-info"), ok = propForm.querySelector(".pm-ok");
        const condition = conditions[v.endCondition];
        const both = condition === "Through All - Both";
        const through = both || condition === "Through All";
        const mid = condition === "Mid Plane";
        const surface = isSurfaceEnd(condition) || condition === "Up to Vertex";
        const grown = condition === "Up to Next" || condition === "Up to Body";
        const show = (key, on) => {
          if (!fields[key]) return;
          fields[key].closest(".pm-row").hidden = !on;
          fields[key].disabled = !on;
        };
        show("offset", v.from === 3);
        show("clearance", condition === "Offset from Surface");
        show("endBody", condition === "Up to Body");
        show("draftOut", !!v.draft);
        show("end2", !mid && !both);
        show("depth2", !mid && !both && !v.end2);
        const second = !mid && (both || v.end2 || v.depth2 > 0);
        show("draft2", second);
        show("draft2Out", second && !!v.draft2);
        showThin(fields, v, v.thin);
        if (contours) fields.pickContours.closest(".pm-group").hidden = v.thin;
        fields.depth.disabled = through || surface || grown;
        fields.reverse.disabled = mid || both || surface;
        if (canMerge) fields.target.disabled = !v.merge && !through && !v.end2 && condition !== "Up to Next";
        let params, problem = "";
        try {
          params = parameters(v);
        } catch (error) {
          problem = error.message;
        }
        if (!state.depthHandle)
          state.depthHandle = createHandle(
            $("#depth-handle"),
            camera,
            fields.depth,
            fields.reverse,
            activeUnit(),
          );
        const depth = params && !grown ? params.depth - (params.endPlane ? 1 : 0) : 0;
        state.depthHandle.update(
          center.clone().addScaledVector(z, params?.faceOffset || 0),
          z.clone().multiplyScalar(!mid && (params || v).reverse ? -1 : 1),
          Math.max(0, mid ? depth / 2 : depth),
          grown || (surface && !params) ? condition
            : surface ? fmtLen(depth) + " " + activeUnit().len : through,
        );
        if (!problem && !propForm.checkValidity()) problem = "Enter a valid value in each highlighted field.";
        if (!problem && !(params.depth > 0))
          problem = "No depth in this direction. Reverse the arrow or change the offset.";
        if (!problem && !(v.thin ? extractThinFeatureShapes({ ...f, ...params }) : extractSketchShapes(f)).length)
          problem = "Select a closed contour or an open line with Thin Feature.";
        if (!problem) {
          let g;
          try {
            const joined = cut || embedded || v.merge;
            const body = (joined || v.flipSide) && bodyMesh(targetOf(v))?.geometry;
            g = toolMesh(body || null, {
              cut,
              item: { ...f, ...params, ops: editing && !embedded ? f.ops : [] },
            });
            if (canMerge) {
              touched = touchedTarget(g, targets, v.target);
              if (v.merge && touched >= 0) fields.target.value = touched;
            }
            if (cut && !editing) {
              const overlap = new T.Box3()
                .setFromBufferAttribute(g.attributes.position)
                .intersect(new T.Box3().setFromBufferAttribute(body.attributes.position));
              if (
                overlap.isEmpty() ||
                Math.min(...overlap.getSize(new T.Vector3()).toArray()) < 1e-7
              ) {
                g.dispose();
                throw Error(
                  "The cut misses the selected body. Check direction, position and depth.",
                );
              }
            }
          } catch (error) {
            problem = error.message;
          }
          if (!problem) {
            const mesh = new T.Mesh(g, previewMat);
            mesh.renderOrder = 3;
            const lines = new T.LineSegments(modelEdges(g), edgeMat);
            lines.renderOrder = 4;
            previewGroup.add(mesh, lines);
          }
        }
        ok.disabled = !!problem;
        info.classList.toggle("invalid", !!problem);
        info.textContent = problem || (surface
          ? "Pick another end to change it. Depth " + fmtLen(depth) + " " + activeUnit().len
          : through
            ? both ? "Through All in both directions." : "Through All · Click the arrow to reverse."
            : grown ? condition + " · Click the arrow to reverse."
              : canMerge && v.merge && touched < 0 ? "Touches no other body, so it becomes a body of its own."
              : "Drag the arrow to set depth. Click it to reverse.");
        render();
      },
      onCleanup: () => {
        setReferencePicker(null);
        clear();
        edgeMat.dispose();
        previewMat.dispose();
        state.depthHandle?.dispose();
        state.depthHandle = null;
        for (const mesh of around.values()) mesh?.geometry.dispose();
        if (sourceMesh) sourceMesh.visible = true;
        render();
      },
    },
  );
  pickFeatureTarget(targets, contours, (ref) => {
    const condition = conditions[+fields.endCondition.value],
      from = +fields.from.value;
    const ends = isSurfaceEnd(condition) ? "plane" : condition === "Up to Vertex" ? "point" : "";
    const begins = from === 1 ? "plane" : from === 2 ? "point" : "";
    if (condition === "Up to Body" && !(begins && !startPick)) {
      const index = endBodies.indexOf(ref.item);
      if (index < 0) return false;
      fields.endBody.value = index;
      propForm.oninput();
      return true;
    }
    // A missing start is picked first, then every pick sets the end.
    const first = begins && (!ends || !startPick || startPick.kept && endPick && !endPick.kept);
    const want = first ? begins : ends;
    if (!want) return false;
    const found = pickedReference(ref, want);
    if (!found) {
      notice(want === "point" ? "Choose a vertex or a circular edge." : "Choose a flat face.");
      return true;
    }
    if (want === "plane" && Math.abs(new T.Vector3().fromArray(found.where.matrix, 8).dot(z)) < 0.02) {
      notice("Choose a face that crosses the extrusion direction.");
      return true;
    }
    if (first) startPick = found;
    else endPick = found;
    propForm.oninput();
    return true;
  });
  if (!fields.depth.disabled) {
    fields.depth.focus();
    fields.depth.select();
  }
}
// Merge result joins the bodies a new feature touches. A feature that
// touches nothing stays a body of its own.
function touchedTarget(g, targets, chosen) {
  const box = new T.Box3().setFromBufferAttribute(g.attributes.position).expandByScalar(1e-4);
  const touches = (i) => {
    const mesh = model.children.find((o) => o.isMesh && o.userData.id === targets[i]);
    return mesh && box.intersectsBox(new T.Box3().setFromBufferAttribute(mesh.geometry.attributes.position));
  };
  return touches(chosen) ? chosen : targets.findIndex((_, i) => touches(i));
}
// Shared by extrusions, revolves and sweeps.
const thinTypes = ["One-Direction", "Mid-Plane", "Two-Direction"];
function thinFields(f, editing) {
  return {
    thinType: { label: "Type", options: thinTypes, value: f.thinType ?? 1 },
    thinWall: { internalLength: true, label: "Thickness", value: f.thinWall || 3, min: 0.001 },
    thinWall2: { internalLength: true, label: "Thickness 2", value: f.thinWall2 || f.thinWall || 3, min: 0.001 },
    thinReverse: { label: "Reverse wall side", type: "checkbox", value: !!f.thinReverse },
  };
}
const thinValues = (v) => v.thin
  ? { thinType: v.thinType, thinWall: v.thinWall, thinWall2: v.thinType === 2 ? v.thinWall2 : undefined,
      thinReverse: (!v.thinType && v.thinReverse) || undefined }
  : { thinWall: v.thinWall };
function showThin(fields, v, on) {
  for (const [key, used] of [["thinType", on], ["thinWall", on], ["thinWall2", on && v.thinType === 2],
    ["thinReverse", on && !v.thinType]]) {
    fields[key].closest(".pm-row").hidden = !used;
    fields[key].disabled = !used;
  }
}
