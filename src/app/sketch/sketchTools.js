// Sketch commands: drawing, converting, corners, curves and edits.
import * as T from "three";
import { openBlendPanel, selectionBox } from "../../features/blendPanel";
import { profileFromLoop } from "../../geometry/faces";
import { compile, dragForm, jogLine, lawEntity, lawPose, setLaw } from "../../sketch/curveForms";
import { arcGeometry, pickReference } from "../../sketch/dimensions";
import { sketchPicker } from "../../sketch/sketchCorners";
import {
  construct, editEdge, sketchTools, trace, transformEntity,
} from "../../sketch/sketchCurves";
import { editPanel, replaceEdges } from "../../sketch/sketchEdits";
import { entityEditor, sketchIssues } from "../../sketch/sketchInteraction";
import { pickEntity, pickKey, pickLabel } from "../../sketch/sketchRelations";
import {
  extractSketchShapes, hitTestSketchEntity, jogTarget, nextEntId,
} from "../../sketch/sketcher";
import { act } from "../commands";
import { activeSketch, activeUnit, fmtLen, item, line } from "../currentDocument";
import { escape, liveDimPill, notice, propForm } from "../dom";
import { closePropertyManager, openModal, openPropertyManager } from "../panels/propertyManager";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { closeModifyDim } from "./dimensionPanel";
import { commitSketchMutation, enterSketchMode } from "./sketchSession";
import { dist, draw } from "./sketchView";
import { updateLiveDimPill } from "./typedSize";

export function convertEdges() {
  const edges = [];
  for (const [i, loop] of state.sketchSupport.loops.entries()) {
    const entity = profileFromLoop(loop);
    if (entity.kind === "circle") edges.push({ ...entity, loop: i });
    else
      loop.forEach(([x1, y1], k) => {
        const [x2, y2] = loop[(k + 1) % loop.length];
        edges.push({ x1, y1, x2, y2, kind: "line", loop: i });
      });
  }
  const pick = new Set();
  const insert = (sk, construction) => {
    for (const edge of pick) {
      const { loop, ...entity } = edge;
      sk.entities.push({ ...entity, id: nextEntId(sk), construction });
    }
  };
  state.tool = "";
  state.points = [];
  state.sketchSel = [];
  state.dimPick = null;
  const picker = {
    title: "Selected edges",
    allLabel: "All edges",
    all() {
      edges.forEach((e) => pick.add(e));
    },
    clear() {
      pick.clear();
    },
    entries: () =>
      [...pick].map((e) => ({
        e,
        label:
          "Loop " +
          (e.loop + 1) +
          " · " +
          (e.kind === "circle" ? "Circle" : "Edge") +
          " " +
          (edges.indexOf(e) + 1),
      })),
    remove(row) {
      pick.delete(row.e);
    },
  };
  let list;
  openPropertyManager(
    "Convert Selected Edges",
    [
      {
        title: picker.title,
        fields: {
          loop: { label: "Select loop", type: "checkbox", value: false },
          construction: {
            label: "For construction",
            type: "checkbox",
            value: false,
          },
        },
      },
    ],
    (v) => commitSketchMutation((sk) => insert(sk, v.construction)),
    {
      icon: "Convert Entities",
      info: "Pick individual edges or enable Select loop to convert complete boundaries, including holes.",
      onPreview(v) {
        list ??= selectionBox(propForm, picker, () => propForm.oninput());
        propForm.querySelector(".pm-ok").disabled = !list();
        state.dimPreviewSketch = structuredClone(
          activeSketch() || { entities: [], dimensions: [], relations: [] },
        );
        insert(state.dimPreviewSketch, v.construction);
        draw();
      },
      onCleanup() {
        state.sketchEditPick = state.dimPreviewSketch = null;
        draw();
      },
    },
  );
  state.sketchEditPick = (pt, tol) => {
    const hit = hitTestSketchEntity({ entities: edges }, pt, tol);
    if (!hit) return notice("Choose a boundary on the supporting face.");
    const group = propForm.elements.loop.checked
      ? edges.filter((e) => e.loop === hit.entity.loop)
      : [hit.entity];
    const remove = group.every((e) => pick.has(e));
    for (const edge of group) remove ? pick.delete(edge) : pick.add(edge);
    propForm.oninput();
  };
}

