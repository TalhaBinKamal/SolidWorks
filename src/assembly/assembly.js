import * as T from "three";
import { attach, attachPlane } from "../features/featureRefs";
import { componentName } from "../features/bodyNames";
import { featureId, independentCopy } from "../features/featureLinks";
import { axisFrame, cylinderAxis } from "../geometry/faces";
import { profileFrame } from "../features/extrusion";
import { isSurface } from "../features/workshop";
import {
  mateTypes, mateWants, mateProblem, mateDefaults, mateSystem, solveMates, activeMates,
  entityOf, rigidKey, freedom, slotModes, pathModes, dragMates, turnMates, commitMotion,
} from "./mates";
import { slotOf, camOf, pathOfEdge, pathOfSketch } from "./mateShapes";

// Assembly commands: mates, fixed components, dragging, exploded views and
// the bill of materials. `app` gives access to the open document and viewport.
const V = T.Vector3,
  M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const isSketch = (f) => f.type === "Sketch" && !f.depth && !f.revolve;

export { componentName };

// A component is one inserted file, or a body modeled in the assembly.
export function components(doc) {
  const list = new Map();
  for (const f of doc.items) {
    if (isSketch(f) && !f.part) continue;
    const key = f.part ? "p" + f.part.id : f;
    if (!list.has(key)) list.set(key, { name: f.part ? componentName(f) : f.name, items: [] });
    list.get(key).items.push(f);
  }
  return [...list.values()];
}
export const siblings = (doc, f) => (f.part ? doc.items.filter((i) => i.part?.id === f.part.id) : [f]);
// Every copy of a component is a component of its own, such as Bolt<2>.
export function nextPart(doc, { name }) {
  const n = 1 + Math.max(0, ...doc.items.filter((f) => f.part?.name === name).map((f) => f.part.n));
  return { id: (doc.lastPartId = Math.max(doc.lastPartId || 0, ...doc.items.map((f) => f.part?.id || 0)) + 1), name, n };
}
const mate = (doc, id) => doc.mates?.find((m) => m.id === +id);

// Insert every body of a part or assembly as one component. The first
// component of an assembly is fixed in place, as it is on the desktop.
export function insertComponent(doc, source) {
  const first = !doc.items.length;
  const wasAssembly = source.docType === "Assembly";
  const ids = new Map();
  const added = [];
  doc.lastPartId = doc.lastPartId || 0;
  const single = wasAssembly ? null : ++doc.lastPartId;
  const count = (name) => 1 + Math.max(0, ...doc.items.filter((f) => f.part?.name === name).map((f) => f.part.n));
  const n = count(source.name);
  for (const old of source.items || []) {
    const body = independentCopy(structuredClone(old));
    if (!isSketch(body) && !body.physicalMaterial && source.material) body.physicalMaterial = source.material;
    if (single) body.part = { id: single, name: source.name, n };
    else if (old.part) {
      if (!ids.has(old.part.id)) ids.set(old.part.id, { id: ++doc.lastPartId, name: old.part.name, n: count(old.part.name) });
      body.part = ids.get(old.part.id);
    }
    if (old.cadId) ids.set("b" + old.cadId, featureId(doc, body));
    if (!wasAssembly) delete body.fixed;
    if (first && !wasAssembly) body.fixed = true;
    doc.items.push(body);
    added.push(body);
  }
  // So do the DimXpert dimensions, which TolAnalyst reads.
  if (source.dimxpert) {
    const s = (doc.dimxpert ??= { features: [], dims: [] }), to = new Map(), names = new Map();
    const used = new Set(s.dims.filter((d) => d.type === "datum").map((d) => d.label));
    const fresh = () => (s.lastId = (s.lastId || 0) + 1);
    for (const f of source.dimxpert.features) {
      const body = ids.get("b" + f.ref.body);
      if (!body) continue;
      const made = { ...structuredClone(f), id: fresh() };
      Object.assign(made.ref, { body, rid: (doc.lastRefId = (doc.lastRefId || 0) + 1) });
      to.set(f.id, made.id);
      s.features.push(made);
    }
    for (const d of source.dimxpert.dims.filter((d) => d.type === "datum")) {
      let label = d.label;
      for (const c of "ABCDEFGHJKLMNPRSTUVWXYZ") if (used.has(label)) label = c;
      for (let k = 1; used.has(label); k++) label = d.label[0] + k;
      used.add(label);
      names.set(d.label, label);
    }
    for (const d of source.dimxpert.dims) {
      if (!to.has(d.a) || (d.b && !to.has(d.b))) continue;
      s.dims.push({ ...structuredClone(d), id: fresh(), a: to.get(d.a), ...(d.b ? { b: to.get(d.b) } : {}),
        ...(d.label ? { label: names.get(d.label) } : {}), ...(d.datums ? { datums: d.datums.map((l) => names.get(l) || l) } : {}) });
    }
  }
  // Mates of an inserted assembly come along.
  for (const m of source.mates || []) {
    const refs = m.refs.map((r) => ({ ...structuredClone(r), body: r.body && ids.get("b" + r.body) }));
    if (refs.some((r, i) => m.refs[i].body && !r.body)) continue;
    for (const r of refs) if (r.rid) r.rid = doc.lastRefId = (doc.lastRefId || 0) + 1;
    (doc.mates ??= []).push({ ...m, id: nextMateId(doc), refs });
  }
  return added;
}
const nextMateId = (doc) => (doc.lastMateId = Math.max(doc.lastMateId || 0, ...(doc.mates || []).map((m) => m.id)) + 1);

