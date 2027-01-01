// Readers of 2D files: DXF and SVG.
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { SHEET_FORMATS } from "../drawing/drawing2d";
import { r4 } from "./cadNumbers";
import { triangulate3DPolygon } from "./importGeometry";

let _impEntSeq = 10;
export const mkEntId = () => "e" + ++_impEntSeq;

export function importDXF(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  }

  let inEntities = false;
  let cur = null;
  const rawEntities = [];
  let polyVerts = [];
  let inPolyline = false;

  const flush = () => {
    if (cur) rawEntities.push(cur);
    cur = null;
  };

  for (let i = 0; i < pairs.length; i++) {
    const [code, val] = pairs[i];
    if (code === 0 && val === "SECTION") {
      if (pairs[i + 1]?.[0] === 2 && pairs[i + 1]?.[1] === "ENTITIES") {
        inEntities = true;
      }
      continue;
    }
    if (code === 0 && val === "ENDSEC") {
      flush();
      inEntities = false;
      continue;
    }
    if (!inEntities) continue;

    if (code === 0) {
      if (val === "POLYLINE") {
        flush();
        inPolyline = true;
        polyVerts = [];
        continue;
      }
      if (val === "VERTEX" && inPolyline) {
        cur = { type: "VERTEX", d: {} };
        continue;
      }
      if (val === "SEQEND" && inPolyline) {
        if (cur?.type === "VERTEX") polyVerts.push(cur.d);
        rawEntities.push({ type: "POLYLINE_DONE", verts: polyVerts });
        inPolyline = false;
        cur = null;
        continue;
      }
      if (inPolyline && cur?.type === "VERTEX") {
        polyVerts.push(cur.d);
      } else {
        flush();
      }
      cur = { type: val, d: {}, pts: [] };
      continue;
    }

    if (!cur) continue;
    if (cur.type === "LWPOLYLINE" && code === 10) {
      cur.pts.push([Number(val), 0]);
    } else if (cur.type === "LWPOLYLINE" && code === 20 && cur.pts.length) {
      cur.pts[cur.pts.length - 1][1] = Number(val);
    } else {
      cur.d[code] = val;
    }
  }
  flush();

  const positions3d = [];
  const sketchEnts = [];
  const drawingEnts = [];

  for (const e of rawEntities) {
    const d = e.d || {};
    const n = (k, def = 0) => (d[k] !== undefined ? Number(d[k]) : def);
    const layer = String(d[8] || "").toUpperCase();
    if (e.type === "3DFACE") {
      const p0 = [n(10), n(20), n(30)];
      const p1 = [n(11), n(21), n(31)];
      const p2 = [n(12), n(22), n(32)];
      const p3 = [n(13, p2[0]), n(23, p2[1]), n(33, p2[2])];
      triangulate3DPolygon([p0, p1, p2, p3], [], positions3d);
    } else if (e.type === "LINE") {
      const x1 = r4(n(10)),
        y1 = r4(n(20)),
        x2 = r4(n(11)),
        y2 = r4(n(21));
      const isCenter = layer.includes("CENTER");
      const isHidden = layer.includes("HIDDEN");
      sketchEnts.push({
        id: mkEntId(),
        kind: isCenter ? "centerline" : "line",
        x1,
        y1,
        x2,
        y2,
      });
      drawingEnts.push({
        kind: isCenter ? "centerline" : isHidden ? "hidden" : "line",
        x1,
        y1,
        x2,
        y2,
      });
    } else if (e.type === "CIRCLE") {
      const cx = r4(n(10)),
        cy = r4(n(20)),
        r = r4(Math.abs(n(40, 10)));
      sketchEnts.push({ id: mkEntId(), kind: "circle", cx, cy, r });
      drawingEnts.push({ kind: "circle", cx, cy, r });
    } else if (e.type === "ARC") {
      const cx = n(10),
        cy = n(20),
        r = Math.abs(n(40, 10));
      const a1 = (n(50) * Math.PI) / 180;
      let a2 = (n(51, 180) * Math.PI) / 180;
      if (a2 <= a1) a2 += Math.PI * 2;
      const segs = 12;
      for (let k = 0; k < segs; k++) {
        const t1 = a1 + ((a2 - a1) * k) / segs;
        const t2 = a1 + ((a2 - a1) * (k + 1)) / segs;
        const x1 = r4(cx + Math.cos(t1) * r),
          y1 = r4(cy + Math.sin(t1) * r);
        const x2 = r4(cx + Math.cos(t2) * r),
          y2 = r4(cy + Math.sin(t2) * r);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "LWPOLYLINE" && e.pts.length >= 2) {
      const closed = (n(70) & 1) === 1;
      const pts = e.pts;
      for (let k = 0; k < pts.length - 1; k++) {
        const x1 = r4(pts[k][0]),
          y1 = r4(pts[k][1]);
        const x2 = r4(pts[k + 1][0]),
          y2 = r4(pts[k + 1][1]);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
      if (closed && pts.length >= 3) {
        const x1 = r4(pts[pts.length - 1][0]),
          y1 = r4(pts[pts.length - 1][1]);
        const x2 = r4(pts[0][0]),
          y2 = r4(pts[0][1]);
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "POLYLINE_DONE" && e.verts.length >= 2) {
      for (let k = 0; k < e.verts.length - 1; k++) {
        const a = e.verts[k],
          b = e.verts[k + 1];
        const x1 = r4(Number(a[10] || 0)),
          y1 = r4(Number(a[20] || 0));
        const x2 = r4(Number(b[10] || 0)),
          y2 = r4(Number(b[20] || 0));
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({ kind: "line", x1, y1, x2, y2 });
      }
    } else if (e.type === "TEXT" || e.type === "MTEXT") {
      drawingEnts.push({
        kind: "note",
        x: r4(n(10)),
        y: r4(n(20)),
        text: String(d[1] || "NOTE"),
      });
    }
  }

  if (positions3d.length) return { kind: "mesh", positions: positions3d };
  if (sketchEnts.length || drawingEnts.length) {
    return { kind: "2d", sketchEnts, drawingEnts };
  }
  throw new Error("No supported geometry entities found in DXF file");
}

export function importSVG(text) {
  const data = new SVGLoader().parse(text);
  const sketchEnts = [];
  const drawingEnts = [];
  for (const path of data.paths) {
    for (const sp of path.subPaths) {
      const pts = sp.getPoints(16);
      for (let i = 0; i < pts.length - 1; i++) {
        const x1 = r4(pts[i].x),
          y1 = r4(-pts[i].y);
        const x2 = r4(pts[i + 1].x),
          y2 = r4(-pts[i + 1].y);
        if (Math.hypot(x2 - x1, y2 - y1) < 1e-3) continue;
        sketchEnts.push({ id: mkEntId(), kind: "line", x1, y1, x2, y2 });
        drawingEnts.push({
          kind: "line",
          x1: r4(pts[i].x),
          y1: r4(pts[i].y),
          x2: r4(pts[i + 1].x),
          y2: r4(pts[i + 1].y),
        });
      }
    }
  }
  if (!sketchEnts.length) throw new Error("No vector paths found in SVG file");
  return { kind: "2d", sketchEnts, drawingEnts };
}

// Normalize 2D drawing coordinates into the A3 sheet work area
export function fitDrawingEntitiesToSheet(entities, fmtName = "A3 (ISO)") {
  const fmt = SHEET_FORMATS[fmtName] || SHEET_FORMATS["A3 (ISO)"];
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const push = (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  };
  for (const e of entities) {
    if (e.x1 != null) {
      push(e.x1, e.y1);
      push(e.x2, e.y2);
    } else if (e.cx != null) {
      push(e.cx - (e.r || 0), e.cy - (e.r || 0));
      push(e.cx + (e.r || 0), e.cy + (e.r || 0));
    } else if (e.x != null) {
      push(e.x, e.y);
    }
  }
  if (!Number.isFinite(minX)) return entities;
  const w = Math.max(maxX - minX, 1);
  const h = Math.max(maxY - minY, 1);
  // If already within sheet bounds, just flip Y for DXF CAD-to-SVG
  const targetW = fmt.w - 60;
  const targetH = fmt.h - 80;
  const s = w > targetW || h > targetH ? Math.min(targetW / w, targetH / h) : 1;
  const ox = (fmt.w - w * s) / 2 - minX * s;
  const oy = (fmt.h - 40 - h * s) / 2;

  return entities.map((e) => {
    const out = { ...e };
    const tx = (x) => r4(x * s + ox);
    const ty = (y) => r4(oy + (maxY - y) * s);
    if (out.x1 != null) {
      out.x1 = tx(out.x1);
      out.y1 = ty(out.y1);
      out.x2 = tx(out.x2);
      out.y2 = ty(out.y2);
    }
    if (out.cx != null) {
      out.cx = tx(out.cx);
      out.cy = ty(out.cy);
      if (out.r != null) out.r = r4(out.r * s);
    }
    if (out.x != null) {
      out.x = tx(out.x);
      out.y = ty(out.y);
    }
    return out;
  });
}
