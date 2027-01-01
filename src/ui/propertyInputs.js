import { parseDimensionExpr } from "../sketch/sketcher";

// Keep number inputs, spinners, native validation and depth handles intact.
// The expression editor writes only a resolved value, in the displayed units.
export function propertyInputs(form, unit) {
  for (const control of form.querySelectorAll(".pm-row input,.pm-row select")) {
    const label = control.previousElementSibling;
    if (!label || label.tagName !== "LABEL") continue;
    control.id = "property-" + control.name;
    label.htmlFor = control.id;
    if (control.type !== "number") continue;
    const text = label.textContent;
    const length =
      text.includes(unit.len + ")") || text.includes("(" + unit.len + ",");
    const angular = text.includes("°");
    const formula = document.createElement("button");
    formula.className = "pm-formula";
    formula.textContent = "=";
    formula.type = "button";
    formula.tabIndex = -1;
    formula.title = "Calculate " + text + " (press =)";
    formula.setAttribute("aria-label", formula.title);
    control.after(formula);
    function start(prefix = "") {
      if (control.disabled) return;
      form.querySelector(".pm-expression")?.remove();
      const editor = document.createElement("div");
      editor.className = "pm-expression";
      editor.innerHTML =
        '<input type="text" aria-label="Expression" autocomplete="off"><button type="button">Apply</button><small></small>';
      control.parentNode.after(editor);
      const input = editor.firstChild,
        apply = editor.querySelector("button");
      const hint = editor.lastChild;
      let value;
      const calculate = () => {
        const raw = input.value.trim().toLowerCase().replace(/^=/, "");
        const validUnit = length
          ? !/(deg|°)$/.test(raw)
          : angular
            ? !/(m|in|")$/.test(raw)
            : !/[a-z°"]/.test(raw);
        const factor = length ? unit.factor : 1;
        value = +(parseDimensionExpr(raw, factor) * factor).toPrecision(12);
        apply.disabled =
          !validUnit ||
          !Number.isFinite(value) ||
          value < +control.min ||
          value > +control.max ||
          (control.step === "1" && !Number.isInteger(value));
        hint.textContent = apply.disabled
          ? "Check expression, units and range."
          : "= " + value + (length ? " " + unit.len : angular ? "°" : "");
      };
      input.oninput = (e) => {
        e.stopPropagation();
        calculate();
      };
      input.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          editor.remove();
          control.focus();
        }
        if (e.key === "Enter") {
          e.preventDefault();
          apply.click();
        }
      };
      apply.onclick = () => {
        control.value = value;
        editor.remove();
        control.dispatchEvent(new Event("input", { bubbles: true }));
        control.focus();
        control.select();
      };
      input.value = prefix;
      input.placeholder = length ? "(25 + 5) / 2 or 1in" : "(25 + 5) / 2";
      calculate();
      input.focus();
    }
    formula.onclick = () => start();
    control.addEventListener("keydown", (e) => {
      if (e.key === "=" || (["*", "/", "+"].includes(e.key) && control.value)) {
        e.preventDefault();
        start(e.key === "=" ? "" : control.value + e.key);
      }
    });
  }
}
