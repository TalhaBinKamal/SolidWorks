import * as T from "three";
import { attach } from "../features/featureRefs";
import { configList, activeConfiguration } from "../features/configurations";
import { axisFrame, cylinderAxis, facePatch, meshTriangles } from "../geometry/faces";

// DimXpert: manufacturing features recognized from faces, with size and
// location tolerances, datums and feature control frames.
const V = T.Vector3,
  M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const symbols = ["Position", "Flatness", "Perpendicularity", "Parallelism", "Cylindricity", "Profile of surface", "Concentricity"];
const signs = ["⌖", "⏥", "⟂", "∥", "⌭", "⌓", "◎"];
export const scheme = (doc) => doc.dimxpert || { features: [], dims: [] };
const nextId = (s) => (s.lastId = (s.lastId || 0) + 1);

// Each distinct flat or cylindrical face of a body.
export function bodyFeatures(mesh) {
  const g = mesh.geometry, out = [], seen = new Set();
  meshTriangles(g).forEach((t, i) => {
    if (!t.normal.lengthSq() || seen.has(t.patch)) return;
    const patch = facePatch({ object: mesh, faceIndex: i });
    if (!patch || seen.has(patch)) return;
    seen.add(patch);
    const cyl = cylinderAxis(patch);
    if (cyl) {
      const p = patch.vertices[0], tri = meshTriangles(g).find((x) => x.patch === patch);
      const out2 = p.clone().sub(cyl.center);
      out2.addScaledVector(cyl.axis, -out2.dot(cyl.axis));
      const hole = tri.normal.dot(tri.verts[0].clone().sub(cyl.center).projectOnPlane(cyl.axis)) < 0;
      out.push({ kind: "axis", d: cyl.axis, o: cyl.center, r: cyl.radius, hole, patch });
    } else if (!patch.curved) {
      const o = new T.Box3().setFromPoints(patch.vertices).getCenter(new V());
      o.addScaledVector(patch.normal, patch.vertices[0].clone().sub(o).dot(patch.normal));
      out.push({ kind: "plane", d: patch.normal.clone(), o, patch });
    }
  });
  return out;
}
export const sameFace = (a, b) => {
  if (a.kind !== b.kind || Math.abs(a.d.dot(b.d)) < 0.99999) return false;
  const gap = b.o.clone().sub(a.o);
  return a.kind === "plane" ? a.d.dot(b.d) > 0 && Math.abs(gap.dot(a.d)) < 1e-3
    : gap.addScaledVector(a.d, -gap.dot(a.d)).length() < 1e-3;
};
const live = (f) => {
  const e = new M().fromArray(f.ref.matrix).elements;
  return { kind: f.kind, d: new V(e[8], e[9], e[10]).normalize(), o: new V(e[12], e[13], e[14]), r: f.r };
};
export const liveFeature = (f) => live(f);
// The size of a cylinder as the model stands now.
function faceOf(app, f) {
  const at = live(f);
  const body = app.doc.items.findIndex((i) => i.cadId === f.ref.body);
  const mesh = app.model.children.find((o) => o.isMesh && o.userData.id === body);
  if (!mesh) return null;
  return bodyFeatures(mesh).filter((x) => sameFace(at, x))
    .sort((a, b) => Math.abs((a.r || 0) - (f.r || 0)) - Math.abs((b.r || 0) - (f.r || 0)))[0] || null;
}
export function nominal(app, dim) {
  const s = scheme(app.doc);
  const a = s.features.find((f) => f.id === dim.a), b = s.features.find((f) => f.id === dim.b);
  if (!a) return null;
  if (dim.type === "size") {
    const now = faceOf(app, a);
    return now && 2 * now.r;
  }
  if (dim.type !== "location" || !b) return null;
  const p = live(a), q = live(b), gap = p.o.clone().sub(q.o);
  if (q.kind === "plane") return Math.abs(gap.dot(q.d));
  if (p.kind === "plane") return Math.abs(gap.dot(p.d));
  return gap.addScaledVector(q.d, -gap.dot(q.d)).length();
}
// Green: fully located and sized. Yellow: something is missing. Red: a
// location is given twice.
export function status(doc, f) {
  const { dims } = scheme(doc);
  const own = dims.filter((d) => d.a === f.id || d.b === f.id);
  const places = own.filter((d) => d.type === "location").length + own.filter((d) => d.type === "gtol" && d.symbol === 0).length * 2;
  const datum = own.some((d) => d.type === "datum"), size = own.some((d) => d.type === "size");
  const wants = f.kind === "plane" ? 1 : 2;
  const chained = f.kind === "plane" && own.some((d) => d.type === "location" && d.b === f.id);
  const mine = own.filter((d) => d.type === "location" && d.a === f.id).length;
  if (mine > wants || (f.kind === "axis" && own.filter((d) => d.type === "size").length > 1)) return "over";
  if (f.kind === "plane") return datum || places || chained ? "full" : "under";
  return size && places >= wants ? "full" : "under";
}
function featureFor(app, s, item, x) {
  const old = s.features.find((f) => f.ref.body === item.cadId && sameFace(live(f), x) && (f.kind === "plane" || Math.abs(f.r - x.r) < 1e-3));
  if (old) return old;
  const base = x.kind === "plane" ? "Plane" : x.hole ? "Simple Hole" : "Boss";
  let n = 1;
  while (s.features.some((f) => f.name === base + n)) n++;
  const f = {
    id: nextId(s), name: base + n, kind: x.kind, ...(x.r ? { r: x.r, hole: x.hole } : {}),
    ref: { ...attach(app.doc, { matrix: axisFrame(x.d, x.o).toArray() }, item, x.kind), kind: x.kind },
  };
  s.features.push(f);
  return f;
}
const open = (doc) => (doc.dimxpert ??= { features: [], dims: [] });
const nextDatum = (s) => {
  const used = s.dims.filter((d) => d.type === "datum").map((d) => d.label);
  return [..."ABCDEFGHJKLMNPRSTUVWXYZ"].find((c) => !used.includes(c)) || "AA";
};
function fromPick(pick, kinds = ["plane", "axis"]) {
  const { patch, item } = pick;
  const cyl = cylinderAxis(patch);
  const mesh = pick.hit?.object;
  const all = mesh ? bodyFeatures(mesh) : [];
  const x = all.find((f) => f.patch === patch);
  need(x && kinds.includes(cyl ? "axis" : "plane"), "Pick " + (kinds.length > 1 ? "a flat or cylindrical face." : kinds[0] === "axis" ? "a cylindrical face." : "a flat face."));
  return { x, item };
}
const tolerance = (app) => {
  const u = app.unit();
  return {
    plus: { label: "Plus (" + u.len + ")", value: +(0.25 * u.factor).toPrecision(4), min: 0, max: 1e4 },
    minus: { label: "Minus (" + u.len + ")", value: +(0.25 * u.factor).toPrecision(4), min: 0, max: 1e4 },
  };
};
const tell = (app, text, bad) => {
  const el = app.form.querySelector(".work-status");
  el.textContent = text;
  el.classList.toggle("invalid", !!bad);
  app.form.querySelector(".pm-ok").disabled = !!bad;
};