export function startSketchCorners(name) {
  if (!state.inSketchMode && line(item())) enterSketchMode(state.sel);
  if (!state.inSketchMode || !activeSketch()) return notice("Draw a sketch with adjoining sides first.");
  if (state.propOpen) closePropertyManager();
  closeModifyDim();
  let picker;
  try {
    picker = sketchPicker(activeSketch(), state.sketchSel, name === "Sketch Fillet", (preview) => {
      state.dimPreviewSketch = preview;
      draw();
    }, (result) => commitSketchMutation(sk => {
      for (const key of ["entities", "dimensions", "relations", "_nextId"])
        sk[key] = result[key];
    }));
  } catch (error) {
    return notice(error.message);
  }
  state.sketchSel = [];
  state.points = [];
  state.dimPick = state.lastSnap = null;
  state.tool = name;
  state.cornerPicker = openBlendPanel(name, picker, propForm, activeUnit(), openPropertyManager, () => {
    state.cornerPicker = state.dimPreviewSketch = null;
    state.tool = "";
    draw();
  });
  draw();
}

export function sketchEdit(cmd) {
  if (!state.inSketchMode) {
    if (line(item())) enterSketchMode(state.sel);
    else if (cmd === "Sketch Text") enterSketchMode();
    else return notice("Edit a sketch and select entities first.");
  }
  if (state.propOpen) closePropertyManager();
  closeModifyDim();
  if (["Add Relation", "Construction Geometry"].includes(cmd) && !activeSketch()?.entities.length)
    return notice("Draw sketch entities first.");
  state.tool = "";
  state.points = [];
  state.dimPick = null;
  const source = activeSketch() || {
    type: "Sketch",
    entities: [],
    relations: [],
    dimensions: [],
  };
  let panel;
  try {
    panel = editPanel(cmd, source, state.sketchSel, activeUnit());
  } catch (e) {
    return notice(e.message);
  }
  const relation = cmd === "Add Relation";
  const editable = !["Sketch Text", "Display/Delete Relations"].includes(cmd);
  let updateSelection;
  const initial = state.sketchSel.slice();
  if (editable) {
    const setSelection = (ids) => {
      state.sketchSel = ids;
      if (ids.length || relation) panel = editPanel(cmd, source, ids, activeUnit());
      if (relation) {
        const select = propForm.elements.rel;
        const previous = select.selectedOptions[0]?.textContent;
        select.replaceChildren(...panel.fields.rel.options.map((name, index) =>
          new Option(name, index, false, name === previous)));
      }
      propForm.oninput();
    };
    let implicitAll = !state.sketchSel.length && !relation && cmd !== "Construction Geometry";
    const toggle = (id) => {
      implicitAll = false;
      setSelection(state.sketchSel.includes(id)
        ? state.sketchSel.filter(k => k !== id)
        : [...state.sketchSel, id]);
    };
    state.sketchEditPick = (p, tolerance) => {
      if (relation) {
        const ref = pickReference(source, p, tolerance);
        const key = ref && pickKey(source, ref);
        if (key) return toggle(key);
      }
      const hit = hitTestSketchEntity(source, p, tolerance);
      if (hit) toggle(hit.entity.id);
    };
    const picker = {
      title: "Entities", allLabel: relation ? "" : "All entities",
      entries: () => implicitAll ? [{ label: "All sketch entities" }] :
        relation ? state.sketchSel.map(key => ({ id: key, label: pickLabel(source, key) })) :
        source.entities.filter(e => state.sketchSel.includes(e.id)).map(e => ({
          id: e.id, label: e.kind[0].toUpperCase() + e.kind.slice(1) + " " + e.id,
        })),
      remove: e => e.id ? toggle(e.id) : picker.clear(),
      clear() { implicitAll = false; setSelection([]); },
      all() { implicitAll = true; setSelection(source.entities.map(e => e.id)); },
    };
    let list;
    updateSelection = () => {
      list ??= selectionBox(propForm, picker, () => {});
      if (!list()) throw Error("Select entities in the sketch.");
    };
  }
  const apply = (v) => {
    const result = panel.plan(v);
    state.sketchSel = [];
    commitSketchMutation((sk) => {
      for (const key of ["entities", "dimensions", "relations", "_nextId"])
        sk[key] = result[key];
    });
  };
  openPropertyManager(
    cmd,
    [
      ...(editable ? [{ title: "Entities", fields: {} }] : []),
      ...(Object.keys(panel.fields).length ? [{ title: "Parameters", fields: panel.fields }] : []),
    ],
    apply,
    {
      icon: cmd,
      info: editable && !relation ? "Click original sketch entities to add or remove them." : panel.info,
      status: true,
      onPreview(v) {
        const msg = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        try {
          updateSelection?.();
          if (!propForm.checkValidity()) throw Error("Check input values.");
          state.dimPreviewSketch = panel.plan(v);
          msg.textContent =
            state.dimPreviewSketch.entities.length +
            " entities · " +
            state.dimPreviewSketch.relations.length +
            " relations";
          ok.disabled = false;
        } catch (e) {
          state.dimPreviewSketch = null;
          ok.disabled = true;
          msg.textContent = e.message;
        }
        msg.classList.toggle("invalid", ok.disabled);
        draw();
      },
      onCleanup() {
        state.sketchEditPick = null;
        state.sketchSel = [...new Set(initial.map(pickEntity))];
        state.dimPreviewSketch = null;
        draw();
      },
    },
  );
}
export function modifyEdge(p) {
  const sk = activeSketch();
  if (!sk) return;
  const hit = hitTestSketchEntity(sk, p, 8 / state.scale);
  if (!hit) {
    state.lastTrim = null;
    return;
  }
  const e = hit.entity;
  if (state.lastTrim && dist(state.lastTrim, p) < 12 / state.scale) return;
  try {
    const pieces = editEdge(e, p, sk.entities, state.tool);
    state.lastTrim = p;
    state.sketchSel = [];
    commitSketchMutation((s) =>
      replaceEdges(
        s,
        [e.id],
        pieces.map((x) => ({ ...x, construction: e.construction })),
        { join: true },
      ),
    );
  } catch (err) {
    notice(err.message);
  }
}
export function drawEntity(p) {
  const spline = state.tool === "Spline",
    first = state.points[0];
  const closed = spline && state.points.length >= 3 && dist(p, first) < 8 / state.scale;
  if (!closed && state.points.length && dist(p, state.points.at(-1)) < 1e-6) return;
  if (!closed) state.points.push(p);
  if (!closed && (spline || state.points.length < sketchTools[state.tool].length)) {
    draw(p);
    updateLiveDimPill(p, false);
    return;
  }
  try {
    if (state.tool === "Jog Line") {
      const line = jogTarget(activeSketch(), state.points[0], 8 / state.scale), parts = jogLine(line, ...state.points);
      state.points = [];
      return commitSketchMutation((s) => {
        const made = replaceEdges(s, [line.id], parts.map((e) => ({ ...e, construction: line.construction })), { join: true });
        // Every side of the jog stays square to the one before it.
        for (const [i, e] of made.slice(1).entries())
          if (!s.relations.some((r) => ["Horizontal", "Vertical"].includes(r.type) && r.a === e.id)) {
            const flat = [["Horizontal", "y"], ["Vertical", "x"]].find(([, k]) => Math.abs(e[k + 1] - e[k + 2]) < 1e-9);
            s.relations.push(flat ? { type: flat[0], a: e.id } : { type: "Perpendicular", a: made[i].id, b: e.id });
          }
      });
    }
    const entity = construct(state.tool, state.points, activeSketch(), closed);
    state.points = [];
    liveDimPill.hidden = true;
    if (state.tool === "Regular Polygon") {
      const pair = [first, p];
      return openPropertyManager(
        "Polygon",
        [
          {
            title: "Parameters",
            fields: {
              sides: {
                label: "Number of sides",
                value: 6,
                min: 3,
                max: 200,
                step: 1,
              },
            },
          },
        ],
        (v) => {
          state.entityPaneDismissed = false;
          commitSketchMutation((s) => {
            const id = nextEntId(s);
            s.entities.push({
              ...construct("Regular Polygon", pair, s, false, v.sides),
              id,
            });
            state.sketchSel = [id];
          }, "Regular Polygon");
        },
        {
          icon: "Polygon",
          onPreview: (v) => {
            if (!propForm.checkValidity()) return;
            const sk = structuredClone(
              activeSketch() || { entities: [], relations: [], dimensions: [] },
            );
            sk.entities.push({
              ...construct("Regular Polygon", pair, sk, false, v.sides),
              id: nextEntId(sk),
            });
            state.dimPreviewSketch = sk;
            draw();
          },
          onCleanup() {
            state.dimPreviewSketch = null;
            draw();
          },
        },
      );
    }
    state.entityPaneDismissed = false;
    commitSketchMutation((s) => {
      const id = nextEntId(s);
      s.entities.push({ ...entity, id });
      state.sketchSel = [id];
    }, state.tool);
  } catch (e) {
    state.points.pop();
    notice(e.message);
  }
}

