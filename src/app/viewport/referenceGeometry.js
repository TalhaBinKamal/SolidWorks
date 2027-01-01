// Reference planes, axes and points, and the references picked geometry is stored as.
import * as T from "three";
import {
  axisTypes, datumFrom, datumPicks, picksNeeded, pointTypes, usable,
} from "../../features/datums";
import { profileFrame } from "../../features/extrusion";
import { attach, attachPlane, planeFrame, planeFrom, planeKinds } from "../../features/featureRefs";
import { axisFrame, cylinderAxis } from "../../geometry/faces";
import { activeUnit, fmtLen, item } from "../currentDocument";
import { change } from "../documents";
import { notice, propForm } from "../dom";
import { openPropertyManager } from "../panels/propertyManager";
import { state } from "../state";
import { render } from "./camera";
import { setReferencePicker } from "./picking";
import { camera, helpers, model, previewGroup } from "./scene";

function datumVisual(ref, length) {
  const center = new T.Vector3(...ref.center);
  const coords = [];
  const directions = ref.direction
    ? [new T.Vector3(...ref.direction).normalize()]
    : [new T.Vector3(1, 0, 0), new T.Vector3(0, 1, 0), new T.Vector3(0, 0, 1)];
  const span = ref.direction ? length : Math.max(0.5, length * 0.025);
  for (const direction of directions)
    coords.push(
      center.clone().addScaledVector(direction, -span),
      center.clone().addScaledVector(direction, span),
    );
  const mat = ref.direction
    ? new T.LineDashedMaterial({
        color: 0x1465b0,
        dashSize: span / 20,
        gapSize: span / 65,
        depthTest: false,
      })
    : new T.LineBasicMaterial({ color: 0x155bbc, depthTest: false });
  const lines = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(coords),
    mat,
  );
  lines.computeLineDistances();
  lines.renderOrder = 8;
  return lines;
}
export function editDatum(axis, index = -1) {
  const prev = state.doc.datums?.[index];
  const name = axis ? "Reference Axis" : "Reference Point";
  const start = prev?.center || state.selectedFace?.point?.toArray() || [0, 0, 0];
  const dir =
    prev?.direction ||
    (state.selectedFace?.support
      ? state.selectedFace.support.matrix.slice(8, 11)
      : [0, 1, 0]);
  const unit = activeUnit(),
    group = (prefix, values, scale) =>
      Object.fromEntries(
        values.map((value, i) => [
          prefix + i,
          {
            label: "XYZ"[i] + (prefix === "p" ? " (" + unit.len + ")" : ""),
            value: +(value * scale).toPrecision(8),
          },
        ]),
      );
  const types = axis ? axisTypes : pointTypes, typed = types.length - 1;
  const principal = ["Front", "Top", "Right", ...(state.doc.planes || []).map((p) => p.name)];
  const planes = () => ({ options: ["Pick in view", ...principal], value: 0 });
  const groups = [
    ...(prev ? [] : [{ title: "Selections", fields: {
      type: { label: "Type", options: types, value: state.selectedFace ? typed : 0 },
      ...(axis ? { plane1: { label: "First plane", ...planes() }, plane2: { label: "Second plane", ...planes() } }
        : { percent: { label: "Along edge (%)", value: 50, min: 0, max: 100 } }),
    } }]),
    { title: "Location", fields: group("p", start, unit.factor) },
  ];
  if (axis)
    groups.push({ title: "Direction vector", fields: group("v", dir, 1) });
  if (prev)
    groups.push({
      title: "Options",
      fields: {
        hidden: { type: "checkbox", label: "Hide", value: prev.hidden },
        remove: { type: "checkbox", label: "Delete reference", value: false },
      },
    });
  const value = (v) => ({
    center: [v.p0, v.p1, v.p2].map((x) => x / unit.factor),
    direction: axis ? [v.v0, v.v1, v.v2] : null,
    hidden: v.hidden,
  });
  let link = null, built = null, picks = [], lastType = state.selectedFace ? typed : 0;
  const plane = (i) => {
    const name = principal[i - 1], cp = state.doc.planes?.find((p) => p.name === name);
    return { support: { matrix: profileFrame(cp ? { plane: cp.base, planeOffset: cp.offset, support: cp.support } : { plane: name }).toArray() }, planeName: name };
  };
  // Work the reference out from the picks and show it as coordinates.
  const solve = (v) => {
    built = null;
    if (v.type == null || v.type === typed) return true;
    const chosen = axis && v.type === 1 ? [v.plane1 ? plane(v.plane1) : picks[0], v.plane2 ? plane(v.plane2) : picks[v.plane1 ? 0 : 1]] : picks;
    const count = picksNeeded(axis, v.type);
    if (chosen.filter(Boolean).length < count) return false;
    const datum = { axis, type: v.type, ...(v.type === 5 && { percent: v.percent }) }, parts = datumPicks(axis, v.type, chosen);
    const made = datumFrom(datum, parts);
    built = { datum, parts, center: made.center.toArray(), direction: made.direction?.toArray() };
    "012".split("").forEach((k) => {
      propForm.elements["p" + k].value = +(made.center.toArray()[k] * unit.factor).toPrecision(8);
      if (axis) propForm.elements["v" + k].value = +made.direction.toArray()[k].toPrecision(8);
      v["p" + k] = +propForm.elements["p" + k].value;
      if (axis) v["v" + k] = +propForm.elements["v" + k].value;
    });
    return true;
  };
  const clear = () => {
    previewGroup.children.forEach((o) => {
      o.geometry.dispose();
      o.material.dispose();
    });
    previewGroup.clear();
    render();
  };
  openPropertyManager(
    name,
    groups,
    (v) =>
      change(() => {
        state.doc.datums ??= [];
        if (v.remove) state.doc.datums.splice(index, 1);
        else {
          const made = value(v);
          // Typed coordinates win over the picked geometry.
          const same = (a, b) => !a || a.every((x, i) => Math.abs(x - b[i]) < 1e-4);
          if (built && same(made.center, built.center) && same(made.direction, built.direction)) {
            made.datum = built.datum;
            built.parts.forEach(({ matrix, role, loops, size, ...part }, i) => {
              made["ref" + (i + 1)] = linkPick({ ...part, where: { matrix, role, ...(loops && { loops, size }) } });
            });
          } else if (link && same(made.center, link.center) && same(made.direction, link.direction))
            made.support = attach(state.doc, link.where, link.item, axis ? "axis" : link.kind);
          else if ((prev?.support || prev?.datum) && same(made.center, prev.center) && same(made.direction, prev.direction))
            for (const k of ["support", "datum", "ref1", "ref2"]) if (prev[k]) made[k] = prev[k];
          state.doc.datums[index < 0 ? state.doc.datums.length : index] = made;
        }
      }),
    {
      icon: name,
      info: "Pick a vertex, edge, circular rim or face to set the reference.",
      onCleanup() { setReferencePicker(null); clear(); },
      onPreview(v) {
        clear();
        const info = propForm.querySelector(".pm-info"), form = propForm.elements;
        if (v.type != null) {
          if (v.type !== lastType) [picks, link, lastType] = [[], null, v.type];
          const show = (key, on) => { if (form[key]) form[key].closest(".pm-row").hidden = !on; };
          show("plane1", v.type === 1);
          show("plane2", v.type === 1);
          show("percent", v.type === 5);
          for (const el of form) if (/^[pv][012]$/.test(el.name)) el.readOnly = v.type !== typed;
        }
        let waiting = false, problem = "";
        try {
          waiting = !solve(v);
        } catch (error) {
          problem = error.message;
          picks = picks.slice(0, 1);
        }
        info.textContent = problem || (waiting
          ? `${types[v.type]}: pick ${picksNeeded(axis, v.type) - picks.length} more.`
          : "Pick a vertex, edge, circular rim or face to set the reference.");
        const ref = value(v);
        const invalid = waiting || !!problem || (axis && !Math.hypot(...ref.direction));
        propForm.querySelector(".pm-ok").disabled = invalid;
        if (!invalid && !v.remove && !v.hidden)
          previewGroup.add(datumVisual(ref, 95));
        render();
      },
    },
  );
  setReferencePicker((picked) => {
    const {hit, edge, support, vertex, patch, item} = picked;
    const type = propForm.elements.type ? +propForm.elements.type.value : typed;
    if (type !== typed) {
      const full = picksNeeded(axis, type);
      const list = picks.length >= full ? [] : picks;
      const bad = usable(axis, type, picked, list.length);
      if (bad) return notice(bad);
      // The getters read the model, so keep what they say now.
      picks = [...list, { edge, support, vertex, patch, item }];
      link = null;
      return propForm.oninput();
    }
    let point = hit.point, direction = support?.matrix.slice(8, 11), kind = "plane";
    const cylinder = cylinderAxis(patch);
    if (edge?.ring) {
      point = edge.ring.center;
      direction = edge.ring.normal.toArray();
    } else if (edge?.straight) {
      const {a,b} = edge;
      direction = b.clone().sub(a).normalize().toArray();
      point = [a,b].find(p => p.distanceTo(hit.point) * camera.zoom < 10) ||
        new T.Line3(a,b).closestPointToPoint(hit.point, true, new T.Vector3());
    } else if (cylinder) {
      point = cylinder.center;
      direction = cylinder.axis.toArray();
    }
    if (edge?.ring || cylinder) kind = "axis";
    if (vertex && !axis) [point, kind] = [vertex, "point"];
    const frame = direction ? axisFrame(new T.Vector3(...direction), point) : new T.Matrix4().setPosition(point);
    link = { item, kind, center: point.toArray(), direction, where: { matrix: frame.toArray() } };
    if (axis && !direction) return notice("Select a straight edge, circular rim or flat face.");
    point.toArray().forEach((x,i) => {
      propForm.elements["p"+i].value = +(x * unit.factor).toPrecision(8);
      if (axis) propForm.elements["v"+i].value = direction[i];
    });
    propForm.oninput();
  });
}

