// Picking faces, planes, edges and bodies in the graphics area.
import * as T from "three";
import { sectionEditorControls } from "../../evaluate/sectionEditor";
import { blendTargets } from "../../features/edgeBlends";
import { profileFrame } from "../../features/extrusion";
import { faceOverlay, facePatch, supportFromHit } from "../../geometry/faces";
import { initialOffset, newSection } from "../../geometry/section";
import { sketch3dCommand } from "../../sketch/sketch3d";
import { assemblyApp } from "../assemblyTools";
import { nextFeatureName } from "../bodies";
import { act } from "../commands";
import { activeUnit, fmtLen, item } from "../currentDocument";
import { change } from "../documents";
import { $, area, canvas, escape, faceBar, ico, notice, planeChooser, propForm } from "../dom";
import { closePropertyManager, openPropertyManager } from "../panels/propertyManager";
import { renderButtons } from "../shell/commandManager";
import { renderFlyoutTree, tree } from "../shell/featureTree";
import { ui } from "../shell/refresh";
import { pickRadius } from "../sketch/sketchPointer";
import { enterSketchMode } from "../sketch/sketchSession";
import { state } from "../state";
import { fit, pushViewHistory, render } from "./camera";
import { rebuildHelpers } from "./referenceGeometry";
import { camera, model, orbit, scene, sectionLayer, sketch3dLayer } from "./scene";

let hovering = null;

function removeMark(group) {
  if (!group) return;
  scene.remove(group);
  group.children.forEach((o) => {
    o.geometry.dispose();
    o.material.dispose();
  });
}
export function clearHover() {
  removeMark(state.hoverMark);
  state.hoverMark = null;
  hovering = null;
}
export function clearFace() {
  clearHover();
  removeMark(state.faceMark);
  state.faceMark = null;
  state.selectedFace = null;
  faceBar.hidden = true;
}
export function editSection() {
  if (state.inSketchMode)
    return notice("Exit the sketch before creating a section view.");
  if (!model.children.some((o) => o.isMesh))
    return notice("Open a part or assembly to use Section View.");
  const face = state.selectedFace?.support;
  clearFace();
  const next = structuredClone(state.doc.sectionView || newSection());
  next.active = true;
  const first = next.planes[0];
  if (face) Object.assign(first, { ref: 3, face: face.matrix, offset: 0 });
  else if (state.selectedPlane?.matrix && !state.sectionState.active) {
    Object.assign(first, { ref: 3, face: state.selectedPlane.matrix, offset: 0 });
    state.selectedPlane = false;
  } else if (state.selectedPlane && !state.sectionState.active) {
    const ref = ["Front", "Top", "Right"].indexOf(state.plane);
    Object.assign(first, { ref: Math.max(0, ref), offset: state.planeOffset });
    state.selectedPlane = false;
  } else if (!state.doc.sectionView) {
    first.offset = initialOffset(new T.Box3().setFromObject(model), first.ref);
  }
  openPropertyManager(
    "Section View",
    [],
    () =>
      change(() => {
        state.doc.sectionView = next;
      }),
    {
      onCleanup() {
        state.sectionEditor?.dispose();
        state.sectionEditor = null;
        state.sectionState = state.doc.sectionView || newSection();
        sectionLayer.update(state.sectionState);
        render();
      },
    },
  );
  state.sectionState = next;
  state.sectionEditor = sectionEditorControls({
    panel: propForm.querySelector(".pm-body"),
    svg: $("#section-gizmo"),
    camera,
    model,
    state: next,
    items: state.doc.items,
    unit: activeUnit(),
    ico,
    escape,
    preview(index, show) {
      const info = sectionLayer.update(next, index, show);
      render();
      return info;
    },
  });
  ui();
}

