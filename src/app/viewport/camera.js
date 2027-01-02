// Camera moves, drawing a frame, the reference triad and the background.
import * as T from "three";
import { updateSilhouette } from "../../geometry/modelEdges";
import { trace } from "../../sketch/sketchCurves";
import { activeSketch, isDrawingDoc } from "../currentDocument";
import { $, area, canvas, faceBar } from "../dom";
import { fitSheet2d } from "../drawing/drawingSheet";
import { ui } from "../shell/refresh";
import { openTaskPane } from "../shell/taskPane";
import { draw } from "../sketch/sketchView";
import { state } from "../state";
import { clearHover } from "./picking";
import {
  camera, dimxpertGroup, model, orbit, previewGroup, renderer, scene, sectionLayer,
} from "./scene";

export const SCENES = {
  "3 Point Faded":
    "linear-gradient(180deg, #9fb4d1 0%, #c8d6e8 28%, #e8eef6 68%, #ffffff 100%)",
  "Plain White": "#ffffff",
  "Studio Room":
    "linear-gradient(180deg, #cfd6df 0%, #e7ebf0 45%, #d6dce4 100%)",
  "Soft Spotlight":
    "radial-gradient(circle at 50% 42%, #ffffff 0%, #dbe4f0 62%, #9eb1c9 100%)",
  "Dark Gradient":
    "linear-gradient(180deg, #273242 0%, #44556b 55%, #677a94 100%)",
};

export const dims = () => [area.clientWidth || 1, area.clientHeight || 1];

export function pushViewHistory() {
  state.viewHistory.push({
    pos: camera.position.clone(),
    target: orbit.target.clone(),
    zoom: camera.zoom,
    view: state.view,
  });
  if (state.viewHistory.length > 25) state.viewHistory.shift();
}

export function render() {
  for (const body of [...model.children, ...previewGroup.children])
    if (body.isMesh && body.children[0]?.isLineSegments)
      updateSilhouette(body.children[0].geometry, camera);
  const pixel = (camera.top - camera.bottom) / camera.zoom / Math.max(1, canvas.clientHeight);
  for (const o of dimxpertGroup.children)
    if (o.userData.pixels) o.scale.set(o.userData.pixels[0] * pixel, o.userData.pixels[1] * pixel, 1);
  renderer.render(scene, camera);
  state.depthHandle?.render();
  state.sectionEditor?.render();
  state.measuring?.render();
  renderTriad();
  $("#viewname").textContent = state.tool
    ? `${state.plane} Plane  |  ${state.sketchSnap ? "5 mm Snap" : "Free"}`
    : `*${state.view}${state.sectionState.active ? " (Section)" : ""}${state.exploded ? " (Exploded)" : ""}`;
  if (sectionLayer.openContours)
    $("#viewname").textContent += " · Open contours left unfilled";
}

function renderTriad() {
  const axis = $("#axis");
  const axes = [
    ["X", 0, "#d13229", "Right"],
    ["Y", 1, "#1e8c3e", "Top"],
    ["Z", 2, "#1c5ec7", "Front"],
  ];
  axis.innerHTML =
    axes
      .map(([n, i, c, viewName]) => {
        const v = new T.Vector3()
          .setComponent(i, 1)
          .applyQuaternion(camera.quaternion.clone().invert());
        const x = v.x * 36;
        const y = -v.y * 36;
        const len = Math.hypot(x, y) || 1;
        const ux = x / len,
          uy = y / len;
        const ax = 54 + x,
          ay = 54 + y;
        const p1x = ax - ux * 6 - uy * 2.5,
          p1y = ay - uy * 6 + ux * 2.5;
        const p2x = ax - ux * 6 + uy * 2.5,
          p2y = ay - uy * 6 - ux * 2.5;
        return (
          `<g data-triad="${viewName}" stroke="${c}" fill="${c}">` +
          `<line x1="54" y1="54" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke-width="1.8"/>` +
          `<polygon points="${ax.toFixed(1)},${ay.toFixed(1)} ${p1x.toFixed(1)},${p1y.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}" stroke="none"/>` +
          `<text stroke="none" font-family="Tahoma, Arial" font-size="11" x="${(50 + x * 1.28).toFixed(1)}" y="${(58 + y * 1.28).toFixed(1)}">${n}</text>` +
          `</g>`
        );
      })
      .join("") +
    `<circle cx="54" cy="54" r="2.2" fill="#46566b"/>`;
}
export function beginOrbit() {
  pushViewHistory();
  faceBar.hidden = true;
  clearHover();
  state.view = "Custom";
}