// What a pick in the graphics area can stand for in a reference.
export function pickedReference({ hit, support, edge, vertex, patch, item }, want) {
  const at = (m, kind) => ({ where: { matrix: m.toArray() }, kind, item });
  const cylinder = cylinderAxis(patch);
  if (want === "point") {
    const p = vertex || edge?.ring?.center || cylinder?.center || null;
    return p && at(new T.Matrix4().makeTranslation(p.x, p.y, p.z), vertex ? "point" : "axis");
  }
  if (want === "axis") {
    if (edge?.straight) return at(axisFrame(edge.b.clone().sub(edge.a), edge.a), "axis");
    if (edge?.ring) return at(axisFrame(edge.ring.normal, edge.ring.center), "axis");
    if (cylinder) return at(axisFrame(cylinder.axis, cylinder.center), "axis");
    return null;
  }
  return support && { where: { matrix: support.matrix, size: support.size }, kind: "plane", item, planeName: support.planeName };
}
// Store a pick so that it follows its body or reference plane.
export function linkPick({ where, item, kind, planeName, kept }) {
  if (kept) return where;
  const cp = planeName && state.doc.planes?.find((p) => p.name === planeName);
  if (cp) return attachPlane(state.doc, where, cp);
  return attach(state.doc, where, item, kind);
}
export function createReferencePlane(index = -1) {
  const unit = activeUnit();
  const prev = state.doc.planes?.[index];
  const bases = ["Front", "Top", "Right", "Selected face"];
  const start = !prev && (state.selectedFace?.support || (state.selectedPlane?.matrix ? state.selectedPlane : null));
  const picked = [prev?.ref1, prev?.ref2, prev?.ref3].map((ref) => ref && { where: ref, kept: true });
  if (start) picked[0] = { where: { matrix: start.matrix, size: start.size }, kind: "plane", planeName: start.planeName, item: start === state.selectedPlane ? null : item() };
  else if (prev?.support && !prev.how) picked[0] = { where: { matrix: prev.support.face || prev.support.matrix, size: prev.support.size }, kind: "plane", item: null };
  // What each way of building a plane needs, in the order of picking.
  const wants = {
    Offset: ["plane"],
    "Parallel through point": ["plane", "point"],
    "At angle through edge": ["plane", "axis"],
    "Three points": ["point", "point", "point"],
    "Normal to edge": ["axis"],
    "Mid plane": ["plane", "plane"],
  };
  const words = { plane: "a flat face", point: "a vertex or center", axis: "a straight edge, rim or cylinder" };
  const extent = new T.Box3().setFromObject(model).getSize(new T.Vector3());
  const span = Math.max(95, extent.length() * 1.1);
  const baseFrame = (k) => profileFrame({ plane: bases[k] });
  const config = (v, link = false) => {
    const how = planeKinds[v.how], offset = (v.reverse ? -1 : 1) * v.offset / unit.factor;
    if (how === "Offset" && v.base !== 3) return { base: bases[v.base], offset };
    const plan = { base: "Face", how, offset, angle: v.angle };
    wants[how].forEach((want, i) => {
      let ref = picked[i];
      if (!i && want === "plane" && v.base !== 3)
        ref = { where: { matrix: baseFrame(v.base).toArray() }, kind: "plane" };
      if (!ref) return;
      plan["ref" + (i + 1)] = link ? linkPick(ref) : ref.where;
    });
    if (!plan.ref1) throw Error("Pick " + words[wants[how][0]] + " to define the plane.");
    plan.support = { matrix: planeFrom(plan), size: plan.ref1.size || [100, 100], loops: [] };
    return plan;
  };
  const clear = () => {
    previewGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
    previewGroup.clear();
  };
  openPropertyManager(prev ? "Edit " + prev.name : "Plane", [{
    title: "References",
    fields: {
      how: { label: "Type", options: planeKinds, value: Math.max(0, planeKinds.indexOf(prev?.how)) },
      base: { label: "First plane", options: bases, value: picked[0] ? 3 : Math.max(0, bases.indexOf(prev?.base || state.plane)) },
      offset: { label: "Offset (" + unit.len + ")", value: +(Math.abs(prev ? prev.offset || 0 : 25) * unit.factor).toPrecision(8) },
      reverse: { label: "Flip offset", type: "checkbox", value: prev?.offset < 0 },
      angle: { label: "Angle (°)", value: prev?.angle ?? 45, min: -360, max: 360 },
    },
  }, ...(prev ? [{ title: "Options", fields: {
    name: { label: "Name", value: prev.name },
    remove: { label: "Delete plane", type: "checkbox", value: false },
  } }] : [])], (v) => {
    if (v.remove) return change(() => { state.doc.planes.splice(index, 1); });
    change(() => {
      const cp = config(v, true);
      state.doc.planes ??= [];
      if (prev) state.doc.planes[index] = { id: prev.id, name: v.name.trim() || prev.name, ...cp };
      else {
        let k = state.doc.planes.length + 1;
        while (state.doc.planes.some((p) => p.name === "Plane" + k)) k++;
        state.doc.planes.push({ name: "Plane" + k, ...cp });
      }
      state.showPlanes = true;
      const made = state.doc.planes.at(prev ? index : -1);
      state.plane = made.base;
      state.planeOffset = 0;
      state.selectedPlane = { matrix: planeFrame(made).toArray(), size: [100, 100], loops: [], planeName: made.name };
    });
  }, {
    icon: "Reference Plane", status: true,
    info: "Click a flat face or choose a base plane. Other types also take edges, vertices and cylinders.",
    onCleanup() { clear(); setReferencePicker(null); render(); },
    onPreview(v) {
      clear();
      const status = propForm.querySelector(".work-status");
      const ok = propForm.querySelector(".pm-ok");
      const need = wants[planeKinds[v.how]];
      const show = (k, on) => { propForm.elements[k].closest(".pm-row").hidden = !on; propForm.elements[k].disabled = !on; };
      show("base", need[0] === "plane");
      show("angle", planeKinds[v.how] === "At angle through edge");
      try {
        if (v.remove) { status.textContent = "The plane will be deleted."; ok.disabled = false; return render(); }
        const cp = config(v);
        const frame = planeFrame(cp);
        const g = new T.PlaneGeometry(span,span * 0.78).applyMatrix4(frame);
        const sheet = new T.Mesh(g, new T.MeshBasicMaterial({
          side: T.DoubleSide, color: 0xffc332, transparent: true, opacity: 0.26, depthWrite: false,
        }));
        sheet.add(new T.LineSegments(new T.EdgesGeometry(g), new T.LineBasicMaterial({color:0x985300})));
        previewGroup.add(sheet);
        status.textContent = (cp.how && cp.how !== "Offset" ? cp.how : bases[v.base]) + " · " + fmtLen(cp.offset) + " " + unit.len;
        ok.disabled = !propForm.checkValidity();
      } catch (error) {
        ok.disabled = true;
        status.textContent = error.message;
      }
      status.classList.toggle("invalid", ok.disabled);
      render();
    },
  });
  let turn = prev || !picked[0] ? 0 : 1;
  propForm.elements.how.addEventListener("change", () => {
    const need = wants[planeKinds[+propForm.elements.how.value]];
    // Keep a face that was picked first. Other references start over.
    if (need[0] !== "plane" || picked[0]?.kind !== "plane") picked[0] = null;
    picked[1] = picked[2] = null;
    turn = picked[0] || (need[0] === "plane" && +propForm.elements.base.value !== 3) ? 1 : 0;
    propForm.oninput();
  });
  setReferencePicker((ref) => {
    const need = wants[planeKinds[+propForm.elements.how.value]];
    const slot = turn % need.length;
    const found = pickedReference(ref, need[slot]) ;
    if (!found) return notice("Choose " + words[need[slot]] + ".");
    picked[slot] = found;
    turn = slot + 1;
    if (!slot && need[0] === "plane") propForm.elements.base.value = 3;
    propForm.oninput();
  }, true);
}