// A configuration without a scheme can take the one of another configuration.
function copyScheme(app) {
  const { doc } = app, sources = configList(doc).filter((c) => c.name !== activeConfiguration(doc) && c.dimxpert);
  need(configList(doc).length > 1, "Add a configuration first. Copy Scheme copies between configurations.");
  need(!doc.dimxpert, "This configuration already has a DimXpert scheme. Delete all its tolerances first.");
  need(sources.length, "No other configuration has a DimXpert scheme.");
  app.openPropertyManager("Copy Scheme", [{ title: "Source Configuration", fields: {
    source: { label: "Copy from", options: sources.map((c) => c.name), value: 0 },
  } }], (v) => {
    app.change(() => { doc.dimxpert = structuredClone(sources[v.source].dimxpert); });
    app.expand("dimxpert");
  }, { icon: "Copy Scheme", info: `Copies the DimXpert dimensions and tolerances to ${activeConfiguration(doc)}.` });
}

export function dimxpertCommand(app, name) {
  const { doc } = app;
  if (name === "Copy Scheme") return copyScheme(app);
  const solids = app.model.children.filter((o) => o.isMesh && !o.geometry.userData.surface && doc.items[o.userData.id]);
  need(solids.length, "Create or show a solid body first.");
  const factor = app.unit().factor;
  if (name === "Delete All Tolerances") {
    need(doc.dimxpert, "No DimXpert dimensions to delete.");
    return app.change(() => { delete doc.dimxpert; });
  }
  if (name === "Show Tolerance Status") {
    need(doc.dimxpert, "Add DimXpert dimensions first, or use Auto Dimension Scheme.");
    return app.change(() => { doc.dimxpert.showStatus = !doc.dimxpert.showStatus; });
  }
  const pairs = [];
  const label = (x) => (x.kind === "plane" ? "Flat face" : (x.hole ? "Hole" : "Boss") + " Ø" + +(2 * x.r * factor).toPrecision(6));
  const wanted = { "Auto Dimension Scheme": 3, "Size Dimension": 1, "Location Dimension": 2, Datum: 1, "Geometric Tolerance": 1 }[name];
  const fields = {
    "Auto Dimension Scheme": {
      type: { label: "Tolerance type", options: ["Plus and Minus", "Geometric"], value: 0 },
      ...tolerance(app),
    },
    "Size Dimension": tolerance(app),
    "Location Dimension": tolerance(app),
    Datum: { label: { label: "Label", value: nextDatum(scheme(doc)) } },
    "Geometric Tolerance": {
      symbol: { label: "Symbol", options: symbols, value: 0 },
      zone: { label: "Tolerance (" + app.unit().len + ")", value: +(0.1 * factor).toPrecision(4), min: 0.0001, max: 1e4 },
      datums: { label: "Datums", value: scheme(doc).dims.filter((d) => d.type === "datum").slice(0, 3).map((d) => d.label).join(" ") || "-" },
    },
  }[name];
  const info = {
    "Auto Dimension Scheme": "Pick the primary, secondary and tertiary datum faces, or leave them empty to use the three largest perpendicular faces.",
    "Size Dimension": "Pick a hole or boss.",
    "Location Dimension": "Pick the feature to locate, then the face or hole it is measured from.",
    Datum: "Pick the datum face.",
    "Geometric Tolerance": "Pick the face to control.",
  }[name];
  app.openPropertyManager(name, [{ title: "Reference Features", fields: {} }, { title: "Settings", fields }], (v) => {
    app.change(() => {
      const s = open(doc);
      const tol = { plus: v.plus / factor, minus: v.minus / factor };
      if (name === "Auto Dimension Scheme") return autoScheme(app, s, solids, pairs, v.type, tol);
      const [a, b] = pairs.map(({ x, item }) => featureFor(app, s, item, x));
      const d = { id: nextId(s), a: a.id };
      if (name === "Size Dimension") Object.assign(d, { type: "size", ...tol });
      if (name === "Location Dimension") Object.assign(d, { type: "location", b: b.id, ...tol });
      if (name === "Datum") Object.assign(d, { type: "datum", label: v.label.trim().toUpperCase() });
      if (name === "Geometric Tolerance") Object.assign(d, { type: "gtol", symbol: v.symbol, zone: v.zone / factor, datums: v.datums.replace("-", "").trim().split(/[\s,]+/).filter(Boolean) });
      s.dims.push(d);
    });
    app.expand("dimxpert");
  }, {
    icon: name, info, status: true,
    onPreview(v) {
      const box = app.form.querySelector(".pm-group-content");
      box.className = "pm-group-content blend-list";
      box.replaceChildren(...pairs.map((p, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label(p.x);
        b.title = "Remove this selection";
        b.onclick = () => { pairs.splice(i, 1); app.form.oninput(); };
        return b;
      }));
      const auto = name === "Auto Dimension Scheme";
      if (!auto && pairs.length < wanted) return tell(app, info, true);
      if (name === "Datum") {
        const text = v.label.trim().toUpperCase();
        if (!/^[A-Z]{1,2}$/.test(text)) return tell(app, "Use one or two letters.", true);
        if (scheme(doc).dims.some((d) => d.type === "datum" && d.label === text)) return tell(app, "Datum " + text + " already exists.", true);
      }
      if (name === "Geometric Tolerance") {
        const flat = pairs[0].x.kind === "plane";
        if ([0, 4, 6].includes(v.symbol) && flat) return tell(app, symbols[v.symbol] + " needs a cylindrical face.", true);
        if (v.symbol === 1 && !flat) return tell(app, "Flatness needs a flat face.", true);
        const names = v.datums.replace("-", "").trim().split(/[\s,]+/).filter(Boolean);
        const missing = names.find((n) => !scheme(doc).dims.some((d) => d.type === "datum" && d.label === n));
        if (missing) return tell(app, "Datum " + missing + " does not exist yet.", true);
        if ([0, 2, 3, 6].includes(v.symbol) && !names.length) return tell(app, symbols[v.symbol] + " needs a datum.", true);
      }
      if (name === "Location Dimension") {
        const [a, b] = pairs.map((p) => p.x);
        const along = Math.abs(a.d.dot(b.d));
        if (a.kind === b.kind ? along < 0.9999 : along > 1e-4)
          return tell(app, "Choose features with a measurable distance, such as parallel faces or a hole beside a face.", true);
      }
      tell(app, auto ? pairs.length + " of 3 datums picked" : pairs.map((p) => label(p.x)).join(" to "));
    },
    onCleanup() { app.setReferencePicker(null); },
  });
  app.setReferencePicker((pick) => {
    const p = fromPick(pick, name === "Size Dimension" ? ["axis"] : name === "Auto Dimension Scheme" ? ["plane"] : undefined);
    if (pairs.length >= wanted) pairs.length = 0;
    pairs.push(p);
    app.form.oninput();
  });
}

