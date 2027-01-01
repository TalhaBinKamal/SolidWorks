import * as T from "three";
import { orientations, styles, axes, fitScale, nearScale, scaleText, readScale, placeView, projectView, outlineOf, breakStyles, viewAt, midOf, toView, toSheet, toModel, attach, byId, numbered, sectionView, foldedView, cornerView, refreshViews, settleSheet } from "./drawingViews";
import { annotation, balloonShapes, modelDimensionSpots } from "./drawingSymbols";
import { sheetSketch, sheetReference, referenceView } from "./sheetDimensions";
import { resolveReference } from "../sketch/dimensions";
import { billOfMaterials, components } from "../assembly/assembly";
import { allEntities } from "./drawingSheets";
import { configList, activeConfiguration } from "../features/configurations";

// Commands of the drawing tabs that work on model views.
const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sheetDir = (angle) => [Math.cos(angle), -Math.sin(angle)];
export const sheetTools = ["Projected View", "Auxiliary View", "Section View", "Aligned Section", "Detail View", "Broken-out Section", "Break", "Crop View", "Hole Callout", "Surface Finish", "Weld Symbol", "Geometric Tolerance", "Datum Target", "Revision Symbol", "Revision Cloud"];
export const sheetPrompts = {
  "Model View": "Click on the sheet to place the view.",
  "Projected View": "Select a view to project, then click where the projected view goes. A diagonal position gives a pictorial view.",
  "Auxiliary View": "Select an edge in a view to look square to it, then place the view.",
  "Section View": "Click both ends of the cutting line across a view, then click where the section view goes. Its side sets the arrows.",
  "Aligned Section": "Click the bend of the cutting line, then the end of each leg. The view is square to the first leg. Then click where it goes.",
  "Detail View": "Click the center and then the radius of the detail circle on a view, then place the enlarged view.",
  "Broken-out Section": "Click points around the area to open on a view. Click the first point again to close the outline.",
  "Break": "Click both break lines on a view. The part between them is removed.",
  "Crop View": "Draw a circle on a view. Everything outside it is removed.",
  "Hole Callout": "Select the edge of a hole in a view, then place the callout.",
  "Surface Finish": "Click an edge to place the surface finish symbol.",
  "Weld Symbol": "Click the joint, then place the symbol.",
  "Geometric Tolerance": "Click the edge, then place the tolerance frame.",
  "Datum Target": "Click the target point, then place the symbol.",
  "Revision Symbol": "Click to place the revision symbol.",
  "Revision Cloud": "Click two opposite corners of the cloud.",
};

const views = (drw) => drw.entities.filter((e) => e.type === "Model View" && e.lines);
function nextLetter(drw) {
  const used = new Set(allEntities(drw).filter((e) => ["Section Line", "Detail View"].includes(e.type)).map((e) => e.letter));
  return [..."ABCDEFGHJKLMNPRSTUVWXYZ"].find((l) => !used.has(l)) || "AA";
}
const nextView = (drw) => { let n = 1; const all = allEntities(drw); while (all.some((e) => e.name === "Drawing View" + n)) n++; return "Drawing View" + n; };
function lastRevision(app) {
  const table = app.drw.entities.find((e) => e.table === "revision");
  return table?.rows.at(-1)?.[0] || app.doc.customProps?.Revision || "A";
}
// Build the view first, so that a failure leaves the sheet unchanged.
function addView(app, e, center, others = []) {
  const { drw } = app;
  const at = drw.entities, all = [...at, ...others, e];
  Object.assign(e, { type: "Model View", name: e.name || nextView(drw), x: center[0], y: center[1] });
  const scale = e.ownScale || (e.factor ? (byId(all, e.parent)?.scaleValue || 1) * e.factor : readScale(drw.scale));
  placeView(e, projectView(app.meshes(), e.view, app.configMeshes), scale, center);
  app.commit(() => {
    for (const o of others) at.push(o);
    numbered(at, e);
    at.push(e);
    settleSheet(at);
  });
  return e;
}
const along = (parent, angle, pt) => {
  const m = midOf(parent), d = sheetDir(angle), k = (pt[0] - m[0]) * d[0] + (pt[1] - m[1]) * d[1];
  return [m[0] + d[0] * k, m[1] + d[1] * k];
};
function reference(app, pt) {
  const sk = sheetSketch(app.drw.entities, false, true);
  const ref = sheetReference(sk, pt, app.tol);
  const view = ref.id && byId(app.drw.entities, referenceView(sk, [ref]));
  return view && { ref, view, g: resolveReference(sk, ref) };
}
function projection(parent, pt) {
  const m = midOf(parent), turn = Math.round(Math.atan2(m[1] - pt[1], pt[0] - m[0]) / (Math.PI / 4));
  const angle = (turn * Math.PI) / 4;
  return turn % 2 ? { corner: [Math.sign(Math.cos(angle)), Math.sign(Math.sin(angle))] } : { fold: angle };
}
function sectionSide(a, b, pt) {
  const n = [-(b[1] - a[1]), b[0] - a[0]], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return (pt[0] - mid[0]) * n[0] + (pt[1] - mid[1]) * n[1] > 0;
}
const clipped = (e, [x, y], r) => ({ ...e, clip: { x, y, r } });

