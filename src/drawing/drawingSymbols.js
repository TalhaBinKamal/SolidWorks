import * as T from "three";
import { dimensionSvg } from "../sketch/dimensions";
import { profileFrame } from "../features/extrusion";
import { axes, byId, toSheet } from "./drawingViews";

// Drawing annotations: how each one looks, what can be edited, and where it
// can be picked. Sizes are in millimetres on the sheet.
const esc = (s) => String(s ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
const line = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
const text = (x, y, s, size = 3.5, anchor = "middle") => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Tahoma, Arial, 'Segoe UI Symbol', 'DejaVu Sans'" font-size="${size}" stroke="none">${esc(s)}</text>`;
function arrow(x, y, dx, dy) {
  const m = Math.hypot(dx, dy) || 1, u = (dx / m) * 3, v = (dy / m) * 3;
  return `<polygon points="${x},${y} ${x + u - v * 0.35},${y + v + u * 0.35} ${x + u + v * 0.35},${y + v - u * 0.35}"/>`;
}
export const characteristics = ["⏤ Straightness", "⏥ Flatness", "○ Circularity", "⌭ Cylindricity", "⌒ Profile of a Line", "⌓ Profile of a Surface", "∠ Angularity", "⟂ Perpendicularity", "∥ Parallelism", "⌖ Position", "◎ Concentricity", "⌯ Symmetry", "↗ Circular Runout", "⌰ Total Runout"];
export const finishes = ["Basic", "Machining Required", "Machining Prohibited"];
export const welds = ["Fillet", "Square", "V Groove", "Bevel Groove", "U Groove", "J Groove", "Plug or Slot", "Spot or Projection", "Seam"];
const weldMarks = ["M0 0V-4L4 0Z", "M0 0V-4M2 0V-4", "M0 -4 2 0 4 -4", "M0 0V-4M0 0 4 -4", "M2 0V-1.6M0 -4Q0 -1.6 2 -1.6T4 -4", "M0 0V-4M0 -1.6Q3 -1.6 3 -4", "M0 0V-3.4H5V0", "M0 -2a2 2 0 1 0 4 0a2 2 0 1 0 -4 0", "M0 -2a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M-1 -1.4H5M-1 -2.6H5"];
const balloonShapes = ["Circular", "Triangle", "Hexagon", "Box", "Diamond", "None"];
const ngon = (x, y, r, n, turn) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(turn + (i * 2 * Math.PI) / n), y + r * Math.sin(turn + (i * 2 * Math.PI) / n)].join()).join(" ");

const gtolCells = (e) => [characteristics[e.symbol || 9][0], (e.diameter ? "⌀" : "") + e.tolerance + (["", " Ⓜ", " Ⓛ"][e.material || 0]), ...[e.primary, e.secondary, e.tertiary].filter(Boolean)];
const cellWidth = (s, i) => (i ? Math.max(7, s.length * 2.5 + 3) : 8);