function autoScheme(app, s, solids, pairs, geometric, tol) {
  for (const mesh of solids) {
    const item = app.doc.items[mesh.userData.id];
    const all = bodyFeatures(mesh);
    const chosen = pairs.filter((p) => p.item === item).map((p) => p.x);
    if (pairs.length && !chosen.length) continue;
    const planes = all.filter((x) => x.kind === "plane").sort((a, b) => b.patch.area - a.patch.area);
    for (const x of planes) {
      if (chosen.length >= 3) break;
      if (chosen.every((c) => Math.abs(c.d.dot(x.d)) < 1e-4)) chosen.push(x);
    }
    if (!chosen.length) continue;
    const datums = chosen.map((x) => featureFor(app, s, item, x));
    for (const d of datums)
      if (!s.dims.some((q) => q.type === "datum" && q.a === d.id)) s.dims.push({ id: nextId(s), type: "datum", a: d.id, label: nextDatum(s) });
    const names = datums.map((d) => s.dims.find((q) => q.type === "datum" && q.a === d.id).label);
    const has = (type, a, b) => s.dims.some((q) => q.type === type && q.a === a && (b == null || q.b === b));
    for (const x of all) {
      const f = featureFor(app, s, item, x);
      if (datums.includes(f)) continue;
      if (f.kind === "plane") {
        const k = chosen.findIndex((c) => Math.abs(c.d.dot(x.d)) > 0.9999);
        if (k >= 0 && !has("location", f.id)) s.dims.push({ id: nextId(s), type: "location", a: f.id, b: datums[k].id, ...tol });
        else if (k < 0 && !has("gtol", f.id)) s.dims.push({ id: nextId(s), type: "gtol", symbol: 5, zone: tol.plus + tol.minus, a: f.id, datums: names });
        continue;
      }
      if (!has("size", f.id)) s.dims.push({ id: nextId(s), type: "size", a: f.id, ...tol });
      if (geometric) {
        if (!has("gtol", f.id)) s.dims.push({ id: nextId(s), type: "gtol", symbol: 0, zone: tol.plus, a: f.id, datums: names });
      } else
        chosen.forEach((c, k) => {
          if (Math.abs(c.d.dot(x.d)) < 1e-4 && !has("location", f.id, datums[k].id))
            s.dims.push({ id: nextId(s), type: "location", a: f.id, b: datums[k].id, ...tol });
        });
    }
  }
}