const VIEW_VECTORS = {
  Isometric: [1, 1, 1],
  Trimetric: [0.85, 0.62, 1.15],
  Dimetric: [1, 0.52, 1],
  Front: [0, 0, 1],
  Back: [0, 0, -1],
  Right: [1, 0, 0],
  Left: [-1, 0, 0],
  Top: [0, 1, 0.0001],
  Bottom: [0, -1, 0.0001],
};

export function fit(name, target = model) {
  if (state.inSketchMode) {
    const box = new T.Box2();
    for (const e of activeSketch()?.entities || [])
      for (const p of trace(e)) box.expandByPoint(new T.Vector2(...p));
    for (const loop of state.sketchSupport?.loops || [])
      for (const p of loop) box.expandByPoint(new T.Vector2(...p));
    if (!box.isEmpty()) {
      const size=box.getSize(new T.Vector2()), c=box.getCenter(new T.Vector2());
      state.scale=T.MathUtils.clamp(.75*Math.min(area.clientWidth/(size.x||1), area.clientHeight/(size.y||1)),.05,150);
      state.panX=-c.x*state.scale; state.panY=c.y*state.scale;
      draw();
      return;
    }
    state.panX = state.panY = 0;
    state.scale = state.sketchSupport
      ? Math.min(
          (0.68 * area.clientWidth) / state.sketchSupport.size[0],
          (0.68 * area.clientHeight) / state.sketchSupport.size[1],
        )
      : 4;
    draw();
    return;
  }
  if (name) pushViewHistory();
  const [w, h] = dims();
  const box = new T.Box3().setFromObject(target);
  const mid = box.isEmpty() ? new T.Vector3() : box.getCenter(new T.Vector3());

  // Keep the entire bounding sphere in front of the camera as it orbits.
  // Orthographic scale is set by zoom, independent of camera distance.
  const distance = Math.max(1200, box.getSize(new T.Vector3()).length() * 1.1);
  camera.far = Math.max(20000, 3 * distance);
  if (name && VIEW_VECTORS[name]) {
    state.view = name;
    camera.up.set(0, 1, 0);
    camera.position
      .copy(mid)
      .addScaledVector(new T.Vector3(...VIEW_VECTORS[name]).normalize(), distance);
  } else {
    camera.position.sub(orbit.target).setLength(distance).add(mid);
  }
  orbit.target.copy(mid);
  orbit.update();
  camera.updateMatrixWorld();

  const ext = new T.Box3();
  const vertex = new T.Vector3();
  target.children.forEach((o) => {
    const p = o.geometry?.attributes?.position;
    if (!p) return;
    for (let i = 0; i < p.count; i++) {
      ext.expandByPoint(
        vertex
          .fromBufferAttribute(p, i)
          .applyMatrix4(o.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse),
      );
    }
  });
  const sz = ext.isEmpty()
    ? new T.Vector3(200, 150, 150)
    : ext.getSize(new T.Vector3());
  camera.zoom = 0.68 * Math.min(w / (sz.x || 200), h / (sz.y || 150));
  camera.updateProjectionMatrix();
  render();
}

export function resize() {
  const [w, h] = dims();
  renderer.setSize(w, h, false);
  Object.assign(camera, {
    left: -w / 2,
    right: w / 2,
    top: h / 2,
    bottom: -h / 2,
  });
  camera.updateProjectionMatrix();
  if (isDrawingDoc()) fitSheet2d();
  else if (state.inSketchMode) draw();
  else render();
}

export function setScene(name) {
  if (!SCENES[name]) return;
  state.sceneName = name;
  area.style.background = SCENES[name];
  if (state.activeTaskTab === "Appearance") {
    state.activeTaskTab = "";
    openTaskPane("Appearance");
  }
  ui();
}

// Connects the page to the functions above. Called once at startup.
export function wireCamera() {
  $("#axis").addEventListener("click", (e) => {
    const g = e.target.closest("[data-triad]");
    if (g) fit(g.dataset.triad);
  });

  orbit.addEventListener("change", render);
  orbit.addEventListener("start", beginOrbit);
}
