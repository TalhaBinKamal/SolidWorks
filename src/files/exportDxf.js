// DXF writer for drawings, sketches and model outlines.
import * as T from "three";
import { buildStandaloneSvg } from "../drawing/drawing2d";
import { sheetGeometry } from "../drawing/sheetExport";
import { arcGeometry } from "../sketch/dimensions";
import { wirePoints } from "../sketch/sketcher";
import { r4 } from "./cadNumbers";
import { UNIT_SCALES } from "./saveFormats";

export function exportDXF(doc, meshes, unitKey = "mm") {
  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  const entOut = [];
  const pe = (code, val) => {
    entOut.push(String(code), String(val));
  };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const trackPt = (x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  };

  const addLine = (x1, y1, x2, y2, layer = "VISIBLE") => {
    const sx1 = r4(x1 * scale),
      sy1 = r4(y1 * scale),
      sx2 = r4(x2 * scale),
      sy2 = r4(y2 * scale);
    trackPt(sx1, sy1);
    trackPt(sx2, sy2);
    pe(0, "LINE");
    pe(8, layer);
    pe(10, sx1);
    pe(20, sy1);
    pe(30, 0);
    pe(11, sx2);
    pe(21, sy2);
    pe(31, 0);
  };
  const addCircle = (cx, cy, r, layer = "VISIBLE") => {
    const scx = r4(cx * scale),
      scy = r4(cy * scale),
      sr = r4(r * scale);
    trackPt(scx - sr, scy - sr);
    trackPt(scx + sr, scy + sr);
    pe(0, "CIRCLE");
    pe(8, layer);
    pe(10, scx);
    pe(20, scy);
    pe(30, 0);
    pe(40, sr);
  };
  const addArc = (cx, cy, r, a1Deg, a2Deg, layer = "VISIBLE") => {
    const scx = r4(cx * scale),
      scy = r4(cy * scale),
      sr = r4(r * scale);
    trackPt(scx - sr, scy - sr);
    trackPt(scx + sr, scy + sr);
    pe(0, "ARC");
    pe(8, layer);
    pe(10, scx);
    pe(20, scy);
    pe(30, 0);
    pe(40, sr);
    pe(50, r4(a1Deg));
    pe(51, r4(a2Deg));
  };
  const addText = (x, y, text, h = 3.5, layer = "DIM", turn = 0) => {
    const sx = r4(x * scale),
      sy = r4(y * scale);
    trackPt(sx, sy);
    pe(0, "TEXT");
    pe(8, layer);
    pe(10, sx);
    pe(20, sy);
    pe(30, 0);
    pe(40, r4(h * scale));
    pe(1, String(text || ""));
    if (Math.abs(turn) > 1e-6) pe(50, r4(turn));
  };

  if (doc.docType === "Drawing") {
    sheetGeometry(buildStandaloneSvg(doc), { line: addLine, circle: addCircle, text: (x, y, t, h, turn) => addText(x, y, t, h, "DIM", turn) });
  } else {
    // 3D Part / Assembly mode: export sketches if any, plus front-view edges of 3D solids
    const sketches = (doc.items || []).filter((it) => it.type === "Sketch" && it.entities?.length);
    if (sketches.length && !meshes.length) {
      for (const sk of sketches) {
        for (const e of sk.entities) {
          const layer =
            e.kind === "centerline" || e.construction ? "CENTER" : "VISIBLE";
          if (e.kind === "circle") addCircle(e.cx, e.cy, e.r, layer);
          else if (e.kind === "point") {
            trackPt(e.cx * scale, e.cy * scale);
            pe(0, "POINT");
            pe(8, layer);
            pe(10, r4(e.cx * scale));
            pe(20, r4(e.cy * scale));
          } else if (e.kind === "arc" && arcGeometry(e)) {
            const { a, r, start, delta } = arcGeometry(e);
            const deg = (t) => ((t * 180) / Math.PI + 720) % 360;
            addArc(
              ...a,
              r,
              deg(start + Math.min(delta, 0)),
              deg(start + Math.max(delta, 0)),
              layer,
            );
          } else if (e.kind === "slot") {
            const angle = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
            const deg = (angle * 180) / Math.PI;
            const x = -Math.sin(angle) * e.r,
              y = Math.cos(angle) * e.r;
            for (const s of [-1, 1])
              addLine(
                e.x1 + s * x,
                e.y1 + s * y,
                e.x2 + s * x,
                e.y2 + s * y,
                layer,
              );
            addArc(
              e.x1,
              e.y1,
              e.r,
              (deg + 450) % 360,
              (deg + 630) % 360,
              layer,
            );
            addArc(
              e.x2,
              e.y2,
              e.r,
              (deg + 630) % 360,
              (deg + 450) % 360,
              layer,
            );
          } else {
            const pts = wirePoints(e);
            for (let i = 1; i < pts.length; i++)
              addLine(...pts[i - 1], ...pts[i], layer);
          }
        }
      }
    } else {
      // Project sharp edges of 3D meshes onto XY plane (Front View)
      const seen = new Set();
      for (const m of meshes) {
        if (!m.isMesh || !m.geometry?.attributes?.position) continue;
        m.updateMatrixWorld(true);
        const edges = new T.EdgesGeometry(m.geometry, 20);
        const pos = edges.attributes.position;
        const v1 = new T.Vector3();
        const v2 = new T.Vector3();
        for (let i = 0; i < pos.count; i += 2) {
          v1.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          v2.fromBufferAttribute(pos, i + 1).applyMatrix4(m.matrixWorld);
          if (Math.hypot(v2.x - v1.x, v2.y - v1.y) < 0.05) continue;
          const k1 = `${v1.x.toFixed(2)},${v1.y.toFixed(2)}-${v2.x.toFixed(2)},${v2.y.toFixed(2)}`;
          const k2 = `${v2.x.toFixed(2)},${v2.y.toFixed(2)}-${v1.x.toFixed(2)},${v1.y.toFixed(2)}`;
          if (seen.has(k1) || seen.has(k2)) continue;
          seen.add(k1);
          addLine(v1.x, v1.y, v2.x, v2.y, "VISIBLE");
        }
        edges.dispose();
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  const out = [];
  const p = (code, val) => {
    out.push(String(code), String(val));
  };

  // Header (AC1009 / AutoCAD R12 universally accepted by SOLIDWORKS, AutoCAD, LibreCAD, FreeCAD)
  p(0, "SECTION");
  p(2, "HEADER");
  p(9, "$ACADVER");
  p(1, "AC1009");
  p(9, "$MEASUREMENT");
  p(70, unitKey === "in" ? 0 : 1);
  p(9, "$EXTMIN");
  p(10, r4(minX));
  p(20, r4(minY));
  p(30, 0);
  p(9, "$EXTMAX");
  p(10, r4(maxX));
  p(20, r4(maxY));
  p(30, 0);
  p(0, "ENDSEC");

  // Tables (LTYPE must precede LAYER so DASHED and CENTER linetypes resolve cleanly)
  p(0, "SECTION");
  p(2, "TABLES");

  p(0, "TABLE");
  p(2, "LTYPE");
  p(70, 4);
  // CONTINUOUS
  p(0, "LTYPE");
  p(2, "CONTINUOUS");
  p(70, 0);
  p(3, "Solid line");
  p(72, 65);
  p(73, 0);
  p(40, "0.0");
  // DASHED
  p(0, "LTYPE");
  p(2, "DASHED");
  p(70, 0);
  p(3, "Dashed __ __ __");
  p(72, 65);
  p(73, 2);
  p(40, "9.0");
  p(49, "6.0");
  p(49, "-3.0");
  // CENTER
  p(0, "LTYPE");
  p(2, "CENTER");
  p(70, 0);
  p(3, "Center ____ _ ____ _");
  p(72, 65);
  p(73, 4);
  p(40, "24.0");
  p(49, "15.0");
  p(49, "-3.0");
  p(49, "3.0");
  p(49, "-3.0");
  p(0, "LTYPE");
  p(2, "PHANTOM");
  p(70, 0);
  p(3, "Phantom ____ _ _ ____ _ _");
  p(72, 65);
  p(73, 6);
  p(40, "30.0");
  for (const d of ["15.0", "-3.0", "3.0", "-3.0", "3.0", "-3.0"]) p(49, d);
  p(0, "ENDTAB");

  p(0, "TABLE");
  p(2, "LAYER");
  p(70, 7);
  const layers = [
    ["0", 7, "CONTINUOUS"],
    ["VISIBLE", 7, "CONTINUOUS"],
    ["HIDDEN", 8, "DASHED"],
    ["CENTER", 1, "CENTER"],
    ["DIM", 5, "CONTINUOUS"],
    ["BORDER", 7, "CONTINUOUS"],
    ["PHANTOM", 6, "PHANTOM"],
  ];
  for (const [name, col, lt] of layers) {
    p(0, "LAYER");
    p(2, name);
    p(70, 0);
    p(62, col);
    p(6, lt);
  }
  p(0, "ENDTAB");
  p(0, "ENDSEC");

  // Entities
  p(0, "SECTION");
  p(2, "ENTITIES");
  for (let i = 0; i < entOut.length; i++) out.push(entOut[i]);
  p(0, "ENDSEC");
  p(0, "EOF");
  return out.join("\r\n") + "\r\n";
}
