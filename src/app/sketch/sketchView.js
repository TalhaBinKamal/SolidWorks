// Draws the open sketch and finds the snapped point under the pointer.
import * as T from "three";
import { pickReference, proposeDimension, resolveReference } from "../../sketch/dimensions";
import { collectSketchSnaps, renderSketchSvg } from "../../sketch/sketcher";
import { activeSketch, activeUnit, isDrawingDoc, line } from "../currentDocument";
import { $, area, draft, liveDimPill, modifyDimEl, notice } from "../dom";
import { finishDrwChain } from "../drawing/drawingSheet";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { dims, render } from "../viewport/camera";
import { camera, orbit } from "../viewport/scene";
import { updateDimensionPanel } from "./dimensionPanel";
import { finish } from "./sketchTools";
import { dismissSize } from "./typedSize";

let dimShift = false;

export const dist = ([x, y], [u, v]) => Math.hypot(x - u, y - v);

// Closest place on a line, circle or arc near the pointer. Prefers the spot
// where a horizontal or vertical guide crosses a line.
function curveSnap(sk, raw, tol, guide) {
  const ref = pickReference(
    { ...sk, entities: sk.entities.filter((e) => e.kind !== "slot" && !e.controls) },
    raw,
    tol,
  );
  if (!ref?.id || !["edge", "round"].includes(ref.type)) return null;
  const g = resolveReference(sk, ref);
  if (ref.type === "round") {
    const l = dist(raw, g.a);
    return l > 1e-6
      ? [0, 1].map((k) => g.a[k] + ((raw[k] - g.a[k]) * g.r) / l)
      : null;
  }
  const v = [g.b[0] - g.a[0], g.b[1] - g.a[1]];
  const l2 = v[0] ** 2 + v[1] ** 2;
  if (l2 < 1e-9) return null;
  const at = (t) => [g.a[0] + v[0] * t, g.a[1] + v[1] * t];
  for (const k of [0, 1])
    if (guide && Math.abs(raw[k] - guide[k]) < tol && Math.abs(v[k]) > 1e-9) {
      const t = (guide[k] - g.a[k]) / v[k];
      if (t >= 0 && t <= 1 && dist(at(t), raw) < tol * 1.5) return at(t);
    }
  const t = ((raw[0] - g.a[0]) * v[0] + (raw[1] - g.a[1]) * v[1]) / l2;
  return at(T.MathUtils.clamp(t, 0, 1));
}
export function sketchCursor(e) {
  // Ctrl or Alt draws without snapping or relations.
  const free = e.altKey || (!!state.tool && (e.ctrlKey || e.metaKey));
  state.inferOff = free;
  const [w, h] = dims();
  const r = draft.getBoundingClientRect();
  const rawX = (e.clientX - r.left - w / 2 - state.panX) / state.scale,
    rawY = (h / 2 + state.panY - (e.clientY - r.top)) / state.scale;
  if (
    !state.tool ||
    ["Trim Entities", "Split Entities", "Extend Entities"].includes(state.tool) ||
    state.tool === "Smart Dimension" ||
    state.dimDrag ||
    state.cornerPicker ||
    state.sketchEditPick
  ) {
    dimShift = e.shiftKey;
    state.lastSnap = null;
    return [rawX, rawY];
  }
  const sk = activeSketch();
  const snaps = collectSketchSnaps(sk).concat(state.supportSnaps);
  const tol = 8 / state.scale;

  state.lastSnap = null;
  let nearest = tol;
  if (!free)
    for (const s of snaps) {
      const d = Math.hypot(s.pt[0] - rawX, s.pt[1] - rawY);
      if (d < nearest) {
        state.lastSnap = s;
        nearest = d;
      }
    }
  if (state.lastSnap) return [...state.lastSnap.pt];

  let x = rawX,
    y = rawY;
  // Horizontal / Vertical alignment inference to previous sketch point
  if (!free && state.points.length && state.tool && state.tool !== "Smart Dimension") {
    const last = state.points[state.points.length - 1];
    if (Math.abs(y - last[1]) < tol * 0.7) y = last[1];
    if (Math.abs(x - last[0]) < tol * 0.7) x = last[0];
  }
  const step = state.sketchSnap && !free ? 5 : 0.01;
  const rounded = [Math.round(x / step) * step, Math.round(y / step) * step];
  const curve =
    !free && sk && curveSnap(sk, [rawX, rawY], 5 / state.scale, state.points.at(-1));
  if (curve) {
    // A grid point on the same curve gives a round coordinate.
    const near = curveSnap(sk, rounded, 5 / state.scale);
    const p =
      dist(rounded, [rawX, rawY]) < tol && near && dist(near, rounded) < 1e-6
        ? rounded
        : curve;
    state.lastSnap = { pt: p, kind: "curve" };
    return [...p];
  }
  return rounded;
}

// The line chain that is being drawn, if it continues a line or an arc.
function lineChain() {
  const at = state.points[0];
  if (state.tool !== "Line" || state.points.length !== 1) return null;
  if (state.chain?.at !== at)
    state.chain = {
      at, arc: false, left: false, back: false,
      joined: !!activeSketch()?.entities.some((e) => ["line", "arc"].includes(e.kind) &&
        [[e.x1, e.y1], [e.x2, e.y2]].some((q) => dist(q, at) < 1e-3)),
    };
  return state.chain.joined ? state.chain : null;
}
export const arcNext = () => !!lineChain()?.arc;
export function toggleChainArc() {
  const chain = lineChain();
  if (!chain) return false;
  chain.arc = !chain.arc;
  liveDimPill.hidden = true;
  return true;
}
// Moving away from the last point, back to it and away again also switches
// between a line and a tangent arc.
export function followChain(p) {
  const chain = lineChain();
  if (!chain) return;
  const d = dist(p, chain.at) * state.scale;
  if (d < 6) chain.back = chain.left;
  else if (d > 16) {
    if (chain.back) toggleChainArc();
    chain.left = true;
    chain.back = false;
  }
}