// Explicit curves give y for each x. Parametric ones give both from t.
export function equationCurve(id) {
  if (!state.inSketchMode) enterSketchMode(line(item()) ? state.sel : -1);
  const sk = activeSketch(), old = sk?.entities.find((e) => e.id === id), law = old?.law;
  if (state.propOpen) closePropertyManager();
  state.tool = "";
  state.points = [];
  const unit = activeUnit();
  const make = (v) => {
    const parametric = +v.type === 1, range = [v.from, v.to].map((s) => compile(s, "x")(0));
    if (!range.every(Number.isFinite) || range[0] >= range[1]) throw Error("Set an end value above the start value.");
    const next = { type: "equation", y: v.y, from: range[0], to: range[1], unit: law?.unit ?? 1 / unit.factor, ...(parametric && { x: v.x }) };
    return lawEntity(next, old ? lawPose(old) : undefined);
  };
  const place = (s, made) => {
    if (!old) return s.entities.push({ ...made, id: nextEntId(s) });
    for (const e of s.entities)
      if (e.id === id || s.relations.some((r) => ["Symmetric", "Pattern"].includes(r.type) && r.a === id && r.b === e.id)) setLaw(e, { x: undefined, ...made.law });
  };
  openPropertyManager("Equation Driven Curve", [
    { title: "Equation Type", fields: { type: { label: "Type", options: ["Explicit", "Parametric"], value: law?.x != null ? 1 : 0 } } },
    { title: "Parameters", fields: {
      x: { label: "x(t) =", value: law?.x ?? "20*cos(t)" },
      y: { label: law?.x != null ? "y(t) =" : "y(x) =", value: law?.y ?? "10*sin(x/5)" },
      from: { label: "Start", value: String(law?.from ?? 0) },
      to: { label: "End", value: String(law?.to ?? 50) },
    } },
  ], (v) => {
    const made = make(v);
    commitSketchMutation((s) => {
      place(s, made);
      state.sketchSel = [old ? id : s.entities.at(-1).id];
    }, old ? "" : "Equation Driven Curve");
  }, {
    icon: "Equation Driven Curve",
    status: true,
    info: "Use sin, cos, tan, sqrt, exp, ln, log, abs, ^ and pi. Angles are in radians and results in " + unit.len + ".",
    onPreview(v) {
      const message = propForm.querySelector(".work-status"), ok = propForm.querySelector(".pm-ok");
      const row = propForm.elements.x.closest(".pm-row"), on = +v.type === 1;
      row.hidden = !on;
      propForm.elements.y.closest(".pm-row").querySelector("label, .pm-label, span")?.replaceChildren(on ? "y(t) =" : "y(x) =");
      try {
        const made = make(v), copy = structuredClone(activeSketch() || { entities: [], relations: [], dimensions: [] });
        place(copy, made);
        state.dimPreviewSketch = copy;
        message.textContent = "Preview";
        ok.disabled = false;
      } catch (error) {
        state.dimPreviewSketch = null;
        message.textContent = error.message;
        ok.disabled = true;
      }
      message.classList.toggle("invalid", ok.disabled);
      draw();
    },
    onCleanup() {
      state.dimPreviewSketch = null;
      draw();
    },
  });
}