const show = (app, n) => +(n * app.unit().factor).toFixed(3) + "";
export function dimText(app, d) {
  if (d.type === "datum") return "Datum " + d.label;
  if (d.type === "gtol") return signs[d.symbol] + " " + (d.symbol === 0 ? "Ø" : "") + show(app, d.zone) + (d.datums.length ? " | " + d.datums.join(" | ") : "");
  const n = nominal(app, d);
  const t = Math.abs(d.plus - d.minus) < 1e-9 ? " ±" + show(app, d.plus) : " +" + show(app, d.plus) + " −" + show(app, d.minus);
  return (d.type === "size" ? "Ø" : "") + (n == null ? "missing" : show(app, n)) + t;
}
// Rows for the DimXpertManager: features, each with its dimensions.
export function schemeRows(app) {
  const s = scheme(app.doc);
  return s.features.map((f) => ({
    id: f.id, name: f.name, status: status(app.doc, f), lost: !!f.ref.lost,
    dims: s.dims.filter((d) => d.a === f.id).map((d) => ({ id: d.id, text: dimText(app, d) })),
  })).filter((r) => r.dims.length || s.dims.some((d) => d.b === r.id));
}
export function removeDim(app, id) {
  app.change(() => {
    const s = app.doc.dimxpert;
    s.dims = s.dims.filter((d) => d.id !== id);
    s.features = s.features.filter((f) => s.dims.some((d) => d.a === f.id || d.b === f.id));
    if (!s.dims.length) delete app.doc.dimxpert;
  });
}

