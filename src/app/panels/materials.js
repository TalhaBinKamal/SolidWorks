// PropertyManagers of Edit Material and Appearance.
import { Vector3 } from "three";
import {
  APPEARANCES, clearLook, FINISH_KEYS, getAppearance, lookOf, materialLook, PATTERNS, SWATCHES,
} from "../../features/appearances";
import { faceLooks, setFaceLook } from "../../features/faceLooks";
import { bodyLabel } from "../../features/bodyNames";
import { getMaterial, MATERIALS, modelMaterial } from "../../features/materials";
import { item, line } from "../currentDocument";
import { change } from "../documents";
import { escape, modalForm, notice, propForm } from "../dom";
import { state } from "../state";
import { render } from "../viewport/camera";
import { applyLook } from "../viewport/finishes";
import { showFaces } from "../viewport/faceDisplay";
import { clearFace, presentFace, setReferencePicker } from "../viewport/picking";
import { faceOverlay, facePatch } from "../../geometry/faces";
import { camera, model, scene } from "../viewport/scene";
import { openModal, openPropertyManager } from "./propertyManager";

export function selectedMaterial() {
  const body = item();
  return body && !line(body)
    ? body.physicalMaterial || state.doc.material
    : modelMaterial(state.doc);
}

// The sphere shown for a material or an appearance.
export function lookBall(look) {
  const gloss = Math.round(100 * look.specular * (1 - look.spread / 2));
  return `<span class="swatch-ball" style="background:radial-gradient(circle at 33% 28%, rgba(255,255,255,${gloss / 100}) 0, transparent ${look.metal ? 52 : 34}%), ${look.color};opacity:${1 - look.transparency * 0.6}"></span>`;
}

// Target actual bodies, even when the command was launched from a face.
function bodyTargets() {
  const bodies = state.doc.items.filter((o) => !line(o));
  const labels = [
    "Entire model",
    ...bodies.map((o, i) => i + 1 + ". " + bodyLabel(o)),
  ];
  return { bodies, labels, scope: bodies.indexOf(item()) + 1 };
}

// Shows the rows of a library tree that contain every typed word.
export function filterLibrary(root, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  for (const row of root.querySelectorAll("[data-find]"))
    row.hidden = !words.every((w) => row.dataset.find.includes(w));
  for (const group of [...root.querySelectorAll("details")].reverse()) {
    group.hidden = !group.querySelector("[data-find]:not([hidden])");
    if (words.length) group.open = !group.hidden;
  }
}