export function editSketchEntity(id) {
  const sk = activeSketch();
  const shape = sk.entities.find((e) => e.id === id);
  if (shape.law?.type === "equation") return equationCurve(id);
  if (shape.law) {
    // Its radii and angles are in the entity pane.
    state.sketchSel = [id];
    state.entityPaneDismissed = false;
    return draw();
  }
  const editor = entityEditor(sk, id, activeUnit());
  let result;
  const kind = sk.entities.find((e) => e.id === id).kind;
  openPropertyManager(
    "Edit " + kind,
    [{ title: "Parameters", fields: editor.fields }],
    () =>
      commitSketchMutation((s) => {
        s.entities = result.entities;
      }),
    {
      icon: "Edit Sketch",
      status: true,
      onPreview(v) {
        const message = propForm.querySelector(".work-status"),
          ok = propForm.querySelector(".pm-ok");
        try {
          if (v.point != null) {
            editor.updatePoint(v.point, propForm.elements);
            v.px = +propForm.elements.px.value;
            v.py = +propForm.elements.py.value;
          }
          if (!propForm.checkValidity())
            throw Error("Enter valid coordinates.");
          result = state.dimPreviewSketch = editor.plan(v);
          ok.disabled = false;
          message.textContent = "Preview · " + id + " · " + activeUnit().len;
        } catch (e) {
          ok.disabled = true;
          state.dimPreviewSketch = null;
          message.textContent = e.message;
        }
        message.classList.toggle("invalid", ok.disabled);
        draw();
      },
      onCleanup() {
        state.dimPreviewSketch = state.editedEntity = null;
        draw();
      },
    },
  );
  state.editedEntity = id;
}

