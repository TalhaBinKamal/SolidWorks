import * as T from "three";
import { featurePanel, featureSummary, isSurface } from "./workshop";
import { sheetLayout, sheetFrame, flatDXF, nearestEdge } from "./sheetMetal";
import { profileFrame } from "./extrusion";
import { cutList, roundSection } from "./members";
import { inspection } from "./molds";
import { modelEdges } from "./modelEdges";
import { geometry, massProperties } from "./model";

export function decorations(obj, f) {
  if (f.type === "SheetMetal" && (f.flat || f.bends.some((b) => b?.unfolded))) {
    const frame = profileFrame(f).multiply(sheetFrame(f));
    const points = [];
    for (const { a, b, edge } of sheetLayout(f).bends) {
      if (!f.flat && !f.bends[edge].unfolded) continue;
      for (const h of [1, -1])
        for (const p of [a, b])
          points.push(
            new T.Vector3(p.x, p.y, h * (f.thickness / 2 + 0.005)).applyMatrix4(
              frame,
            ),
          );
    }
    if (points.length) {
      const lines = new T.LineSegments(
        new T.BufferGeometry().setFromPoints(points),
        new T.LineDashedMaterial({
          color: 0x144484,
          dashSize: 3,
          gapSize: 1.5,
        }),
      );
      lines.computeLineDistances();
      obj.add(lines);
    }
  }
  if (f.analysis) {
    // An edit may move a previously valid split plane beyond this body.
    try {
      obj.add(inspection(obj.geometry, f.analysis).overlay);
    } catch {
      obj.userData.analysisInvalid = true;
    }
  }
}

function report(ctx) {
  const rows = cutList(ctx.doc.items.slice(0, ctx.limit));
  if (!rows.length)
    throw Error("Create structural members first to populate the cut list.");
  const table = [
    ["Item", "Section (mm)", "Length (mm)", "Qty", "Total (mm)"],
    ...rows.map(({ label, length, count }, i) => [
      i + 1,
      label,
      length.toFixed(2),
      count,
      (length * count).toFixed(2),
    ]),
  ];
  const body = table
    .map(
      (r, i) =>
        "<tr>" +
        r
          .map((c) => (i ? "<td>" + c + "</td>" : "<th>" + c + "</th>"))
          .join("") +
        "</tr>",
    )
    .join("");
  ctx.openModal(
    "Cut List",
    '<table class="mp-table cut-list">' +
      body +
      "</table><p>Lengths are measured on the member axis after trimming. Allow for miters and saw kerf when cutting stock.</p>",
    () =>
      ctx.download(
        new Blob(["\ufeff" + table.map((r) => r.join(",")).join("\r\n")], {
          type: "text/csv",
        }),
        "csv",
      ),
    { okText: "Save CSV", cancelText: "Close", wide: true },
  );
}

