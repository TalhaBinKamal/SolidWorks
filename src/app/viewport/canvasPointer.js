// Mouse and touch input on the 3D canvas.
import * as T from "three";
import * as assembly from "../../assembly/assembly";
import { motionStudy } from "../../assembly/motionStudy";
import { facePatch, supportFromHit } from "../../geometry/faces";
import { assemblyApp } from "../assemblyTools";
import { act } from "../commands";
import { isDrawingDoc, item, line } from "../currentDocument";
import { canvas, faceBar, notice, startupPicker, zoomBox } from "../dom";
import { showContextMenu } from "../shell/contextMenus";
import { ui } from "../shell/refresh";
import { pickRadius } from "../sketch/sketchPointer";
import { state } from "../state";
import { beginOrbit, dims, fit, pushViewHistory, render } from "./camera";
import {
  chooseSupport, clearFace, clearHover, hover, pick, pickPlane, presentFace, stopPicking,
  useExistingProfile,
} from "./picking";
import { rebuild } from "./rebuild";
import { camera, helpers, model, orbit, previewGroup } from "./scene";

let lastMiddleClick = -Infinity;
function boxSelect(from, to) {
  const crossing = to.x < from.x, rect = canvas.getBoundingClientRect();
  const [lo, hi] = [[Math.min(from.x, to.x), Math.min(from.y, to.y)], [Math.max(from.x, to.x), Math.max(from.y, to.y)]];
  const v = new T.Vector3(), ids = [];
  for (const o of model.children) {
    const id = o.userData.id, pos = o.geometry?.attributes.position;
    if (!o.visible || !pos || !state.doc.items[id]) continue;
    let inside = 0, a = [Infinity, Infinity], b = [-Infinity, -Infinity];
    const step = Math.max(1, Math.floor(pos.count / 20000));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(camera);
      const p = [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
      for (const k of [0, 1]) { a[k] = Math.min(a[k], p[k]); b[k] = Math.max(b[k], p[k]); }
      if (p.every((x, k) => x >= lo[k] && x <= hi[k])) inside++;
    }
    const whole = [0, 1].every((k) => a[k] >= lo[k] && b[k] <= hi[k]);
    let hit = whole || (crossing && inside);
    if (!hit && crossing && a.every((x, k) => x < hi[k]) && b.every((x, k) => x > lo[k]))
      // The window can lie within one large face, with no corner inside it.
      hit = [[0.5, 0.5], [0, 0], [0, 1], [1, 0], [1, 1]].some(([s, t]) =>
        rayAt({ clientX: lo[0] + s * (hi[0] - lo[0]), clientY: lo[1] + t * (hi[1] - lo[1]) }).intersectObject(o, false).length);
    if (hit && !ids.includes(id)) ids.push(id);
  }
  clearFace();
  state.selectedPlane = false;
  state.sel = ids.at(-1) ?? -1;
  rebuild();
  state.boxed = ids.length > 1 ? ids : [];
  for (const o of model.children)
    if (state.boxed.includes(o.userData.id) && o.children[0]?.isLineSegments) o.children[0].material.color?.set(0x004ec4);
  if (state.boxed.length) document.querySelectorAll("#tree [data-item-idx]").forEach((row) => { if (state.boxed.includes(+row.dataset.itemIdx)) row.classList.add("active"); });
  render();
  notice(ids.length ? (ids.length > 1 ? ids.length + " bodies selected" : state.doc.items[state.sel].name + " selected")
    : "Nothing selected · To rotate, drag with the middle button, hold Alt while dragging, or turn on Rotate View");
}
const boxMark = document.createElement("div");

let leftDrag = null,
  componentMove = null;
