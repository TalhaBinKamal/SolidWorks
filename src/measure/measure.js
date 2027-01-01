import { csvReport } from "../evaluate/evaluationReports";
import { sensorTemplate } from "./measureSensors";
import * as T from "three";
import {
  measureFace,
  entityName,
  sameEntity,
  referenceEntity,
} from "./measureGeometry";
import {
  measure,
  worldFrame,
  localFrame,
  displayRows,
  formatValue,
} from "./measureMath";
import { measurePicker } from "./measurePicking";
import { measureOverlay } from "./measureOverlay";
import "../styles/measure.css";

const V = T.Vector3;
const units = [
  { len: "mm", factor: 1 },
  { len: "cm", factor: 0.1 },
  { len: "m", factor: 0.001 },
  { len: "in", factor: 1 / 25.4 },
  { len: "ft", factor: 1 / 304.8 },
  { len: "mil", factor: 1000 / 25.4 },
];
const icons = {
  arc: '<g fill="#e8f1ff" stroke="#20518e"><circle cx="6" cy="12" r="5"/><circle cx="18" cy="12" r="5"/></g><path d="M6 12h12M6 9v6M18 9v6" stroke="#b3241c"/>',
  unit: '<rect x="2" y="4" width="20" height="16" fill="#fff" stroke="#516888"/><path stroke="#b32816" d="M5 5v5m3-5v3m3-3v5m3-5v3m3-3v5"/><text x="4" y="18" fill="#214479" font-size="9" font-weight="bold">.00</text>',
  xyz: '<g stroke-width="2"><path d="M7 16h14" stroke="#c22b1f"/><path d="M7 16V2" stroke="#258344"/><path d="M7 16l-6 6" stroke="#225aca"/></g><text x="15" y="14" fill="#c22b1f" font-size="10">X</text><text x="9" y="9" fill="#147438" font-size="10">Y</text>',
  relative:
    '<path fill="#a8c5f2" stroke="#265284" d="m2 10 10-6 10 6-10 6ZM2 10v6l10 6v-6l10-6v6l-10 6"/><path d="M12 10V1m0 9 9-5m-9 5-9-5" stroke="#b62712" stroke-width="1.6"/>',
  project:
    '<path d="m1 20 5-9h17l-5 9z" stroke="#355481" fill="#87b8eb"/><path d="M6 4h12M6 16h12" stroke="#9a2819" stroke-width="2"/><path d="M6 5v11M18 5v11" stroke="#23384b" stroke-dasharray="2 1"/>',
  point:
    '<path d="M4 19 20 5" stroke="#303642" stroke-width="1.6"/><g fill="#ffc342" stroke="#915c00"><circle cx="4" cy="19" r="3.3"/><circle cx="20" cy="5" r="3.3"/></g>',
  history:
    '<circle cx="12" cy="12" r="9" fill="#fcfeff" stroke="#446281" stroke-width="2"/><path d="M12 5v8l5 2" fill="none" stroke="#263c5d" stroke-width="2"/><path d="M1 3v7h7" fill="#372" stroke="#527b32"/>',
};
const settings = {
  precision: 2,
  unit: "doc",
  dual: "none",
  angleUnit: "deg",
  xyz: true,
  arc: "center",
  first: "center",
  second: "min",
};
const historyByDoc = new WeakMap();
const modes = [
  ["center", "Center to center"],
  ["min", "Minimum distance"],
  ["max", "Maximum distance"],
  ["custom", "Custom distance"],
];
const ends = [
  ["center", "Center"],
  ["min", "Minimum"],
  ["max", "Maximum"],
];
const options = (opts) =>
  opts.map(([id, title]) => `<option value="${id}">${title}</option>`).join("");
const choice = (key, title, opts) =>
  `<label>${title}<select data-pref="${key}">${options(opts)}</select></label>`;
const tools = [
  ["arc", "Arc/Circle Measurements"],
  ["unit", "Units/Precision"],
  ["xyz", "Show XYZ Measurements"],
  ["relative", "XYZ Relative To"],
  ["project", "Project On"],
  ["point", "Point-to-Point"],
  ["history", "Measurement History"],
];

