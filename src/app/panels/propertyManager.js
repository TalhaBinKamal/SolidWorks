// The docked PropertyManager form and the modal dialog.
import { propertyInputs } from "../../ui/propertyInputs";
import { activeUnit } from "../currentDocument";
import { $, escape, ico, modal, modalForm, propForm } from "../dom";
import { ui } from "../shell/refresh";
import { state } from "../state";

let propCleanup = null;

export function closePropertyManager() {
  propForm.oninput = null;
  propForm.onchange = null;
  propForm.onsubmit = null;
  if (propCleanup) {
    propCleanup();
    propCleanup = null;
  }
  state.propOpen = false;
  propForm.innerHTML = "";
  state.mgrTab = "FeatureManager";
  ui();
}

// Double-clicking a feature opens its panel on the first click. The second
// click lands on the panel, where it must not change anything.
let propOpenedAt = 0;
export function openPropertyManager(title, groups, cb, opts = {}) {
  propOpenedAt = performance.now();
  closePropertyManager();
  state.propOpen = true;
  state.mgrTab = "PropertyManager";

  const fieldKeys = [];
  const factor = activeUnit().factor;
  const lengths = new Set();
  for (const group of groups) {
    for (const [k, spec] of Object.entries(group.fields)) {
      if (!spec.internalLength) continue;
      lengths.add(k);
      spec.label =
        (spec.label || k[0].toUpperCase() + k.slice(1)) +
        " (" +
        activeUnit().len +
        ")";
      for (const key of ["value", "min", "max"])
        if (spec[key] != null)
          spec[key] = +(spec[key] * factor).toPrecision(12);
    }
  }
  const groupsHtml = groups
    .map((g) => {
      const rows = Object.entries(g.fields)
        .map(([k, spec]) => {
          fieldKeys.push(k);
          const label = spec.label || k[0].toUpperCase() + k.slice(1);
          if (Array.isArray(spec.options)) {
            return `<div class="pm-row"><label>${escape(label)}</label><select name="${escape(k)}">${spec.options
              .map(
                (opt, i) =>
                  `<option value="${i}" ${spec.value === i || spec.value === opt ? "selected" : ""}>${escape(opt)}</option>`,
              )
              .join("")}</select></div>`;
          }
          if (spec.type === "checkbox") {
            return `<div class="pm-row"><label>${escape(label)}</label><input name="${escape(k)}" type="checkbox" ${spec.value ? "checked" : ""}/></div>`;
          }
          if (spec.type === "color") {
            return `<div class="pm-row"><label>${escape(label)}</label><input name="${escape(k)}" type="color" value="${escape(spec.value || "#bfc7d0")}"/></div>`;
          }
          const isNum = typeof spec.value === "number";
          return `<div class="pm-row"><label>${escape(label)}</label><input ${spec.optional ? "" : "required"} name="${escape(k)}" type="${isNum ? "number" : "text"}" ${isNum ? `step="${spec.step || "any"}" min="${spec.min ?? -100000}" max="${spec.max ?? 100000}"` : ""} value="${escape(spec.value)}"/></div>`;
        })
        .join("");
      return `<div class="pm-group"><div class="pm-group-title"><span>${escape(g.title)}</span><span>«</span></div><div class="pm-group-content">${rows}</div></div>`;
    })
    .join("");

  propForm.innerHTML = `
    <div class="pm-head">${ico(opts.icon || title)}<span>${escape(title)}</span></div>
    <div class="pm-actions">
      <button type="submit" class="pm-ok" title="OK (Accept Feature)">✔ <span>OK</span></button>
      <button type="button" class="pm-cancel" title="Cancel">✖ <span>Cancel</span></button>
    </div>
    <div class="pm-body">
      ${opts.info ? `<p class="pm-info">${opts.info}</p>` : ""}
      ${opts.status ? '<div class="work-status" role="status"></div>' : ""}
      ${groupsHtml}
    </div>
    <div class="pm-foot">Units: ${activeUnit().label} (${activeUnit().len} / deg)</div>`;

  propertyInputs(propForm, activeUnit());
  const readValues = () => {
    const out = {};
    for (const k of fieldKeys) {
      const node = propForm.elements.namedItem(k);
      if (!node) continue;
      if (lengths.has(k)) out[k] = +(+node.value / factor).toPrecision(12);
      else if (node.type === "checkbox") out[k] = node.checked;
      else if (node.type === "number" || node.tagName === "SELECT")
        out[k] = +node.value;
      else out[k] = node.value;
    }
    return out;
  };

  for (const header of propForm.querySelectorAll(".pm-group-title")) {
    header.style.cursor = "pointer";
    header.onclick = () => {
      const content = header.nextElementSibling;
      content.hidden = !content.hidden;
      header.lastElementChild.textContent = content.hidden ? "»" : "«";
    };
  }
  propForm.querySelector(".pm-cancel").onclick = () => closePropertyManager();
  propForm.onsubmit = (e) => {
    e.preventDefault();
    if (propForm.querySelector(".pm-ok").disabled) return;
    const expression = propForm.querySelector(".pm-expression input");
    if (expression) {
      expression.focus();
      return;
    }
    const vals = readValues();
    closePropertyManager();
    cb(vals);
  };

  if (opts.onPreview) {
    const runPreview = () => {
      propForm.querySelector(".pm-ok").disabled = false;
      opts.onPreview(readValues());
      if (!propForm.checkValidity())
        propForm.querySelector(".pm-ok").disabled = true;
    };
    propForm.oninput = runPreview;
    propForm.onchange = null;
    runPreview();
  }
  propCleanup = opts.onCleanup || null;
  ui();
}

export function openModal(
  title,
  bodyHtml,
  onSubmit,
  { okText = "OK", cancelText = "Cancel", wide = false } = {},
) {
  modal.classList.toggle("wide-modal", !!wide);
  modalForm.innerHTML = `
    <div class="dlg-title">
      <span>${escape(title)}</span>
      <button type="button" id="dlg-x">×</button>
    </div>
    <div class="dlg-body">${bodyHtml}</div>
    <div class="dlg-foot">
      ${cancelText ? `<button type="button" id="dlg-cancel">${escape(cancelText)}</button>` : ""}
      <button type="submit" class="primary">${escape(okText)}</button>
    </div>`;
  $("#dlg-x").onclick = () => modal.close();
  const cBtn = $("#dlg-cancel");
  if (cBtn) cBtn.onclick = () => modal.close();
  modalForm.onsubmit = (e) => {
    e.preventDefault();
    const frm = modalForm;
    if (onSubmit) onSubmit(frm);
    modal.close();
  };
  modal.onclose = () => {
    modal.classList.remove("wide-modal");
    modalForm.innerHTML = "";
  };
  modal.showModal();
}

// Connects the page to the functions above. Called once at startup.
export function wirePropertyManager() {
  for (const type of ["mousedown", "click"])
    propForm.addEventListener(type, (e) => {
      if (e.detail < 2 || performance.now() - propOpenedAt > 500) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
}