export function pick(e, objects = model.children) {
  const r = canvas.getBoundingClientRect(),
    ray = new T.Raycaster();
  ray.params.Line.threshold = 4 / camera.zoom;
  ray.setFromCamera(
    {
      x: ((e.clientX - r.left) / r.width) * 2 - 1,
      y: 1 - ((e.clientY - r.top) / r.height) * 2,
    },
    camera,
  );
  const hit = ray
    .intersectObjects(objects, false)
    .find(sectionLayer.visibleAt);
  if (hit && sectionLayer.capBefore(ray, hit.distance)) return {ray};
  if (hit) hit.rayDirection = ray.ray.direction;
  return { hit, ray };
}
// Keep the unmodified source pickable while the PropertyManager draws its preview.
export function setReferencePicker(callback, treePick = false) {
  clearHover();
  state.solidSelection = callback && {
    tree: treePick && ((index, ref) => {
      try { callback(ref || { item: state.doc.items[index] }); }
      catch (error) { notice(error.message); }
    }),
    move(e) {
      if (e) return hover(e);
      clearHover();
      render();
    },
    select(e, tolerance) {
      const { hit, ray } = pick(e);
      clearHover();
      render();
      if (!hit) return notice("Pick geometry on the model.");
      const patch = facePatch(hit);
      const ref = {
        hit, patch, item: state.doc.items[hit.object.userData.id],
        support: supportFromHit(hit, patch),
        get vertex() {
          if (!patch) return;
          let best, limit = tolerance / camera.zoom;
          for (const { a, b } of patch.boundary)
            for (const p of [a, b]) {
              const d = ray.ray.distanceToPoint(p);
              if (d < limit) [best, limit] = [p, d];
            }
          return best;
        },
        get edge() {
          if (!patch) return;
          const { bySegment } = blendTargets(hit.object.geometry);
          let best, limit = (tolerance / camera.zoom) ** 2;
          for (const edge of patch.boundary) {
            const d = ray.ray.distanceSqToSegment(edge.a, edge.b);
            if (d <= limit && bySegment.has(edge)) {
              limit = d;
              best = bySegment.get(edge);
            }
          }
          return best;
        },
      };
      try { callback(ref); } catch (error) { notice(error.message); }
    },
  };
  if (state.propOpen && state.expandedNodes.has("flyout")) renderFlyoutTree();
}

export function hover(e) {
  const { hit, ray } = pick(e);
  const p =
    hit?.point ||
    ray.ray.intersectPlane(
      new T.Plane().setFromNormalAndCoplanarPoint(
        ray.ray.direction,
        orbit.target,
      ),
      new T.Vector3(),
    );
  if (p)
    $("#coords").textContent = ["X", "Y", "Z"]
      .map((n, i) => n + ": " + fmtLen(p.getComponent(i)))
      .join("  ");
  const patch = facePatch(hit);
  if (patch === hovering || (patch === state.selectedFace?.patch && !state.hoverMark))
    return;
  clearHover();
  if (patch && patch !== state.selectedFace?.patch) {
    hovering = patch;
    state.hoverMark = faceOverlay(
      hit,
      patch,
      false,
      sectionLayer.planesFor(hit.object),
    );
    state.hoverMark.traverse(o => { if (o.material) o.material.clipIntersection = state.sectionState.zonal; });
    scene.add(state.hoverMark);
  }
  render();
}
export function presentFace(e, hit, patch) {
  clearFace();
  state.selectedPlane = false;
  state.sel = hit?.object.userData.id ?? -1;
  const support = patch && !state.exploded ? supportFromHit(hit, patch) : null;
  if (patch) {
    state.selectedFace = { patch, support, point: hit.point, object: hit.object, faceIndex: hit.faceIndex };
    state.faceMark = faceOverlay(
      hit,
      patch,
      true,
      sectionLayer.planesFor(hit.object),
    );
    state.faceMark.traverse(o => { if (o.material) o.material.clipIntersection = state.sectionState.zonal; });
    scene.add(state.faceMark);
  }
  for (const o of model.children) {
    const on = !patch && o.userData.id === state.sel;
    o.material.color?.set(on && !o.isMesh ? "#5ca8f8" : o.userData.baseColor);
    if (o.children[0]?.isLineSegments && !o.children[0].material.isLineDashedMaterial)
      o.children[0].material.color.set(on ? 0x004ec4 : 0x1d252e);
  }
  ui();
  render();
  if (!patch) return;
  const u = activeUnit();
  notice(
    (patch.curved ? "Curved face" : "Planar face") +
      " · " +
      item().name +
      " · " +
      (patch.area * u.factor ** 2).toFixed(2) +
      " " +
      u.len +
      "²" +
      (!support ? " · Select a flat face or reference plane for a sketch" : ""),
  );
  if (e.button !== 0 || state.pickingPlane) return;
  faceBar.innerHTML = renderButtons(
    support
      ? "Face Sketch:Sketch,NormalTo,|,Extruded Boss/Base,Extruded Cut,Hole Wizard,|,Edit Feature,Hide/Show,Edit Material,Appearance"
      : "Edit Feature,Hide/Show,Edit Material,Appearance",
    "icon",
  );
  for (const b of faceBar.querySelectorAll("button")) {
    if (b.dataset.act === "Face Sketch") b.title = "Sketch on selected face";
    if (b.dataset.act === "NormalTo") b.title = "Normal To (Ctrl+8)";
    b.setAttribute("aria-label", b.title);
  }
  faceBar.hidden = false;
  faceBar.style.left =
    Math.max(
      4,
      Math.min(e.offsetX + 12, area.clientWidth - faceBar.offsetWidth - 36),
    ) + "px";
  faceBar.style.top = Math.max(40, e.offsetY - 42) + "px";
}
export function start3dSketch(edited) {
  clearFace();
  sketch3dCommand({
    ...assemblyApp(), canvas, layer: sketch3dLayer,
    setSpacePicker(fn) {
      clearHover();
      state.solidSelection = {
        move(e) { fn.move(e, e ? pickRadius(e) : 0); },
        select(e, tolerance) {
          // A model corner under the pointer takes the point.
          let vertex;
          const { hit, ray } = pick(e), patch = hit && hit.object.isMesh && facePatch(hit);
          let limit = tolerance / camera.zoom;
          for (const edge of patch?.boundary || [])
            for (const p of [edge.a, edge.b]) {
              const d = ray.ray.distanceToPoint(p);
              if (d < limit) [vertex, limit] = [p, d];
            }
          fn.select(e, tolerance, vertex);
        },
      };
    },
  }, edited, nextFeatureName("3DSketch"));
}
export function selectSourceBody(command, solids) {
  const targets = solids.map(o => state.doc.items[o.userData.id]);
  const start = (item, hit, patch) => {
    if (!targets.includes(item)) return notice("Select a visible solid body.");
    closePropertyManager();
    clearFace();
    state.sel = state.doc.items.indexOf(item);
    if (hit?.object) presentFace({}, hit, patch);
    act(command);
  };
  openPropertyManager(command, [{
    title: "Body selection",
    fields: { body: { label: "Body", options: ["Select a body", ...targets.map(f => f.name)], value: 0 } },
  }], v => start(targets[v.body - 1]), {
    icon: command,
    info: "Pick a body in the graphics area or flyout tree to continue.",
    onPreview(v) { propForm.querySelector(".pm-ok").disabled = !v.body; },
    onCleanup() { setReferencePicker(null); },
  });
  setReferencePicker(({item,hit,patch}) => start(item, hit, patch), true);
}

