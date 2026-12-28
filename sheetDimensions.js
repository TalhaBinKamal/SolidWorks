import {
  pickReference,
  proposeDimension,
  measureDimension,
  dimensionSvg,
  referenceSvg,
} from "./dimensions";

// Reuse sketch measurement rules in sheet coordinates (positive Y down).
// Persist only IDs on source geometry so moving or resizing a view entity
// updates its annotations, even after reopening a saved drawing.
const flip = ([x, y]) => [x, -y];
const screen = ([x, y]) => [x * 3.5, -y * 3.5];
export function sheetSketch(items, assign = false) {
  const entities = [];
  let next = Math.max(0, ...items.map((e) => e.sheetId || 0));
  for (const e of items) {
    if (e.type === "Dimension") continue;
    const key = e.sheetId || ++next;
    if (assign) e.sheetId = key;
    const id = "s" + key;
    if (e.type === "Circle")
      entities.push({ id, kind: "circle", cx: e.cx, cy: -e.cy, r: e.r });
    else if (["Rectangle", "Center Rectangle"].includes(e.type))
      entities.push({
        id,
        kind: "rect",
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
          kind: "line",
          x1: pts[i - 1][0],
          y1: -pts[i - 1][1],
          x2: pts[i][0],
          y2: -pts[i][1],
        });
    }
  }
  return { entities };
}
export function deleteSheetEntity(items, index) {
  const [removed] = items.splice(index, 1);
  if (!removed?.sheetId) return;
  for (let i = items.length - 1; i >= 0; i--) {
    if (
      items[i].dimension?.refs.some(
        (r) => r.id?.split(".")[0] === "s" + removed.sheetId,
      )
    )
      items.splice(i, 1);
  }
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