export function openWorkshop(cmd, ctx) {
  const { item, edit, model, previewGroup, camera, orbit, render, form } = ctx;
  if (cmd === "Cut List") return report(ctx);
  if (cmd === "Clear Analysis") {
    const list = item?.analysis
      ? [item]
      : ctx.doc.items.filter((f) => f.analysis);
    if (!list.length) throw Error("No mold analysis is active.");
    return ctx.change(() => list.forEach((f) => delete f.analysis));
  }
  if (["Flatten", "Export Flat DXF"].includes(cmd)) {
    if (item?.type !== "SheetMetal")
      throw Error("Select the sheet metal body first.");
    if (item.ops?.length || item.shell || item.flip != null)
      throw Error(
        "Flattening requires a sheet without later solid operations.",
      );
    if (cmd === "Export Flat DXF")
      return ctx.download(
        new Blob([flatDXF(item)], { type: "application/dxf" }),
        "dxf",
      );
    const flat = !item.flat;
    ctx.change(() => {
      item.flat = flat;
      item.bends.forEach((b) => {
        if (b) b.unfolded = false;
      });
    }, true);
    ctx.notice(
      (flat ? "Flat pattern · " : "Folded · ") + featureSummary([item]),
    );
    return;
  }
  const panel = ctx.panel || featurePanel(cmd, ctx);
  const { factor, len } = ctx.unit;
  const dimensions = new Set();
  const display = (n) => Number((n * factor).toPrecision(10));
  for (const group of panel.groups)
    for (const [key, field] of Object.entries(group.fields)) {
      if (field.dimension) {
        dimensions.add(key);
        field.label += " (" + len + ")";
        for (const k of ["value", "min", "max"]) field[k] = display(field[k]);
      }
    }
  ctx.clearFace();
  const old = {
    position: camera.position.clone(),
    target: orbit.target.clone(),
    zoom: camera.zoom,
    up: camera.up.clone(),
  };
  const hidden = new Set();
  const reset = () => {
    for (const o of hidden) o.visible = true;
    hidden.clear();
    previewGroup.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    previewGroup.clear();
  };
  const hide = (f) => {
    const obj = model.children.find((o) => ctx.doc.items[o.userData.id] === f);
    if (obj?.visible) {
      hidden.add(obj);
      obj.visible = false;
    }
    return obj;
  };
  const status = () => form.querySelector(".work-status");
  let first = true,
    lastValues;
  // Keep the current zoom for small edits. A path change or a larger pattern
  // can put the new preview entirely outside the previous viewport.
  function outsideView() {
    const p = new T.Vector3();
    for (const mesh of previewGroup.children) {
      const vertices = mesh.geometry?.attributes.position;
      if (!vertices) continue;
      for (let i = 0; i < vertices.count; i++) {
        p.fromBufferAttribute(vertices, i).project(camera);
        if (Math.abs(p.x) > 0.96 || Math.abs(p.y) > 0.96) return true;
      }
    }
    return false;
  }
  const toModel = (raw) => {
    const values = { ...raw };
    for (const k of dimensions)
      values[k] = Number((values[k] / factor).toPrecision(12));
    return values;
  };
  const preview = (raw) => {
    reset();
    const ok = form.querySelector(".pm-ok");
    try {
      const visible = (k, on) => {
        const input = form.elements.namedItem(k);
        if (input) {
          input.closest(".pm-row").hidden = !on;
          input.disabled = !on;
        }
      };
      if (raw.datum != null) {
        for (const k of ["cx", "cy", "cz"]) visible(k, !raw.datum);
        visible("axis", !ctx.doc.datums[raw.datum - 1]?.direction);
      }
      if (raw.ribPath != null) {
        visible("reverse", !!raw.ribPath);
        visible("width", !raw.ribPath);
      }
      if (raw.profileIndex != null) visible("radius", !raw.profileIndex);
      if (raw.helix != null) {
        for (const k of ["coil", "turns", "pitch", "clockwise"])
          visible(k, raw.helix);
        visible("span", !raw.helix);
        visible("height", !raw.helix);
      }
      if (raw.merge != null) visible("target", raw.merge);
      if (raw.outline != null) {
        visible("width", !raw.outline);
        visible("depth", !raw.outline);
        visible("radius", raw.outline === 1);
      }
      if (raw.section != null) {
        visible("height", !roundSection(raw.section));
        visible("wall", raw.section < 5);
      }
      if (raw.block != null) visible("margin", raw.block === 0);
      if (!form.checkValidity())
        throw Error("Enter a valid value in each highlighted field.");
      lastValues = toModel(raw);
      const result = panel.plan(lastValues);
      for (const f of result.hide || []) hide(f);
      if (edit || result.replace) hide(item);
      if (result.inspect) {
        const src = hide(item);
        if (!src) throw Error("Show the selected solid to run the analysis.");
        const mesh = new T.Mesh(
          src.geometry.clone(),
          new T.MeshPhongMaterial({ color: 0xc1cbd5, side: T.DoubleSide }),
        );
        const { overlay, summary } = inspection(mesh.geometry, result.inspect);
        mesh.add(overlay);
        previewGroup.add(mesh);
        status().textContent = summary;
      } else {
        for (const f of result.items) {
          const g = geometry(f);
          if (!g.attributes.position?.count)
            throw Error("No geometry was created.");
          g.computeBoundingBox();
          if (
            !Number.isFinite(
              g.boundingBox.min.x + g.boundingBox.min.y + g.boundingBox.min.z,
            )
          )
            throw Error("Check the profile dimensions.");
          const mesh = new T.Mesh(
            g,
            new T.MeshPhongMaterial({
              color: isSurface(f) ? 0x72c9ef : f.upper ? 0xa7d9ed : 0xffca45,
              side: T.DoubleSide,
              transparent: true,
              opacity: 0.78,
              polygonOffset: true,
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
            }),
          );
          mesh.add(
            new T.LineSegments(
              modelEdges(g),
              new T.LineBasicMaterial({ color: 0x604e27 }),
            ),
          );
          previewGroup.add(mesh);
          decorations(mesh, f);
        }
        status().textContent =
          result.summary ||
          (result.copies
            ? result.items.length + 1 + " instances including seed"
            : featureSummary(result.items));
      }
      if (
        !result.inspect &&
        result.items.length &&
        !result.copies &&
        result.items.every((f) => !isSurface(f))
      ) {
        const parts = previewGroup.children.filter((o) => o.isMesh);
        const mp = massProperties(parts, ctx.doc.material);
        if (mp.volumeMm3 < 1e-9)
          throw Error("No solid volume remains. Check the selected geometry.");
        status().textContent +=
          " · Volume " +
          Number((mp.volumeMm3 * factor ** 3).toPrecision(7)) +
          " " +
          len +
          "³";
      }
      if (
        !result.inspect &&
        !panel.pickFace &&
        (!panel.pickReference || result.copies || !model.children.length) &&
        (first || outsideView()) &&
        !["End Cap", "Gusset", "Secondary Member"].includes(cmd)
      ) {
        first = false;
        ctx.fitPreview();
      }

      status().classList.remove("invalid");
      ok.disabled = false;
    } catch (error) {
      reset();
      status().textContent = error.message;
      status().classList.add("invalid");
      ok.disabled = true;
    }
    render();
  };
  ctx.openPropertyManager(
    (edit ? "Edit " : "") + cmd,
    panel.groups,
    (raw) => {
      const result = panel.plan(toModel(raw));
      ctx.commit(result);
    },
    {
      icon: cmd,
      info: panel.info,
      status: true,
      onPreview: preview,
      onCleanup: () => {
        ctx.setEdgePicker(null);
        if (panel.pickFace || panel.pickReference) ctx.setReferencePicker(null);
        reset();
        orbit.target.copy(old.target);
        camera.position.copy(old.position);
        camera.up.copy(old.up);
        camera.zoom = old.zoom;
        camera.updateProjectionMatrix();
        orbit.update();
        render();
      },
    },
  );
  const setFields = (fields) => {
    for (const [key, value] of Object.entries(fields)) {
      const input = form.elements.namedItem(key);
      if (!input) continue;
      if (input.type === "checkbox") input.checked = value;
      else input.value = dimensions.has(key) ? display(value) : value;
    }
  };
  if (panel.pickFace)
    ctx.setFacePicker((support) => {
      setFields(panel.pickFace(support));
      form.oninput();
    });
  if (panel.pickReference)
    ctx.setReferencePicker((ref) => {
      setFields(panel.pickReference(ref, lastValues));
      form.oninput();
    }, true);
  if (panel.onSelect?.edge) {
    const inverse = profileFrame(item).multiply(sheetFrame(item)).invert();
    ctx.setEdgePicker((world) => {
      const point = world.clone().applyMatrix4(inverse);

      const e = form.elements.edge;
      e.value = nearestEdge(item, point);
      e.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  for (const [key, fn] of Object.entries(panel.onSelect || {})) {
    form.elements[key].oninput = (e) => {
      setFields(fn(+e.target.value));
    };
  }
}