export function openMeasure(ctx) {
  const {
    viewport,
    camera,
    doc,
    mode,
    canvas,
    sheet,
    draft,
    render,
    close,
    initial,
    ico,
    escape,
    notice,
  } = ctx;
  const target = mode === "sheet" ? sheet : mode === "sketch" ? draft : canvas;
  const picker = measurePicker(ctx);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.id = "measure-overlay";
  const overlay = measureOverlay(svg, picker.project);
  const win = document.createElement("section");
  win.id = "measure-window";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-label", "Measure");
  const unitChoices = units.map((u) => [u.len, u.len]);
  const frames = [
    ["world", "Document origin"],
    ["screen", "Screen"],
    ["face", "Selected planar face"],
  ];
  if (mode !== "model") frames.pop();
  const projections = [
    ["none", "None"],
    ["screen", "Screen"],
    ["front", "Front Plane"],
    ["top", "Top Plane"],
    ["right", "Right Plane"],
  ];
  if (mode === "model") projections.push(["face", "Selected planar face"]);
  const filters = [
    ["auto", "All entities"],
    ["edge", "Edges and arcs"],
    ["vertex", "Vertices"],
    ["point", "Point-to-Point"],
  ];
  if (mode === "model") filters.push(["face", "Faces"], ["body", "Bodies"]);
  const references = [
    "Origin",
    "Front",
    "Top",
    "Right",
    ...(doc.planes || []).map((p) => p.name),
  ];
  const referenceOptions =
    mode !== "model"
      ? ""
      : `<optgroup label="Add reference">${references.map((n, i) => `<option value="ref${i}">${escape(n)}${i > 0 && i < 4 ? " Plane" : ""}</option>`).join("")}</optgroup>`;
  const toolbar = tools
    .map(
      ([key, title]) =>
        `<button type="button" data-tool="${key}" title="${title}" aria-label="${title}"><svg viewBox="0 0 24 24">${icons[key]}</svg>${!["xyz", "point", "history"].includes(key) ? "<span>▾</span>" : ""}</button>`,
    )
    .join("");
  win.innerHTML = `
 <header class="ms-title">${ico("Measure")}<strong>Measure</strong><span>– ${escape(doc.name)}</span>
 <button id="ms-collapse" title="Collapse" aria-label="Collapse">▴</button>
 <button id="ms-close" title="Close Measure (Esc)" aria-label="Close Measure">×</button></header>
 <div class="ms-tools">${toolbar}${mode === "model" ? `<button type="button" id="ms-sensor" title="Create Sensor" aria-label="Create Sensor">${ico("Sensors")}</button>` : ""}</div>
 <div class="ms-content">
  <section class="ms-settings" data-panel="arc" hidden><b>Arc/Circle Measurements</b>
    ${choice("arc", "Distance", modes)}<div id="ms-custom">${choice("first", "First arc", ends)}${choice("second", "Second arc", ends)}</div></section>
  <section class="ms-settings" data-panel="unit" hidden><b>Measure Units / Precision</b>
    ${choice("unit", "Length", [["doc", "Document (" + ctx.unit.len + ")"], ...unitChoices])}
    ${choice(
      "precision",
      "Decimal places",
      Array.from({ length: 9 }, (_, i) => [i, i]),
    )}
    ${choice("angleUnit", "Angles", [
      ["deg", "Degrees"],
      ["rad", "Radians"],
    ])}
    ${choice("dual", "Dual units", [["none", "Off"], ...unitChoices])}</section>
  <section class="ms-settings" data-panel="relative" hidden><b>XYZ Relative To</b>${choice("relative", "Coordinates", frames)}</section>
  <section class="ms-settings" data-panel="project" hidden><b>Project On</b>${choice("project", "Projection", projections)}</section>
  <section class="ms-settings" data-panel="history" hidden><b>Measurement History</b><div id="ms-log"></div><button id="ms-reset-log">Clear History</button> <button id="ms-save-log">Save CSV</button></section>
  <button id="ms-reference" title="Pick a new reference face" hidden></button>
  <div class="ms-filter"><label for="ms-filter">Selections</label><select id="ms-filter" aria-label="Selection filter">${options(filters)}${referenceOptions}</select></div>
  <div id="ms-list"></div>
  <div id="ms-instruction"></div>
  <div id="measure-results" aria-live="polite"></div>
 </div>
 <footer><button id="ms-copy">Copy</button><button id="ms-clear">Clear</button><button id="ms-done">Close</button></footer>`;
  viewport.append(svg);
  document.body.append(win);
  win.style.left = "16px";
  win.style.top = viewport.getBoundingClientRect().top + 14 + "px";
  const $ = (selector) => win.querySelector(selector);
  const all = (selector) => win.querySelectorAll(selector);
  const prefs = { ...settings, relative: "world", project: "none" };
  if (!historyByDoc.has(doc)) historyByDoc.set(doc, []);
  const history = historyByDoc.get(doc);
  const items = [];
  let filter = "auto",
    hover = null,
    report = measure([]),
    lastText = "",
    lastResults = "",
    pinnedFace = null,
    queued = 0,
    activePanel = "",
    collapsed = false;
  const primary = () => units.find((u) => u.len === prefs.unit) || ctx.unit;
  const format = (row) => formatValue(row, { ...prefs, unit: primary() });
  const dual = (row) => {
    const unit = units.find((u) => u.len === prefs.dual);
    if (!unit || unit.len === primary().len || row.kind === "angle") return "";
    return " [" + formatValue(row, { ...prefs, unit }) + "]";
  };
  function nameOf(e) {
    const owner = doc.items[e.object?.userData?.id]?.name;
    return entityName(e) + (owner ? "@" + owner : "");
  }
  function controls() {
    for (const el of all("[data-pref]")) el.value = prefs[el.dataset.pref];
    for (const el of all("[data-tool]")) {
      const k = el.dataset.tool;
      const pressed =
        k === "point"
          ? filter === "point"
          : k === "xyz"
            ? prefs.xyz
            : k === activePanel;
      el.setAttribute("aria-pressed", pressed);
      el.classList.toggle(
        "configured",
        (k === "project" && prefs.project !== "none") ||
          (k === "relative" && prefs.relative !== "world") ||
          (k === "arc" && prefs.arc !== "center"),
      );
    }
    for (const el of all("[data-panel]"))
      el.hidden = el.dataset.panel !== activePanel;
    $("#ms-custom").hidden = prefs.arc !== "custom";
    $("#ms-filter").value = filter;
    win.classList.toggle("collapsed", collapsed);
    const collapse = $("#ms-collapse");
    collapse.textContent = collapsed ? "▾" : "▴";
    collapse.title = collapsed ? "Expand" : "Collapse";
    collapse.setAttribute("aria-label", collapse.title);
    if (activePanel === "history")
      $("#ms-log").innerHTML =
        history
          .map(
            (h) =>
              `<details><summary>${escape(h.summary)}</summary><pre>${escape(h.text)}</pre></details>`,
          )
          .join("") || "No measurements yet.";
    $("#ms-save-log").disabled = !history.length && !items.length;
    $("#ms-reset-log").disabled = !history.length;
    const needFace =
      (prefs.relative === "face" || prefs.project === "face") && !pinnedFace;
    const refButton = $("#ms-reference");
    refButton.hidden = !pinnedFace;
    if (pinnedFace)
      refButton.textContent = "Reference · " + nameOf(pinnedFace) + "  ×";
    const instructions = needFace
      ? "Select a planar face to set the reference."
      : filter === "point"
        ? items.length === 1
          ? "Pick the second point."
          : "Pick two points on the model or drawing."
        : items.length === 0
          ? mode === "model"
            ? "Select an edge, vertex or face to measure."
            : "Select an edge, point or curve to measure."
          : items.length === 1
            ? "Select a second entity for distance and angle."
            : "Select more for totals. Click blank space to clear.";
    $("#ms-instruction").textContent = instructions;
    $("#ms-list").innerHTML =
      items
        .map(
          (e, i) =>
            `<div><b>${i + 1}</b><span title="${escape(nameOf(e))}">${escape(nameOf(e))}</span><button data-remove="${i}" title="Remove selection ${i + 1}">×</button></div>`,
        )
        .join("") || "<em>No entities selected</em>";
    $("#ms-clear").disabled = !items.length;
    $("#ms-copy").disabled = !items.length;
    notice("Measure · " + instructions + " · Esc to close");
    clampPosition();
  }
  function frameFor(key) {
    if (key === "screen") {
      if (mode === "sheet") return worldFrame;
      return localFrame(
        new V(0, 0, 1).applyQuaternion(camera.quaternion),
        new V(),
        new V(0, 1, 0).applyQuaternion(camera.quaternion),
      );
    }
    if (key === "face" && pinnedFace)
      return localFrame(pinnedFace.normal, pinnedFace.pos);
    return worldFrame;
  }
  function update() {
    const projection = {
      front: worldFrame.axes[2],
      top: worldFrame.axes[1],
      right: worldFrame.axes[0],
      face: pinnedFace?.normal,
      screen: frameFor("screen").axes[2],
    }[prefs.project];
    const frame = frameFor(prefs.relative);
    const rows = displayRows(report, {
      frame,
      project: projection,
      xyz: prefs.xyz,
    });
    const text = rows
      .map((r) => r.label + " = " + format(r) + dual(r))
      .join("\n");
    if (text !== lastResults) {
      lastResults = text;
      $("#measure-results").innerHTML = rows
        .map(
          (r) =>
            `<div class="ms-result" data-label="${r.label}"><span>${r.label}</span><strong>${format(r)}<small>${dual(r)}</small></strong></div>`,
        )
        .join("");
      clampPosition();
    }
    lastText = text;
    overlay.draw(items, hover, report, rows, frame, projection, format);
  }
  const modesForSelection = () =>
    prefs.arc === "custom"
      ? [prefs.first, prefs.second]
      : [prefs.arc, prefs.arc];
  const sensorButton = $("#ms-sensor");
  if (sensorButton)
    sensorButton.onclick = () => {
      const sensor = sensorTemplate(items, modesForSelection());
      if (sensor) ctx.addSensor(sensor);
      else
        notice(
          "This selection cannot be tracked. Select geometry on a solid body.",
        );
    };
  function refresh() {
    report = measure(items, { modes: modesForSelection() });
    if (sensorButton)
      sensorButton.disabled =
        !items.length || items.some((e) => !e.object?.isMesh);
    picker.highlight(items, hover);
    controls();
    render();
  }
  function record() {
    if (!lastText || !items.length) return;
    const text = items.map(nameOf).join("  /  ") + "\n" + lastText;
    if (history[0]?.text !== text)
      history.unshift({ summary: lastText.split("\n")[0], text });
    history.length = Math.min(history.length, 30);
  }
  function clear() {
    record();
    items.length = 0;
    hover = null;
    overlay.reset();
    refresh();
  }
  function remove(i) {
    record();
    items.splice(i, 1);
    hover = null;
    overlay.reset();
    refresh();
  }
  function add(entity) {
    if (!entity) return clear();
    if (
      (prefs.relative === "face" || prefs.project === "face") &&
      !pinnedFace
    ) {
      if (!entity.normal || !["face", "plane"].includes(entity.kind))
        return notice("Select a planar face for the reference.");
      pinnedFace = entity;
      activePanel = "";
      hover = null;
      refresh();
      return;
    }
    const index = items.findIndex((e) => sameEntity(e, entity));
    if (index !== -1) return remove(index);
    if (items.length) record();
    if (filter === "point" && items.length === 2) items.length = 0;
    items.push(entity);
    hover = null;
    overlay.reset();
    refresh();
    $("#ms-list").scrollTop = $("#ms-list").scrollHeight;
  }
  function setHover(next) {
    if (next === hover || sameEntity(next, hover)) return;
    hover = next;
    picker.highlight(items, hover);
    render();
  }
  function addReference(name) {
    const span = Math.max(
      10,
      new T.Box3().setFromObject(ctx.model).getSize(new V()).length() * 1.1,
    );
    add(referenceEntity(name, doc.planes || [], span));
  }
  function setFilter(next) {
    if (next.startsWith("ref")) {
      $("#ms-filter").value = filter;
      return addReference(references[Number(next.slice(3))]);
    }
    const wasPoint = filter === "point";
    filter = next;
    activePanel = "";
    if (wasPoint || next === "point") clear();
    else {
      setHover(null);
      controls();
    }
  }
  function clampPosition() {
    const x = T.MathUtils.clamp(
      win.offsetLeft,
      0,
      Math.max(0, window.innerWidth - win.offsetWidth),
    );
    const y = T.MathUtils.clamp(
      win.offsetTop,
      0,
      Math.max(0, window.innerHeight - win.offsetHeight),
    );
    win.style.left = x + "px";
    win.style.top = y + "px";
  }
  const header = $("header");
  header.onpointerdown = (e) => {
    if (e.target.closest("button")) return;
    e.preventDefault();
    header.setPointerCapture(e.pointerId);
    const dx = e.clientX - win.offsetLeft,
      dy = e.clientY - win.offsetTop;
    header.onpointermove = (e) => {
      win.style.left = e.clientX - dx + "px";
      win.style.top = e.clientY - dy + "px";
      clampPosition();
    };
  };
  header.onlostpointercapture = () => (header.onpointermove = null);
  $("#ms-close").onclick = $("#ms-done").onclick = close;
  $("#ms-collapse").onclick = () => {
    collapsed = !collapsed;
    controls();
  };
  $("#ms-filter").onchange = (e) => setFilter(e.target.value);
  $("#ms-clear").onclick = clear;
  $("#ms-reference").onclick = () => {
    pinnedFace = null;
    controls();
    update();
  };
  $("#ms-list").onclick = (e) => {
    const b = e.target.closest("[data-remove]");
    if (b) remove(+b.dataset.remove);
  };
  $("#ms-copy").onclick = async () => {
    const button = $("#ms-copy");
    try {
      await navigator.clipboard.writeText(lastText);
      button.textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents($("#measure-results"));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      button.textContent = "Ctrl+C";
    }
    setTimeout(() => (button.textContent = "Copy"), 1400);
  };
  $("#ms-save-log").onclick=()=>{
    record();
    ctx.download(csvReport([["Selections","Property","Measurement"],...history.flatMap(({text})=>{
      const [entities,...rows]=text.split("\n");
      return rows.map(row=>[entities,...row.split(" = ")]);
    })]),"csv");
    controls();
  };
  $("#ms-reset-log").onclick = () => {
    history.length = 0;
    controls();
  };
  for (const button of all("[data-tool]"))
    button.onclick = () => {
      const key = button.dataset.tool;
      if (key === "point")
        return setFilter(filter === "point" ? "auto" : "point");
      if (key === "xyz") prefs.xyz = settings.xyz = !prefs.xyz;
      else {
        if (key === "history") record();
        activePanel = activePanel === key && !collapsed ? "" : key;
        collapsed = false;
      }
      controls();
      update();
    };
  for (const el of all("[data-pref]"))
    el.onchange = () => {
      const key = el.dataset.pref;
      prefs[key] = key === "precision" ? Number(el.value) : el.value;
      if (key in settings) settings[key] = prefs[key];
      if (key === "relative" || key === "project") {
        if (el.value === "face")
          pinnedFace =
            items.find((e) => ["face", "plane"].includes(e.kind) && e.normal) ||
            null;
        else if (prefs.relative !== "face" && prefs.project !== "face")
          pinnedFace = null;
      }
      refresh();
    };

  const events = new AbortController();
  const listen = (name, fn) =>
    target.addEventListener(name, fn, { capture: true, signal: events.signal });
  const find = (e) =>
    picker.find(
      e,
      (prefs.relative === "face" || prefs.project === "face") && !pinnedFace
        ? "face"
        : filter,
    );
  let down;
  listen("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    target.setPointerCapture(e.pointerId);
    down = [e.clientX, e.clientY];
  });
  listen("pointerup", (e) => {
    if (e.button !== 0 || !down) return;
    e.stopImmediatePropagation();
    const [x, y] = down;
    down = null;
    if (Math.hypot(e.clientX - x, e.clientY - y) > 5) return;
    cancelAnimationFrame(queued);
    add(find(e));
  });
  listen("pointermove", (e) => {
    if (e.buttons & 6) return;
    e.stopImmediatePropagation();
    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(() => setHover(find(e)));
  });
  listen("pointerleave", () => {
    cancelAnimationFrame(queued);
    setHover(null);
  });
  for (const event of ["click", "dblclick", "contextmenu"])
    listen(event, (e) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (event === "contextmenu" && items.length) clear();
    });
  const resize = new ResizeObserver(() => {
    clampPosition();
    update();
  });
  resize.observe(viewport);
  if (initial)
    items.push({
      ...measureFace(initial.object, initial.patch, initial.point),
      faceIndex: initial.faceIndex,
    });
  refresh();
  update();
  return {
    render: update,
    addReference,
    status() {
      notice(
        "Measure · " + $("#ms-instruction").textContent + " · Esc to close",
      );
    },
    setUnit(unit) {
      ctx.unit = unit;
      $('[data-pref="unit"] option').textContent =
        "Document (" + unit.len + ")";
      update();
    },
    treeItem(index) {
      const e = picker.treeItem(index);
      if (e) add(e);
    },
    key(e) {
      if (e.key === "Escape") {
        if (activePanel) {
          activePanel = "";
          controls();
        } else close();
        return true;
      }
      if (["Delete", "Backspace"].includes(e.key)) {
        if (items.length) remove(items.length - 1);
        return true;
      }
      if (e.key === "Enter" && items.length) {
        clear();
        return true;
      }
      return false;
    },
    dispose() {
      record();
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(queued);
      picker.dispose();
      svg.remove();
      win.remove();
    },
  };
}