export function useExistingProfile(index) {
  const feature = state.pendingFeature;
  stopPicking();
  state.pendingFeature = "";
  clearFace();
  state.sel = index;
  act(feature);
}

export function chooseSupport(feature = "") {
  if (state.inSketchMode || state.propOpen) return;
  if (state.selectedFace?.support || state.selectedPlane) {
    enterSketchMode();
    state.pendingFeature = feature;
    return;
  }
  state.pickingPlane = true;
  state.pendingFeature = feature;
  planeChooser.hidden = false;
  planeChooser.innerHTML =
    "<b>" +
    escape(feature || "Sketch") +
    (feature ? "</b><span>Pick a sketch, plane or planar face</span>" :
      "</b><span>Select a plane or planar face</span>") +
    renderButtons("Front:Front,Top:Top,Right:Right,Cancel Sketch:X");
  if (!model.children.length) fit("Isometric");
  rebuildHelpers();
  render();
  notice("Select a reference plane or click a flat face in the graphics area.");
}
export function stopPicking() {
  if (!state.pickingPlane) return;
  state.pickingPlane = false;
  planeChooser.hidden = true;
  rebuildHelpers();
  render();
}
export function normalView(support) {
  const frame = new T.Matrix4().fromArray(support.matrix);
  const z = new T.Vector3().setFromMatrixColumn(frame, 2);
  orbit.target.setFromMatrixPosition(frame);
  const distance = Math.max(1200, new T.Box3().setFromObject(model).getSize(new T.Vector3()).length() * 1.1);
  camera.far = Math.max(20000, 3 * distance);
  camera.position.copy(orbit.target).addScaledVector(z, distance);
  camera.quaternion.setFromRotationMatrix(frame);
  camera.updateMatrixWorld();
  camera.zoom = Math.min(
    (0.68 * area.clientWidth) / Math.max(0.01, support.size[0]),
    (0.68 * area.clientHeight) / Math.max(0.01, support.size[1]),
  );
  camera.updateProjectionMatrix();
  state.view = "Normal To";
  render();
}
export function normalTo() {
  if (state.selectedPlane?.matrix) return normalView(state.selectedPlane);
  if (!state.selectedFace?.support) return fit(state.plane);
  pushViewHistory();
  normalView(state.selectedFace.support);
}
export function pickPlane(name) {
  if (state.propOpen || state.inSketchMode) return;
  const custom = (state.doc.planes || []).find((p) => p.name === name);
  const pending = state.pendingFeature;
  presentFace({}, null, null);
  state.plane = custom?.base || name;
  state.planeOffset = custom?.support ? 0 : custom?.offset || 0;
  const frame = custom && profileFrame({ plane: custom.base, planeOffset: custom.offset, support: custom.support });
  state.selectedPlane = custom
    ? { matrix: frame.toArray(), size: custom.support?.size || [100, 100], loops: [], planeName: custom.name }
    : true;
  if (custom) state.planeOffset = 0;
  if (state.pickingPlane) {
    stopPicking();
    enterSketchMode();
    state.pendingFeature = pending;
  } else {
    if (custom) normalView(state.selectedPlane);
    else fit(state.plane);
    tree();
    notice(name + " Plane selected · Select Sketch to begin");
  }
}