export const annotation = {
  "Surface Finish": {
    size: () => [-4, -13, 16, 13],
    fields: (e) => ({
      symbol: { label: "Symbol", options: finishes, value: e.symbol || 0 },
      roughness: { label: "Maximum Roughness (Ra)", value: e.roughness ?? "3.2" },
      method: { label: "Production Method", value: e.method || "" },
      angle: { label: "Rotate (deg)", value: e.angle || 0, min: -360, max: 360 },
    }),
    draw: (e) => `<g transform="translate(${e.x} ${e.y}) rotate(${e.angle || 0})"><path fill="none" d="M-2.9 -5 0 0 5.8 -10${e.method ? "H" + (7 + e.method.length * 2) : ""}${e.symbol === 1 ? "M-2.9 -5H2.9" : ""}"/>${e.symbol === 2 ? '<circle cx="0" cy="-3.6" r="1.7" fill="none"/>' : ""}${text(-3.4, -6.2, e.roughness ?? "3.2", 3)}${e.method ? text(7, -10.8, e.method, 2.8, "start") : ""}</g>`,
  },
  "Weld Symbol": {
    leader: true,
    size: () => [-2, -9, 36, 9],
    fields: (e) => ({
      weld: { label: "Weld Symbol", options: welds, value: e.weld || 0 },
      sizeText: { label: "Size", value: e.sizeText ?? "6" },
      length: { label: "Length-Pitch", value: e.length || "" },
      side: { label: "Side", options: ["Arrow Side", "Other Side", "Both Sides"], value: e.side || 0 },
      around: { label: "All Around", type: "checkbox", value: !!e.around },
      field: { label: "Field/Site", type: "checkbox", value: !!e.field },
      tail: { label: "Specification Process", value: e.tail || "" },
    }),
    draw(e) {
      const mark = (flip) => `<path transform="translate(${e.x + 13} ${e.y}) scale(1 ${flip ? -1 : 1})" fill="none" d="${weldMarks[e.weld || 0]}"/>${text(e.x + 11.5, e.y + (flip ? 3.8 : -1), e.sizeText ?? "6", 3, "end")}${e.length ? text(e.x + 19.5, e.y + (flip ? 3.8 : -1), e.length, 3, "start") : ""}`;
      // By AWS practice, arrow-side welds sit below the reference line.
      return line(e.x, e.y, e.x + 32, e.y) + (e.side !== 1 ? mark(true) : "") + (e.side ? mark(false) : "") +
        (e.around ? `<circle cx="${e.x}" cy="${e.y}" r="1.8" fill="none"/>` : "") +
        (e.field ? `<path d="M${e.x} ${e.y}v-8l4 1.6-4 1.6"/>` : "") +
        (e.tail ? line(e.x + 32, e.y, e.x + 35, e.y - 3) + line(e.x + 32, e.y, e.x + 35, e.y + 3) + text(e.x + 36, e.y + 1.1, e.tail, 3, "start") : "");
    },
  },
  "Hole Callout": {
    leader: true,
    size: (e) => [-2, -5, Math.max(...e.text.split("\n").map((t) => t.length)) * 2 + 4, e.text.split("\n").length * 5],
    fields: (e) => ({ text: { label: "Callout Text", value: e.text } }),
    draw: (e) => line(e.x, e.y, e.x + 3, e.y) + e.text.split("\n").map((t, i) => text(e.x + 4, e.y + 1.2 + i * 4.8, t, 3.5, "start")).join(""),
  },
  "Geometric Tolerance": {
    leader: true,
    size: (e) => [0, -4, gtolCells(e).reduce((a, s, i) => a + cellWidth(s, i), 0), 4],
    fields: (e) => ({
      symbol: { label: "Symbol", options: characteristics, value: e.symbol ?? 9 },
      diameter: { label: "Diameter Symbol", type: "checkbox", value: !!e.diameter },
      tolerance: { label: "Tolerance 1", value: e.tolerance },
      material: { label: "Material Condition", options: ["None", "Maximum (MMC)", "Least (LMC)"], value: e.material || 0 },
      primary: { label: "Primary", value: e.primary || "" },
      secondary: { label: "Secondary", value: e.secondary || "" },
      tertiary: { label: "Tertiary", value: e.tertiary || "" },
    }),
    draw(e) {
      let x = e.x, out = "";
      gtolCells(e).forEach((s, i) => {
        const w = cellWidth(s, i);
        out += `<rect x="${x}" y="${e.y - 3.5}" width="${w}" height="7" fill="#fff"/>` + text(x + w / 2, e.y + 1.4, s, i ? 3.6 : 4.6);
        x += w;
      });
      return out;
    },
  },
  "Datum Target": {
    leader: true,
    size: () => [-6, -6, 6, 6],
    fields: (e) => ({
      letter: { label: "Datum Reference", value: e.letter },
      area: { label: "Target Area Size", value: e.area || "" },
    }),
    draw: (e) => `<circle cx="${e.x}" cy="${e.y}" r="5.5" fill="#fff"/>` + line(e.x - 5.5, e.y, e.x + 5.5, e.y) + text(e.x, e.y + 4, e.letter, 3.2) + (e.area ? text(e.x, e.y - 1.2, e.area, 2.6) : "") + line(e.lx - 1.5, e.ly - 1.5, e.lx + 1.5, e.ly + 1.5) + line(e.lx - 1.5, e.ly + 1.5, e.lx + 1.5, e.ly - 1.5),
    plainLeader: true,
  },
  "Revision Symbol": {
    size: () => [-5, -5, 5, 5],
    fields: (e) => ({ letter: { label: "Revision", value: e.letter }, shape: { label: "Border", options: balloonShapes, value: e.shape ?? 1 } }),
    draw: (e) => bubble(e.x, e.y, 4.6, e.shape ?? 1) + text(e.x, e.y + ((e.shape ?? 1) === 1 ? 2 : 1.3), e.letter, 3.6),
  },
  "Revision Cloud": {
    box: (e) => [Math.min(e.p1[0], e.p2[0]), Math.min(e.p1[1], e.p2[1]), Math.max(e.p1[0], e.p2[0]), Math.max(e.p1[1], e.p2[1])],
    fields: (e) => ({ arc: { label: "Arc Radius (mm)", value: e.arc || 3, min: 1, max: 30 } }),
    draw(e) {
      const [x0, y0, x1, y1] = this.box(e), r = e.arc || 3;
      let d = `M${x0} ${y0}`;
      for (const [x, y, u, v, L] of [[x0, y0, 1, 0, x1 - x0], [x1, y0, 0, 1, y1 - y0], [x1, y1, -1, 0, x1 - x0], [x0, y1, 0, -1, y1 - y0]]) {
        const n = Math.max(1, Math.round(L / (1.7 * r)));
        for (let i = 1; i <= n; i++) d += `A${r} ${r} 0 0 1 ${x + (u * L * i) / n} ${y + (v * L * i) / n}`;
      }
      return `<path d="${d}" fill="none"/>`;
    },
  },
  Table: {
    size: (e) => [0, 0, e.widths.reduce((a, b) => a + b, 0), (e.rows.length + (e.title ? 2 : 1)) * 6.5],
    fields: (e) => Object.fromEntries(e.rows.flatMap((r, i) => r.map((c, j) => ["cell" + i + "_" + j, { label: `${e.head[j] || "Column " + (j + 1)} ${i + 1}`, value: c }]))),
    apply(e, v) { e.rows = e.rows.map((r, i) => r.map((c, j) => String(v["cell" + i + "_" + j] ?? c))); },
    draw(e) {
      const W = e.widths.reduce((a, b) => a + b, 0), top = e.title ? 6.5 : 0, H = top + (e.rows.length + 1) * 6.5;
      let out = `<rect x="${e.x}" y="${e.y}" width="${W}" height="${H}" fill="#fff"/>` + (e.title ? text(e.x + W / 2, e.y + 4.5, e.title, 3.2) : "");
      [e.head, ...e.rows].forEach((r, i) => {
        const y = e.y + top + i * 6.5;
        if (y > e.y) out += line(e.x, y, e.x + W, y);
        let x = e.x;
        r.forEach((c, j) => { out += text(x + e.widths[j] / 2, y + 4.5, c, 2.9); x += e.widths[j]; });
      });
      let x = e.x;
      for (const w of e.widths.slice(0, -1)) { x += w; out += line(x, e.y + top, x, e.y + H); }
      return out;
    },
  },
};
export function bubble(x, y, r, shape = 0) {
  if (shape === 5) return "";
  if (!shape) return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
  if (shape === 3) return `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="#fff"/>`;
  const [n, turn, k] = shape === 1 ? [3, -Math.PI / 2, 1.35] : shape === 2 ? [6, 0, 1.1] : [4, -Math.PI / 2, 1.25];
  return `<polygon points="${ngon(x, y, r * k, n, turn)}" fill="#fff"/>`;
}
export { balloonShapes };

