import * as T from "three";
import { newPlane, initialOffset } from "../geometry/section";

export function sectionEditorControls({
  panel,
  svg,
  state,
  unit,
  camera,
  model,
  items,
  ico,
  escape,
  preview,
}) {
  let index = 0,
    showPlane = true,
    info,
    drag,
    dir,
    pxPerMM;
  const box = new T.Box3().setFromObject(model);
  const names = ["Front", "Top", "Right"];
  const current = () => state.planes[index];
  const input = (name) => panel.querySelector('[name="' + name + '"]');
  const format = (v) => Number(v.toFixed(5));
  const group = (title, content) =>
    `<div class="pm-group"><div class="pm-group-title">${title}<span>«</span></div><div class="pm-group-content">${content}</div></div>`;
  const check = (name, label, value) =>
    `<label class="sec-check"><input type="checkbox" name="${name}" ${value ? "checked" : ""}>${label}</label>`;
  const number = (name, label, val, angle = false) =>
    `<div class="pm-row"><label for="sec-${name}">${label}</label><input type="number" id="sec-${name}" name="${name}" required value="${format(val)}" step="any" ${angle ? 'min="-360" max="360"' : ""}></div>`;
  const refresh = () => {
    info = preview(index, showPlane);
    render();
  };
  function controls() {
    const p = current();
    const span = Math.max(box.getSize(new T.Vector3()).length(), 10);
    const extent = Math.max(
      span,
      Math.abs(p.offset) * 1.1,
      box.getCenter(new T.Vector3()).length() + span * 0.6,
    );
    const bodies = model.children.filter((o) => o.isMesh);
    const top = panel.scrollTop;
    panel.classList.add("section-panel");
    panel.innerHTML =
      group(
        "Section Method",
        `<div class="sec-buttons">
    <button type="button" data-mode="planar" aria-pressed="${!state.zonal}">Planar</button>
    <button type="button" data-mode="zonal" aria-pressed="${state.zonal}" title="Remove the zone shared by the cutting planes">Zonal</button></div>
    ${state.zonal ? "<span>Remove the region common to the cuts.</span>" : ""}`,
      ) +
      group(
        "Section " + (index + 1),
        `
    <div class="sec-buttons sec-tabs">${state.planes.map((_, i) => `<button type="button" aria-pressed="${index === i}" data-index="${i}">Section ${i + 1}</button>`).join("")}
    ${state.planes.length < 3 ? '<button type="button" data-op="add" title="Add section plane">+</button>' : ""}
    ${state.planes.length > 1 ? '<button type="button" data-op="remove" title="Remove section plane">−</button>' : ""}</div>
    <div class="sec-buttons">${names.map((name, i) => `<button type="button" title="${name} Plane" data-plane="${i}" aria-pressed="${p.ref === i}">${ico(name)}${name}</button>`).join("")}</div>
    <div class="sec-reference" title="Click a planar face in the graphics area">${p.ref === 3 ? "Selected face" : names[p.ref] + " Plane"}</div>
    ${check("flip", "Reverse section direction", p.flip)}
    ${number("offset", "Offset (" + unit.len + ")", p.offset * unit.factor)}
    <input type="range" aria-label="Section offset" name="slide" min="${-extent}" max="${extent}" step="any" value="${p.offset}">
    ${number("tilt", "X rotation (°)", p.tilt, true)}
    ${number("turn", "Y rotation (°)", p.turn, true)}
    <div class="pm-row"><label for="sec-color">Cap color</label><input id="sec-color" type="color" name="color" value="${escape(p.color)}"></div>
    <button type="button" class="sec-reset" data-op="reset">Reset offset and rotation</button>`,
      ) +
      group(
        "Section Options",
        check("plane", "Show section plane", showPlane) +
          check("caps", "Show section cap", state.caps) +
          check("keepColor", "Keep cap color", state.keepColor),
      ) +
      (bodies.length > 1
        ? group(
            "Exclude from Section",
            bodies
              .map(({ userData: { id } }) =>
                check(
                  "exclude" + id,
                  escape(items[id].name || "Body " + (id + 1)),
                  state.excluded.includes(id),
                ),
              )
              .join(""),
          )
        : "") +
      '<p class="pm-info">Select a planar face or reference plane. Drag the arrow to move the cut or the circular handles to rotate it.</p>';
    panel.scrollTop = top;
    refresh();
  }
  function setFace(matrix) {
    Object.assign(current(), newPlane(3), {
      face: matrix,
      color: current().color,
    });
    controls();
  }
  panel.onclick = (e) => {
    const head = e.target.closest(".pm-group-title");
    if (head) {
      const c = head.nextElementSibling;
      c.hidden = !c.hidden;
      head.lastElementChild.textContent = c.hidden ? "»" : "«";
      return;
    }
    const button = e.target.closest("button");
    if (!button) return;
    const { op, index: i, plane, mode } = button.dataset;
    if (mode) state.zonal = mode === "zonal";
    if (i != null) index = Number(i);
    if (plane != null) {
      current().ref = Number(plane);
      current().offset = initialOffset(box, current().ref);
    }
    if (op === "add") {
      const ref = [0, 1, 2].find((r) => !state.planes.some((p) => p.ref === r));
      index =
        state.planes.push({
          ...newPlane(ref),
          offset: initialOffset(box, ref),
        }) - 1;
    }
    if (op === "remove") {
      state.planes.splice(index, 1);
      index = Math.min(index, state.planes.length - 1);
    }
    if (op === "reset")
      Object.assign(current(), { offset: 0, tilt: 0, turn: 0 });
    controls();
  };
  panel.oninput = (e) => {
    const { name, value, checked, validity } = e.target;
    if (!validity.valid) return;
    const p = current();
    if (name === "plane") showPlane = checked;
    if (name === "flip") p.flip = checked;
    if (name === "caps" || name === "keepColor") state[name] = checked;
    if (name.startsWith("exclude")) {
      const i = Number(name.slice(7));
      state.excluded = state.excluded.filter((v) => v !== i);
      if (checked) state.excluded.push(i);
    }
    if (name === "color") p.color = value;
    if (name === "tilt" || name === "turn") p[name] = +value;
    if (name === "offset") {
      p.offset = +value / unit.factor;
      input("slide").value = p.offset;
    }
    if (name === "slide") {
      p.offset = format(+value);
      input("offset").value = format(p.offset * unit.factor);
    }
    refresh();
  };
  function render() {
    if (!info || !showPlane) {
      svg.replaceChildren();
      return;
    }
    const p = current(),
      { pivot, axis } = info;
    const toScreen = (v) => {
      const q = v.clone().project(camera);
      return new T.Vector2(
        ((q.x + 1) * svg.clientWidth) / 2,
        ((1 - q.y) * svg.clientHeight) / 2,
      );
    };
    const a = toScreen(pivot),
      b = toScreen(pivot.clone().add(axis));
    dir = b.sub(a);
    if (dir.length() < camera.zoom * 0.1) dir.set(0, -camera.zoom);
    pxPerMM = dir.length();
    dir.normalize();
    const angle =
      T.MathUtils.radToDeg(Math.atan2(dir.y, dir.x)) + (p.flip ? 180 : 0);
    const label =
      drag && drag.key !== "offset"
        ? p[drag.key] + "°"
        : format(p.offset * unit.factor) + " " + unit.len;
    svg.innerHTML = `<g transform="translate(${a.x} ${a.y})">
     <g data-key="tilt"><title>Rotate X</title><path d="M-34 0 A34 34 0 0 1 0 -34" fill="none" stroke="#bd482d" stroke-width="3"/><circle cy="-34" r="6" stroke="#81311f" fill="#fe976a"/></g>
     <g data-key="turn"><title>Rotate Y</title><path d="M0 34 A34 34 0 0 0 34 0" fill="none" stroke="#228349" stroke-width="3"/><circle cx="34" r="6" stroke="#197337" fill="#82dd8d"/></g>
     <g data-key="offset" transform="rotate(${angle})"><title>Drag to offset the section plane</title><path d="M0 -3 H52 V-9 L74 0 52 9 V3 H0 Z" fill="#f7cd41" stroke="#745823"/><circle r="5" stroke="#173657" fill="#fff6bb"/></g>
     <g transform="translate(-44 49)"><rect width="88" height="19" fill="#fffdd6" stroke="#73663c"/><text x="44" y="13" text-anchor="middle" font-size="11" fill="#102640">${label}</text></g></g>`;
  }
  svg.removeAttribute("hidden");
  svg.onpointerdown = (e) => {
    const key = e.target.closest("[data-key]")?.dataset.key;
    if (!key) return;
    e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    drag = {
      key,
      x: e.clientX,
      y: e.clientY,
      from: current()[key],
      dir,
      pxPerMM,
    };
  };
  svg.onpointermove = (e) => {
    if (!drag) return;
    const { x, y, from, key, dir, pxPerMM } = drag,
      dx = e.clientX - x,
      dy = e.clientY - y;
    const delta =
      key === "offset"
        ? (dx * dir.x + dy * dir.y) / pxPerMM
        : key === "tilt"
          ? dx
          : dy;
    const v = from + delta * (e.shiftKey ? 0.1 : 1);
    current()[key] =
      key === "offset"
        ? Number(v.toFixed(3))
        : T.MathUtils.clamp(Number(v.toFixed(1)), -360, 360);
    input(key).value =
      key === "offset" ? format(current()[key] * unit.factor) : current()[key];
    input("slide").value = current().offset;
    refresh();
  };
  svg.onlostpointercapture = () => {
    drag = null;
    render();
  };
  controls();
  return {
    refresh,
    render,
    setFace,
    dispose() {
      svg.onpointerdown = svg.onpointermove = svg.onlostpointercapture = null;
      svg.replaceChildren();
      svg.setAttribute("hidden", "");
    },
  };
}
