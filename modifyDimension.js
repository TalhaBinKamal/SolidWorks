import { measureDimension } from "./dimensions";
import { solveSketch, parseDimensionExpr } from "./sketcher";

// Solve on a disposable sketch. Recomputing from the original on each keystroke
// also keeps slider round trips from slowly moving endpoints.
export function modifyDimension({
  el,
  sk,
  index,
  proposed,
  x,
  y,
  unit,
  preview,
  finish,
}) {
  const d = structuredClone(proposed || sk.dimensions[index]);
  if (!d) return;
  const isAngle = d.kind === "angle";
  const radial = ["diameter", "radius"].includes(d.kind);
  const factor = isAngle ? 1 : unit.factor,
    suffix = isAngle ? "°" : unit.len;
  const format = (v) => Number((v * factor).toFixed(7)) + suffix;
  const upper = isAngle ? 179.99 : 100000;
  const lower = isAngle ? 0.01 : 0.0001;
  const initial = d.value;
  el.hidden = false;
  el.innerHTML = `
  <div class="md-head"><span>Modify</span><small></small></div>
  <div class="md-body">
   <div class="md-row">
     <input id="md-input" aria-label="Dimension Value" autocomplete="off">
     <div class="md-btns">
       <button type="button" class="md-ok" id="md-ok" title="Accept (Enter)">✔</button>
       <button type="button" class="md-cancel" id="md-cancel" title="Cancel (Esc)">✖</button>
     </div>
   </div>
   <div class="md-wheel">
     <button type="button" id="md-minus" title="Decrease">−</button>
     <input id="md-slider" aria-label="Adjust value" type="range" step="any" min="${lower}" max="${isAngle ? upper : Math.max(10, d.value * 2.5)}">
     <button type="button" id="md-plus" title="Increase">+</button>
   </div>
   <div class="md-options">
     <label><input id="md-driven" type="checkbox">Driven</label>
     <select id="md-precision" aria-label="Decimal precision">${[0, 1, 2, 3, 4, 5, 6].map((i) => `<option value="${i}">${(0).toFixed(i)}</option>`).join("")}</select>
     ${radial ? '<select id="md-kind" aria-label="Dimension type"><option value="diameter">Ø</option><option value="radius">R</option></select>' : ""}
     ${proposed ? "" : '<button type="button" id="md-delete" title="Remove dimension">Delete</button>'}
   </div>
   <div class="md-hint" role="status"></div>
  </div>`;
  const get = (s) => el.querySelector(s);
  const input = get("#md-input"),
    slider = get("#md-slider"),
    ok = get("#md-ok"),
    driven = get("#md-driven"),
    precision = get("#md-precision"),
    hint = get(".md-hint");
  get(".md-head small").textContent =
    d.name || "D" + (index + 1) + "@" + sk.name;
  const position = (left, top) => {
    el.style.left =
      Math.max(2, Math.min(innerWidth - el.offsetWidth - 3, left)) + "px";
    el.style.top =
      Math.max(2, Math.min(innerHeight - el.offsetHeight - 3, top)) + "px";
  };
  position(x + 18, y - 26);
  const head = get(".md-head");
  head.onpointerdown = (e) => {
    head.setPointerCapture(e.pointerId);
    const dx = e.clientX - el.offsetLeft,
      dy = e.clientY - el.offsetTop;
    head.onpointermove = (e) => position(e.clientX - dx, e.clientY - dy);
  };
  head.onlostpointercapture = () => (head.onpointermove = null);
  driven.checked = !!d.driven;
  driven.disabled = !!d.readOnly;
  precision.value = d.precision ?? 2;
  input.value = format(initial);
  const parse = () =>
    input.value === format(initial) &&
    d.kind === (proposed || sk.dimensions[index]).kind
      ? initial
      : parseDimensionExpr(input.value, factor);
  function update() {
    const reference = driven.checked;
    input.readOnly = reference;
    slider.disabled =
      get("#md-minus").disabled =
      get("#md-plus").disabled =
        reference;
    const value = reference ? measureDimension(sk, d) : parse();
    const error = (message) => {
      ok.disabled = true;
      hint.textContent = message;
      input.setAttribute("aria-invalid", "true");
      preview(null);
    };
    if (
      !Number.isFinite(value) ||
      (!reference && (value < lower || value > upper))
    )
      return error(
        isAngle
          ? "Enter an angle between 0° and 180°."
          : "Enter a positive length up to 100000 mm.",
      );
    Object.assign(d, { value, driven: reference, precision: +precision.value });
    if (reference) input.value = format(value);
    slider.value = value;
    const copy = structuredClone(sk);
    copy.dimensions[index] = structuredClone(d);
    solveSketch(copy);
    if (
      !reference &&
      copy.dimensions.some((q) => {
        if (q.driven) return false;
        const actual = measureDimension(copy, q);
        return !Number.isFinite(actual) || Math.abs(actual - q.value) > 0.0001;
      })
    )
      return error("Conflicting dimensions. Select Driven for a reference.");
    ok.disabled = false;
    input.removeAttribute("aria-invalid");
    hint.textContent = reference
      ? "Reference only. Follows the geometry."
      : isAngle
        ? "Enter degrees or an expression."
        : "Enter a value or expression, e.g. 25+10 or 2in.";
    preview(copy);
  }
  const set = (v) => {
    input.value = format(Math.min(upper, Math.max(lower, v)));
    update();
  };
  const step = (n) => {
    if (!driven.checked)
      set(
        (parse() || d.value) + n * (isAngle ? 1 : unit.len === "in" ? 2.54 : 1),
      );
  };
  if (radial) {
    const kind = get("#md-kind");
    kind.value = d.kind;
    kind.onchange = () => {
      const v = (parse() || d.value) * (kind.value === "radius" ? 0.5 : 2);
      d.kind = kind.value;
      slider.max = Math.max(10, v * 2.5);
      set(v);
    };
  }
  get("#md-plus").onclick = () => step(1);
  get("#md-minus").onclick = () => step(-1);
  slider.oninput = () => set(+slider.value);
  input.oninput = precision.onchange = driven.onchange = update;
  input.onwheel = (e) => {
    e.preventDefault();
    step(-Math.sign(e.deltaY));
  };
  ok.onclick = () => finish(d);
  get("#md-cancel").onclick = () => finish(null);
  if (!proposed) get("#md-delete").onclick = () => finish("delete");
  el.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      ok.click();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      finish(null);
    }
    if (e.target === input && ["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      step((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
    }
  };
  update();
  input.focus();
  input.select();
}
