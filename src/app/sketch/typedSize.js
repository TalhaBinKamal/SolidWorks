// Typing exact sizes while drawing in a sketch or on a sheet.
import { construct } from "../../sketch/sketchCurves";
import { nextEntId, parseDimensionExpr } from "../../sketch/sketcher";
import { activeSketch, activeUnit, ensureDrawing, fmtLen, isDrawingDoc } from "../currentDocument";
import { $, area, escape, liveDimPill, modifyDimEl, notice } from "../dom";
import { addDrawingEntity, renderSheet2d } from "../drawing/drawingSheet";
import { state } from "../state";
import { commitSketchMutation } from "./sketchSession";
import { finish, finishLine } from "./sketchTools";
import { arcNext, dist, draw } from "./sketchView";

// Numeric input during any sketch or 2D drawing command. Keep the live rubber
// band until the user confirms, then create both the profile and its driving dimensions.
export const sizeBox = $("#size-box");
export function dismissSize() {
  sizeBox.hidden = true;
  sizeBox.innerHTML = "";
}

export function canTypeSize(is2D = false) {
  if (state.propOpen || !modifyDimEl.hidden) return false;
  if (is2D) {
    return (
      isDrawingDoc() &&
      state.drwPts.length === 1 &&
      [
        "Circle",
        "Rectangle",
        "Center Rectangle",
        "Line",
        "Hidden Line",
        "Centerline",
        "Straight Slot",
      ].includes(state.drwTool)
    );
  }
  if (!state.inSketchMode || !state.points.length || arcNext()) return false;
  if (state.points.length === 1) {
    return [
      "Circle",
      "Rectangle",
      "Center Rectangle",
      "Line",
      "Centerline",
      "Midpoint Line",
      "Straight Slot",
      "Centerpoint Straight Slot",
      "Ellipse",
      "Centerpoint Arc",
      "Regular Polygon",
    ].includes(state.tool);
  }
  if (state.points.length === 2) {
    return [
      "Straight Slot",
      "Centerpoint Straight Slot",
      "Ellipse",
      "Centerpoint Arc",
    ].includes(state.tool);
  }
  return false;
}

export function updateLiveDimPill(p, is2D = false) {
  if (!canTypeSize(is2D) || !sizeBox.hidden || !p) {
    liveDimPill.hidden = true;
    return;
  }
  const activeTool = is2D ? state.drwTool : state.tool;
  const pts = is2D ? state.drwPts : state.points;
  const u = activeUnit().len;
  const a = pts[0];
  let text = "";

  if (activeTool === "Circle") {
    const r = dist(a, p);
    text = `Ø ${fmtLen(r * 2)} ${u}  (R ${fmtLen(r)})`;
  } else if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
    const f = activeTool === "Center Rectangle" ? 2 : 1;
    const w = Math.abs(p[0] - a[0]) * f;
    const h = Math.abs(p[1] - a[1]) * f;
    text = `W ${fmtLen(w)} × H ${fmtLen(h)} ${u}`;
  } else if (
    ["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)
  ) {
    const mult = activeTool === "Midpoint Line" ? 2 : 1;
    const len = dist(a, p) * mult;
    const ang = ((Math.atan2(p[1] - a[1], p[0] - a[0]) * 180) / Math.PI + 360) % 360;
    text = `L ${fmtLen(len)} ${u}  ∠ ${ang.toFixed(1)}°`;
  } else if (
    activeTool === "Straight Slot" ||
    activeTool === "Centerpoint Straight Slot"
  ) {
    if (pts.length === 1) {
      const mult = activeTool.startsWith("Centerpoint") ? 2 : 1;
      text = `L ${fmtLen(dist(a, p) * mult)} ${u}`;
    } else {
      const b = pts[1];
      const d = Math.max(1e-6, dist(a, b));
      const w =
        (Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d) *
        2;
      text = `W ${fmtLen(w)} ${u}`;
    }
  } else if (activeTool === "Ellipse") {
    if (pts.length === 1) text = `Rx ${fmtLen(dist(a, p))} ${u}`;
    else {
      const b = pts[1];
      const d = Math.max(1e-6, dist(a, b));
      const ry =
        Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / d;
      text = `Ry ${fmtLen(ry)} ${u}`;
    }
  } else if (activeTool === "Centerpoint Arc") {
    if (pts.length === 1) text = `R ${fmtLen(dist(a, p))} ${u}`;
    else {
      const b = pts[1];
      const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const ang2 = Math.atan2(p[1] - a[1], p[0] - a[0]);
      const deg = (Math.abs(ang2 - ang1) * 180) / Math.PI;
      text = `∠ ${deg.toFixed(1)}°`;
    }
  } else if (activeTool === "Regular Polygon") {
    const r = dist(a, p);
    text = `Ø ${fmtLen(r * 2)} ${u}`;
  }

  if (!text) {
    liveDimPill.hidden = true;
    return;
  }
  liveDimPill.dataset.is2d = is2D ? "1" : "0";
  liveDimPill.innerHTML = `<span>${escape(text)}</span><span class="ldp-hint">Type value</span>`;
  liveDimPill.hidden = false;
  const r = area.getBoundingClientRect();
  liveDimPill.style.left =
    Math.max(
      4,
      Math.min(r.width - liveDimPill.offsetWidth - 8, state.lastMouse[0] - r.left + 18),
    ) + "px";
  liveDimPill.style.top =
    Math.max(
      42,
      Math.min(r.height - liveDimPill.offsetHeight - 8, state.lastMouse[1] - r.top + 18),
    ) + "px";
}

