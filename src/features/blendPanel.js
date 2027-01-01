export function selectionBox(form, picker, refresh) {
  const selection = form.querySelector(".pm-group");
  const list = document.createElement("div");
  list.className = "blend-list";
  list.setAttribute("aria-label", picker.title);
  const content = selection.querySelector(".pm-group-content");
  content.insertAdjacentHTML(
    "afterbegin",
    '<div class="blend-actions"><button type="button" class="blend-all"></button><button type="button" class="blend-clear">Clear selections</button></div>',
  );
  content.prepend(list);
  selection
    .querySelector(".pm-group-title span")
    .insertAdjacentHTML("beforeend", ' (<span class="blend-count"></span>)');
  const all = selection.querySelector(".blend-all");
  all.textContent = picker.allLabel;
  all.hidden = !picker.allLabel;
  all.onclick = () => refresh(picker.all());
  selection.querySelector(".blend-clear").onclick = () =>
    refresh(picker.clear());
  return () => {
    const entries = picker.entries();
    list.replaceChildren();
    for (const entry of entries) {
      const row = document.createElement("button");
      row.type = "button";
      row.title = "Remove " + entry.label;
      row.textContent = entry.label;
      row.onclick = () => refresh(picker.remove(entry));
      list.append(row);
    }
    selection.querySelector(".blend-clear").disabled = !entries.length;
    selection.querySelector(".blend-count").textContent = entries.length;
    return entries.length;
  };
}

// Both managers edit a temporary selection. Only the green check commits it.
export function openBlendPanel(
  name,
  picker,
  form,
  unit,
  openPropertyManager,
  cleanup,
) {
  const round = name.endsWith("Fillet"),
    label = round ? "Radius" : "Distance";
  const was = picker.previous;
  const shown = (mm) => +(mm * unit.factor).toPrecision(9);
  const dim = (text, value) => ({ label: text + " (" + unit.len + ")", value: shown(value), min: 0.001 * unit.factor });
  const solid = !!picker.allLabel && "previous" in picker;
  const kinds = round
    ? ["Constant size", "Multiple radius", "Variable size", "Full round", ...(picker.faceFillet ? ["Face fillet"] : [])]
    : ["Angle distance", "Distance distance", "Vertex"];
  const kind = !was ? 0
    : round ? (was.full ? 3 : was.variable ? 2 : was.sizes ? 1 : 0)
      : was.corner ? 2 : was.size2 != null && !was.angle ? 1 : 0;
  const size = picker.size || (round ? 2.5 : 2);
  const fields = {
    ...(solid ? { kind: { label: "Type", options: kinds, value: kind } } : {}),
    radius: dim(label, size),
    ...(solid
      ? round
        ? { radius2: dim("End radius", was?.size2 || size) }
        : {
            angle: { label: "Angle (°)", value: was?.angle || 45, min: 1, max: 89 },
            radius2: dim("Distance 2", was?.corner?.[1] || was?.size2 || size),
            radius3: dim("Distance 3", was?.corner?.[2] || size),
          }
      : {}),
    ...(solid ? { tangent: { label: "Tangent propagation", type: "checkbox", value: true } } : {}),
    preview: { label: "Full preview", type: "checkbox", value: true },
  };
  form.radiusText = (mm) => shown(mm) + " " + unit.len;
  // Turn the panel values into the stored options of the edge feature.
  function options(raw) {
    if (!solid) return undefined;
    const second = raw.radius2 / unit.factor,
      first = raw.radius / unit.factor;
    if (round)
      return {
        many: raw.kind === 1,
        fields: raw.kind === 2 ? { variable: true, size2: second } : raw.kind === 3 ? { full: true } : {},
      };
    if (raw.kind === 2) return { fields: { corner: [first, second, raw.radius3 / unit.factor] } };
    if (raw.kind === 1) return { fields: { size2: second } };
    return Math.abs(raw.angle - 45) < 1e-9
      ? {}
      : { fields: { angle: raw.angle, size2: first * Math.tan((raw.angle * Math.PI) / 180) } };
  }
  const hints = {
    "Full round": "Pick the two parallel edges of a flat strip.",
    Vertex: "Pick the three edges that meet at one corner.",
    "Multiple radius": "Each pick keeps its own radius. Type a radius, then pick the next edge.",
  };
  function layout(raw) {
    if (!solid) return;
    const show = (key, on) => {
      const input = form.elements[key];
      if (!input) return;
      input.closest(".pm-row").hidden = !on;
      input.disabled = !on;
    };
    show("radius", !(round && raw.kind === 3));
    show("radius2", round ? raw.kind === 2 : raw.kind > 0);
    show("radius3", !round && raw.kind === 2);
    show("angle", !round && raw.kind === 0);
  }
  let selection, warning;
  function update(raw) {
    const message = form.querySelector(".work-status"),
      ok = form.querySelector(".pm-ok");
    if (raw.kind === 4) return picker.faceFillet();
    layout(raw);
    message.classList.remove("invalid");
    ok.disabled = true;
    try {
      const valid = form.checkValidity();
      picker.preview(
        valid ? raw.radius / unit.factor : 0,
        valid && raw.preview,
        options(raw),
      );
      const count = selection();
      if (!valid) throw Error("Enter a positive " + label.toLowerCase() + ".");
      const hint = picker.hint();
      ok.disabled = !!hint;
      message.textContent =
        warning || hint || (solid && hints[kinds[raw.kind]]) || count + " selected · Click OK to apply.";
    } catch (e) {
      selection();
      message.textContent = e.message;
      message.classList.add("invalid");
    }
    warning = "";
  }
  function refresh(error) {
    warning = error;
    form.oninput();
  }
  function setup() {
    selection = selectionBox(form, picker, refresh);
    if (picker.presets)
      form.elements.edgeIndex.addEventListener("input", (e) =>
        picker.preset(+e.target.value),
      );
  }
  openPropertyManager(
    name,
    [
      { title: picker.title, fields: picker.presets || {} },
      { title: round ? "Fillet Parameters" : "Chamfer Parameters", fields },
    ],
    () => picker.commit(),
    {
      info: picker.info,
      status: true,
      icon: name,
      onPreview(raw) {
        if (!selection) setup();
        update(raw);
      },
      onCleanup() {
        picker.dispose?.();
        cleanup();
      },
    },
  );
  return {
    ...picker,
    select(...args) {
      refresh(picker.pick(...args));
    },
  };
}