const rayAt = (e) => {
  const box = canvas.getBoundingClientRect();
  const ray = new T.Raycaster();
  ray.setFromCamera(new T.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
  return ray;
};
// In an assembly a drag on a free component moves it, and a right drag turns it.
function startComponentDrag(e, turn) {
  if (state.doc.docType !== "Assembly" || state.exploded || state.propOpen || state.measuring || state.sectionState.active || motionStudy.isOpen) return null;
  const hit = rayAt(e).intersectObjects(model.children.filter((o) => o.isMesh && o.visible), false)[0];
  return hit ? assembly.componentDrag(assemblyApp(), hit, turn) : null;
}
let rightDrag = null;
let skipMenu = false;
function endLeftDrag(e) {
  if (leftDrag?.id !== e.pointerId) return;
  if (componentMove) {
    const drag = componentMove;
    componentMove = null;
    drag.end(e.type === "pointercancel");
  }
  if (leftDrag?.rotating) {
    canvas.style.cursor = "";
    if (state.measuring && e.type === "pointerup") e.stopImmediatePropagation();
  }
  const { boxing, from, to } = leftDrag;
  leftDrag = null;
  boxMark.hidden = true;
  if (boxing && e.type === "pointerup" && !state.propOpen && !state.measuring && !state.pickingPlane && !state.sectionState.active && !motionStudy.isOpen) boxSelect(from, to);
}

// Connects the page to the functions above. Called once at startup.
export function wireCanvasPointer() {
  boxMark.className = "select-box";
  boxMark.hidden = true;
  canvas.parentElement.append(boxMark);
  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 2 || state.inSketchMode || isDrawingDoc()) return;
    const drag = startComponentDrag(e, true);
    if (!drag) return;
    rightDrag = { drag, x: e.clientX, y: e.clientY, moved: false };
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
  }, true);
  canvas.addEventListener("pointermove", (e) => {
    if (!rightDrag) return;
    const dx = e.clientX - rightDrag.x, dy = e.clientY - rightDrag.y;
    if (!rightDrag.moved && Math.hypot(dx, dy) <= 4) return;
    Object.assign(rightDrag, { moved: true, x: e.clientX, y: e.clientY });
    rightDrag.drag.move(rayAt(e), dx, dy);
    e.stopImmediatePropagation();
  }, true);
  for (const event of ["pointerup", "pointercancel"])
    canvas.addEventListener(event, (e) => {
      if (!rightDrag) return;
      const { drag, moved } = rightDrag;
      rightDrag = null;
      skipMenu = moved;
      drag.end(event === "pointercancel");
      if (moved) e.stopImmediatePropagation();
    }, true);
  canvas.addEventListener("contextmenu", (e) => {
    if (!skipMenu) return;
    skipMenu = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  canvas.addEventListener("pointerdown", (e) => {
    if (e.button === 1) orbit.mouseButtons.MIDDLE = e.shiftKey ? T.MOUSE.DOLLY : T.MOUSE.ROTATE;
    if (e.pointerType !== "mouse" || e.button !== 0 || state.zoomAreaActive ||
        !orbit.enabled || state.inSketchMode || isDrawingDoc()) return;
    leftDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: { x: e.clientX, y: e.clientY }, rotating: false };
  }, true);
  canvas.addEventListener("pointermove", (e) => {
    if (leftDrag?.id !== e.pointerId || !(e.buttons & 1)) return;
    const dx = e.clientX - leftDrag.x, dy = e.clientY - leftDrag.y;
    if (!leftDrag.rotating) {
      if (Math.hypot(dx, dy) <= 4) return;
      leftDrag.rotating = true;
      state.downPos = null;
      componentMove = startComponentDrag({ clientX: leftDrag.x, clientY: leftDrag.y });
      if (componentMove) canvas.style.cursor = "move";
    }
    if (componentMove) {
      componentMove.move(rayAt(e));
      return e.stopImmediatePropagation();
    }
    if (leftDrag.boxing || !(leftDrag.orbiting || state.leftRotates || e.altKey)) {
      leftDrag.boxing = true;
      leftDrag.to = { x: e.clientX, y: e.clientY };
      const r = canvas.parentElement.getBoundingClientRect(), { from, to } = leftDrag;
      boxMark.hidden = false;
      boxMark.classList.toggle("crossing", to.x < from.x);
      Object.assign(boxMark.style, { left: Math.min(from.x, to.x) - r.left + "px", top: Math.min(from.y, to.y) - r.top + "px", width: Math.abs(dx) + "px", height: Math.abs(dy) + "px" });
      return e.stopImmediatePropagation();
    }
    if (!leftDrag.orbiting) {
      leftDrag.orbiting = true;
      beginOrbit();
      canvas.style.cursor = "grabbing";
    }
    leftDrag.x = e.clientX;
    leftDrag.y = e.clientY;
    const radians = 2 * Math.PI * orbit.rotateSpeed / canvas.clientHeight;
    if (dx) orbit.rotateLeft(dx * radians);
    if (dy) orbit.rotateUp(dy * radians);
    e.stopImmediatePropagation();
  }, true);
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(event, endLeftDrag, true);

  canvas.onpointerdown = (e) => {
    faceBar.hidden = true;
    cancelAnimationFrame(state.hoverRequest);
    if (state.hoverMark) {
      clearHover();
      render();
    }
    if (e.button === 1) {
      e.preventDefault();
      if (e.timeStamp - lastMiddleClick < 350) fit();
      lastMiddleClick = e.timeStamp;
    }
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    if (state.zoomAreaActive) {
      state.zoomStart = [e.offsetX, e.offsetY];
      zoomBox.hidden = false;
      Object.assign(zoomBox.style, {
        left: e.offsetX + "px",
        top: e.offsetY + "px",
        width: "0px",
        height: "0px",
      });
      return;
    }
    state.downPos = [e.clientX, e.clientY];
  };
  canvas.onpointermove = (e) => {
    if (state.zoomStart) {
      Object.assign(zoomBox.style, {
        left: Math.min(state.zoomStart[0], e.offsetX) + "px",
        top: Math.min(state.zoomStart[1], e.offsetY) + "px",
        width: Math.abs(e.offsetX - state.zoomStart[0]) + "px",
        height: Math.abs(e.offsetY - state.zoomStart[1]) + "px",
      });
      return;
    }
    if (state.solidSelection && !e.buttons) {
      cancelAnimationFrame(state.hoverRequest);
      state.hoverRequest = requestAnimationFrame(() => state.solidSelection?.move(e, pickRadius(e)));
      return;
    }
    if (e.buttons || state.propOpen || !startupPicker.hidden) return;
    cancelAnimationFrame(state.hoverRequest);
    state.hoverRequest = requestAnimationFrame(() => {
      if (!state.inSketchMode && !state.propOpen) hover(e);
    });
  };
  canvas.onpointerleave = () => {
    state.solidSelection?.move(null);
    cancelAnimationFrame(state.hoverRequest);
    if (state.hoverMark) {
      clearHover();
      render();
    }
  };
  canvas.onpointerup = (e) => {
    if (e.button !== 0) return;
    if (state.zoomStart) {
      const [vw, vh] = dims();
      const bw = Math.abs(e.offsetX - state.zoomStart[0]),
        bh = Math.abs(e.offsetY - state.zoomStart[1]);
      if (bw > 10 && bh > 10) {
        pushViewHistory();
        const shift = new T.Vector3(
          (e.offsetX + state.zoomStart[0] - vw) / 2,
          (vh - e.offsetY - state.zoomStart[1]) / 2,
          0,
        )
          .divideScalar(camera.zoom)
          .applyQuaternion(camera.quaternion);
        orbit.target.add(shift);
        camera.position.add(shift);
        camera.zoom = T.MathUtils.clamp(
          camera.zoom * Math.min(vw / bw, vh / bh) * 0.9,
          0.02,
          1000,
        );
        camera.updateProjectionMatrix();
        render();
      }
      zoomBox.hidden = true;
      state.zoomAreaActive = false;
      state.zoomStart = null;
      ui();
      return;
    }
    if (state.sectionEditor && state.downPos) {
      const [x, y] = state.downPos;
      state.downPos = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
      const {hit} = pick(e);
      const face = supportFromHit(hit, facePatch(hit));
      if (face) state.sectionEditor.setFace(face.matrix);
      else notice("Select a flat face or choose a plane in the Section View panel.");
      return;
    }
    if (state.solidSelection && state.downPos) {
      const [x, y] = state.downPos;
      state.downPos = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
      cancelAnimationFrame(state.hoverRequest);
      return state.solidSelection.select(e, pickRadius(e));
    }
    if (state.pickSheetEdge && state.downPos) {
      const [x, y] = state.downPos;
      state.downPos = null;
      if (Math.hypot(e.clientX - x, e.clientY - y) > 4) return;
      const { ray } = pick(e);
      const [hit] = ray.intersectObjects(previewGroup.children, false);
      if (hit) state.pickSheetEdge(hit.point);
      return;
    }
    if (
      !state.downPos ||
      state.propOpen ||
      Math.hypot(e.clientX - state.downPos[0], e.clientY - state.downPos[1]) > 4
    )
      return;
    state.downPos = null;
    const { hit, ray } = pick(e);
    const patch = facePatch(hit);
    if (state.pickingPlane && state.pendingFeature && hit && line(state.doc.items[hit.object.userData.id]))
      return useExistingProfile(hit.object.userData.id);
    if (state.pickingPlane && !hit) {
      const planeHit = ray
        .intersectObjects(helpers.children, true)
        .find((h) => h.object.userData.plane);
      if (planeHit) return pickPlane(planeHit.object.userData.plane);
    }
    presentFace(e, hit, patch);
    if (state.pickingPlane && state.selectedFace?.support) {
      const pending = state.pendingFeature;
      stopPicking();
      chooseSupport(pending);
    }
  };
  canvas.ondblclick = () => {
    if (item() && !state.pickingPlane && !state.propOpen) act("Edit Feature");
  };
  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    if (state.propOpen) return;
    const { hit } = pick(e);
    presentFace(e, hit, facePatch(hit));
    showContextMenu(e);
  });
}