// Move one point, side or rim of an entity. Polygon corners scale the shape.
export function dragReference(ent, ref, [dx, dy], p) {
  const e = structuredClone(ent);
  const i = ref.i || 0;
  if (ref.type === "round") {
    e.r = Math.max(0.01, dist([e.cx, e.cy], p));
    return e;
  }
  if (e.kind === "rect") {
    const sides = ref.type === "edge" ? [i] : [[0, 3], [0, 1], [1, 2], [2, 3]][i];
    for (const side of sides) {
      const key = ["y1", "x2", "y2", "x1"][side];
      const d = side % 2 ? dx : dy;
      e[key] += d;
      if (e.centered) e[["y2", "x1", "y1", "x2"][side]] -= d;
    }
    if (Math.abs(e.x2 - e.x1) < 0.01 || Math.abs(e.y2 - e.y1) < 0.01) return ent;
    return e;
  }
  if (e.form === "regular") {
    const c = [0, 1].map((k) => e.points.reduce((n, q) => n + q[k], 0) / e.points.length);
    const q = e.points[i];
    const from = new T.Vector2(q[0] - c[0], q[1] - c[1]);
    const to = new T.Vector2(q[0] + dx - c[0], q[1] + dy - c[1]);
    if (to.length() < 0.01) return ent;
    const turn = to.angle() - from.angle(),
      k = to.length() / from.length();
    return transformEntity(e, (v) =>
      new T.Vector2(v[0] - c[0], v[1] - c[1]).multiplyScalar(k).rotateAround(new T.Vector2(), turn).add(new T.Vector2(...c)).toArray(),
    );
  }
  const list = e.controls || e.points;
  if (e.form && e.kind === "spline") dragForm(e, i, [dx, dy]);
  else if (e.kind === "ellipse" && i) {
    // Keep the two radii perpendicular while one of them moves.
    const [c, a, b] = list;
    const old = list[i],
      other = i === 1 ? b : a;
    const to = [old[0] + dx - c[0], old[1] + dy - c[1]];
    const l = Math.hypot(...to);
    if (l < 0.01) return ent;
    const r = dist(other, c);
    const side = Math.sign((a[0] - c[0]) * (b[1] - c[1]) - (a[1] - c[1]) * (b[0] - c[0])) * (i === 1 ? 1 : -1);
    list[i] = [c[0] + to[0], c[1] + to[1]];
    list[3 - i] = [c[0] - (side * r * to[1]) / l, c[1] + (side * r * to[0]) / l];
  } else if (e.kind === "ellipse")
    e.controls = list.map(([x, y]) => [x + dx, y + dy]);
  else if (list) list[i] = [list[i][0] + dx, list[i][1] + dy];
  else if (e.kind === "point") {
    e.cx += dx;
    e.cy += dy;
  } else {
    e["x" + (i + 1)] += dx;
    e["y" + (i + 1)] += dy;
    if (e.kind === "arc" && !arcGeometry(e)) return ent;
  }
  return e;
}