// Ending a chain releases its last point. Each line segment has already
// been saved, while polygons and splines still need to be committed.
export function placementLabel(name, count) {
  if (!count) return "";
  if (["Line", "Centerline", "Hidden Line"].includes(name)) return "End Chain";
  if (name === "Polygon" && count >= 3) return "Finish Polygon";
  if (name === "Spline" && count >= 2) return "Finish Spline";
  return "Start Over";
}

export function updatePlacementButton() {
  const button = $("#end-chain");
  if (!button) return;
  const label = isDrawingDoc()
    ? placementLabel(state.drwTool, state.drwPts.length)
    : placementLabel(state.tool, state.dimPick?.length || state.points.length);
  button.hidden = !label;
  if (button.textContent !== label) button.textContent = label;
}

export function endPlacement(cancel = false) {
  dismissSize();
  liveDimPill.hidden = true;
  if (isDrawingDoc()) {
    if (cancel) state.drwPts = [];
    finishDrwChain();
    state.drwSel = -1;
  } else {
    if (!cancel && (state.tool === "Polygon" || state.tool === "Spline")) finish();
    state.points = [];
    state.dimPick = state.lastSnap = state.lastEntityTap = null;
    state.sketchSel = [];
    draw();
  }
  ui();
  const active = isDrawingDoc() ? state.drwTool : state.tool;
  notice(active ? `${active} · Ready for a new selection or start point · Esc to Select` : "Select an entity");
}

// Other sketches of the same plane, drawn in gray behind the open one.
export function drawnSketches() {
  if (state.sketchSupport) return [];
  return state.doc.items.filter(
    (f, idx) => idx !== state.activeSketchIdx && line(f) && !f.hidden && f.plane === state.plane,
  );
}

export function draw(cur) {
  if (!state.inSketchMode) return;
  updatePlacementButton();
  const key = [state.scale, state.panX, state.panY, area.clientWidth, area.clientHeight].join();
  if (state.sketchStart.viewKey !== key) {
    state.sketchStart.viewKey = key;
    const frame = state.sketchStart.frame;
    camera.quaternion.setFromRotationMatrix(frame);
    orbit.target.set(-state.panX / state.scale, state.panY / state.scale, 0).applyMatrix4(frame);
    camera.position.set(-state.panX / state.scale, state.panY / state.scale, 1200).applyMatrix4(frame);
    camera.zoom = state.scale;
    camera.updateProjectionMatrix();
    render();
  }
  const [w, h] = dims();
  const sk = state.dimPreviewSketch || activeSketch();
  const u = activeUnit();
  const dimensioning =
    state.tool === "Smart Dimension" && sk && cur && modifyDimEl.hidden;
  const hoverRef = dimensioning
    ? pickReference(sk, cur, 8 / state.scale, state.sketchSupport?.loops)
    : null;
  const dimPreview = dimensioning
    ? proposeDimension(sk, state.dimPick, cur, dimShift, state.dimMode)
    : null;
  if (state.dimReference && dimPreview) dimPreview.driven = true;
  updateDimensionPanel(dimPreview);
  draft.innerHTML = renderSketchSvg({
    w,
    h,
    scale: state.scale,
    sketch: sk,
    otherSketches: [
      ...drawnSketches(),
      ...(state.sketchEditPick && state.dimPreviewSketch && activeSketch()
        ? [activeSketch()]
        : []),
    ],
    panX: state.panX,
    panY: state.panY,
    showGrid: state.sketchSnap,
    supportLoops: state.sketchSupport?.loops,
    tool: arcNext() ? "Tangent Arc" : state.tool,
    points: state.points,
    cursor: cur,
    snapInfo: state.lastSnap,
    selectedIds: state.sketchSel,
    pickedRefs: state.sketchSel.filter((k) => k.includes("#") || k === "origin"),
    showRelations: state.showRelations,
    unitFactor: u.factor,
    unitLen: u.len,
    dimPreview,
    dimReferences: dimensioning ? [hoverRef, ...(state.dimPick || [])] : [],
  });
  if (state.sketchWindow?.end) {
    const {
      start: [a, b],
      end: [x, y],
    } = state.sketchWindow;
    const crossing = x < a;
    draft.insertAdjacentHTML(
      "beforeend",
      '<rect pointer-events="none" x="' +
        (w / 2 + state.panX + Math.min(a, x) * state.scale) +
        '" y="' +
        (h / 2 + state.panY - Math.max(b, y) * state.scale) +
        '" width="' +
        Math.abs(x - a) * state.scale +
        '" height="' +
        Math.abs(y - b) * state.scale +
        '" fill-opacity=".12" ' +
        (crossing
          ? 'fill="#37b54b" stroke="#148337" stroke-dasharray="5,3"'
          : 'fill="#438aea" stroke="#125eac"') +
        "/>",
    );
  }
  if (state.cornerPicker)
    draft.insertAdjacentHTML(
      "beforeend",
      state.cornerPicker.markup(([x, y]) => [
        w / 2 + state.panX + x * state.scale,
        h / 2 + state.panY - y * state.scale,
      ]),
    );
}
