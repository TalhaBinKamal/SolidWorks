import {
  pickReference,
  proposeDimension,
  measureDimension,
  sameDimension,
  dimensionSvg,
  referenceSvg,
} from "../sketch/dimensions";

import { dependents, onCircle, toView } from "./drawingViews";

// Reuse sketch measurement rules in sheet coordinates (positive Y down).
// Persist only IDs on source geometry so moving or resizing a view entity
// updates its annotations, even after reopening a saved drawing.
const flip = ([x, y]) => [x, -y];
const screen = ([x, y]) => [x * 3.5, -y * 3.5];
export function sheetSketch(items, assign = false, views = false) {
  const entities = [], real = [],
    scales = new Map();
  let next = Math.max(0, ...items.map((e) => e.sheetId || 0));
  for (const e of items) {
    if (e.type === "Dimension") continue;
    const key = e.sheetId || ++next;
    if (assign) e.sheetId = key;
    const id = "s" + key;
    if (e.type === "Model View") {
      if (!views || !e.lines) continue;
      scales.set(key, e.scaleValue);
      const from = entities.length;
      e.circles.forEach((c, i) => {
        const g = { id: id + ".c" + i, cx: e.x + c.x, cy: -(e.y + c.y), r: c.r };
        if (!c.arc) return entities.push({ ...g, kind: "circle" });
        const at = (a) => [g.cx + c.r * Math.cos(a), g.cy + c.r * Math.sin(a)];
        const [[x1, y1], [x2, y2], [x3, y3]] = [c.arc[0], c.arc[1], (c.arc[0] + c.arc[1]) / 2].map(at);
        entities.push({ id: g.id, kind: "arc", x1, y1, x2, y2, x3, y3 });
      });
      [...e.lines, ...e.hidden].forEach((l, i) => {
        if (e.circles.some((c) => onCircle(c, l))) return;
        entities.push({ id: id + "." + i, kind: "line", x1: e.x + l[0], y1: -(e.y + l[1]), x2: e.x + l[2], y2: -(e.y + l[3]) });
      });
      // Behind break lines, lengths are those of the unbroken view.
      for (const g of e.breaks?.length ? entities.slice(from) : []) {
        const s = e.scaleValue, at = (x, y) => toView(e, [x, -y]).map((v) => v * s);
        if (g.kind === "circle") {
          const [cx, cy] = at(g.cx, g.cy);
          real.push({ ...g, cx, cy });
        } else if (g.kind === "line") {
          const l = e.whole?.[g.id.split(".")[1]]?.map((v) => v * s) || [...at(g.x1, g.y1), ...at(g.x2, g.y2)];
          real.push({ ...g, x1: l[0], y1: l[1], x2: l[2], y2: l[3] });
        } else real.push(g);
      }
    } else if (e.type === "Circle")
      entities.push({ id, kind: "circle", cx: e.cx, cy: -e.cy, r: e.r });
    else if (["Rectangle", "Center Rectangle"].includes(e.type))
      entities.push({
        id,
        kind: "rect",
        centered: e.type === "Center Rectangle",
        preserveDirection: true,
        x1: e.x1,
        y1: -e.y1,
        x2: e.x2,
        y2: -e.y2,
      });
    else if (e.type === "3 Point Arc")
      entities.push({
        id,
        kind: "arc",
        x1: e.p1[0],
        y1: -e.p1[1],
        x2: e.p2[0],
        y2: -e.p2[1],
        x3: e.p3[0],
        y3: -e.p3[1],
      });
    else if (e.type === "Polygon")
      entities.push({ id, kind: "polygon", points: e.points.map(flip) });
    else if (
      ["Line", "Hidden Line", "Centerline", "Straight Slot"].includes(e.type)
    ) {
      const pts = e.points || [e.p1, e.p2];
      for (let i = 1; i < pts.length; i++)
        entities.push({
          id: id + "." + i,
          kind: e.type === "Straight Slot" ? "slot" : "line",
          ...(e.type === "Straight Slot" ? { r: e.r || 8 } : {}),
          x1: pts[i - 1][0],
          y1: -pts[i - 1][1],
          x2: pts[i][0],
          y2: -pts[i][1],
        });
    }
  }
  return { entities, scales, real };
}
// The view a reference belongs to, as its number on the sheet.
export const referenceView = (sk, refs) => {
  const key = +(refs.find((r) => r.id)?.id.slice(1).split(".")[0] || 0);
  return sk.scales?.has(key) ? key : 0;
};
export function deleteSheetEntity(items, index) {
  const gone = dependents(items, items[index]);
  for (let i = items.length - 1; i >= 0; i--) if (gone.has(items[i])) items.splice(i, 1);
}
export function sheetReference(sk, p, tol) {
  const a = flip(p);
  return pickReference(sk, a, tol) || { type: "fixed", a };
}
function sheetPropose(sk, refs, p, shift) {
  if (!refs.length) return;
  if (refs.length === 2 && refs.every((r) => !r.id)) {
    // Two arbitrary sheet coordinates form a temporary measurement line.
    const [a, b] = refs.map((r) => r.a);
    const line = {
      id: "temporary",
      kind: "line",
      x1: a[0],
      y1: a[1],
      x2: b[0],
      y2: b[1],
    };
    const d = proposeDimension(
      { entities: [line] },
      [{ type: "edge", id: line.id }],
      flip(p),
      shift,
    );
    if (d) {
      d.free = line;
      d.driven = d.readOnly = true;
      d.refs = refs;
    }
    return d;
  }
  return proposeDimension(sk, refs, flip(p), shift);
}
export function sheetPick(sk, refs, p, tol, shift) {
  const ref = sheetReference(sk, p, tol);
  if (!refs.length) return { refs: [ref] };
  if (
    refs.length === 1 &&
    (ref.id || !refs[0].id || ["center", "vertex"].includes(refs[0].type)) &&
    JSON.stringify(refs[0]) !== JSON.stringify(ref)
  ) {
    if (sheetPropose(sk, [...refs, ref], p, shift))
      return { refs: [...refs, ref] };
  }
  const dimension = sheetPropose(sk, refs, p, shift);
  if (!dimension) return { refs };
  return {
    entity: { type: "Dimension", mode: "smart", ox: p[0], oy: p[1], dimension },
  };
}
export function sheetDimensionSvg(sk, e, units, selected, preview = false) {
  const d = { ...e.dimension, tx: e.ox, ty: -e.oy };
  if (d.free) sk = { entities: [d.free] };
  d.value = measureDimension(sk, d);
  if (!Number.isFinite(d.value)) return "";
  const view = referenceView(sk, d.refs || []);
  // Dimensions on a model view report the model, not the paper.
  if (view) {
    d.driven = false;
    const ids = (d.refs || []).filter((r) => r.id).map((r) => r.id);
    if (ids.length && ids.every((id) => sk.real.some((g) => g.id === id))) d.value = measureDimension({ entities: sk.real }, d);
    if (d.kind !== "angle") d.value /= sk.scales.get(view);
  }
  const factor = { IPS: 1 / 25.4, MKS: 0.001, CGS: 0.1 }[units] || 1;
  const label = e.label
    ?.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  const markup = dimensionSvg(
    sk,
    d,
    preview ? -1 : 0,
    screen,
    3.5,
    factor,
    label,
    selected ? "#1280ff" : "#1c4982",
  );
  return `<g transform="scale(${1 / 3.5})">${markup}</g>`;
}
export function sheetPreview(sk, refs, p, units, shift, tol) {
  if (!p) return "";
  const hover = sheetReference(sk, p, tol);
  const dimension = sheetPropose(sk, refs, p, shift);
  const marks = referenceSvg(
    sk,
    [hover.id ? hover : null, ...refs],
    screen,
    3.5,
  );
  const dim = dimension
    ? sheetDimensionSvg(
        sk,
        { dimension, ox: p[0], oy: p[1] },
        units,
        false,
        true,
      )
    : "";
  return `<g transform="scale(${1 / 3.5})">${marks}</g>${dim}`;
}