export function finishLine(a, b, infer = true, dimensioned = false) {
  let closed = false;
  state.entityPaneDismissed = false;
  commitSketchMutation((sk) => {
    const ent = {
      id: nextEntId(sk),
      kind: state.tool === "Centerline" ? "centerline" : "line",
      x1: a[0],
      y1: a[1],
      x2: b[0],
      y2: b[1],
    };
    if (infer) {
      for (const [i, p] of [a, b].entries()) {
        const other = sk.entities.find(
          (e) =>
            e.kind === ent.kind &&
            [1, 2].some((k) => dist([e["x" + k], e["y" + k]], p) < 1e-6),
        );
        if (!other) continue;
        const endA = dist([other.x1, other.y1], p) < 1e-6 ? 1 : 2;
        sk.relations.push({
          type: "Coincident",
          a: other.id,
          b: ent.id,
          endA,
          endB: i + 1,
        });
        if (i) closed = true;
      }
      if (Math.abs(a[1] - b[1]) < 1e-6)
        sk.relations.push({ type: "Horizontal", a: ent.id });
      if (Math.abs(a[0] - b[0]) < 1e-6)
        sk.relations.push({ type: "Vertical", a: ent.id });
      if (Math.hypot(...a) < 1e-6)
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
    }
    sk.entities.push(ent);
    if (dimensioned)
      sk.dimensions.push({
        entityId: ent.id,
        kind: "lineLength",
        orient: "A",
        value: dist(a, b),
        name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
      });
    state.sketchSel = [ent.id];
  }, infer ? state.tool : "");
  state.points = closed || state.lastSnap?.kind === "endpoint" ? [] : [b];
  if (!state.points.length) liveDimPill.hidden = true;
}

