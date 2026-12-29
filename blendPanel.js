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
  const fields = {
    radius: {
      label: label + " (" + unit.len + ")",
      value: +((picker.size || (round ? 2.5 : 2)) * unit.factor).toPrecision(9),
      min: 0.001 * unit.factor,
    },
    preview: { label: "Full preview", type: "checkbox", value: true },
  };
  let selection, warning;
  function update(raw) {
    const message = form.querySelector(".work-status"),
      ok = form.querySelector(".pm-ok");
    const count = selection();
    message.classList.remove("invalid");
    ok.disabled = true;
    try {
      const valid = form.checkValidity();
      picker.preview(
        valid ? raw.radius / unit.factor : 0,
        valid && raw.preview,
      );
      if (!valid) throw Error("Enter a positive " + label.toLowerCase() + ".");
      const hint = picker.hint();
      ok.disabled = !!hint;
      message.textContent =
        warning || hint || count + " selected · Click OK to apply.";
    } catch (e) {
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