// A drawing tool was clicked at `pt`. Returns the points still pending, or
// nothing when the tool is a plain drafting tool.
export function sheetClick(app, tool, pts, pt) {
  const { drw } = app, items = drw.entities;
  const fail = (text, keep = []) => (app.notice(text), keep);
  const first = pts[0], parentAt = (p) => items[viewAt(items, p, 3)];
  const base = (view) => ({ style: view.view.style || 0 });
  if (tool === "Model View") {
    addView(app, { ...app.pending, view: { ...app.pending.view } }, pt);
    app.finish();
    return [];
  }
  if (tool === "Projected View") {
    if (!first) return parentAt(pt) ? [pt] : fail("Select a model view to project.");
    const parent = parentAt(first);
    if (!parent) return [];
    const p = projection(parent, pt);
    if (len(pt, midOf(parent)) < 5) return fail("Click beside the view.", pts);
    addView(app, { parent: numbered(items, parent), ...p, view: { ...(p.corner ? cornerView(parent, p.corner) : foldedView(parent, p.fold)), ...base(parent) } }, p.corner ? pt : along(parent, p.fold, pt));
    return pts;
  }
  if (tool === "Auxiliary View") {
    if (!first) {
      const r = reference(app, pt);
      return r?.ref.type === "edge" ? [pt] : fail("Select a straight edge in a view.");
    }
    const r = reference(app, first);
    if (!r) return [];
    const { view: parent, g } = r;
    let fold = Math.atan2(g.b[1] - g.a[1], g.b[0] - g.a[0]) + Math.PI / 2;
    const m = midOf(parent), d = sheetDir(fold);
    if ((pt[0] - m[0]) * d[0] + (pt[1] - m[1]) * d[1] < 0) fold += Math.PI;
    addView(app, { parent: numbered(items, parent), fold, view: { ...foldedView(parent, fold), ...base(parent) } }, along(parent, fold, pt));
    return [];
  }
  if (tool === "Section View") {
    if (pts.length < 2) {
      if (!pts.length || len(first, pt) > 1) {
        const line = [...pts, pt];
        if (line.length < 2) return line;
        const mid = [(first[0] + pt[0]) / 2, (first[1] + pt[1]) / 2];
        if (!parentAt(mid)) return fail("Draw the section line across a model view.");
        return line;
      }
      return pts;
    }
    const [a, b] = pts, parent = parentAt([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    const flip = sectionSide(a, b, pt), cut = sectionView(parent, a, b, flip), letter = nextLetter(drw);
    const line = attach({ type: "Section Line", name: `Section ${letter}-${letter}`, letter, p1: a, p2: b, flip }, parent, items);
    numbered(items, line);
    addView(app, { name: `Section View ${letter}-${letter}`, caption: `SECTION ${letter}-${letter}`, parent: parent.sheetId, source: line.sheetId, fold: cut.angle, flip, view: { ...cut.view, ...base(parent) } }, along(parent, cut.angle, pt), [line]);
    return [];
  }
  if (tool === "Aligned Section") {
    if (!first) return parentAt(pt) ? [pt] : fail("Click the bend of the section line on a model view.");
    if (pts.length < 3) return len(first, pt) > 1 ? [...pts, pt] : pts;
    const [bend, a, b] = pts, parent = parentAt(bend);
    const flip = sectionSide(a, bend, pt), cut = sectionView(parent, a, b, flip, bend), letter = nextLetter(drw);
    const line = attach({ type: "Section Line", name: `Section ${letter}-${letter}`, letter, p1: a, p2: b, bend, flip }, parent, items);
    numbered(items, line);
    addView(app, { name: `Section View ${letter}-${letter}`, caption: `SECTION ${letter}-${letter}`, parent: parent.sheetId, source: line.sheetId, fold: cut.angle, flip, view: { ...cut.view, ...base(parent) } }, along(parent, cut.angle, pt), [line]);
    return [];
  }
  if (tool === "Detail View" || tool === "Crop View") {
    if (!first) return parentAt(pt) ? [pt] : fail("Click inside a model view.");
    const parent = parentAt(first);
    if (pts.length === 1) {
      const r = len(first, pt);
      if (r < 1) return pts;
      if (tool === "Detail View") return [...pts, pt];
      const c = toView(parent, first), e = clipped(parent, c, r / parent.scaleValue);
      placeView(e, projectView(app.meshes(), parent.view, app.configMeshes), parent.scaleValue, first);
      app.commit(() => { Object.assign(parent, e); refreshViews(drw, app.meshes(), app.configMeshes); });
      return [];
    }
    const r = len(first, pts[1]), letter = nextLetter(drw);
    const circle = attach({ type: "Detail View", name: `Detail ${letter}`, letter, cx: first[0], cy: first[1], r }, parent, items);
    numbered(items, circle);
    const [x, y] = toView(parent, first);
    addView(app, { name: `Detail View ${letter}`, caption: `DETAIL ${letter}`, parent: parent.sheetId, source: circle.sheetId, factor: 2, clip: { x, y, r: r / parent.scaleValue }, view: { ...parent.view } }, pt, [circle]);
    return [];
  }
  if (tool === "Broken-out Section") {
    const view = parentAt(first || pt);
    if (!view) return fail("Start the outline on a model view.");
    if (!first && view.view.cut) return fail("Select a view that is not a section view.");
    if (pts.length < 3 || len(first, pt) > Math.max(app.tol * 1.5, 2)) return pts.length && len(pts.at(-1), pt) < 0.5 ? pts : [...pts, pt];
    const outline = pts.map((p) => toView(view, p)), { z } = axes(view.view);
    const box = new T.Box3();
    for (const m of app.meshes()) box.union(new T.Box3().setFromObject(m));
    const s = box.getSize(new T.Vector3()), deep = Math.abs(s.x * z.x) + Math.abs(s.y * z.y) + Math.abs(s.z * z.z), f = app.unit.factor;
    app.panel("Broken-out Section", [{ title: "Depth", fields: { depth: depthField(app, deep / 2) } }], (v) => {
      const next = { ...view.view, broken: [...(view.view.broken || []), { outline, depth: v.depth / f }] };
      changeView(app, view, { view: next });
    }, { icon: "Broken-out Section", info: "The depth is measured from the front of the model in this view. Half the depth cuts through the middle." });
    return [];
  }
  if (tool === "Break") {
    if (!first) return parentAt(pt) ? [pt] : fail("Click inside a model view.");
    const view = parentAt(first), { axis, gap, style } = app.pending;
    const [a, b] = [toView(view, first)[axis], toView(view, pt)[axis]].sort((m, n) => m - n);
    if (b - a < 1e-3) return pts;
    if ((view.breaks || []).some((k) => k.axis === axis && a < k.b && b > k.a)) return fail("Breaks cannot overlap.");
    if (changeView(app, view, { breaks: [...(view.breaks || []), { axis, a, b, gap, style }] })) app.finish();
    return [];
  }
  if (tool === "Hole Callout") {
    if (!first) return holeAt(items, pt, app.tol) ? [pt] : fail("Select the edge of a hole seen square on.");
    const { view, circle } = holeAt(items, first, app.tol);
    const c = [view.x + circle.x, view.y + circle.y], d = [pt[0] - c[0], pt[1] - c[1]], m = Math.hypot(...d) || 1;
    app.add({ type: tool, name: "Hole Callout", auto: true, text: holeText(app, view, circle), lx: c[0] + (d[0] / m) * circle.r, ly: c[1] + (d[1] / m) * circle.r, x: pt[0], y: pt[1] });
    return [];
  }
  if (tool === "Centerline") {
    const now = reference(app, pt);
    if (!first) return now?.ref.type === "edge" ? [pt] : null;
    const a = pts.length === 1 && reference(app, first);
    if (!a || a.ref.type !== "edge" || now?.ref.type !== "edge" || a.view !== now.view || a.ref.id === now.ref.id) return null;
    const u = [a.g.b[0] - a.g.a[0], a.g.b[1] - a.g.a[1]], m = Math.hypot(...u), d = [u[0] / m, u[1] / m];
    const v = [now.g.b[0] - now.g.a[0], now.g.b[1] - now.g.a[1]];
    if (Math.abs(d[0] * v[1] - d[1] * v[0]) > 1e-3 * Math.hypot(...v)) return null;
    const t = [a.g.a, a.g.b, now.g.a, now.g.b].map((p) => p[0] * d[0] + p[1] * d[1]);
    const off = (p) => -p[0] * d[1] + p[1] * d[0], h = (off(a.g.a) + off(now.g.a)) / 2;
    const at = (k) => [k * d[0] - h * d[1], -(k * d[1] + h * d[0])];
    app.add(attach({ type: "Centerline", name: "Centerline", points: [at(Math.min(...t) - 3), at(Math.max(...t) + 3)] }, a.view, items));
    return [];
  }
  if (tool === "Center Mark") {
    const hit = circleAt(items, pt, app.tol);
    if (!hit) return null;
    const { view, circle } = hit;
    app.add(attach({ type: "Center Mark", name: "Center Mark", x: view.x + circle.x, y: view.y + circle.y, size: circle.r + 3, scaled: true }, view, items));
    return [];
  }
  const kind = annotation[tool];
  if (!kind) return null;
  if ((kind.leader || kind.box) && !first) return [pt];
  const defaults = {
    "Geometric Tolerance": { symbol: 9, diameter: true, tolerance: "0.1", primary: "A" },
    "Datum Target": { letter: "A" + (1 + items.filter((e) => e.type === tool).length) },
    "Revision Symbol": { letter: lastRevision(app) },
  }[tool];
  const spot = tool === "Revision Cloud" ? { p1: first, p2: pt } : { x: pt[0], y: pt[1], ...(first ? { lx: first[0], ly: first[1] } : {}) };
  const e = { type: tool, name: tool, ...defaults, ...spot };
  app.add(e);
  editAnnotation(app, e);
  return [];
}
function circleAt(items, pt, tol, hole) {
  let best, score = Math.max(tol, 1.5);
  for (const view of items) {
    if (view.type !== "Model View" || !view.lines) continue;
    for (const circle of view.circles) {
      if (hole && !circle.hole) continue;
      const d = len(pt, [view.x + circle.x, view.y + circle.y]), gap = Math.min(Math.abs(d - circle.r), d);
      if (gap < score) [best, score] = [{ view, circle }, gap];
    }
  }
  return best;
}
const holeAt = (items, pt, tol) => circleAt(items, pt, tol, true);
// Diameter and depth of a hole, with the larger steps on the same center.
function holeText(app, view, circle) {
  const unit = app.unit, size = (v) => +((v / view.scaleValue) * unit.factor).toFixed(unit.factor === 1 ? 2 : 3);
  const same = (a, b) => len([a.x, a.y], [b.x, b.y]) < 0.02;
  const steps = view.circles.filter((c) => c.hole && !c.arc && same(c, circle)).sort((a, b) => a.r - b.r);
  if (!steps.length) return "⌀" + size(circle.r * 2);
  const core = steps[0];
  const alike = view.circles.filter((c) => c.hole && Math.abs(c.r - core.r) < 1e-3 && c.through === core.through && c.depth === core.depth && !view.circles.some((o) => o.hole && o.r < c.r - 1e-3 && same(o, c)));
  const depth = (c) => +(c.depth * unit.factor).toFixed(unit.factor === 1 ? 2 : 3);
  return [(alike.length > 1 ? alike.length + "X " : "") + "⌀" + size(core.r * 2) + (core.through ? " THRU" : " ↧" + depth(core)),
    ...steps.slice(1).map((c) => `⌴ ⌀${size(c.r * 2)} ↧${depth(c)}`)].join("\n");
}

const depthField = (app, value, label = "Depth") => ({ label: `${label} (${app.unit.len})`, value: +(value * app.unit.factor).toPrecision(6), min: 1e-4, max: 1e5 });
// Try the change first, so that a failure leaves the view as it was.
function changeView(app, view, change) {
  try {
    const e = { ...view, ...change };
    placeView(e, projectView(app.meshes(), e.view, app.configMeshes), view.scaleValue, midOf(view));
    app.commit(() => { Object.assign(view, change); refreshViews(app.drw, app.meshes(), app.configMeshes); });
    return true;
  } catch (error) {
    app.notice(error.message);
  }
}
export function breakTool(app) {
  app.panel("Break", [{ title: "Broken View Settings", fields: {
    axis: { label: "Cut direction", options: ["Add vertical break lines", "Add horizontal break lines"], value: 0 },
    gap: { label: "Gap size (mm on the sheet)", value: 10, min: 0.5, max: 100 },
    style: { label: "Break line style", options: breakStyles, value: 2 },
  } }], (v) => app.start("Break", v), { icon: "Break", info: "Press OK, then click the two break lines on a view." });
}

// Another position of an assembly, drawn over a view in phantom lines. Each
// position is a configuration, either an existing one or one made here.
export function alternatePosition(app, selected) {
  const view = selected?.lines ? selected : views(app.drw)[0];
  if (!view) throw Error("Insert a model view first.");
  if (view.view.cut || view.clip || view.breaks?.length) throw Error("Select a view that is not a section, crop or broken view.");
  const parts = components(app.doc).filter((c) => c.items.some((f) => !f.hidden));
  if (parts.length < 2) throw Error("Alternate Position needs an assembly with more than one component.");
  const current = activeConfiguration(app.doc), list = configList(app.doc).map((c) => c.name);
  const old = list.filter((n) => n !== current && !view.view.alternates?.some((a) => a.config === n));
  let n = 1;
  while (list.includes("AltPosition" + n)) n++;
  const f = app.unit.factor, move = (label) => ({ label: `${label} (${app.unit.len})`, value: 0, min: -1e5, max: 1e5 });
  const turn = (label) => ({ label, value: 0, min: -360, max: 360 });
  app.panel("Alternate Position View", [
    { title: "Configuration", fields: {
      kind: { label: "Use", options: ["New configuration", ...old], value: 0 },
      name: { label: "New name", value: "AltPosition" + n },
    } },
    { title: "Move Component", fields: {
      part: { label: "Component", options: parts.map((c) => c.name), value: Math.max(0, parts.findIndex((c) => !c.items[0].fixed)) },
      x: move("Delta X"), y: move("Delta Y"), z: move("Delta Z"), rx: turn("Rotate about X (°)"), ry: turn("Rotate about Y (°)"), rz: turn("Rotate about Z (°)"),
    } },
  ], (v) => {
    const config = v.kind ? old[v.kind - 1] : v.name.trim();
    try {
      if (!v.kind) app.newPosition(config, parts[v.part].items, [v.x / f, v.y / f, v.z / f], [v.rx, v.ry, v.rz]);
      changeView(app, view, { view: { ...view.view, alternates: [...(view.view.alternates || []), { config }] } });
    } catch (error) {
      app.notice(error.message);
    }
  }, { icon: "Alternate Position View", info: `Shows another position over ${view.name} in phantom lines. Move one component here and its mates carry the others, or use a configuration that you saved.` });
}

export function sheetPreviewView(app, tool, pts, cur) {
  if (!cur) return "";
  const items = app.drw.entities, dash = 'fill="rgba(18,128,255,.06)" stroke="#1280ff" stroke-width="0.4" stroke-dasharray="3 2"';
  const box = ([x, y], w, h) => `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" ${dash}/>`;
  const line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#1280ff" stroke-width="0.4"/>`;
  if (tool === "Model View") return box(cur, 60, 45);
  if (!pts.length) return "";
  if (tool === "Broken-out Section") {
    const all = [...pts, cur];
    return all.length < 3 ? line(pts[0], cur) : `<polygon points="${outlineOf(all).map((p) => p.join()).join(" ")}" ${dash}/><circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="1.5" ${dash}/>`;
  }
  const parent = items[viewAt(items, pts[0], 3)];
  if (tool === "Projected View" && parent) {
    const p = projection(parent, cur), c = p.corner ? cur : along(parent, p.fold, cur);
    return box(c, parent.w, parent.h) + line(midOf(parent), c);
  }
  if (tool === "Break" && parent) {
    const k = app.pending?.axis, cut = (p) => (k ? line([parent.x - 3, p[1]], [parent.x + parent.w + 3, p[1]]) : line([p[0], parent.y - 3], [p[0], parent.y + parent.h + 3]));
    return cut(pts[0]) + cut(cur);
  }
  if (tool === "Auxiliary View") return line(pts[0], cur) + box(cur, 40, 30);
  if (tool === "Section View" && pts.length === 2) return line(pts[0], pts[1]) + box(cur, 50, 40);
  if (tool === "Aligned Section") return pts.slice(1).map((p) => line(pts[0], p)).join("") + (pts.length === 3 ? box(cur, 50, 40) : line(pts[0], cur));
  if (tool === "Detail View" && pts.length === 2) {
    const r = len(pts[0], pts[1]);
    return `<circle cx="${pts[0][0]}" cy="${pts[0][1]}" r="${r}" ${dash}/><circle cx="${cur[0]}" cy="${cur[1]}" r="${2 * r}" ${dash}/>`;
  }
  if (tool === "Revision Cloud") return box([(pts[0][0] + cur[0]) / 2, (pts[0][1] + cur[1]) / 2], Math.abs(cur[0] - pts[0][0]), Math.abs(cur[1] - pts[0][1]));
  return annotation[tool]?.leader ? line(pts[0], cur) : "";
}

export function editAnnotation(app, e) {
  const kind = annotation[e.type];
  app.panel(e.type, [{ title: e.type, fields: kind.fields(e) }], (v) => app.commit(() => {
    if (e.type === "Hole Callout" && v.text !== e.text) e.auto = false;
    kind.apply ? kind.apply(e, v) : Object.assign(e, v);
  }), { icon: e.type === "Table" ? "General Table" : e.type });
}
const scaleField = (e, drw) => ({
  own: { label: "Scale", options: ["Use Sheet Scale", "Use Custom Scale"], value: e.ownScale ? 1 : 0 },
  scale: { label: "Custom Scale", value: e.ownScale ? scaleText(e.ownScale) : drw.scale || "1:1" },
});
const styleField = (e) => ({ style: { label: "Display Style", options: styles, value: e.view?.style || 0 } });
export function editView(app, e) {
  const names = Object.keys(orientations), derived = e.parent != null;
  const now = names.findIndex((n) => JSON.stringify(orientations[n]) === JSON.stringify([e.view.to, e.view.up]));
  const detail = byId(app.drw.entities, e.source)?.type === "Detail View";
  const groups = [
    ...(derived ? [] : [{ title: "Orientation", fields: { orientation: { label: "Standard View", options: names, value: Math.max(0, now) } } }]),
    { title: "Display Style", fields: styleField(e) },
    { title: "Scale", fields: detail ? { factor: { label: "Times the Parent View", value: e.factor, min: 0.1, max: 20, step: 0.5 } } : scaleField(e, app.drw) },
    { title: "View", fields: {
      name: { label: "Name", value: e.name }, caption: { label: "Label", value: e.caption || "" },
      ...(e.fold != null ? { free: { type: "checkbox", label: "Break alignment", value: !!e.free } } : {}),
      ...(e.flip != null ? { flip: { type: "checkbox", label: "Flip section direction", value: !!e.flip } } : {}),
      ...Object.fromEntries((e.view.broken || []).flatMap((b, i) => [["depth" + i, depthField(app, b.depth, "Broken-out depth " + (i + 1))], ["fill" + i, { type: "checkbox", label: "Remove broken-out section " + (i + 1), value: false }]])),
      ...Object.fromEntries((e.view.alternates || []).map((a, i) => ["alt" + i, { type: "checkbox", label: "Remove alternate position " + a.config, value: false }])),
      ...(e.breaks?.length ? { unbreak: { type: "checkbox", label: "Un-break view", value: false }, breakGap: { label: "Break gap (mm)", value: e.breaks[0].gap, min: 0.5, max: 100 }, breakStyle: { label: "Break line style", options: breakStyles, value: e.breaks[0].style } } : {}),
      ...(e.clip && !detail ? { uncrop: { type: "checkbox", label: "Remove crop", value: false } } : {}),
    } },
  ];
  app.panel(e.name, groups, (v) => app.commit(() => {
    if (v.orientation != null) [e.view.to, e.view.up] = orientations[names[v.orientation]];
    e.view = { ...e.view, style: v.style };
    if (e.view.broken) {
      e.view.broken = e.view.broken.map((b, i) => ({ ...b, depth: v["depth" + i] / app.unit.factor })).filter((_, i) => !v["fill" + i]);
      if (!e.view.broken.length) delete e.view.broken;
    }
    if (e.view.alternates) {
      e.view.alternates = e.view.alternates.filter((_, i) => !v["alt" + i]);
      if (!e.view.alternates.length) delete e.view.alternates;
    }
    if (v.unbreak) delete e.breaks;
    else if (e.breaks) e.breaks = e.breaks.map((b) => ({ ...b, gap: v.breakGap, style: v.breakStyle }));
    if (detail) e.factor = v.factor;
    else e.ownScale = v.own ? readScale(v.scale) : undefined;
    Object.assign(e, { name: v.name, caption: v.caption, free: v.free || undefined });
    if (v.flip != null && v.flip !== !!e.flip) {
      e.flip = v.flip;
      byId(app.drw.entities, e.source).flip = v.flip;
      e.fold += Math.PI;
      const [x, y] = midOf(e), m = midOf(byId(app.drw.entities, e.parent));
      e.x += 2 * (m[0] - x);
      e.y += 2 * (m[1] - y);
    }
    if (v.uncrop) {
      const m = midOf(e);
      delete e.clip;
      delete e.round;
      placeView(e, projectView(app.meshes(), e.view, app.configMeshes), e.scaleValue, m);
    }
    refreshViews(app.drw, app.meshes(), app.configMeshes);
  }), { icon: "Model View" });
}

export function modelView(app) {
  const names = Object.keys(orientations);
  app.panel("Model View", [
    { title: "Orientation", fields: { orientation: { label: "Standard View", options: names, value: 0 } } },
    { title: "Display Style", fields: styleField({}) },
    { title: "Scale", fields: scaleField({}, app.drw) },
  ], (v) => {
    const [to, up] = orientations[names[v.orientation]];
    app.start("Model View", { label: names[v.orientation].toUpperCase() + " VIEW", ownScale: v.own ? readScale(v.scale) : undefined, view: { to, up, style: v.style } });
  }, { icon: "Model View" });
}
export function standardViews(app) {
  const { drw } = app, meshes = app.meshes(), box = new T.Box3(), fmt = app.format;
  for (const m of meshes) box.union(new T.Box3().setFromObject(m));
  const s = box.getSize(new T.Vector3());
  const room = [fmt.w - 70, fmt.h - 95];
  const scale = views(drw).length ? readScale(drw.scale) : fitScale(s, room[0] * 0.7, room[1] * 0.8);
  const list = ["Front", "Top", "Right"].map((n) => {
    const [to, up] = orientations[n];
    return [n, placeView({ type: "Model View", view: { to, up, style: 0 } }, projectView(meshes, { to, up, style: 0 }), scale, [0, 0])];
  });
  const gx = Math.min(40, (room[0] - (s.x + s.z) * scale) / 3), gy = Math.min(35, (room[1] - (s.y + s.z) * scale) / 2);
  const x = 30 + gx / 2 + (s.x * scale) / 2, y = fmt.h - 65 - Math.max(0, gy / 3) - (s.y * scale) / 2;
  const at = { Front: [x, y], Top: [x, y - ((s.y + s.z) * scale) / 2 - Math.max(8, gy)], Right: [x + ((s.x + s.z) * scale) / 2 + Math.max(8, gx), y] };
  app.commit(() => {
    if (!views(drw).length) drw.scale = scaleText(scale);
    let front;
    for (const [n, e] of list) {
      Object.assign(e, { name: nextView(drw), label: n.toUpperCase() + " VIEW", x: at[n][0] + e.x, y: at[n][1] + e.y });
      numbered(drw.entities, e);
      if (n === "Front") front = e;
      else Object.assign(e, { parent: front.sheetId, fold: n === "Top" ? Math.PI / 2 : 0 });
      drw.entities.push(e);
    }
  });
}

export function modelItems(app) {
  const { drw, doc } = app, done = new Set(drw.entities.filter((e) => e.type === "Model Dimension").map((e) => e.item + ":" + e.index));
  const add = [];
  if (!views(drw).length) throw Error("Insert a model view first.");
  for (const view of views(drw)) {
    if (view.source) continue;
    for (const s of modelDimensionSpots(doc, view)) {
      const key = s.item + ":" + s.index;
      if (done.has(key)) continue;
      done.add(key);
      add.push([view, { type: "Model Dimension", name: doc.items[s.item].dimensions[s.index].name || "Model dimension", ...s }]);
    }
  }
  if (!add.length) throw Error("No sketch dimensions are left to insert in these views.");
  app.commit(() => add.forEach(([view, e]) => { e.on = numbered(drw.entities, view); drw.entities.push(e); }));
  app.notice(`Inserted ${add.length} dimension${add.length > 1 ? "s" : ""} from the model. They follow the model when it changes.`);
}

export function bomRows(doc) {
  const rows = billOfMaterials(doc);
  return rows.map((r, i) => [String(i + 1), r.number || (rows.length === 1 && doc.customProps?.PartNo) || "", r.description || r.name, String(r.qty)]);
}
// The item number of the component under a point of a view.
export function itemAt(app, pt) {
  const view = app.drw.entities[viewAt(app.drw.entities, pt, 2)];
  if (!view?.view) return 0;
  const { z } = axes(view.view), from = toModel(view, pt).addScaledVector(z, 1e5);
  const hit = new T.Raycaster(from, z.clone().negate()).intersectObjects(app.meshes(), false)[0];
  return hit ? rowOf(app, hit.object) : 0;
}
const rowOf = (app, mesh) => billOfMaterials(app.doc).findIndex((r) => r.items.includes(app.doc.items[mesh.userData.id])) + 1;
export function autoBalloon(app, selected) {
  const view = selected?.lines ? selected : views(app.drw)[0];
  if (!view) throw Error("Insert a model view first.");
  app.panel("Auto Balloon", [{ title: "Balloon Layout", fields: {
    pattern: { label: "Pattern", options: ["Square", "Circular", "Top", "Bottom", "Left", "Right"], value: 0 },
  } }, { title: "Balloon Settings", fields: { shape: { label: "Style", options: balloonShapes, value: 0 } } }], (v) => {
    const { x, y } = axes(view.view), mid = new T.Vector3(...view.mid), found = new Map();
    for (const m of app.meshes()) {
      const n = rowOf(app, m);
      if (!n || found.has(n)) continue;
      // A point of this component that is not covered by another one.
      const p = m.geometry.attributes.position, c = new T.Box3().setFromObject(m).getCenter(new T.Vector3());
      const spots = [c, ...Array.from({ length: Math.min(40, p.count) }, (_, i) => new T.Vector3().fromBufferAttribute(p, Math.floor((i * p.count) / Math.min(40, p.count))).lerp(c, 0.1))];
      const at = spots.map((q) => { q = q.clone().sub(mid); return toSheet(view, [q.dot(x), q.dot(y)]); });
      found.set(n, at.find((q) => itemAt(app, q) === n) || at[0]);
    }
    const c = [view.x + view.w / 2, view.y + view.h / 2], rx = view.w / 2 + 14, ry = view.h / 2 + 14;
    const list = [...found].sort((a, b) => a[0] - b[0]);
    const spread = (i, n, size) => (n === 1 ? 0 : -size + (2 * size * i) / (n - 1));
    if (v.pattern < 2) list.sort((a, b) => Math.atan2(a[1][1] - c[1], a[1][0] - c[0]) - Math.atan2(b[1][1] - c[1], b[1][0] - c[0]));
    const place = ([, t], i, n) => {
      if (v.pattern === 2 || v.pattern === 3) return [c[0] + spread(i, n, Math.max(rx - 14, n * 6.5)), c[1] + (v.pattern === 2 ? -ry : ry)];
      if (v.pattern > 3) return [c[0] + (v.pattern === 4 ? -rx : rx), c[1] + spread(i, n, Math.max(ry - 14, n * 6.5))];
      const a = n > 2 ? -Math.PI + (2 * Math.PI * (i + 0.5)) / n : Math.atan2(t[1] - c[1], t[0] - c[0] || 1), u = Math.cos(a), w = Math.sin(a);
      const k = v.pattern ? Math.hypot(rx, ry) * 0.85 : Math.min(rx / (Math.abs(u) || 1e-9), ry / (Math.abs(w) || 1e-9));
      return [c[0] + u * k, c[1] + w * k];
    };
    app.commit(() => list.forEach((row, i) => {
      const [cx, cy] = place(row, i, list.length), [num, [tx, ty]] = row;
      app.drw.entities.push(attach({ type: "Balloon", name: "Balloon " + num, num, shape: v.shape, tx, ty, cx, cy, linked: true }, view, app.drw.entities));
    }));
  }, { icon: "Auto Balloon" });
}

// Tables stack down the right edge of the sheet.
export const tableAt = (app, width) => ({
  x: app.format.w - 11 - width,
  y: Math.max(11, ...app.drw.entities.filter((e) => ["BOM Table", "Table"].includes(e.type)).map((e) => e.y + (e.rows.length + (e.title ? 2 : 1)) * 6.5)),
});
export function sheetTable(app, name, selected) {
  const { drw } = app;
  const push = (e) => app.commit(() => drw.entities.push(e));
  if (name === "Revision Table") {
    const old = drw.entities.find((e) => e.table === "revision");
    const date = new Date().toISOString().slice(0, 10);
    const next = (l) => (l ? String.fromCharCode(l.charCodeAt(0) + 1) : "A");
    return app.panel(old ? "Add Revision" : "Revision Table", [{ title: "Revision", fields: {
      rev: { label: "Revision", value: old ? next(old.rows.at(-1)?.[0]) : app.doc.customProps?.Revision || "A" },
      text: { label: "Description", value: old ? "" : "INITIAL RELEASE" }, date: { label: "Date", value: date }, by: { label: "Approved", value: "" },
    } }], (v) => app.commit(() => {
      const row = [v.rev, v.text, v.date, v.by];
      if (old) old.rows.push(row);
      else drw.entities.push({ type: "Table", table: "revision", name, title: "REVISIONS", head: ["REV.", "DESCRIPTION", "DATE", "APPROVED"], widths: [12, 58, 24, 24], rows: [row], ...tableAt(app, 118) });
      app.doc.customProps = { ...app.doc.customProps, Revision: v.rev };
    }), { icon: name });
  }
  if (name === "General Table")
    return app.panel(name, [{ title: "Table Size", fields: { columns: { label: "Columns", value: 3, min: 1, max: 10, step: 1 }, rows: { label: "Rows", value: 3, min: 1, max: 40, step: 1 } } }], (v) => {
      const columns = Math.round(v.columns);
      push({ type: "Table", name, head: Array.from({ length: columns }, (_, i) => String.fromCharCode(65 + i)), widths: Array(columns).fill(28), rows: Array.from({ length: Math.round(v.rows) }, () => Array(columns).fill("")), ...tableAt(app, columns * 28) });
    }, { icon: name });
  // Hole Table, measured from the lower left corner of the view.
  const view = selected?.lines ? selected : views(drw).find((e) => e.circles.some((c) => c.hole && !c.arc));
  const holes = view?.circles.filter((c) => c.hole && !c.arc && !view.circles.some((o) => o.hole && o.r < c.r - 1e-3 && len([o.x, o.y], [c.x, c.y]) < 0.02));
  if (!holes?.length) throw Error("Select a view that shows holes square on.");
  const s = view.scaleValue, unit = app.unit, num = (v) => ((v / s) * unit.factor).toFixed(2);
  const sizes = [...new Set(holes.map((c) => holeText(app, view, c).replace(/^\d+X /, "")))];
  const groups = sizes.map((t, i) => holes.filter((c) => holeText(app, view, c).replace(/^\d+X /, "") === t).sort((a, b) => a.x - b.x || b.y - a.y).map((c, j) => [String.fromCharCode(65 + i) + (j + 1), c, t]));
  app.commit(() => {
    numbered(drw.entities, view);
    for (const [tag, c] of groups.flat()) drw.entities.push(attach({ type: "Note", name: "Hole tag " + tag, text: tag, fontSize: 3.5, x: view.x + c.x + c.r * 0.75 + 1, y: view.y + c.y - c.r * 0.75 - 1 }, view, drw.entities));
    drw.entities.push({ type: "Table", table: "hole", name, head: ["TAG", "X LOC", "Y LOC", "SIZE"], widths: [14, 22, 22, 50], rows: groups.flat().map(([tag, c, t]) => [tag, num(c.x), num(view.h - c.y), t.replaceAll("\n", " ")]), ...tableAt(app, 108) });
  });
}

// Everything that reads the model is brought up to date with it.
// Drawings from earlier versions hold pictures of the model. Each becomes a
// real view in the same place, at the nearest standard scale.
function convertPictures(app) {
  const items = app.drw.entities, meshes = app.meshes();
  const old = items.filter((e) => e.type === "Model View" && e.img && !e.view && /^(TOP|FRONT|RIGHT) VIEW/i.test(e.name || e.label || ""));
  if (!old.length || !meshes.length) return;
  const box = new T.Box3();
  for (const m of meshes) box.union(new T.Box3().setFromObject(m));
  const s = box.getSize(new T.Vector3());
  const pixels = Math.min(500 / Math.max(s.x, s.z, 1), 320 / Math.max(s.y, s.z, 1));
  const fresh = !items.some((e) => e.type === "Model View" && e.view);
  const scale = nearScale((pixels * old[0].w) / 640);
  if (fresh) app.drw.scale = scaleText(scale);
  for (const e of old) {
    const name = /^(top|front|right)/i.exec(e.name || e.label)[0].toLowerCase(), key = name[0].toUpperCase() + name.slice(1);
    const [to, up] = orientations[key], center = [e.x + e.w / 2, e.y + e.h / 2];
    const own = nearScale((pixels * e.w) / 640);
    Object.assign(e, { view: { to, up, style: 0 }, name: nextView(app.drw) }, own === readScale(app.drw.scale) ? {} : { ownScale: own });
    placeView(e, projectView(meshes, e.view), own, center);
    numbered(items, e);
  }
}

export function refreshSheet(app) {
  convertPictures(app);
  const problems = refreshViews(app.drw, app.meshes(), app.configMeshes), items = app.drw.entities;
  for (const e of items) {
    if (e.type === "BOM Table" && e.linked) e.rows = bomRows(app.doc);
    if (e.type === "Hole Callout" && e.auto) {
      const view = byId(items, e.on), hit = view?.lines && holeAt([view], [e.lx, e.ly], 2 + view.scaleValue * 3);
      if (!hit) continue;
      const c = [view.x + hit.circle.x, view.y + hit.circle.y], d = [e.x - c[0], e.y - c[1]], m = Math.hypot(...d) || 1;
      Object.assign(e, { text: holeText(app, view, hit.circle), lx: c[0] + (d[0] / m) * hit.circle.r, ly: c[1] + (d[1] / m) * hit.circle.r });
      e.at = attach({ ...e }, view, items).at;
    }
  }
  return problems;
}

// Trim a line back to the nearest entities that cross it, or a circle to an
// arc. Returns what is left, or nothing to remove the whole entity.
export function trimmed(items, index, pt) {
  const e = items[index], hits = [];
  const segments = items.flatMap((o, i) => (i === index ? [] : edges(o)));
  const rounds = items.filter((o, i) => i !== index && o.type === "Circle");
  if (["Line", "Hidden Line", "Centerline"].includes(e.type) && e.points.length === 2) {
    const [a, b] = e.points, d = [b[0] - a[0], b[1] - a[1]], L = d[0] ** 2 + d[1] ** 2;
    for (const [p, q] of segments) {
      const v = [q[0] - p[0], q[1] - p[1]], D = d[0] * v[1] - d[1] * v[0];
      if (Math.abs(D) < 1e-9) continue;
      const w = [p[0] - a[0], p[1] - a[1]], t = (w[0] * v[1] - w[1] * v[0]) / D, u = (w[0] * d[1] - w[1] * d[0]) / D;
      if (u >= -1e-6 && u <= 1 + 1e-6) hits.push(t);
    }
    for (const c of rounds) hits.push(...crossings(a, b, c));
    const at = ((pt[0] - a[0]) * d[0] + (pt[1] - a[1]) * d[1]) / L, inside = hits.filter((t) => t > 1e-6 && t < 1 - 1e-6);
    const lo = Math.max(...inside.filter((t) => t <= at)), hi = Math.min(...inside.filter((t) => t > at));
    const p = (t) => [a[0] + d[0] * t, a[1] + d[1] * t], out = [];
    if (Number.isFinite(lo)) out.push({ ...e, points: [a, p(lo)] });
    if (Number.isFinite(hi)) out.push({ ...e, points: [p(hi), b], ...(out.length ? { sheetId: undefined, name: e.name + "b" } : {}) });
    return out;
  }
  if (e.type === "Circle") {
    for (const [p, q] of segments) hits.push(...crossings(p, q, e).filter((t) => t >= 0 && t <= 1).map((t) => Math.atan2(p[1] + (q[1] - p[1]) * t - e.cy, p[0] + (q[0] - p[0]) * t - e.cx)));
    if (hits.length < 2) return [];
    const at = Math.atan2(pt[1] - e.cy, pt[0] - e.cx), turn = (a) => ((a - at) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    hits.sort((a, b) => turn(a) - turn(b));
    const from = hits[0], span = turn(hits.at(-1)) - turn(from), p = (a) => [e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)];
    return [{ type: "3 Point Arc", name: e.name.replace("Circle", "Arc"), p1: p(from), p2: p(from + span), p3: p(from + span / 2) }];
  }
  return [];
}
function crossings(a, b, c) {
  const d = [b[0] - a[0], b[1] - a[1]], f = [a[0] - c.cx, a[1] - c.cy];
  const A = d[0] ** 2 + d[1] ** 2, B = 2 * (f[0] * d[0] + f[1] * d[1]), D = B * B - 4 * A * (f[0] ** 2 + f[1] ** 2 - c.r ** 2);
  return D < 0 ? [] : [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)];
}
function edges(e) {
  if (e.points) return e.points.slice(1).map((p, i) => [e.points[i], p]).concat(e.type === "Polygon" ? [[e.points.at(-1), e.points[0]]] : []);
  if (e.x1 != null) return [[[e.x1, e.y1], [e.x2, e.y1]], [[e.x2, e.y1], [e.x2, e.y2]], [[e.x2, e.y2], [e.x1, e.y2]], [[e.x1, e.y2], [e.x1, e.y1]]];
  if (e.type === "Model View" && e.lines) return [...e.lines, ...e.hidden].map((l) => [[e.x + l[0], e.y + l[1]], [e.x + l[2], e.y + l[3]]]);
  return [];
}
