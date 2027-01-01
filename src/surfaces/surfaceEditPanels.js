import * as T from "three";
import { geometry } from "../features/model";
import { featureBody } from "../sheetMetal/sheetFeaturePanels";
import { faceRef } from "../geometry/solidOps";
import { fourSides, freeformEdges, onFace, untrimEdges } from "./surfaceEdits";

// Replace Face, Freeform and Untrim Surface.
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const len = (label, value, min = 0.01) => ({ label, value, min, max: 1e5, dimension: true });
const number = (label, value, min, max) => ({ label, value, min, max, step: 1 });
const select = (label, options, value = 0) => ({ label, options, value });
const group = (title, fields, more) => ({ title, fields, ...more });
const isSketch = (f) => f?.type === "Sketch" && !f.depth && !f.revolve;

export function replacePanel({ item, face, edit, items }, isSurface) {
  const base = edit ? item : {}, source = edit ? item.source : featureBody("Replace Face", item, items);
  need(source && !isSketch(source) && !isSurface(source), "Select a solid body, then the face to replace.");
  const sheets = edit ? [item.tool] : items.filter((f) => isSurface(f) && !f.hidden);
  need(sheets.length, "Create the surface that takes the place of the face first.");
  let picked = base.face || (face?.object && face.faceIndex != null ? faceRef(face.object.geometry, face.faceIndex) : null);
  return {
    info: "Pick a flat face, then the surface that replaces it. The walls next to the face are extended or trimmed to the surface.",
    groups: [group("Replacement Parameters", { tool: select("Replacement surface", sheets.map((f) => f.name)) }, {
      list: { label: "Target face", entries: () => (picked ? [{ label: "Face to replace" }] : []), click: () => { picked = null; } },
    })],
    pickReference({ item: f, hit }) {
      const t = sheets.indexOf(f);
      if (t >= 0) return { tool: t };
      need(f === source, "Pick on the selected body.");
      picked = faceRef(hit.object.geometry, hit.faceIndex);
      return {};
    },
    plan(v) {
      need(picked, "Pick the face to replace.");
      const tool = sheets[v.tool];
      return { items: [{ ...base, type: "Thicken", command: "Replace Face", source, tool, face: picked }], hide: edit ? [] : [source, tool] };
    },
  };
}

export function freeformPanel({ item, face, edit, items }) {
  const base = edit ? item : {}, source = edit ? item.source : item?.type === "Surface" ? item : featureBody("Freeform", item, items);
  need(source && !isSketch(source), "Select a body, then a face with four sides.");
  let picked = base.face || (face?.object && face.faceIndex != null ? faceRef(face.object.geometry, face.faceIndex) : null);
  const heights = structuredClone(base.heights || [[0]]);
  // Curves run across the face, and each carries the same number of points.
  const resize = (curves, points) => {
    while (heights.length < curves) heights.push([]);
    heights.length = curves;
    for (const row of heights) {
      while (row.length < points) row.push(0);
      row.length = points;
    }
  };
  const load = (curve, point) => ({ height: heights[curve - 1]?.[point - 1] ?? 0 });
  let last = { curve: 1, point: 1 };
  return {
    info: "Pick a flat face with four sides. Add curves and points, then push or pull one point at a time. Click near a point to choose it.",
    groups: [
      group("Face Settings", { edges: select("Boundary", freeformEdges, base.edges ?? 0) }),
      group("Control Curves", {
        curves: number("Curves", heights.length, 1, 7),
        points: number("Points on each curve", heights[0].length, 1, 7),
      }),
      group("Control Points", {
        curve: number("Curve", 1, 1, 7),
        point: number("Point", 1, 1, 7),
        height: len("Height", heights[0][0], -1e5),
      }, { list: {
        label: "Moved points",
        entries: () => heights.flatMap((row, i) => row.flatMap((h, j) => (h ? [{ label: "Curve " + (i + 1) + ", point " + (j + 1) }] : []))),
        click: () => {},
      } }),
    ],
    onSelect: {
      curve: (i) => load((last.curve = i), last.point),
      point: (i) => load(last.curve, (last.point = i)),
    },
    pickReference({ item: f, hit }) {
      need(f === source, "Pick on the selected body.");
      if (!picked) {
        picked = faceRef(hit.object.geometry, hit.faceIndex);
        return {};
      }
      const { corners } = fourSides(geometry(source), picked);
      let best, low = Infinity;
      heights.forEach((row, i) => row.forEach((_, j) => {
        const d = onFace(corners, (i + 1) / (heights.length + 1), (j + 1) / (row.length + 1)).distanceTo(hit.point);
        if (d < low) [best, low] = [{ curve: i + 1, point: j + 1 }, d];
      }));
      last = best;
      return { ...best, ...load(best.curve, best.point) };
    },
    plan(v) {
      need(picked, "Pick a face with four sides.");
      const [curves, points] = [v.curves, v.points].map(Math.round);
      resize(curves, points);
      need(v.curve <= curves && v.point <= points, "This curve or point does not exist. Add curves or points first.");
      heights[v.curve - 1][v.point - 1] = v.height;
      const type = source.type === "Surface" ? "Surface" : "Thicken";
      return { items: [{ ...base, type, command: "Freeform", source, face: picked, edges: v.edges, heights: structuredClone(heights) }], hide: edit ? [] : [source] };
    },
  };
}

export function untrimPanel({ item, edit }, isSurface) {
  const base = edit ? item : {}, source = edit ? item.source : item;
  need(isSurface(source), "Select a surface body first.");
  return {
    info: "Restores the edges that a surface had before it was trimmed, or closes its holes.",
    groups: [group("Options", {
      edges: select("Edges to untrim", untrimEdges, base.edges ?? 0),
      extend: { label: "Extend a flat surface by (%)", value: base.extend ?? 0, min: 0, max: 500 },
    })],
    visible: (v) => ({ extend: v.edges !== 1 }),
    plan: (v) => ({ items: [{ ...base, type: "Surface", command: "Untrim Surface", source, edges: v.edges, extend: v.extend }], hide: edit ? [] : [source] }),
  };
}