export function finish(dimensioned = false) {
  liveDimPill.hidden = true;
  if (state.tool === "Spline" && state.points.length >= 2) {
    const entity = construct(state.tool, state.points);
    state.points = [];
    state.entityPaneDismissed = false;
    return commitSketchMutation((s) => {
      const id = nextEntId(s);
      s.entities.push({ ...entity, id });
      state.sketchSel = [id];
    }, "Spline");
  }
  if (sketchTools[state.tool]) return;
  if (state.points.length < (state.tool === "Polygon" ? 3 : 2)) return;
  const [a, b] = state.points;
  if (
    (state.tool === "Rectangle" || state.tool === "Center Rectangle") &&
    (Math.abs(a[0] - b[0]) < 0.1 || Math.abs(a[1] - b[1]) < 0.1)
  ) {
    state.points = [];
    return notice("Choose an opposite corner with non-zero width and height");
  }

  const curTool = state.tool;
  const curPts = state.points.slice();
  state.points = [];
  state.entityPaneDismissed = false;

  commitSketchMutation((sk) => {
    let ent;
    if (curTool === "Rectangle") {
      ent = {
        id: nextEntId(sk),
        kind: "rect",
        centered: false,
        x1: Math.min(a[0], b[0]),
        y1: Math.min(a[1], b[1]),
        x2: Math.max(a[0], b[0]),
        y2: Math.max(a[1], b[1]),
        fillets: [0, 0, 0, 0],
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true, right:b[0]<a[0], top:b[1]<a[1] });
      }
    } else if (curTool === "Center Rectangle") {
      const dx = Math.abs(b[0] - a[0]),
        dy = Math.abs(b[1] - a[1]);
      ent = {
        id: nextEntId(sk),
        kind: "rect",
        centered: true,
        x1: a[0] - dx,
        y1: a[1] - dy,
        x2: a[0] + dx,
        y2: a[1] + dy,
        fillets: [0, 0, 0, 0],
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
      }
    } else if (curTool === "Circle") {
      ent = {
        id: nextEntId(sk),
        kind: "circle",
        cx: a[0],
        cy: a[1],
        r: dist(a,b),
      };
      if (Math.hypot(a[0], a[1]) < 0.05) {
        sk.relations.push({ type: "Coincident", a: ent.id, toOrigin: true });
      }
    } else if (curTool === "Polygon") {
      ent = {
        id: nextEntId(sk),
        kind: "polygon",
        points: curPts,
      };
    }
    if (ent) {
      sk.entities.push(ent);
      if (dimensioned) {
        const dims =
          curTool === "Circle"
            ? [["diameter", 2 * ent.r]]
            : [
                ["rectWidth", ent.x2 - ent.x1],
                ["rectHeight", ent.y2 - ent.y1],
              ];
        for (const [kind, value] of dims)
          sk.dimensions.push({
            entityId: ent.id,
            kind,
            value,
            name: "D" + (sk.dimensions.length + 1) + "@" + sk.name,
          });
      }
      state.sketchSel = [ent.id];
    }
  }, curTool);
  // STAY IN EDIT SKETCH MODE (just like authentic SolidWorks 2014!)
  // User can immediately add holes, centerlines, Smart Dimensions, or click Extruded Boss/Base!
}

// Check Sketch for Feature: contours, open ends and overlaps.
export function checkSketch(n) {
  const s = state.inSketchMode ? activeSketch() : item();
  if (!s || s.type !== "Sketch") return notice("Choose a sketch first.");
  const contours = extractSketchShapes(s);
  const holes = contours.reduce((n, c) => n + c.holes.length, 0);
  const issues=sketchIssues(s);
  const affected=[...new Set([...issues.values()].flatMap(set=>[...set]))];
  const ends = s.entities
    .filter(
      (e) =>
        !e.construction &&
        !e.closed &&
        ["line", "arc", "spline"].includes(e.kind),
    )
    .flatMap((e) => {
      const a = trace(e);
      return [a[0], a.at(-1)];
    });
  const gaps = ends.filter(
    (a) => ends.filter((b) => dist(a, b) < 1e-5).length === 1,
  );
  return openModal(
    n,
    "<p>" +
      contours.length +
      " closed profiles · " +
      holes +
      " inner loops · " +
      gaps.length +
      " open endpoints</p><p>" +
      (gaps.length
        ? "Open ends ("+activeUnit().len+") " +
          gaps
            .slice(0, 12)
            .map((a) => a.map(fmtLen).join(", "))
            .join(" / ")
        : "No isolated endpoints detected.") +
      "</p>"+[...issues].map(([reason,ids])=>"<p>"+reason+" · "+escape([...ids].slice(0,20).join(", "))+"</p>").join("")+
      "<p>Checks sampled curves and straight segments. Open chains may be used for thin features.</p>",
    () => {
      if(!affected.length)return;
      if(!state.inSketchMode)enterSketchMode(state.sel);
      act("Select");
      state.sketchSel=affected;
      draw();ui();
    },
    { okText: affected.length?"Select affected":"Close", cancelText: affected.length?"Close":"" },
  );
}