// (f) fixed, (-) can still move, nothing when fully defined, (+) conflicts.
export function componentMarks(doc) {
  const out = new Map();
  if (doc.docType !== "Assembly") return out;
  const free = freedom(doc);
  const bad = new Set((doc.mates || []).filter((m) => m.error).flatMap((m) => m.refs.map((r) => r.body)));
  for (const f of doc.items) {
    if (isSketch(f)) continue;
    const left = free.get(rigidKey(f)) ?? 6;
    out.set(f, f.fixed ? "(f) " : bad.has(f.cadId) ? "(+) " : f.instance || !left ? "" : "(-) ");
  }
  return out;
}

const text = {
  Coincident: "Faces, edges, planes and points share the same place.",
  Concentric: "Cylinders and circular edges share one axis.",
  Lock: "Keeps the position and rotation between two components.",
  Width: "Pick two faces of the groove, then two faces of the tab.",
  Symmetric: "Pick two matching entities, then the symmetry plane.",
  Gear: "Turns two components about their axes at a ratio.",
  "Rack Pinion": "Pick an edge along the rack, then the pinion axis.",
  Screw: "Pick the two axes. Each turn moves the component by the pitch.",
  "Linear Coupler": "Pick a direction on each component. They travel at a ratio.",
  Hinge: "Pick two axes, then the two faces that meet.",
  Path: "Pick a vertex of the component, then the sketch or edge it follows.",
  Cam: "Pick the smooth wall of the cam, then a face, cylinder or vertex of the follower.",
  Slot: "Pick the wall of a straight slot, then the pin.",
  "Universal Joint": "Pick the two shafts. One turns the other at any angle.",
};
const words = {
  any: "a face, edge or vertex",
  plane: "a flat face",
  axis: "a cylinder, circular edge or straight edge",
  direction: "a flat face or straight edge",
  point: "a vertex or the center of a circular edge",
  path: "a sketch or an edge",
  cam: "the smooth wall of a cam",
  slot: "the wall of a straight slot",
};

