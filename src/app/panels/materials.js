// PropertyManagers of Edit Material and Appearance.
import { bodyLabel } from "../../features/bodyNames";
import { getMaterial, MATERIALS, modelMaterial } from "../../features/materials";
import { item, line } from "../currentDocument";
import { change } from "../documents";
import { escape, modalForm, notice, propForm } from "../dom";
import { state } from "../state";
import { render } from "../viewport/camera";
import { clearFace } from "../viewport/picking";
import { model } from "../viewport/scene";
import { openModal, openPropertyManager } from "./propertyManager";

export function selectedMaterial() {
  const body = item();
  return body && !line(body)
    ? body.physicalMaterial || state.doc.material
    : modelMaterial(state.doc);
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

export function editBodyMaterial() {
  const { bodies, labels, scope } = bodyTargets();
  const initial =
    bodies.length === 1 &&
    !bodies[0].physicalMaterial &&
    state.doc.docType !== "Assembly"
      ? 0
      : scope;
  openModal(
    "Material — SOLIDWORKS Materials",
    `<div class="pm-row"><label for="mat-target">Apply to</label>
      <select id="mat-target" name="scope" style="width:240px">${labels
        .map(
          (name, i) =>
            `<option value="${i}" ${i === initial ? "selected" : ""}>${escape(name)}</option>`,
        )
        .join("")}</select></div>
    <div class="pm-row"><label for="mat-name">Material</label>
      <select id="mat-name" name="mat" required style="width:240px">
      <option value="" disabled>Choose a material</option>
      ${MATERIALS.map((m) => `<option value="${escape(m.name)}">${escape(m.name)} (${m.density} g/cm³)</option>`).join("")}
      </select></div>
    <label><input name="applyColor" type="checkbox" checked> Use material color and remove transparency</label>
    <p class="pm-info">Clear the checkbox to keep existing colors. Entire model replaces individual material assignments, including hidden bodies.</p>`,
    (frm) => {
      const chosen = frm.elements.mat.value;
      const index = +frm.elements.scope.value;
      const target = bodies[index - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            if (frm.elements.applyColor.checked) {
              delete body.color;
              body.transparent = false;
            } else {
              body.color ??= getMaterial(
                body.physicalMaterial || state.doc.material,
              ).color;
            }
            if (target) body.physicalMaterial = chosen;
            else delete body.physicalMaterial;
          }
          if (!target) state.doc.material = chosen;
        })
      )
        notice(`${labels[index]} — ${chosen}`);
    },
    { okText: "Apply" },
  );
  const fields = modalForm.elements;
  const refresh = () => {
    const target = bodies[+fields.scope.value - 1];
    const current = target
      ? target.physicalMaterial || state.doc.material
      : modelMaterial(state.doc);
    fields.mat.value = MATERIALS.some((m) => m.name === current) ? current : "";
  };
  fields.scope.onchange = refresh;
  refresh();
}

export function editBodyAppearance() {
  const { bodies, labels, scope } = bodyTargets();
  if (!bodies.length) return notice("Create or open a body first.");
  clearFace();
  const colorOf = (body) =>
    body.color || getMaterial(body.physicalMaterial || state.doc.material).color;
  const initial = bodies[scope - 1] || bodies[0];
  const previews = model.children
    .filter((o) => o.isMesh && o.material.color)
    .map((o) => ({
      body: state.doc.items[o.userData.id],
      mat: o.material,
      color: o.material.color.clone(),
      opacity: o.material.opacity,
      transparent: o.material.transparent,
    }));
  function preview(v) {
    for (const { body, mat, color, opacity, transparent } of previews) {
      const active = v && (!v.scope || bodies[v.scope - 1] === body);
      if (active) mat.color.set(v.color);
      else mat.color.copy(color);
      mat.opacity = active
        ? v.transparent
          ? 1 - (body.sourceAppearance?.transparency || 0.52)
          : 1
        : opacity;
      const blend = active ? v.transparent : transparent;
      if (blend !== mat.transparent) {
        mat.transparent = blend;
        mat.needsUpdate = true;
      }
    }
    render();
  }
  openPropertyManager(
    "Appearances",
    [
      {
        title: "Color",
        fields: {
          scope: { label: "Apply to", options: labels, value: scope },
          color: {
            label: "Surface Color",
            type: "color",
            value: colorOf(initial),
          },
          transparent: {
            label: "Transparent",
            type: "checkbox",
            value: !!initial.transparent,
          },
        },
      },
    ],
    (v) => {
      const target = bodies[v.scope - 1];
      if (
        change(() => {
          for (const body of target ? [target] : bodies) {
            body.color = v.color;
            body.transparent = v.transparent;
          }
        })
      )
        notice("Appearance applied to " + labels[v.scope]);
    },
    {
      icon: "Appearance",
      info: "Color and transparency affect the display only. Use Edit Material to change density. Use a shaded view to see colors.",
      onPreview: preview,
      onCleanup: () => preview(null),
    },
  );
  const fields = propForm.elements;
  fields.scope.oninput = () => {
    const body = bodies[+fields.scope.value - 1];
    if (!body) return;
    fields.color.value = colorOf(body);
    fields.transparent.checked = !!body.transparent;
  };
  fields.color.onchange = () => propForm.oninput?.();
}
