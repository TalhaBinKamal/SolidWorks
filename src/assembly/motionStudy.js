import * as T from "three";
import { components, explodeOffsets, showMotion, siblings } from "./assembly";
import { featureId } from "../features/featureLinks";
import { mateSystem, driveMates, rigidKey, activeMates } from "./mates";

// Motion Study: motors drive mated components over a timeline. Animation
// Wizard entries turn the model or play the exploded view.
const V = T.Vector3;
const kinds = ["Rotary motor", "Linear motor", "Rotate model", "Explode / collapse"];
const units = ["RPM", "mm/s", "RPM", ""];
let app = null,
  pane = null,
  frame = 0,
  time = 0,
  playing = false,
  sys = null,
  posed = 0;

export const motionStudy = {
  get isOpen() {
    return !!pane;
  },
  open(next) {
    if (pane) return;
    app = next;
    app.collapse();
    pane = document.createElement("section");
    pane.id = "motion-pane";
    pane.setAttribute("aria-label", "Motion Study 1");
    document.querySelector("#bottom-strip").before(pane);
    time = 0;
    draw();
  },
  close() {
    if (!pane) return;
    stop();
    time = 0;
    showMotion(app, null);
    app.model.rotation.set(0, 0, 0);
    app.render();
    pane.remove();
    pane = sys = null;
  },
};
const study = () => app.doc.motion || { duration: 5, motors: [] };
const axisOf = (m) => {
  const { doc } = app;
  if (m.axis < 3) {
    const d = new V().setComponent(m.axis, 1);
    const f = doc.items.find((i) => i.cadId === m.body);
    const box = new T.Box3();
    for (const o of app.model.children)
      if (f && siblings(doc, f).includes(doc.items[o.userData.id]) && o.geometry)
        box.union(new T.Box3().setFromBufferAttribute(o.geometry.attributes.position));
    return { o: box.isEmpty() ? new V() : box.getCenter(new V()), d };
  }
  // The axis of the component's concentric, hinge, gear or screw mate.
  const f = doc.items.find((i) => i.cadId === m.body);
  const ids = f ? siblings(doc, f).map((s) => s.cadId) : [];
  for (const mate of activeMates(doc))
    for (const ref of mate.refs)
      if (ref.kind === "axis" && ids.includes(ref.body)) {
        const e = new T.Matrix4().fromArray(ref.matrix).elements;
        return { o: new V(e[12], e[13], e[14]), d: new V(e[8], e[9], e[10]).normalize() };
      }
  throw Error("This component has no mated axis. Choose X, Y or Z.");
};
// The pose at a time, reached in small steps so mates follow smoothly.
function pose(t) {
  const { doc, model } = app;
  const { motors } = study();
  const driven = motors.filter((m) => m.kind < 2 && doc.items.some((f) => f.cadId === m.body));
  if (!sys || t < posed) {
    sys = mateSystem(doc);
    posed = 0;
  }
  const steps = driven.length ? Math.max(1, Math.ceil((t - posed) * 30)) : 0;
  const dt = steps && (t - posed) / steps;
  for (let i = 1; i <= steps; i++) {
    const at = (posed + i * dt);
    driveMates(sys, driven.map((m) => {
      const amount = (m.reverse ? -1 : 1) * m.speed * at;
      return {
        key: rigidKey(doc.items.find((f) => f.cadId === m.body)),
        axis: axisOf(m),
        ...(m.kind ? { distance: amount } : { angle: (amount * 2 * Math.PI) / 60 }),
      };
    }));
  }
  posed = t;
  showMotion(app, sys);
  const explode = motors.some((m) => m.kind === 3);
  if (explode && doc.explode) {
    const { duration } = study();
    const k = 1 - Math.abs((2 * t) / duration - 1);
    const offsets = explodeOffsets(doc);
    for (const o of model.children) o.position.addScaledVector(offsets.get(doc.items[o.userData.id]?.cadId) || new V(), k);
  }
  const turn = motors.find((m) => m.kind === 2);
  model.rotation.set(0, turn ? ((turn.reverse ? -1 : 1) * turn.speed * 2 * Math.PI * t) / 60 : 0, 0);
  app.render();
}
function show() {
  const { duration } = study();
  const bar = pane.querySelector("[name=time]");
  bar.value = time;
  pane.querySelector("output").textContent = time.toFixed(2) + " / " + duration + " s";
  try {
    pose(time);
  } catch (error) {
    stop();
    app.notice(error.message);
  }
}
function stop() {
  playing = false;
  cancelAnimationFrame(frame);
  const b = pane?.querySelector("[data-play]");
  if (b) b.textContent = "▶ Play";
}
function play() {
  if (!study().motors.length) return app.notice("Motion Study 1 · Add a motor first.");
  if (playing) return stop();
  if (time >= study().duration) time = 0;
  playing = true;
  pane.querySelector("[data-play]").textContent = "❚❚ Stop";
  let last = performance.now();
  const tick = (now) => {
    if (!playing || !pane) return;
    time = Math.min(study().duration, time + Math.min(0.1, (now - last) / 1000));
    last = now;
    show();
    if (time >= study().duration) return stop();
    if (playing) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}
const save = (fn) => {
  stop();
  showMotion(app, null);
  app.model.rotation.set(0, 0, 0);
  app.change(() => {
    app.doc.motion ??= { duration: 5, motors: [] };
    fn(app.doc.motion);
  });
  sys = null;
  time = 0;
  draw();
};
function draw() {
  const { doc } = app;
  const { duration, motors } = study();
  const list = components(doc).filter((c) => !c.items.some((f) => f.fixed));
  pane.innerHTML = `<div class="motion-row"><strong>Motion Study 1</strong>
    <button type="button" data-play>▶ Play</button><button type="button" data-start>⏮ Start</button>
    <input type="range" name="time" aria-label="Time" min="0" max="${duration}" step="0.01" value="0"/><output></output>
    <label>Duration (s) <input type="number" name="duration" min="0.5" max="600" step="any" value="${duration}"/></label></div>
    <form class="motion-row"><select name="kind" aria-label="Motor type">${kinds.map((k, i) => `<option value="${i}">${k}</option>`).join("")}</select>
    <select name="body" aria-label="Component"></select>
    <select name="axis" aria-label="Axis"><option value="3">Mated axis</option><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></select>
    <label><span>Speed (RPM)</span> <input type="number" name="speed" min="0.001" max="100000" step="any" value="12"/></label>
    <label><input type="checkbox" name="reverse"/> Reverse</label><button>Add</button></form><div class="motion-list"></div>`;
  const form = pane.querySelector("form"),
    { elements: el } = form;
  el.body.append(...list.map((c, i) => new Option(c.name, i)));
  const sync = () => {
    const k = +el.kind.value;
    el.body.hidden = el.axis.hidden = k > 1;
    el.speed.closest("label").hidden = k === 3;
    el.speed.previousElementSibling.textContent = "Speed (" + units[k] + ")";
  };
  el.kind.onchange = sync;
  sync();
  form.onsubmit = (e) => {
    e.preventDefault();
    const kind = +el.kind.value;
    if (kind < 2 && !list.length) return app.notice("Insert a component that is not fixed first.");
    if (kind === 3 && !doc.explode) return app.notice("Create an exploded view first.");
    const f = list[el.body.value]?.items[0];
    const motor = { kind, speed: +el.speed.value, axis: +el.axis.value, reverse: el.reverse.checked, ...(kind < 2 ? { body: featureId(doc, f) } : {}) };
    try {
      if (kind < 2) axisOf(motor);
    } catch (error) {
      return app.notice(error.message);
    }
    save((m) => m.motors.push(motor));
  };
  pane.querySelector(".motion-list").append(...motors.map((m, i) => {
    const b = document.createElement("button");
    b.type = "button";
    const c = components(doc).find((x) => x.items.some((f) => f.cadId === m.body));
    b.textContent = kinds[m.kind] + (m.kind < 2 ? " · " + (c?.name || "Missing component") : "") + (m.kind < 3 ? " · " + m.speed + " " + units[m.kind] : "") + " ✕";
    b.title = "Remove";
    b.onclick = () => save((s) => s.motors.splice(i, 1));
    return b;
  }));
  pane.querySelector("[data-play]").onclick = play;
  pane.querySelector("[data-start]").onclick = () => { stop(); time = 0; show(); };
  pane.querySelector("[name=time]").oninput = (e) => { stop(); time = +e.target.value; show(); };
  pane.querySelector("[name=duration]").onchange = (e) => e.target.checkValidity() && save((m) => (m.duration = +e.target.value));
  pane.querySelector("output").textContent = "0.00 / " + duration + " s";
}