// What the pick stands for, in the frame of the unmoved component.
function entityFromPick({ hit, support, edge, vertex, patch, item }, want) {
  const sketched = item && isSketch(item);
  if (want === "path" && sketched) return { ...pathOfSketch(item), item };
  if (sketched) return null;
  const back = hit?.object?.matrixWorld.clone().invert() ?? new M();
  const at = (m, kind, r) => ({ matrix: m.toArray(), kind, ...(r ? { r } : {}), item });
  const flat = () => support && { ...at(back.multiply(new M().fromArray(support.matrix)), "plane"), planeName: support.planeName };
  const cylinder = patch?.curved && cylinderAxis(patch);
  const g = hit?.object?.geometry;
  if (want === "slot" || want === "cam") {
    const found = g && (want === "slot" ? slotOf : camOf)(g, hit.faceIndex);
    return found && { ...found, item };
  }
  if (want === "path") return edge && { ...pathOfEdge(g, edge), item };
  if (want === "point") {
    const p = vertex || edge?.ring?.center;
    return p && at(new M().makeTranslation(p.x, p.y, p.z), "point");
  }
  if (want === "plane") return flat();
  if (vertex && want === "any") return at(new M().makeTranslation(vertex.x, vertex.y, vertex.z), "point");
  if (edge?.ring && want !== "direction") return at(axisFrame(edge.ring.normal, edge.ring.center), "axis", edge.ring.radius);
  if (edge?.straight) return at(axisFrame(edge.b.clone().sub(edge.a), edge.a), "axis");
  if (cylinder) return at(axisFrame(cylinder.axis, cylinder.center), "axis", cylinder.radius);
  return want === "axis" ? null : flat();
}
function highlight(pick, color) {
  const { patch, edge, vertex } = pick;
  let mark;
  const line = (pts) =>
    new T.LineSegments(new T.BufferGeometry().setFromPoints(pts), new T.LineBasicMaterial({ color, depthTest: false }));
  if (vertex) {
    mark = new T.Points(new T.BufferGeometry().setFromPoints([vertex]),
      new T.PointsMaterial({ color, size: 9, sizeAttenuation: false, depthTest: false }));
  } else if (edge && (edge.ring || edge.straight)) mark = line(edge.segments.flatMap((s) => [s.a, s.b]));
  else if (patch)
    mark = new T.Mesh(new T.BufferGeometry().setFromPoints(patch.vertices),
      new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: true, opacity: 0.45, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  if (mark) mark.renderOrder = 7;
  return mark;
}

// Show solved motions on the meshes without touching the document.
export function showMotion(app, sys) {
  for (const o of app.model.children) {
    const f = app.doc.items[o.userData.id];
    const m = sys && f && sys.bodies.get(rigidKey(f))?.m;
    if (!m) o.matrix.identity();
    else o.matrix.copy(m);
    o.matrix.decompose(o.position, o.quaternion, o.scale);
    o.updateMatrixWorld(true);
  }
}

export function openMate(app, id) {
  const { doc } = app;
  const old = id == null ? null : mate(doc, id);
  const bodies = components(doc).filter((c) => c.items.some((f) => !f.suppressed));
  need(old || bodies.length >= 2, "Insert at least two components to mate.");
  const unit = app.unit();
  const show = (mm) => +(mm * unit.factor).toPrecision(8);
  const picks = old ? old.refs.map((r) => ({ ...r, kept: true })) : [];
  let align = old?.align,
    touched = !!old,
    draft = null,
    type = old ? old.type : "Coincident";
  const marks = [];
  const drop = () => {
    for (const m of marks.splice(0)) {
      m.removeFromParent();
      m.geometry.dispose();
      m.material.dispose();
    }
  };
  const names = mateTypes.map((t, i) => (i === 8 ? "Advanced: " : i === 12 ? "Mechanical: " : "") + t);
  const number = (label, value, min = 0) => ({ label, value, min, max: 1e6 });
  const field = (k) => app.form.elements.namedItem(k);
  const refsNow = () =>
    picks.map(({ item, planeName, kept, ...r }) => ({
      ...r,
      ...(kept ? {} : { body: item ? featureId(doc, item) : undefined }),
    }));
  const keyOf = (r) => {
    const f = r.body && doc.items.find((i) => i.cadId === r.body);
    return f && rigidKey(f);
  };
  function plan(v, refs) {
    type = mateTypes[v.type];
    const wants = mateWants(type);
    if (refs.length < wants.length) throw Error("Pick " + words[wants[refs.length]] + ".");
    const ents = refs.map(entityOf);
    const wrong = mateProblem(type, ents);
    if (wrong) throw Error(wrong);
    wants.forEach((w, i) =>
      need(w === "any" || w === refs[i].kind || (w === "direction" && refs[i].kind !== "point"),
        "Selection " + (i + 1) + " must be " + words[w] + "."));
    need(new Set(refs.map(keyOf)).size > 1, "Pick entities on two different components.");
    const auto = mateDefaults(type, refs, align);
    const m = { ...(old || {}), type, refs, ...auto };
    for (const k of ["limit", "lock", "min", "max", "error"]) delete m[k];
    if (type === "Distance") {
      m.value = v.distance / unit.factor;
      m.flip = v.flip;
      if (v.limit) Object.assign(m, { limit: true, min: v.min / unit.factor, max: v.max / unit.factor });
    }
    if (type === "Angle") {
      m.value = v.angle;
      if (v.limit) Object.assign(m, { limit: true, min: v.min, max: v.max });
    }
    if (m.limit) need(m.max > m.min, "The maximum must be larger than the minimum.");
    if (type === "Concentric" && v.lock) m.lock = true;
    if (type === "Gear" || type === "Linear Coupler") Object.assign(m, { ratioA: v.ratioA, ratioB: v.ratioB, reverse: v.reverse });
    if (type === "Slot" || type === "Path") {
      const mode = type === "Slot" ? v.slotMode : v.pathMode, percent = mode === (type === "Slot" ? 3 : 2);
      Object.assign(m, { mode, value: percent ? v.percent : v.along / unit.factor });
    }
    if (type === "Path") {
      for (const k of ["follow", "up", "upTo"]) delete m[k];
      const f = doc.items.find((i) => i.cadId === refs[0].body);
      const axes = [0, 1, 2].map((k) => new V().setFromMatrixColumn(profileFrame({ ...f, support: null, plane: "Front", planeOffset: 0 }), k));
      const back = new M().fromArray(refs[0].matrix).invert(), own = (d) => d.clone().transformDirection(back).toArray();
      if (v.follow) {
        m.follow = own(axes[v.follow - 1]);
        if (v.up) {
          // The component axis that lies level stays level.
          const upTo = new V().setComponent(v.up - 1, 1);
          const level = axes.filter((_, k) => k !== v.follow - 1).sort((a, b) => Math.abs(a.dot(upTo)) - Math.abs(b.dot(upTo)))[0];
          Object.assign(m, { up: own(level), upTo: upTo.toArray(), upAxis: v.up });
        }
      }
      m.followAxis = v.follow;
      m.align = align === -1 ? -1 : 1;
    }
    if (type === "Universal Joint" && !v.joint) delete m.joint;
    if (type === "Rack Pinion" || type === "Screw") Object.assign(m, { travel: v.travel / unit.factor, reverse: v.reverse });
    return m;
  }
  const reset = () => {
    showMotion(app, null);
  };
  app.openPropertyManager(
    old ? old.name : "Mate",
    [
      {
        title: "Mate Type",
        fields: {
          type: { label: "Type", options: names, value: mateTypes.indexOf(type) },
          align: { label: "Mate alignment", options: ["Closest", "Aligned", "Anti-Aligned"], value: align ? (align > 0 ? 1 : 2) : 0 },
          lock: { label: "Lock rotation", type: "checkbox", value: !!old?.lock },
          distance: number("Distance (" + unit.len + ")", show(old?.type === "Distance" ? old.value ?? 0 : 10)),
          flip: { label: "Flip dimension", type: "checkbox", value: !!old?.flip },
          angle: number("Angle (°)", old?.type === "Angle" ? old.value ?? 30 : 30),
          limit: { label: "Use limits", type: "checkbox", value: !!old?.limit },
          min: number("Minimum", old?.limit ? (old.type === "Angle" ? old.min : show(old.min)) : 0, -1e6),
          max: number("Maximum", old?.limit ? (old.type === "Angle" ? old.max : show(old.max)) : show(20), -1e6),
          ratioA: number("Ratio 1", old?.ratioA ?? 1, 0.0001),
          ratioB: number("Ratio 2", old?.ratioB ?? 1, 0.0001),
          travel: number("Travel per turn (" + unit.len + ")", show(old?.travel ?? 1), 0.0001),
          reverse: { label: "Reverse", type: "checkbox", value: !!old?.reverse },
          slotMode: { label: "Constraint", options: slotModes, value: old?.type === "Slot" ? old.mode || 0 : 0 },
          pathMode: { label: "Path constraint", options: pathModes, value: old?.type === "Path" ? old.mode || 0 : 0 },
          along: number("Distance along (" + unit.len + ")", show(old?.mode ? old.value ?? 0 : 0)),
          percent: { ...number("Percent along (%)", old?.mode === (old?.type === "Slot" ? 3 : 2) ? old.value : 50), max: 100 },
          follow: { label: "Pitch/Yaw control", options: ["Free", "Follow path, X", "Follow path, Y", "Follow path, Z"], value: old?.followAxis || 0 },
          up: { label: "Roll control", options: ["Free", "Up vector X", "Up vector Y", "Up vector Z"], value: old?.upAxis || 0 },
          joint: { label: "Define joint point", type: "checkbox", value: !!old?.joint },
        },
      },
      { title: "Mate Selections", fields: {} },
    ],
    (v) => {
      if (!picks.length) return;
      const refs = picks.map(({ item, planeName, kept, ...r }) => {
        if (kept) return r;
        const cp = planeName && doc.planes?.find((p) => p.name === planeName);
        if (cp) return { ...attachPlane(doc, r, cp), kind: r.kind };
        return item ? { ...attach(doc, r, item, r.kind), kind: r.kind } : r;
      });
      const made = plan(v, refs);
      app.change(() => {
        // Something has to stay still. The desktop fixes the first component.
        if (!doc.items.some((f) => f.fixed)) for (const f of components(doc)[0].items) f.fixed = true;
        doc.mates ??= [];
        if (old) doc.mates[doc.mates.indexOf(old)] = made;
        else {
          made.id = nextMateId(doc);
          made.name = made.type.replaceAll(" ", "") + 1;
          for (let n = 1; doc.mates.some((m) => m.name === made.name); made.name = made.type.replaceAll(" ", "") + ++n);
          doc.mates.push(made);
        }
      });
      app.expand("mates");
      // Like the desktop, the panel stays open for the next mate.
      if (!old) {
        openMate(app);
        app.notice(made.name + " added. Pick the next pair, or choose OK to finish.");
      }
    },
    {
      icon: "Mate",
      status: true,
      info: "Pick entities on two components. The component that is free moves into place.",
      onPreview(v) {
        const form = app.form,
          status = form.querySelector(".work-status"),
          ok = form.querySelector(".pm-ok");
        align = [undefined, 1, -1][v.align];
        const t = mateTypes[v.type];
        const on = {
          align: ["Coincident", "Parallel", "Concentric", "Distance", "Angle", "Hinge", "Tangent", "Perpendicular", "Screw", "Slot"].includes(t) || (t === "Path" && v.follow > 0),
          lock: t === "Concentric",
          distance: t === "Distance" && !v.limit,
          flip: t === "Distance",
          angle: t === "Angle" && !v.limit,
          limit: t === "Distance" || t === "Angle",
          min: v.limit && (t === "Distance" || t === "Angle"),
          max: v.limit && (t === "Distance" || t === "Angle"),
          ratioA: t === "Gear" || t === "Linear Coupler",
          ratioB: t === "Gear" || t === "Linear Coupler",
          travel: t === "Rack Pinion" || t === "Screw",
          reverse: ["Gear", "Linear Coupler", "Rack Pinion", "Screw"].includes(t),
          slotMode: t === "Slot", pathMode: t === "Path",
          along: (t === "Slot" && v.slotMode === 2) || (t === "Path" && v.pathMode === 1),
          percent: (t === "Slot" && v.slotMode === 3) || (t === "Path" && v.pathMode === 2),
          follow: t === "Path", up: t === "Path" && v.follow > 0,
          joint: t === "Universal Joint",
        };
        for (const [k, visible] of Object.entries(on)) {
          field(k).closest(".pm-row").hidden = !visible;
          field(k).disabled = !visible;
        }
        reset();
        let list = form.querySelector(".mate-picks");
        if (!list) {
          list = document.createElement("div");
          list.className = "blend-list mate-picks";
          form.querySelectorAll(".pm-group-content")[1].append(list);
        }
        list.replaceChildren(
          ...picks.map((r, i) => {
            const row = document.createElement("button");
            row.type = "button";
            const f = r.item || doc.items.find((x) => x.cadId === r.body);
            row.textContent = { plane: "Face", axis: r.r ? "Cylinder" : "Edge", point: "Vertex", path: "Path", cam: "Cam", slot: "Slot" }[r.kind] +
              " · " + (f ? componentName(f) : r.planeName || "Assembly plane");
            row.title = "Remove this selection";
            row.onclick = () => {
              picks.splice(i, 1);
              marks.splice(i, 1).forEach((m) => m.removeFromParent());
              form.oninput();
            };
            return row;
          }),
        );
        status.classList.remove("invalid");
        ok.disabled = false;
        if (!picks.length && !old) {
          status.textContent = text[t] || "Pick " + words[mateWants(t)[0]] + " on each component.";
          return app.render();
        }
        try {
          need(form.checkValidity(), "Enter a valid value in each highlighted field.");
          draft = plan(v, refsNow());
          const others = activeMates(doc).filter((m) => m !== old);
          const anchored = doc.items.some((f) => f.fixed);
          const first = !anchored && components(doc)[0].items;
          if (first) first.forEach((f) => (f.fixed = true));
          let result;
          try {
            result = solveMates(doc, { mates: [...others, draft] });
          } finally {
            if (first) first.forEach((f) => delete f.fixed);
          }
          const { sys, failed } = result;
          need(!failed.includes(draft),
            "This mate would over define the assembly. Change the alignment, suppress another mate, or float a fixed component.");
          showMotion(app, sys);
          status.textContent = draft.type + " · " + (draft.type === "Distance" || draft.type === "Angle"
            ? draft.limit ? "limited" : (draft.type === "Angle" ? draft.value + "°" : show(draft.value) + " " + unit.len)
            : (draft.align === 1 ? "aligned" : "anti-aligned"));
        } catch (error) {
          ok.disabled = true;
          status.textContent = error.message;
          status.classList.add("invalid");
        }
        app.render();
      },
      onCleanup() {
        drop();
        reset();
        app.setReferencePicker(null);
        app.render();
      },
    },
  );
  field("type").addEventListener("change", () => (touched = true));
  app.setReferencePicker((pick) => {
    const slot = () => mateWants(mateTypes[+field("type").value]);
    if (picks.length >= slot().length) {
      picks.length = 0;
      drop();
    }
    const r = entityFromPick(pick, slot()[picks.length]);
    if (!r) return app.notice("Pick " + words[slot()[picks.length]] + ".");
    picks.push(r);
    const mark = pick.hit && highlight(pick, 0x2684ff);
    if (mark) {
      pick.hit.object.add(mark);
      marks.push(mark);
    }
    // Suggest the usual mate for the pair, as the desktop does.
    if (!touched && picks.length === 2) {
      const [a, b] = picks;
      const cylinders = [a, b].filter((p) => p.r).length;
      field("type").value = mateTypes.indexOf(
        cylinders === 2 ? "Concentric" : cylinders === 1 && [a, b].some((p) => p.kind === "plane") ? "Tangent" : "Coincident");
    }
    app.form.oninput();
  }, true);
}

// Actions from the tree and the right-click menus.
export function mateAction(app, id, action) {
  const { doc } = app;
  const m = mate(doc, id);
  if (!m) return;
  if (action === "edit") return openMate(app, id);
  app.change(() => {
    if (action === "delete") doc.mates.splice(doc.mates.indexOf(m), 1);
    if (action === "suppress") m.suppressed = true;
    if (action === "unsuppress") delete m.suppressed;
    if (action === "flip") m.align = m.align === -1 ? 1 : -1;
  });
}
export function fixFloat(app, f, fixed) {
  if (f.instance) return app.notice("This component follows its pattern seed.");
  app.change(() => {
    for (const s of siblings(app.doc, f)) {
      if (fixed) s.fixed = true;
      else delete s.fixed;
    }
  });
}

// Drag a component that can still move. The view only turns when the drag
// starts on empty space or on a component that is held in place.
export function componentDrag(app, hit, turn = false) {
  const { doc } = app;
  const f = doc.items[hit.object.userData.id];
  if (doc.docType !== "Assembly" || !f || f.fixed || isSketch(f) || siblings(doc, f).some((s) => s.fixed)) return null;
  const old = f.instance || (doc.mates?.length && freedom(doc).get(rigidKey(f)) === 0);
  if (old) return null;
  for (const s of siblings(doc, f)) featureId(doc, s);
  const sys = mateSystem(doc),
    key = rigidKey(f);
  const grab = hit.point.clone();
  const normal = app.camera.getWorldDirection(new V());
  const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, grab);
  let any = false;
  return {
    move(ray, dx, dy) {
      let ok;
      if (turn) {
        const axis = new V(dy, dx, 0).applyQuaternion(app.camera.quaternion);
        const angle = axis.length() * 0.01;
        ok = angle > 0 && turnMates(sys, key, axis.normalize(), angle);
      } else {
        const target = ray.ray.intersectPlane(plane, new V());
        ok = target && dragMates(sys, key, grab, target);
      }
      if (ok) {
        any = true;
        showMotion(app, sys);
        app.render();
      }
    },
    end(cancel) {
      if (!any || cancel) {
        showMotion(app, null);
        return app.render();
      }
      app.change(() => commitMotion(doc, sys));
    },
  };
}