// Build a disposable, Y-up sketch so previewing or cancelling a dimension
// never writes IDs, dimensions or coordinates into the document.
export function sheetDimensionEdit(items, target, proposal) {
  const source = items.map((e) => ({ ...e }));
  const sk = sheetSketch(source, true);
  sk.name = "Sheet1";
  sk.dimensions = [];
  sk.relations = [];
  const indices = [];
  const onView = (e) => e.dimension.refs?.some((r) => {
    const v = source.find((x) => x.sheetId === +r.id?.slice(1).split(".")[0]);
    return v?.type === "Model View";
  });

  // Chained sheet lines store their common vertex twice. Keep the succeeding
  // segment attached when a driving length moves that vertex.
  const tails = new Map();
  for (const e of sk.entities) {
    if (e.kind !== "line") continue;
    const prev = tails.get([e.x1, e.y1].join());
    if (prev)
      sk.relations.push({
        type: "Coincident",
        a: prev,
        b: e.id,
        endA: 2,
        endB: 1,
      });
    tails.set([e.x2, e.y2].join(), e.id);
  }

  if (proposal && !proposal.dimension.free) {
    const existing = items.findIndex(
      (e) =>
        e.dimension &&
        !e.dimension.free &&
        sameDimension(e.dimension, proposal.dimension),
    );
    if (existing >= 0) {
      target = existing;
      proposal = null;
    }
  }
  if (proposal) {
    target = source.length;
    source.push({ ...proposal });
  }
  const current = source[target];
  if (!current?.dimension) return null;
  delete current.label;
  for (const [i, e] of source.entries()) {
    if (!e.dimension || onView(e) || (e.dimension.free && i !== target)) continue;
    const d = { ...e.dimension, tx: e.ox, ty: -e.oy };
    if (d.free) {
      sk.entities.push({ ...d.free });
      d.driven = d.readOnly = true;
    }
    // Earlier releases stored the value from the first placement only.
    d.value = measureDimension(sk, d);
    if (!Number.isFinite(d.value)) continue;
    indices.push(i);
    sk.dimensions.push(d);
  }
  const index = indices.indexOf(target);
  if (index < 0) return null;
  const dimension = sk.dimensions[index];
  if (!dimension.name) {
    let n = 1;
    while (sk.dimensions.some((d) => d.name === "D" + n + "@Sheet1")) n++;
    dimension.name = "D" + n + "@Sheet1";
  }
  if (proposal) current.name = dimension.name;

  function result(copy) {
    const solved = new Map(copy.entities.map((e) => [e.id, e]));
    const output = source.map((item) => {
      const e = { ...item };
      if (e.type === "Model View") return e;
      const id = "s" + e.sheetId;
      const shape = solved.get(id) || solved.get(id + ".1");
      if (!shape) return e;
      const { x1, y1, x2, y2, cx, cy, r } = shape;
      switch (shape.kind) {
        case "rect":
          Object.assign(e, { x1, y1: -y1, x2, y2: -y2 });
          break;
        case "circle":
          Object.assign(e, { cx, cy: -cy, r });
          if (/^Circle Ø[\d.]+$/.test(e.name))
            e.name = "Circle Ø" + (2 * r).toFixed(1);
          break;
        case "arc":
          Object.assign(e, {
            p1: [x1, -y1],
            p2: [x2, -y2],
            p3: [shape.x3, -shape.y3],
          });
          break;
        case "slot":
          Object.assign(e, { p1: [x1, -y1], p2: [x2, -y2], r });
          break;
        case "polygon":
          e.points = shape.points.map(flip);
          break;
        case "line":
          e.points = e.points.map((_, i) => {
            if (!i) return [x1, -y1];
            const part = solved.get(id + "." + i);
            return [part.x2, -part.y2];
          });
          break;
      }
      return e;
    });
    indices.forEach((i, j) => (output[i].dimension = copy.dimensions[j]));
    return output;
  }
  return {
    sk,
    index,
    target,
    proposed: proposal ? dimension : undefined,
    result,
  };
}