function tag(text, color) {
  const c = document.createElement("canvas"), g = c.getContext("2d");
  const font = "600 26px sans-serif";
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width) + 20;
  c.height = 40;
  g.font = font;
  g.fillStyle = "#ffffffee";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = color;
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, c.width - 3, c.height - 3);
  g.fillStyle = color;
  g.textBaseline = "middle";
  g.fillText(text, 10, 21);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const s = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, transparent: true }));
  // The size on the screen, which render() keeps at any zoom.
  s.userData.pixels = [c.width / 2, c.height / 2];
  s.renderOrder = 90;
  return s;
}
// Labels with leaders, and face colors while the tolerance status is shown.
export function drawScheme(app, group, visible) {
  for (const o of group.children.splice(0)) {
    o.geometry?.dispose?.();
    o.material.map?.dispose();
    o.material.dispose();
  }
  const s = scheme(app.doc);
  if (!visible || !s.dims.length) return;
  const all = new T.Box3().setFromObject(app.model);
  const mid = all.getCenter(new V()), size = all.getSize(new V()).length();
  const placed = new Map();
  for (const d of s.dims) {
    const f = s.features.find((x) => x.id === d.a);
    if (!f || f.ref.lost) continue;
    const at = live(f), k = placed.get(f.id) || 0;
    placed.set(f.id, k + 1);
    const out = f.kind === "plane" ? at.d.clone() : at.o.clone().sub(mid).normalize();
    if (!out.lengthSq()) out.set(0.5, 1, 0.5).normalize();
    const p = at.o.clone().addScaledVector(out, size * (0.14 + 0.07 * k));
    const label = tag(dimText(app, d), d.type === "datum" ? "#1b5e20" : "#123f8c");
    label.position.copy(p);
    const leader = new T.Line(new T.BufferGeometry().setFromPoints([at.o, p]), new T.LineBasicMaterial({ color: 0x123f8c, depthTest: false }));
    leader.renderOrder = 89;
    group.add(leader, label);
  }
  if (!s.showStatus) return;
  const colors = { full: 0x2fa84f, under: 0xe7c21c, over: 0xd93025 };
  for (const mesh of app.model.children) {
    if (!mesh.isMesh || mesh.geometry.userData.surface) continue;
    for (const x of bodyFeatures(mesh)) {
      const f = s.features.find((q) => q.ref.body === app.doc.items[mesh.userData.id]?.cadId && sameFace(live(q), x));
      const o = new T.Mesh(new T.BufferGeometry().setFromPoints(x.patch.vertices), new T.MeshBasicMaterial({
        color: f ? colors[status(app.doc, f)] : colors.under, transparent: true, opacity: 0.55, side: T.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      o.renderOrder = 5;
      group.add(o);
    }
  }
}