export function rebuildHelpers() {
  helpers.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  helpers.clear();

  const box = new T.Box3().setFromObject(model);
  const sizeVal = box.isEmpty()
    ? 120
    : Math.max(box.getSize(new T.Vector3()).length() * 0.72, 95);

  // Reference Planes (Front, Top, Right + Custom Planes)
  const addPlaneVisual = (name, rotX, rotY, offset, highlight, support) => {
    if (!state.showPlanes && !state.pickingPlane && state.hoverPlane !== name) return;
    const g = new T.PlaneGeometry(sizeVal, sizeVal * 0.78);
    const fill = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: highlight ? 0x4ca2ff : 0x7cb9f5,
        transparent: true,
        opacity: highlight ? 0.22 : 0.1,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
    const edges = new T.LineSegments(
      new T.EdgesGeometry(g),
      new T.LineBasicMaterial({
        color: highlight ? 0x0b5ed7 : 0x2c72c7,
      }),
    );
    const grp = new T.Group();
    fill.userData.plane = name;
    grp.add(fill, edges);
    grp.rotation.set(rotX, rotY, 0);
    if (support) grp.applyMatrix4(new T.Matrix4().fromArray(support.matrix));
    else if (offset) grp.translateZ(offset);
    helpers.add(grp);
  };

  addPlaneVisual("Front", 0, 0, 0, state.hoverPlane === "Front" || (state.tool && state.plane === "Front"));
  addPlaneVisual(
    "Top",
    -Math.PI / 2,
    0,
    0,
    state.hoverPlane === "Top" || (state.tool && state.plane === "Top"),
  );
  addPlaneVisual(
    "Right",
    0,
    Math.PI / 2,
    0,
    state.hoverPlane === "Right" || (state.tool && state.plane === "Right"),
  );
  for (const cp of state.doc.planes || []) {
    const rot =
      cp.base === "Top"
        ? [-Math.PI / 2, 0]
        : cp.base === "Right"
          ? [0, Math.PI / 2]
          : [0, 0];
    addPlaneVisual(cp.name, rot[0], rot[1], cp.offset, state.hoverPlane === cp.name, cp.support);
  }

  for (const ref of state.doc.datums || [])
    if (!ref.hidden) helpers.add(datumVisual(ref, sizeVal));

  // 3D Origin Marker (SW 2014 blue/red arrows at 0,0,0)
  if (state.showOrigin) {
    const originLen = 14;
    const mkAxis = (dir, color) =>
      new T.Line(
        new T.BufferGeometry().setFromPoints([
          new T.Vector3(0, 0, 0),
          new T.Vector3(...dir).multiplyScalar(originLen),
        ]),
        new T.LineBasicMaterial({ color }),
      );
    helpers.add(
      mkAxis([1, 0, 0], 0xd92b24),
      mkAxis([0, 1, 0], 0x1e8c3e),
      mkAxis([0, 0, 1], 0x1c5ec7),
    );
  }

}