export function typeSize(key, is2D = false) {
  if (!canTypeSize(is2D)) return;
  liveDimPill.hidden = true;
  const activeTool = is2D ? state.drwTool : state.tool;
  const pts = is2D ? state.drwPts : state.points;
  const cur = (is2D ? state.drwCur : state.lastSketchCursor) || [pts[0][0] + 20, pts[0][1]];
  const a = pts[0];
  const b = pts[1];
  const step = pts.length;
  const sx = Math.sign(cur[0] - a[0]) || 1;
  const sy = Math.sign(cur[1] - a[1]) || 1;
  const curAngDeg = ((Math.atan2(cur[1] - a[1], cur[0] - a[0]) * 180) / Math.PI + 360) % 360;
  const unitLen = activeUnit().len;

  // Define field schema per tool & step
  let fields = [];
  let confirmOnFirstEnter = false;
  if (activeTool === "Circle") {
    const curR = Math.max(0.5, dist(a, cur));
    fields = [
      { key: "d", label: "Diameter", unit: "len", def: fmtLen(curR * 2) },
      { key: "r", label: "Radius", unit: "len", def: fmtLen(curR) },
    ];
    confirmOnFirstEnter = true;
  } else if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
    const f = activeTool === "Center Rectangle" ? 2 : 1;
    fields = [
      { key: "w", label: "Width", unit: "len", def: fmtLen(Math.max(1, Math.abs(cur[0] - a[0]) * f)) },
      { key: "h", label: "Height", unit: "len", def: fmtLen(Math.max(1, Math.abs(cur[1] - a[1]) * f)) },
    ];
  } else if (
    ["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)
  ) {
    const mult = activeTool === "Midpoint Line" ? 2 : 1;
    fields = [
      { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur) * mult)) },
      { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
    ];
    confirmOnFirstEnter = true;
  } else if (
    activeTool === "Straight Slot" ||
    activeTool === "Centerpoint Straight Slot"
  ) {
    if (is2D) {
      fields = [
        { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "w", label: "Width", unit: "len", def: fmtLen(16) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
    } else if (step === 1) {
      const mult = activeTool.startsWith("Centerpoint") ? 2 : 1;
      fields = [
        { key: "len", label: "Length", unit: "len", def: fmtLen(Math.max(1, dist(a, cur) * mult)) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const d = Math.max(1e-6, dist(a, b));
      const cw =
        (Math.abs((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) / d) *
        2;
      fields = [{ key: "w", label: "Width", unit: "len", def: fmtLen(Math.max(2, cw)) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Ellipse") {
    if (step === 1) {
      fields = [
        { key: "rx", label: "Radius 1", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "ang", label: "Angle", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const d = Math.max(1e-6, dist(a, b));
      const cry =
        Math.abs((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) / d;
      fields = [{ key: "ry", label: "Radius 2", unit: "len", def: fmtLen(Math.max(1, cry)) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Centerpoint Arc") {
    if (step === 1) {
      fields = [
        { key: "r", label: "Radius", unit: "len", def: fmtLen(Math.max(1, dist(a, cur))) },
        { key: "ang", label: "Start °", unit: "deg", def: curAngDeg.toFixed(1) },
      ];
      confirmOnFirstEnter = true;
    } else {
      const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const a2 = Math.atan2(cur[1] - a[1], cur[0] - a[0]);
      const deg = (Math.abs(a2 - a1) * 180) / Math.PI;
      fields = [{ key: "sweep", label: "Sweep °", unit: "deg", def: Math.max(5, deg).toFixed(1) }];
      confirmOnFirstEnter = true;
    }
  } else if (activeTool === "Regular Polygon") {
    fields = [
      { key: "d", label: "Diameter", unit: "len", def: fmtLen(Math.max(2, dist(a, cur) * 2)) },
      { key: "sides", label: "Sides", unit: "int", def: "6" },
    ];
    confirmOnFirstEnter = true;
  }

  sizeBox.innerHTML =
    fields
      .map((f, i) => {
        const initVal = i === 0 ? (key ? key : f.def) : f.def;
        const uSpan =
          f.unit === "deg" ? "°" : f.unit === "len" ? unitLen : "";
        return (
          `<label>${escape(f.label)}` +
          `<input autocomplete="off" data-sb-key="${f.key}" aria-label="${escape(f.label)}" value="${escape(initVal)}">` +
          `${uSpan ? `<span class="sb-unit">${escape(uSpan)}</span>` : ""}</label>`
        );
      })
      .join("") +
    `<button type="button" class="sb-ok" title="Apply (Enter)">✔</button>` +
    `<button type="button" class="sb-cancel" title="Cancel (Esc)">✖</button>`;
  sizeBox.hidden = false;

  const r = area.getBoundingClientRect();
  sizeBox.style.left =
    Math.max(
      4,
      Math.min(r.width - sizeBox.offsetWidth - 8, state.lastMouse[0] - r.left + 18),
    ) + "px";
  sizeBox.style.top =
    Math.max(
      42,
      Math.min(r.height - sizeBox.offsetHeight - 8, state.lastMouse[1] - r.top + 18),
    ) + "px";

  const inputs = [...sizeBox.querySelectorAll("input")];
  inputs[0].focus();
  if (key) inputs[0].setSelectionRange(key.length, key.length);
  else inputs[0].select();

  const readVal = (f, inp) => {
    const raw = inp.value.trim();
    if (f.unit === "deg") return parseDimensionExpr(raw.replace(/°$/u, ""), 1);
    if (f.unit === "int") return Math.round(Number(raw));
    return parseDimensionExpr(raw, activeUnit().factor);
  };

  function computeResult() {
    const vals = {};
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i];
      const v = readVal(f, inputs[i]);
      if (!Number.isFinite(v)) return null;
      if (f.unit === "len" && (v < 0.1 || v > 100000)) return null;
      if (f.unit === "int" && (v < 3 || v > 64)) return null;
      vals[f.key] = v;
    }

    if (activeTool === "Circle") {
      const rad = vals.d / 2;
      return { end: [a[0] + rad, a[1]], vals };
    }
    if (activeTool === "Rectangle" || activeTool === "Center Rectangle") {
      const f = activeTool === "Center Rectangle" ? 2 : 1;
      return { end: [a[0] + (sx * vals.w) / f, a[1] + (sy * vals.h) / f], vals };
    }
    if (["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(activeTool)) {
      const rad = (vals.ang * Math.PI) / 180;
      const mult = activeTool === "Midpoint Line" ? 0.5 : 1;
      return {
        end: [a[0] + Math.cos(rad) * vals.len * mult, a[1] + Math.sin(rad) * vals.len * mult],
        vals,
      };
    }
    if (activeTool === "Straight Slot" || activeTool === "Centerpoint Straight Slot") {
      if (is2D || step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        const mult = !is2D && activeTool.startsWith("Centerpoint") ? 0.5 : 1;
        return {
          end: [a[0] + Math.cos(rad) * vals.len * mult, a[1] + Math.sin(rad) * vals.len * mult],
          vals,
        };
      }
      const d = Math.max(1e-6, dist(a, b));
      const nx = -(b[1] - a[1]) / d,
        ny = (b[0] - a[0]) / d;
      const side =
        Math.sign((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) || 1;
      return {
        end: [a[0] + nx * side * (vals.w / 2), a[1] + ny * side * (vals.w / 2)],
        vals,
      };
    }
    if (activeTool === "Ellipse") {
      if (step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        return {
          end: [a[0] + Math.cos(rad) * vals.rx, a[1] + Math.sin(rad) * vals.rx],
          vals,
        };
      }
      const d = Math.max(1e-6, dist(a, b));
      const nx = -(b[1] - a[1]) / d,
        ny = (b[0] - a[0]) / d;
      const side =
        Math.sign((b[0] - a[0]) * (cur[1] - a[1]) - (b[1] - a[1]) * (cur[0] - a[0])) || 1;
      return { end: [a[0] + nx * side * vals.ry, a[1] + ny * side * vals.ry], vals };
    }
    if (activeTool === "Centerpoint Arc") {
      if (step === 1) {
        const rad = (vals.ang * Math.PI) / 180;
        return {
          end: [a[0] + Math.cos(rad) * vals.r, a[1] + Math.sin(rad) * vals.r],
          vals,
        };
      }
      const rArc = dist(a, b);
      const startAng = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const sweep = Math.max(0.5, Math.min(359.5, Math.abs(vals.sweep))) * (Math.PI / 180);
      return {
        end: [a[0] + Math.cos(startAng + sweep) * rArc, a[1] + Math.sin(startAng + sweep) * rArc],
        vals,
      };
    }
    if (activeTool === "Regular Polygon") {
      const rad = vals.d / 2;
      const ang = (curAngDeg * Math.PI) / 180;
      return { end: [a[0] + Math.cos(ang) * rad, a[1] + Math.sin(ang) * rad], vals };
    }
    return null;
  }

  function update(e) {
    // Synchronize Diameter <-> Radius live for Circle
    if (activeTool === "Circle" && e?.target) {
      if (e.target === inputs[0]) {
        const d = parseDimensionExpr(inputs[0].value, activeUnit().factor);
        if (Number.isFinite(d) && d > 0) inputs[1].value = fmtLen(d / 2);
      } else if (e.target === inputs[1]) {
        const rad = parseDimensionExpr(inputs[1].value, activeUnit().factor);
        if (Number.isFinite(rad) && rad > 0) inputs[0].value = fmtLen(rad * 2);
      }
    }
    const res = computeResult();
    if (!res) return null;
    if (is2D) {
      state.drwCur = res.end;
      renderSheet2d();
    } else {
      draw(res.end);
    }
    return res;
  }

  function confirm() {
    const res = update();
    if (!res)
      return notice("Enter a positive dimension from 0.1 to 100000 mm");
    dismissSize();
    const { end, vals } = res;

    if (is2D) {
      const drw = ensureDrawing();
      if (activeTool === "Circle") {
        state.drwPts = [];
        addDrawingEntity({
          type: "Circle",
          name: `Circle Ø${vals.d.toFixed(1)}`,
          cx: a[0],
          cy: a[1],
          r: vals.d / 2,
          centerMark: true,
        });
      } else if (activeTool === "Rectangle") {
        state.drwPts = [];
        addDrawingEntity({
          type: "Rectangle",
          name: "Rectangle" + (drw.entities.length + 1),
          x1: Math.min(a[0], end[0]),
          y1: Math.min(a[1], end[1]),
          x2: Math.max(a[0], end[0]),
          y2: Math.max(a[1], end[1]),
        });
      } else if (activeTool === "Center Rectangle") {
        state.drwPts = [];
        addDrawingEntity({
          type: "Center Rectangle",
          name: "CenterRect" + (drw.entities.length + 1),
          x1: a[0] - vals.w / 2,
          y1: a[1] - vals.h / 2,
          x2: a[0] + vals.w / 2,
          y2: a[1] + vals.h / 2,
        });
      } else if (["Line", "Hidden Line", "Centerline"].includes(activeTool)) {
        addDrawingEntity({
          type: activeTool,
          name: activeTool + (drw.entities.length + 1),
          points: [a, end],
        });
        state.drwPts = [end];
      } else if (activeTool === "Straight Slot") {
        state.drwPts = [];
        addDrawingEntity({
          type: "Straight Slot",
          name: "Slot" + (drw.entities.length + 1),
          p1: a,
          p2: end,
          r: vals.w / 2,
        });
      }
      renderSheet2d();
      return;
    }

    // 3D Sketch confirmation
    if (["Circle", "Rectangle", "Center Rectangle"].includes(activeTool)) {
      state.points.push(end);
      finish(true);
      return;
    }
    if (activeTool === "Line" || activeTool === "Centerline") {
      state.lastSnap = null;
      finishLine(a, end, true, true);
      draw(end);
      return;
    }
    if (activeTool === "Midpoint Line") {
      state.points = [];
      state.entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const ent = { ...construct("Midpoint Line", [a, end], sk), id: nextEntId(sk) };
        sk.entities.push(ent);
        sk.dimensions.push({
          entityId: ent.id,
          kind: "lineLength",
          orient: "A",
          value: vals.len,
          name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
        });
        state.sketchSel = [ent.id];
      }, activeTool);
      return;
    }
    if (activeTool === "Regular Polygon") {
      state.points = [];
      state.entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const ent = {
          ...construct("Regular Polygon", [a, end], sk, false, vals.sides),
          id: nextEntId(sk),
        };
        sk.entities.push(ent);
        state.sketchSel = [ent.id];
      });
      return;
    }
    // Multi-step sketchTools (Slot, Ellipse, Centerpoint Arc)
    if (step === 1) {
      state.points.push(end);
      draw(end);
      updateLiveDimPill(end, false);
      return;
    }
    try {
      const entity = construct(activeTool, [...state.points, end], activeSketch(), false);
      state.points = [];
      state.entityPaneDismissed = false;
      commitSketchMutation((sk) => {
        const id = nextEntId(sk);
        sk.entities.push({ ...entity, id });
        if (entity.kind === "slot") {
          sk.dimensions.push(
            {
              entityId: id,
              kind: "slotLength",
              value: dist([entity.x1, entity.y1], [entity.x2, entity.y2]),
              name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
            },
            {
              entityId: id,
              kind: "slotWidth",
              value: entity.r * 2,
              name: "D" + (sk.dimensions.length + 2) + "@" + sk.name,
            },
          );
        } else if (entity.kind === "ellipse") {
          sk.dimensions.push(
            {
              entityId: id,
              kind: "ellipseRadius",
              index: 1,
              orient: "A",
              value: dist(entity.controls[0], entity.controls[1]),
              name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
            },
            {
              entityId: id,
              kind: "ellipseRadius",
              index: 2,
              orient: "A",
              value: dist(entity.controls[0], entity.controls[2]),
              name: "D" + (sk.dimensions.length + 2) + "@" + sk.name,
            },
          );
        } else if (entity.kind === "arc") {
          sk.dimensions.push({
            entityId: id,
            kind: "radius",
            value: dist(a, b),
            name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
          });
        }
        state.sketchSel = [id];
      }, activeTool);
    } catch (err) {
      notice(err.message);
    }
  }

  sizeBox.oninput = update;
  sizeBox.querySelector(".sb-ok").onclick = confirm;
  sizeBox.querySelector(".sb-cancel").onclick = () => {
    dismissSize();
    if (is2D) renderSheet2d();
    else draw(cur);
  };
  sizeBox.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      dismissSize();
      if (is2D) renderSheet2d();
      else draw(cur);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const idx = inputs.indexOf(e.target);
      if (idx >= 0 && inputs.length > 1) {
        const next = inputs[(idx + (e.shiftKey ? -1 : 1) + inputs.length) % inputs.length];
        next.focus();
        next.select();
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const idx = inputs.indexOf(e.target);
      if (!confirmOnFirstEnter && idx >= 0 && idx < inputs.length - 1) {
        inputs[idx + 1].focus();
        inputs[idx + 1].select();
        return;
      }
      confirm();
    }
  };
  if (key && activeTool === "Circle") {
    const d = parseDimensionExpr(inputs[0].value, activeUnit().factor);
    if (Number.isFinite(d) && d > 0) inputs[1].value = fmtLen(d / 2);
  }
  update();
}

// Connects the page to the functions above. Called once at startup.
export function wireTypedSize() {
  liveDimPill.onpointerdown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    const is2D = liveDimPill.dataset.is2d === "1";
    typeSize("", is2D);
  };
}