export function editBodyMaterial() {
  const { bodies, labels, scope } = bodyTargets();
  const initial =
    bodies.length === 1 &&
    !bodies[0].physicalMaterial &&
    state.doc.docType !== "Assembly"
      ? 0
      : scope;
  const categories = [...new Set(MATERIALS.map((m) => m.category))];
  openModal(
    "Material",
    `<div class="pm-row"><label for="mat-target">Apply to</label>
      <select id="mat-target" name="scope" style="width:240px">${labels
        .map(
          (name, i) =>
            `<option value="${i}" ${i === initial ? "selected" : ""}>${escape(name)}</option>`,
        )
        .join("")}</select></div>
    <div class="mat-editor">
      <div class="mat-library">
        <input id="mat-search" type="search" placeholder="Search materials" aria-label="Search materials" autocomplete="off">
        <div id="mat-tree"><b>solidworks materials</b>${categories
          .map(
            (c) => `<details><summary>${escape(c)}</summary>${MATERIALS.filter((m) => m.category === c)
              .map((m) => `<label data-find="${escape((m.name + " " + c).toLowerCase())}"><input type="radio" name="mat" required value="${escape(m.name)}"><span>${escape(m.name)}</span></label>`)
              .join("")}</details>`,
          )
          .join("")}</div>
      </div>
      <div id="mat-info"></div>
    </div>
    <label><input name="applyColor" type="checkbox" checked> Apply the appearance of the material</label>
    <p class="pm-info">Clear the checkbox to keep the current appearance. Entire model replaces individual material assignments, including hidden bodies.</p>`,
    (frm) => {
      const chosen = frm.elements.mat.value;
      const index = +frm.elements.scope.value;
      const target = bodies[index - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            if (frm.elements.applyColor.checked) clearLook(body);
            else {
              // Hold on to a look that came from the previous material.
              const look = lookOf(body, state.doc);
              body.color = look.color;
              if (!body.sourceAppearance)
                body.appearance ??= { name: getMaterial(body.physicalMaterial || state.doc.material).appearance };
            }
            if (target) body.physicalMaterial = chosen;
            else delete body.physicalMaterial;
          }
          if (!target) state.doc.material = chosen;
        })
      )
        notice(`${labels[index]} — ${chosen}`);
    },
    { okText: "Apply", wide: true },
  );
  const fields = modalForm.elements;
  const tree = modalForm.querySelector("#mat-tree");
  const showInfo = () => {
    const m = MATERIALS.find((m) => m.name === fields.mat.value);
    const look = m && materialLook({ physicalMaterial: m.name }, state.doc);
    modalForm.querySelector("#mat-info").innerHTML = m
      ? `<div class="mat-name">${lookBall(look)}<b>${escape(m.name)}</b></div>
        <table class="mp-table"><tr><th>Category</th><td>${escape(m.category)}</td></tr>
        <tr><th>Mass density</th><td>${+(m.density * 1000).toPrecision(6)} kg/m³<br>${m.density} g/cm³<br>${+(m.density * 0.0361273).toPrecision(4)} lb/in³</td></tr>
        <tr><th>Appearance</th><td>${escape(look.name)}</td></tr></table>`
      : "<p>Choose a material from the list.</p>";
  };
  const refresh = () => {
    const target = bodies[+fields.scope.value - 1];
    const current = target
      ? target.physicalMaterial || state.doc.material
      : modelMaterial(state.doc);
    for (const radio of fields.mat) {
      radio.checked = radio.value === current;
      if (!radio.checked) continue;
      radio.closest("details").open = true;
      tree.scrollTop = radio.parentNode.offsetTop - tree.offsetTop - tree.clientHeight / 2;
    }
    showInfo();
  };
  fields.scope.onchange = refresh;
  tree.onchange = showInfo;
  const search = modalForm.querySelector("#mat-search");
  search.oninput = () => filterLibrary(tree, search.value);
  search.onkeydown = (e) => e.key === "Enter" && e.preventDefault();
  refresh();
}

// Gives the selected face, or bodies, an appearance of the library.
export function applyAppearance(name, wholeBody) {
  if (state.propOpen || state.inSketchMode) return notice("Finish or cancel the active command first.");
  if (state.selectedFace && !wholeBody) {
    const { object, faceIndex, point, patch } = state.selectedFace, body = item(), id = object.userData.id;
    if (change(() => setFaceLook(body, object.geometry, patch, name ? { appearance: { name } } : null))) {
      // Keep the face selected, so that another appearance can be tried. Only
      // its outline is marked, to leave the new look in view.
      const mesh = model.children.find((o) => o.isMesh && o.userData.id === id);
      const hit = { object: mesh, faceIndex, point, rayDirection: camera.getWorldDirection(new Vector3()) };
      presentFace({}, hit, facePatch(hit));
      if (state.faceMark) state.faceMark.children[0].visible = false;
      render();
      notice(name ? `Applied ${name} to the selected face of ${body.name}.` : `Removed the appearance from the selected face of ${body.name}.`);
    }
    return;
  }
  const target = item();
  if (line(target)) return notice("Select a body to change its appearance.");
  const bodies = target ? [target] : state.doc.items.filter((o) => !line(o));
  if (!bodies.length) return notice("Create a body first.");
  if (
    change(() => {
      for (const body of bodies) {
        clearLook(body);
        if (name) body.appearance = { name };
        else delete body.faceLooks;
      }
    })
  )
    notice(`${name ? "Applied " + name : "Removed the appearance"} ${name ? "to" : "from"} ${target?.name || "all bodies"}.`);
}

const toHsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60) % 360, Math.round(v ? (100 * d) / v : 0), Math.round(100 * v)];
};
const hexOf = (rgb) => "#" + rgb.map((n) => Math.round(Math.min(255, Math.max(0, n || 0))).toString(16).padStart(2, "0")).join("");
const fromHsv = ([h, s, v]) =>
  hexOf([5, 3, 1].map((n) => {
    const k = (n + h / 60) % 6;
    return 2.55 * v * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
  }));

// Swatches and the RGB and HSV values, under the color field.
function colorTools() {
  const field = propForm.elements.color;
  const box = document.createElement("div");
  const numbers = (names, max) => `<div class="color-values">${names.map((n, i) => `<label>${n}<input type="number" min="0" max="${max[i]}" data-c="${n}" aria-label="${n}"></label>`).join("")}</div>`;
  box.className = "color-tools";
  box.innerHTML = `<select aria-label="Color swatches">${Object.keys(SWATCHES).map((n) => `<option>${n}</option>`).join("")}</select>
    <div class="color-swatches"></div>${numbers(["R", "G", "B"], [255, 255, 255])}${numbers(["H", "S", "V"], [359, 100, 100])}`;
  field.closest(".pm-group-content").append(box);
  const inputs = [...box.querySelectorAll("[data-c]")];
  const sync = (skip = []) => {
    const values = [...[1, 3, 5].map((i) => parseInt(field.value.slice(i, i + 2), 16)), ...toHsv(field.value)];
    inputs.forEach((el, i) => { if (!skip.includes(el)) el.value = values[i]; });
  };
  const set = (color, skip) => {
    field.value = color;
    sync(skip);
  };
  // The form's own input handler runs after these and draws the preview.
  inputs.forEach((el, i) => {
    const group = i < 3 ? inputs.slice(0, 3) : inputs.slice(3);
    el.addEventListener("input", () => {
      const values = group.map((e) => +e.value);
      set(i < 3 ? hexOf(values) : fromHsv(values), group);
    });
  });
  field.addEventListener("input", () => sync());
  const grid = box.querySelector(".color-swatches"), palette = box.querySelector("select");
  palette.oninput = (e) => {
    e?.stopPropagation();
    grid.innerHTML = SWATCHES[palette.value].map((c) => `<button type="button" data-color="${c}" title="${c}" aria-label="${c}" style="background:${c}"></button>`).join("");
  };
  palette.oninput();
  grid.onclick = (e) => {
    const color = e.target.dataset.color;
    if (!color) return;
    set(color);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  sync();
  return sync;
}

export function editBodyAppearance() {
  const { bodies, labels, scope } = bodyTargets();
  if (!bodies.length) return notice("Create or open a body first.");
  // Faces that get the appearance. A selected face is the first one, and more
  // can be picked while the panel is open.
  const FACES = bodies.length + 1;
  const picks = [];
  if (state.selectedFace) {
    const { object, patch } = state.selectedFace;
    picks.push({ object, patch, body: state.doc.items[object.userData.id] });
  }
  clearFace();
  const names = APPEARANCES.map((a) => a.name);
  const faceEntry = (pick) => pick && faceLooks(pick.body, pick.object.geometry, state.doc).find((x) => x.patch === pick.patch);
  const start = faceEntry(picks[0])?.entry || (picks.length ? {} : bodies[scope - 1] || bodies[0]);
  const initial = faceEntry(picks[0])?.look || lookOf(picks[0]?.body || bodies[scope - 1] || bodies[0], state.doc);
  const ownName = (body) => names.indexOf(body.appearance?.name) + 1;
  const previews = model.children
    .filter((o) => o.isMesh && o.material.isMeshPhongMaterial)
    .map((o) => ({ body: state.doc.items[o.userData.id], object: o, mat: o.material, geometry: o.geometry }))
    .map((p) => ({ ...p, faces: faceLooks(p.body, p.geometry, state.doc) }))
    .filter(({ body }) => (body.displayStyle || state.displayStyle).startsWith("Shaded"));
  // Without an appearance of its own a body looks like its material, and a
  // face looks like its body.
  const plainLook = (body, face) => (face ? lookOf : materialLook)(body, state.doc);
  const valuesToLook = (v, body, face) => ({
    ...(v.appearance ? getAppearance(names[v.appearance - 1]) : plainLook(body, face)),
    ...Object.fromEntries(FINISH_KEYS.map((k) => [k, v[k]])),
    ...(!v.appearance && { metal: (faceEntry(face)?.look || lookOf(body, state.doc)).metal }),
    pattern: PATTERNS[v.pattern],
    color: v.color,
  });
  // The stored form of a look, or null when it adds nothing.
  function ownLook(v, body, face) {
    const look = valuesToLook(v, body, face), plain = plainLook(body, face);
    if (!v.appearance && ["color", ...FINISH_KEYS].every((k) => look[k] === plain[k])) return null;
    const appearance = Object.fromEntries(FINISH_KEYS.map((k) => [k, look[k]]));
    if (v.appearance) appearance.name = names[v.appearance - 1];
    else appearance.metal = look.metal;
    return { color: look.color, appearance, ...(look.transparency && { transparent: true }) };
  }
  // OK without an edit must leave the bodies as they are.
  let touched = false;
  function preview(v) {
    for (const { body, object, mat, geometry, faces } of previews) {
      const active = v && touched && (!v.scope || bodies[v.scope - 1] === body);
      applyLook(mat, active ? valuesToLook(v, body) : lookOf(body, state.doc), geometry, state.realView);
      const list = new Map(faces.map((x) => [x.patch, x]));
      if (v && touched && v.scope === FACES)
        for (const pick of picks)
          if (pick.object === object) list.set(pick.patch, { patch: pick.patch, look: valuesToLook(v, body, pick) });
      showFaces(object, [...list.values()], state.realView);
    }
    if (v) propForm.querySelector(".pm-ok").disabled = v.scope === FACES && !picks.length;
    render();
  }
  const amount = (label, key, extra) => ({ [key]: { label, value: initial[key], min: 0, max: 1, ...extra } });
  openPropertyManager(
    "Appearances",
    [
      {
        title: "Selected Geometry",
        fields: {
          scope: { label: "Apply to", options: [...labels, "Selected faces"], value: picks.length ? FACES : scope },
          appearance: { label: "Appearance", options: ["From material", ...names], value: ownName(start) },
        },
      },
      { title: "Color", fields: { color: { label: "Surface Color", type: "color", value: initial.color } } },
      {
        title: "Illumination",
        fields: {
          ...amount("Diffuse amount", "diffuse"),
          ...amount("Specular amount", "specular"),
          ...amount("Specular spread", "spread"),
          ...amount("Reflection amount", "reflection"),
          ...amount("Transparent amount", "transparency"),
          ...amount("Luminous intensity", "luminous"),
        },
      },
      {
        title: "Surface Finish",
        fields: {
          pattern: { label: "Finish", options: PATTERNS, value: PATTERNS.indexOf(initial.pattern) },
          ...amount("Size", "scale", { min: 0.1, max: 10 }),
        },
      },
    ],
    (v) => {
      if (!touched) return;
      if (v.scope === FACES) {
        if (change(() => {
          const made = picks.map((pick) => ownLook(v, pick.body, pick));
          picks.forEach(({ body, object, patch }, i) => setFaceLook(body, object.geometry, patch, made[i]));
        }))
          notice(`Appearance applied to ${picks.length} face${picks.length === 1 ? "" : "s"}.`);
        return;
      }
      const target = bodies[v.scope - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            const own = ownLook(v, body);
            clearLook(body);
            Object.assign(body, own);
          }
        })
      )
        notice("Appearance applied to " + labels[v.scope]);
    },
    {
      icon: "Appearance",
      info: "An appearance affects the display only. Use Edit Material to change density. Use a shaded view to see it. Click faces of the model to color only those faces.",
      onPreview: preview,
      onCleanup() {
        setReferencePicker(null);
        markFaces([]);
        preview(null);
      },
    },
  );
  const fields = propForm.elements;
  // Keep the long list in the folders of the library.
  const folders = new Map();
  for (const [i, option] of [...fields.appearance.options].entries()) {
    if (!i) continue;
    const { folder, group } = APPEARANCES[i - 1], label = folder + " › " + group;
    if (!folders.has(label)) {
      folders.set(label, Object.assign(document.createElement("optgroup"), { label }));
      fields.appearance.append(folders.get(label));
    }
    folders.get(label).append(option);
  }
  const syncColor = colorTools();
  const fill = (look) => {
    fields.color.value = look.color;
    for (const key of FINISH_KEYS) fields[key].value = key === "pattern" ? PATTERNS.indexOf(look.pattern) : look[key];
    syncColor();
  };
  const current = () => +fields.scope.value === FACES ? picks[0]?.body : bodies[+fields.scope.value - 1];
  // The list of picked faces. Clicking a row, or the face again, drops it.
  const list = document.createElement("div");
  list.className = "blend-list";
  list.id = "appearance-faces";
  fields.scope.closest(".pm-row").after(list);
  function showPicks() {
    list.hidden = +fields.scope.value !== FACES;
    list.innerHTML = picks.length
      ? picks.map(({ body }, i) => `<button type="button" data-face="${i}" title="Remove">Face&lt;${i + 1}&gt; of ${escape(body.name)}</button>`).join("")
      : "Click faces of the model.";
    markFaces(list.hidden ? [] : picks);
  }
  const fillFromFace = () => {
    const found = faceEntry(picks[0]);
    fields.appearance.value = ownName(found?.entry || {});
    fill(found?.look || lookOf(picks[0].body, state.doc));
  };
  const redraw = () => {
    showPicks();
    propForm.oninput?.();
  };
  list.onclick = (e) => {
    if (!e.target.dataset.face) return;
    picks.splice(+e.target.dataset.face, 1);
    redraw();
  };
  setReferencePicker(({ hit, patch, item: body }) => {
    if (!patch) return notice("Pick a face of a body.");
    fields.scope.value = FACES;
    const at = picks.findIndex((p) => p.patch === patch);
    if (at >= 0) picks.splice(at, 1);
    else picks.push({ object: hit.object, patch, body });
    if (!touched && picks.length) fillFromFace();
    redraw();
  });
  showPicks();
  fields.scope.oninput = () => {
    showPicks();
    if (+fields.scope.value === FACES) {
      if (!touched && picks.length) fillFromFace();
      return;
    }
    const body = current();
    if (!body) {
      touched = true;
      return;
    }
    touched = false;
    fields.appearance.value = ownName(body);
    fill(lookOf(body, state.doc));
  };
  fields.appearance.oninput = () => {
    const i = +fields.appearance.value;
    fill(i ? getAppearance(names[i - 1]) : plainLook(current() || bodies[0], +fields.scope.value === FACES));
  };
  // Runs before the form draws the preview.
  propForm.addEventListener("input", (e) => { if (e.target !== fields.scope) touched = true; }, { capture: true, signal: panelSignal() });
  fields.color.onchange = () => propForm.oninput?.();
}

// Outlines the picked faces and leaves their look in view.
let marks = [];
function markFaces(picks) {
  for (const mark of marks) {
    scene.remove(mark);
    mark.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }
  marks = picks.map(({ object, patch }) => {
    const mark = faceOverlay({ object }, patch, true, object.material.clippingPlanes);
    mark.children[0].visible = false;
    scene.add(mark);
    return mark;
  });
}

// The form outlives its panels, so each panel drops the previous listener.
let listeners;
function panelSignal() {
  listeners?.abort();
  listeners = new AbortController();
  return listeners.signal;
}