export function annotationSvg(e, selected) {
  const kind = annotation[e.type], color = selected ? "#1280ff" : "#14181f";
  let out = "";
  if (kind.leader && e.lx != null) out += line(e.lx, e.ly, e.x, e.y) + (kind.plainLeader ? "" : arrow(e.lx, e.ly, e.x - e.lx, e.y - e.ly));
  return `<g stroke="${color}" fill="${color}" stroke-width="0.35">${out}${kind.draw(e)}</g>`;
}
export function annotationHit(e, [x, y], tol) {
  const kind = annotation[e.type], b = kind.box?.(e) || kind.size(e).map((v, i) => v + (i % 2 ? e.y : e.x));
  return x >= b[0] - tol && x <= b[2] + tol && y >= b[1] - tol && y <= b[3] + tol;
}

// Model dimensions stay linked: text and position come from the sketch.
export function modelDimensionSvg(doc, items, e, factor, selected) {
  const view = byId(items, e.on), f = doc.items[e.item], d = f?.dimensions?.[e.index];
  if (!view?.lines || !d) return "";
  const frame = profileFrame(f), { x, y } = axes(view.view), mid = new T.Vector3(...view.mid);
  const at = ([u, v]) => {
    const p = new T.Vector3(u, v, 0).applyMatrix4(frame).sub(mid);
    return toSheet(view, [p.dot(x), p.dot(y)]).map((n) => n * 3.5);
  };
  const svg = dimensionSvg(f, { ...d, driven: false }, 0, at, 3.5 * view.scaleValue, factor, undefined, selected ? "#1280ff" : "#14181f");
  return `<g transform="scale(${1 / 3.5})">${svg}</g>`;
}
export function modelDimensionSpots(doc, view) {
  const z = axes(view.view).z, out = [];
  doc.items.forEach((f, item) => {
    if (!f.dimensions?.length || f.suppressed) return;
    const n = new T.Vector3().setFromMatrixColumn(profileFrame(f), 2).normalize();
    if (Math.abs(n.dot(z)) > 0.9999) f.dimensions.forEach((_, index) => out.push({ item, index }));
  });
  return out;
}