// Exploded views are a list of steps. Each moves some components along an axis.
export function explodeOffsets(doc) {
  const out = new Map();
  for (const step of doc.explode?.steps || [])
    for (const id of step.bodies) {
      const v = out.get(id) || new V();
      out.set(id, v.add(new V(...step.dir).multiplyScalar(step.distance)));
    }
  return out;
}
export function openExplode(app) {
  const { doc } = app;
  const list = components(doc).filter((c) => c.items.some((f) => !f.hidden && !isSurface(f)));
  need(list.length >= 2, "Insert at least two components to explode.");
  const unit = app.unit();
  const steps = structuredClone(doc.explode?.steps || []);
  const axes = ["X", "Y", "Z"];
  const make = (v) => {
    const dir = [0, 0, 0];
    dir[v.axis] = v.reverse ? -1 : 1;
    const ids = (c) => c.items.map((f) => featureId(doc, f));
    const d = v.distance / unit.factor;
    if (v.component) return [{ name: "Explode Step", bodies: ids(list[v.component - 1]), dir, distance: d }];
    // Auto-space keeps the first component and spreads the rest in order.
    const mid = (c) => {
      const box = new T.Box3();
      for (const f of c.items) {
        const o = app.model.children.find((m) => doc.items[m.userData.id] === f);
        if (o?.geometry) box.union(new T.Box3().setFromBufferAttribute(o.geometry.attributes.position));
      }
      return box.isEmpty() ? 0 : box.getCenter(new V()).dot(new V(...dir));
    };
    const fixed = list.find((c) => c.items.some((f) => f.fixed)) || list[0];
    const order = list.filter((c) => c !== fixed).map((c) => ({ c, d: mid(c) - mid(fixed) }));
    const up = order.filter((o) => o.d >= 0).sort((a, b) => a.d - b.d),
      down = order.filter((o) => o.d < 0).sort((a, b) => b.d - a.d);
    return [...up.map((o, i) => [o, i + 1]), ...down.map((o, i) => [o, -i - 1])].map(([o, k]) => ({
      name: "Explode Step", bodies: ids(o.c), dir, distance: d * k,
    }));
  };
  const show = (all) => {
    const offset = explodeOffsets({ explode: { steps: all } });
    for (const o of app.model.children) {
      const f = doc.items[o.userData.id];
      o.position.copy(offset.get(f?.cadId) || new V());
    }
    app.render();
  };
  app.collapse();
  app.openPropertyManager("Explode", [
    { title: "Settings", fields: {
      component: { label: "Component", options: ["All components (auto-space)", ...list.map((c) => c.name)], value: 0 },
      axis: { label: "Direction", options: axes, value: 1 },
      reverse: { label: "Reverse direction", type: "checkbox", value: false },
      distance: { label: "Distance (" + unit.len + ")", value: +(40 * unit.factor).toPrecision(6), min: 0, max: 1e6 },
      add: { label: "Include this step", type: "checkbox", value: !steps.length },
    } },
    { title: "Explode Steps", fields: {} },
  ], (v) => {
    const all = [...steps, ...(v.add ? make(v) : [])];
    app.change(() => {
      if (all.length) doc.explode = { steps: all.map((s, i) => ({ ...s, name: "Explode Step" + (i + 1) })) };
      else delete doc.explode;
    });
    app.explode(!!all.length);
  }, {
    icon: "Exploded View", status: true,
    info: "Pick a component or choose one, set its direction and distance, then Add Step. OK saves the exploded view.",
    onPreview(v) {
      const form = app.form;
      let box = form.querySelector(".explode-steps");
      if (!box) {
        box = document.createElement("div");
        box.className = "blend-list explode-steps";
        const add = document.createElement("button");
        add.type = "button";
        add.className = "pm-add";
        add.textContent = "Add Step";
        add.onclick = () => {
          const el = form.elements;
          steps.push(...make({ component: +el.component.value, axis: +el.axis.value, reverse: el.reverse.checked, distance: +el.distance.value }));
          el.add.checked = false;
          form.oninput();
        };
        form.querySelectorAll(".pm-group-content")[1].append(add, box);
        form.addEventListener("input", (e) => {
          if (["component", "axis", "reverse", "distance"].includes(e.target.name)) form.elements.add.checked = true;
        }, true);
      }
      box.replaceChildren(...steps.map((s, i) => {
        const row = document.createElement("button");
        row.type = "button";
        const f = doc.items.find((x) => s.bodies.includes(x.cadId));
        const k = s.dir.findIndex(Boolean);
        row.textContent = (f ? componentName(f) : "Missing") + " · " + (s.dir[k] * s.distance < 0 ? "-" : "+") + axes[k] + " " +
          +(Math.abs(s.distance) * unit.factor).toPrecision(6);
        row.title = "Remove this step";
        row.onclick = () => {
          steps.splice(i, 1);
          form.oninput();
        };
        return row;
      }));
      const all = [...steps, ...(v.add ? make(v) : [])];
      form.querySelector(".work-status").textContent = all.length + " step" + (all.length === 1 ? "" : "s");
      show(all);
    },
    onCleanup() {
      app.setReferencePicker(null);
      show([]);
    },
  });
  app.setReferencePicker(({ item }) => {
    const i = list.findIndex((c) => c.items.includes(item));
    if (i < 0) return;
    app.form.elements.component.value = i + 1;
    app.form.elements.add.checked = true;
    app.form.oninput();
  }, true);
}

// Equal components share a row, in the order they appear in the tree.
const identity = (c) =>
  JSON.stringify(c.items.map(({ name, cadId, part, x, y, z, rx, ry, rz, fixed, instance, hidden, color, ...f }) => ({
    ...f, positions: f.positions?.length, normals: 0, indices: f.indices?.length,
  })), (k, v) => (["support", "x", "y", "z", "rx", "ry", "rz", "fid"].includes(k) ? undefined : v));
export function billOfMaterials(doc) {
  const rows = new Map();
  for (const c of components(doc)) {
    if (c.items.every((f) => isSurface(f) || isSketch(f) || f.suppressed)) continue;
    const f = c.items[0];
    const seed = f.instance && doc.items.find((i) => i.cadId === f.instance.parent);
    const key = f.part ? "part " + f.part.name : seed ? identity({ items: [seed] }) : identity(c);
    if (!rows.has(key))
      rows.set(key, { name: f.part?.name || (seed || f).name, number: f.customProps?.PartNo || "", description: f.customProps?.Description || "", material: f.physicalMaterial || doc.material, qty: 0, items: [] });
    const row = rows.get(key);
    row.qty++;
    row.items.push(...c.items);
  }
  return [...rows.values()];
}
