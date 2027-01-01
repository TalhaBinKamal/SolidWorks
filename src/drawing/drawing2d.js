import { modelMaterial } from "../features/materials.js";
import { sheetSketch, sheetDimensionSvg } from "./sheetDimensions";
import { sheetsOf } from "./drawingSheets";
import { scaleText, onCircle } from "./drawingViews";
import { annotation, annotationSvg, annotationHit, bubble, modelDimensionSvg } from "./drawingSymbols";
// Interactive SolidWorks 2014 Standalone 2D Engineering Drawing (.SLDDRW) Engine
// Supports ISO/ANSI sheet formats, borders, zone grids, title block, full 2D CAD drafting,
// annotations (Smart Dimension, Note, Balloon, Center Mark, Datum, Section Line, Detail Circle,
// Area Hatch, BOM Table), embedded 3D model views, and crisp SVG/PNG export.

export const SHEET_FORMATS = {
  "A3 (ISO)": { w: 420, h: 297, code: "A3" },
  "A4 (ISO)": { w: 297, h: 210, code: "A4" },
  "A2 (ISO)": { w: 594, h: 420, code: "A2" },
  "ANSI-A": { w: 279.4, h: 215.9, code: "A" },
  "ANSI-B": { w: 431.8, h: 279.4, code: "B" },
};

// A sheet opened from a SOLIDWORKS file keeps its own size.
export const sheetFormat = (drw) =>
  drw.size ? { ...drw.size, code: drw.size.code || "" } : SHEET_FORMATS[drw.format] || SHEET_FORMATS["A3 (ISO)"];

export function createDefaultDrawing(format = "A3 (ISO)") {
  return {
    format,
    scale: "1:1",
    showGrid: true,
    entities: [],
    nextBalloon: 1,
    nextDatum: 0,
    nextSection: 0,
  };
}

const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function arrowPoly(x, y, dx, dy, len = 3.2, w = 1.1) {
  const m = Math.hypot(dx, dy) || 1;
  const ux = dx / m,
    uy = dy / m;
  const x1 = x + ux * len - uy * w;
  const y1 = y + uy * len + ux * w;
  const x2 = x + ux * len + uy * w;
  const y2 = y + uy * len - ux * w;
  return `<polygon points="${x.toFixed(2)},${y.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}"/>`;
}

// Compute circle passing through 3 points for 3-Point Arc
function arcFrom3Pts(p1, p2, p3) {
  const [x1, y1] = p1,
    [x2, y2] = p2,
    [x3, y3] = p3;
  const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  if (Math.abs(d) < 1e-4) return null;
  const ux =
    ((x1 * x1 + y1 * y1) * (y2 - y3) +
      (x2 * x2 + y2 * y2) * (y3 - y1) +
      (x3 * x3 + y3 * y3) * (y1 - y2)) /
    d;
  const uy =
    ((x1 * x1 + y1 * y1) * (x3 - x2) +
      (x2 * x2 + y2 * y2) * (x1 - x3) +
      (x3 * x3 + y3 * y3) * (x2 - x1)) /
    d;
  const r = Math.hypot(x1 - ux, y1 - uy);
  const cross = (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
  // Determine sweep & largeArc so arc passes from p1 through p3 to p2
  const a1 = Math.atan2(y1 - uy, x1 - ux);
  const a2 = Math.atan2(y2 - uy, x2 - ux);
  const a3 = Math.atan2(y3 - uy, x3 - ux);
  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const d13 = norm(a3 - a1);
  const d12 = norm(a2 - a1);
  const sweep = d13 < d12 ? 1 : 0;
  const span = sweep ? d12 : Math.PI * 2 - d12;
  const largeArc = span > Math.PI ? 1 : 0;
  return { cx: ux, cy: uy, r, sweep, largeArc, cross, start: a1, span };
}

export function renderSheetSvgContent(doc, opts = {}) {
  const drw = doc.drawing || createDefaultDrawing();
  const fmt = sheetFormat(drw);
  const W = fmt.w;
  const H = fmt.h;
  const selId = opts.selId ?? -1;
  const showGrid = opts.exportMode ? false : drw.showGrid !== false;
  const preview = opts.preview || "";
  const cp = doc.customProps || {};
  const units = doc.units || "MMGS";

  // Margins
  const mOut = 5;
  const mIn = 11;
  const inW = W - mIn * 2;
  const inH = H - mIn * 2;

  // Title block dimensions (scaled cleanly to sheet size)
  const tbW = Math.min(180, inW * 0.56);
  const tbH = 44;
  const tbX = W - mIn - tbW;
  const tbY = H - mIn - tbH;

  let svg = `
  <defs>
    <pattern id="drw-grid" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M5 0H0V5" fill="none" stroke="#e5edf7" stroke-width="0.22"/>
    </pattern>
    <pattern id="drw-grid-major" width="25" height="25" patternUnits="userSpaceOnUse">
      <rect width="25" height="25" fill="url(#drw-grid)"/>
      <path d="M25 0H0V25" fill="none" stroke="#cddbef" stroke-width="0.35"/>
    </pattern>
    <pattern id="ansi31" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="4" stroke="#2c3e52" stroke-width="0.35"/>
    </pattern>
  </defs>
  <rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>
  ${showGrid ? `<rect x="${mIn}" y="${mIn}" width="${inW}" height="${inH}" fill="url(#drw-grid-major)"/>` : ""}
  `;

  // A sheet from a SOLIDWORKS file brings its own border and title block.
  if (!drw.ownFormat) {
  // ANSI / ISO Double Sheet Border & Zone Markers
  svg += `<g stroke="#14181f" fill="none">
    <rect x="${mOut}" y="${mOut}" width="${W - mOut * 2}" height="${H - mOut * 2}" stroke-width="0.55"/>
    <rect x="${mIn}" y="${mIn}" width="${inW}" height="${inH}" stroke-width="0.45"/>`;

  const cols = W >= 380 ? 8 : 6;
  const rows = ["D", "C", "B", "A"];
  for (let i = 0; i < cols; i++) {
    const x1 = mIn + (i * inW) / cols;
    const xc = mIn + ((i + 0.5) * inW) / cols;
    if (i > 0) {
      svg += `<line x1="${x1}" y1="${mOut}" x2="${x1}" y2="${mIn}" stroke-width="0.35"/>`;
      svg += `<line x1="${x1}" y1="${H - mIn}" x2="${x1}" y2="${H - mOut}" stroke-width="0.35"/>`;
    }
    svg += `<text x="${xc}" y="${mOut + 4.3}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.2" font-weight="bold" fill="#1c222b" stroke="none">${cols - i}</text>`;
    svg += `<text x="${xc}" y="${H - mOut - 1.8}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.2" font-weight="bold" fill="#1c222b" stroke="none">${cols - i}</text>`;
  }
  for (let j = 0; j < rows.length; j++) {
    const y1 = mIn + (j * inH) / rows.length;
    const yc = mIn + ((j + 0.5) * inH) / rows.length;
    if (j > 0) {
      svg += `<line x1="${mOut}" y1="${y1}" x2="${mIn}" y2="${y1}" stroke-width="0.35"/>`;
      svg += `<line x1="${W - mIn}" y1="${y1}" x2="${W - mOut}" y2="${y1}" stroke-width="0.35"/>`;
    }
    svg += `<text x="${mOut + 3}" y="${yc + 1.1}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.2" font-weight="bold" fill="#1c222b" stroke="none">${rows[j]}</text>`;
    svg += `<text x="${W - mOut - 3}" y="${yc + 1.1}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.2" font-weight="bold" fill="#1c222b" stroke="none">${rows[j]}</text>`;
  }
  svg += `</g>`;

  // SolidWorks 2014 Title Block (Bottom-Right)
  const col1 = tbW * 0.36;
  const col2 = tbW * 0.75;
  const col3 = tbW * 0.87;
  svg += `<g class="sw-titleblock" data-tb="1">
    <rect x="${tbX}" y="${tbY}" width="${tbW}" height="${tbH}" fill="#ffffff" stroke="#14181f" stroke-width="0.55"/>
    <line x1="${tbX + col1}" y1="${tbY}" x2="${tbX + col1}" y2="${tbY + tbH}" stroke="#14181f" stroke-width="0.38"/>
    <line x1="${tbX}" y1="${tbY + 14}" x2="${tbX + tbW}" y2="${tbY + 14}" stroke="#14181f" stroke-width="0.38"/>
    <line x1="${tbX}" y1="${tbY + 28}" x2="${tbX + tbW}" y2="${tbY + 28}" stroke="#14181f" stroke-width="0.38"/>
    <line x1="${tbX + col2}" y1="${tbY + 28}" x2="${tbX + col2}" y2="${tbY + tbH}" stroke="#14181f" stroke-width="0.38"/>
    <line x1="${tbX + col3}" y1="${tbY + 28}" x2="${tbX + col3}" y2="${tbY + tbH - 7}" stroke="#14181f" stroke-width="0.38"/>
    <line x1="${tbX + col2}" y1="${tbY + tbH - 7}" x2="${tbX + tbW}" y2="${tbY + tbH - 7}" stroke="#14181f" stroke-width="0.38"/>

    <!-- Third-Angle Projection Symbol -->
    <g stroke="#14181f" stroke-width="0.35" fill="none" transform="translate(${tbX + 18} ${tbY + 36})">
      <polygon points="-10,-2.5 0,-5 0,5 -10,2.5"/>
      <circle cx="11" cy="0" r="4.6"/>
      <circle cx="11" cy="0" r="2.3"/>
      <line x1="-12" y1="0" x2="18" y2="0" stroke-dasharray="2.5 1 0.6 1" stroke-width="0.22"/>
      <line x1="11" y1="-6.5" x2="11" y2="6.5" stroke-dasharray="2.5 1 0.6 1" stroke-width="0.22"/>
    </g>

    <g font-family="Tahoma, Arial" fill="#4f5c6e" font-size="2.3">
      <text x="${tbX + 2.5}" y="${tbY + 4}">MATERIAL:</text>
      <text x="${tbX + 2.5}" y="${tbY + 18}">FINISH / WEIGHT:</text>
      <text x="${tbX + col1 + 2.5}" y="${tbY + 4}">TITLE:</text>
      <text x="${tbX + col1 + 2.5}" y="${tbY + 18}">DWG NO. / DESCRIPTION:</text>
      <text x="${tbX + col1 + 2.5}" y="${tbY + 32}">DRAWN BY / DATE:</text>
      <text x="${tbX + col2 + 2}" y="${tbY + 31.5}">SIZE</text>
      <text x="${tbX + col3 + 2}" y="${tbY + 31.5}">REV</text>
    </g>
    <g font-family="Tahoma, Arial" fill="#11161d">
      <text x="${tbX + 3}" y="${tbY + 10.5}" font-size="3.8" font-weight="bold">${esc(modelMaterial(doc) || "Plain Carbon Steel")}</text>
      <text x="${tbX + 3}" y="${tbY + 24.5}" font-size="3.3">${esc(cp.Finish || "As Machined")}</text>
      <text x="${tbX + col1 + 3}" y="${tbY + 11}" font-size="5.6" font-weight="bold">${esc(doc.name)}</text>
      <text x="${tbX + col1 + 3}" y="${tbY + 24.5}" font-size="3.4">${esc((cp.PartNo || "SW2014-DWG-01") + (cp.Description ? " — " + cp.Description : ""))}</text>
      <text x="${tbX + col1 + 3}" y="${tbY + 39}" font-size="3.2">${esc(cp.DrawnBy || "Engineer")}  •  ${new Date().toISOString().slice(0, 10)}</text>
      <text x="${tbX + col2 + 3.5}" y="${tbY + 36}" font-size="4.2" font-weight="bold">${esc(fmt.code)}</text>
      <text x="${tbX + col3 + 4}" y="${tbY + 36}" font-size="4.2" font-weight="bold">${esc(cp.Revision || "A")}</text>
      <text x="${tbX + col2 + 2}" y="${tbY + tbH - 2.2}" font-size="2.7">SCALE: ${esc(drw.scale || "1:1")}   SHEET ${(drw.active || 0) + 1} OF ${sheetsOf(drw).length}</text>
    </g>
    <text x="${mIn + 4}" y="${H - mIn - 3.5}" font-family="Tahoma, Arial" font-size="2.8" fill="#303b4a">UNLESS OTHERWISE SPECIFIED: DIMENSIONS ARE IN ${esc(units)}   |   THIRD ANGLE PROJECTION   |   DO NOT SCALE DRAWING</text>
    <text x="${mIn + 4}" y="${H - mIn - 8.5}" font-family="Tahoma, Arial" font-style="italic" font-size="2.6" fill="#68768a">SOLIDWORKS 2014 2D Engineering Drawing</text>
  </g>`;

  }

  // Render all 2D entities
  const entities = drw.entities || [];
  const references = sheetSketch(entities, false, true);
  entities.forEach((e, idx) => {
    const isSel = !opts.exportMode && idx === selId;
    const stroke = isSel ? "#1280ff" : e.color || "#11161d";
    const hatchFill = e.hatched ? "url(#ansi31)" : "none";

    svg += `<g class="drw-ent" data-ent="${idx}">`;
    if (annotation[e.type]) svg += annotationSvg(e, isSel);
    switch (e.type) {
      case "Model Dimension":
        svg += modelDimensionSvg(doc, entities, e, { IPS: 1 / 25.4, MKS: 0.001, CGS: 0.1 }[units] || 1, isSel);
        break;
      case "Line":
      case "Hidden Line":
      case "Centerline": {
        const dash =
          e.type === "Hidden Line"
            ? 'stroke-dasharray="2.8 1.8"'
            : e.type === "Centerline"
              ? 'stroke-dasharray="6 1.5 1.5 1.5"'
              : "";
        const sw =
          e.type === "Line" ? 0.55 : e.type === "Hidden Line" ? 0.36 : 0.28;
        const col =
          isSel
            ? "#1280ff"
            : e.type === "Centerline"
              ? "#22579c"
              : e.color || "#11161d";
        svg += `<polyline fill="none" stroke="${col}" stroke-width="${sw}" ${dash} stroke-linecap="round" stroke-linejoin="round" points="${e.points.map((p) => p.join(",")).join(" ")}"/>`;
        if (isSel) {
          for (const p of e.points) {
            svg += `<circle cx="${p[0]}" cy="${p[1]}" r="1.2" fill="#ffffff" stroke="#1280ff" stroke-width="0.4"/>`;
          }
        }
        break;
      }
      case "Rectangle":
      case "Center Rectangle": {
        const x = Math.min(e.x1, e.x2),
          y = Math.min(e.y1, e.y2);
        const rw = Math.abs(e.x2 - e.x1),
          rh = Math.abs(e.y2 - e.y1);
        svg += `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" fill="${hatchFill}" stroke="${stroke}" stroke-width="0.55"/>`;
        if (e.type === "Center Rectangle") {
          svg += `<line x1="${x}" y1="${y}" x2="${x + rw}" y2="${y + rh}" stroke="#4f7bb5" stroke-width="0.22" stroke-dasharray="3 2"/>`;
          svg += `<line x1="${x + rw}" y1="${y}" x2="${x}" y2="${y + rh}" stroke="#4f7bb5" stroke-width="0.22" stroke-dasharray="3 2"/>`;
        }
        break;
      }
      case "Circle": {
        svg += `<circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" fill="${hatchFill}" stroke="${stroke}" stroke-width="0.55"/>`;
        if (e.centerMark !== false) {
          const ext = e.r + 3;
          svg += `<g stroke="#22579c" stroke-width="0.22">
            <line x1="${e.cx - ext}" y1="${e.cy}" x2="${e.cx - 2}" y2="${e.cy}"/>
            <line x1="${e.cx + 2}" y1="${e.cy}" x2="${e.cx + ext}" y2="${e.cy}"/>
            <line x1="${e.cx}" y1="${e.cy - ext}" x2="${e.cx}" y2="${e.cy - 2}"/>
            <line x1="${e.cx}" y1="${e.cy + 2}" x2="${e.cx}" y2="${e.cy + ext}"/>
            <line x1="${e.cx - 1.3}" y1="${e.cy}" x2="${e.cx + 1.3}" y2="${e.cy}"/>
            <line x1="${e.cx}" y1="${e.cy - 1.3}" x2="${e.cx}" y2="${e.cy + 1.3}"/>
          </g>`;
        }
        break;
      }
      case "3 Point Arc": {
        const arc = arcFrom3Pts(e.p1, e.p2, e.p3);
        if (arc) {
          svg += `<path d="M ${e.p1[0]} ${e.p1[1]} A ${arc.r} ${arc.r} 0 ${arc.largeArc} ${arc.sweep} ${e.p2[0]} ${e.p2[1]}" fill="none" stroke="${stroke}" stroke-width="0.55"/>`;
        } else {
          svg += `<line x1="${e.p1[0]}" y1="${e.p1[1]}" x2="${e.p2[0]}" y2="${e.p2[1]}" stroke="${stroke}" stroke-width="0.55"/>`;
        }
        break;
      }
      case "Straight Slot": {
        const [x1, y1] = e.p1,
          [x2, y2] = e.p2;
        const len = Math.hypot(x2 - x1, y2 - y1);
        const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
        const r = e.r || 8;
        svg += `<g transform="translate(${x1} ${y1}) rotate(${ang})">
          <rect x="${-r}" y="${-r}" width="${len + r * 2}" height="${r * 2}" rx="${r}" fill="${hatchFill}" stroke="${stroke}" stroke-width="0.55"/>
          <line x1="${-r - 2}" y1="0" x2="${len + r + 2}" y2="0" stroke="#22579c" stroke-width="0.22" stroke-dasharray="5 1.5 1.2 1.5"/>
          <line x1="0" y1="${-r - 2}" x2="0" y2="${r + 2}" stroke="#22579c" stroke-width="0.22"/>
          <line x1="${len}" y1="${-r - 2}" x2="${len}" y2="${r + 2}" stroke="#22579c" stroke-width="0.22"/>
        </g>`;
        break;
      }
      case "Polygon": {
        svg += `<polygon points="${e.points.map((p) => p.join(",")).join(" ")}" fill="${hatchFill}" stroke="${stroke}" stroke-width="0.55"/>`;
        break;
      }
      case "Center Mark": {
        const sz = e.size || 6;
        svg += `<g stroke="${isSel ? "#1280ff" : "#22579c"}" stroke-width="0.3">
          <line x1="${e.x - sz}" y1="${e.y}" x2="${e.x + sz}" y2="${e.y}"/>
          <line x1="${e.x}" y1="${e.y - sz}" x2="${e.x}" y2="${e.y + sz}"/>
        </g>`;
        break;
      }
      case "Dimension": {
        if (e.dimension) {
          svg += sheetDimensionSvg(references, e, units, isSel);
          break;
        }
        const dCol = isSel ? "#1280ff" : "#1c4982";
        if (e.mode === "diameter") {
          const ang = Math.atan2(e.ty - e.cy, e.tx - e.cx);
          const ex = e.cx + Math.cos(ang) * e.r;
          const ey = e.cy + Math.sin(ang) * e.r;
          const dir = e.tx >= e.cx ? 1 : -1;
          const shelfX = e.tx + dir * 12;
          svg += `<g stroke="${dCol}" fill="${dCol}" stroke-width="0.32">
            <line x1="${ex}" y1="${ey}" x2="${e.tx}" y2="${e.ty}"/>
            <line x1="${e.tx}" y1="${e.ty}" x2="${shelfX}" y2="${e.ty}"/>
            ${arrowPoly(ex, ey, e.tx - ex, e.ty - ey)}
            <text x="${(e.tx + shelfX) / 2}" y="${e.ty - 1.2}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.6" stroke="none">${esc(e.label || "Ø" + (e.r * 2).toFixed(2))}</text>
          </g>`;
        } else {
          const [x1, y1] = e.p1,
            [x2, y2] = e.p2;
          const dx = Math.abs(x2 - x1),
            dy = Math.abs(y2 - y1);
          const ox = e.ox ?? (x1 + x2) / 2;
          const oy = e.oy ?? Math.min(y1, y2) - 10;
          const horizontal =
            e.orient === "H" ||
            (e.orient !== "V" && Math.abs(oy - (y1 + y2) / 2) >= Math.abs(ox - (x1 + x2) / 2) && dx >= 0.5);
          if (horizontal) {
            const val = e.label || dx.toFixed(2);
            const mx = (x1 + x2) / 2;
            const s1 = oy < y1 ? -2 : 2;
            const s2 = oy < y2 ? -2 : 2;
            svg += `<g stroke="${dCol}" fill="${dCol}" stroke-width="0.32">
              <line x1="${x1}" y1="${y1}" x2="${x1}" y2="${oy + s1}"/>
              <line x1="${x2}" y1="${y2}" x2="${x2}" y2="${oy + s2}"/>
              <line x1="${x1}" y1="${oy}" x2="${x2}" y2="${oy}"/>
              ${arrowPoly(x1, oy, x2 > x1 ? 1 : -1, 0)}
              ${arrowPoly(x2, oy, x2 > x1 ? -1 : 1, 0)}
              <rect x="${mx - val.length * 1.15 - 1}" y="${oy - 2.3}" width="${val.length * 2.3 + 2}" height="4.2" fill="#ffffff" stroke="none"/>
              <text x="${mx}" y="${oy + 1.2}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.6" stroke="none">${esc(val)}</text>
            </g>`;
          } else {
            const val = e.label || dy.toFixed(2);
            const my = (y1 + y2) / 2;
            const s1 = ox < x1 ? -2 : 2;
            const s2 = ox < x2 ? -2 : 2;
            svg += `<g stroke="${dCol}" fill="${dCol}" stroke-width="0.32">
              <line x1="${x1}" y1="${y1}" x2="${ox + s1}" y2="${y1}"/>
              <line x1="${x2}" y1="${y2}" x2="${ox + s2}" y2="${y2}"/>
              <line x1="${ox}" y1="${y1}" x2="${ox}" y2="${y2}"/>
              ${arrowPoly(ox, y1, 0, y2 > y1 ? 1 : -1)}
              ${arrowPoly(ox, y2, 0, y2 > y1 ? -1 : 1)}
              <rect x="${ox - 2.4}" y="${my - 4.2}" width="4.8" height="8.4" fill="#ffffff" stroke="none"/>
              <text x="${ox + 1.1}" y="${my}" text-anchor="middle" transform="rotate(-90 ${ox + 1.1} ${my})" font-family="Tahoma, Arial" font-size="3.6" stroke="none">${esc(val)}</text>
            </g>`;
          }
        }
        break;
      }
      case "Note": {
        const col = isSel ? "#1280ff" : "#11161d";
        if (e.lx != null && e.ly != null) {
          svg += `<g stroke="${col}" fill="${col}" stroke-width="0.32">
            <line x1="${e.lx}" y1="${e.ly}" x2="${e.x}" y2="${e.y}"/>
            ${arrowPoly(e.lx, e.ly, e.x - e.lx, e.y - e.ly)}
          </g>`;
        }
        const own = e.saved
          ? ` xml:space="preserve"${e.turn ? ` transform="rotate(${+e.turn} ${e.x} ${e.y})"` : ""}${e.wide ? ` textLength="${+e.wide}" lengthAdjust="spacingAndGlyphs"` : ""}${e.bold ? ' font-weight="bold"' : ""}${e.italic ? ' font-style="italic"' : ""}`
          : "";
        svg += `<text x="${e.x}" y="${e.y}" font-family="${e.font ? esc(e.font) + ", " : ""}Tahoma, Arial" font-size="${e.fontSize || 4.2}" fill="${isSel ? col : esc(e.color || col)}"${own}>${esc(e.text)}</text>`;
        break;
      }
      case "Balloon": {
        const col = isSel ? "#1280ff" : "#1a3c6b";
        svg += `<g stroke="${col}" fill="${col}" stroke-width="0.38">
          <line x1="${e.tx}" y1="${e.ty}" x2="${e.cx}" y2="${e.cy}"/>
          ${arrowPoly(e.tx, e.ty, e.cx - e.tx, e.cy - e.ty)}
          ${bubble(e.cx, e.cy, 5.2, e.shape)}
          <text x="${e.cx}" y="${e.cy + 1.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="4.2" font-weight="bold" stroke="none">${esc(e.num)}</text>
        </g>`;
        break;
      }
      case "Datum Feature": {
        const col = isSel ? "#1280ff" : "#1a3c6b";
        svg += `<g stroke="${col}" fill="${col}" stroke-width="0.38">
          <polygon points="${e.x},${e.y} ${e.x - 3},${e.y + 4} ${e.x + 3},${e.y + 4}"/>
          <line x1="${e.x}" y1="${e.y + 4}" x2="${e.x}" y2="${e.y + 10}"/>
          <rect x="${e.x - 4.2}" y="${e.y + 10}" width="8.4" height="8.4" fill="#ffffff" stroke="${col}" stroke-width="0.42"/>
          <text x="${e.x}" y="${e.y + 15.8}" text-anchor="middle" font-family="Tahoma, Arial" font-size="4.8" font-weight="bold" stroke="none">${esc(e.letter || "A")}</text>
        </g>`;
        break;
      }
      case "Section Line": {
        const col = isSel ? "#1280ff" : "#b81d18";
        const [x1, y1] = e.p1,
          [x2, y2] = e.p2;
        // Arrows point the way the section is viewed, square to each leg.
        const side = e.flip ? -1 : 1, mid = e.bend;
        const normal = (a, b) => {
          const m = dist(a, b) || 1;
          return [(-(b[1] - a[1]) / m) * side, ((b[0] - a[0]) / m) * side];
        };
        const [nx, ny] = normal(e.p1, mid || e.p2), [mx, my] = normal(mid || e.p1, e.p2);
        svg += `<g stroke="${col}" fill="${col}" stroke-width="0.5">
          <polyline points="${[e.p1, mid, e.p2].filter(Boolean).map((p) => p.join()).join(" ")}" fill="none" stroke-dasharray="6 1.5 1.5 1.5"/>
          <line x1="${x1}" y1="${y1}" x2="${x1 + nx * 8}" y2="${y1 + ny * 8}"/>
          <line x1="${x2}" y1="${y2}" x2="${x2 + mx * 8}" y2="${y2 + my * 8}"/>
          ${arrowPoly(x1 + nx * 8, y1 + ny * 8, -nx, -ny, 3.2, 1.3)}
          ${arrowPoly(x2 + mx * 8, y2 + my * 8, -mx, -my, 3.2, 1.3)}
          <text x="${x1 + nx * 11}" y="${y1 + ny * 11 + 1.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="4.8" font-weight="bold" stroke="none">${esc(e.letter || "A")}</text>
          <text x="${x2 + mx * 11}" y="${y2 + my * 11 + 1.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="4.8" font-weight="bold" stroke="none">${esc(e.letter || "A")}</text>
        </g>`;
        break;
      }
      case "Detail View": {
        const col = isSel ? "#1280ff" : "#1c4982";
        svg += `<g stroke="${col}" fill="none" stroke-width="0.4">
          <circle cx="${e.cx}" cy="${e.cy}" r="${e.r}" stroke-dasharray="3.5 2"/>
          <text x="${e.cx + e.r * 0.75 + 2}" y="${e.cy - e.r * 0.75 - 1}" font-family="Tahoma, Arial" font-size="4.5" font-weight="bold" fill="${col}" stroke="none">${esc(e.letter || "B")}</text>
        </g>`;
        break;
      }
      case "BOM Table": {
        const rowsData = e.rows || [];
        const tw = 112,
          rh = 6.5;
        const th = (rowsData.length + 1) * rh;
        const x = e.x,
          y = e.y;
        svg += `<g stroke="${isSel ? "#1280ff" : "#14181f"}" stroke-width="0.38">
          <rect x="${x}" y="${y}" width="${tw}" height="${th}" fill="#ffffff"/>
          <rect x="${x}" y="${y}" width="${tw}" height="${rh}" fill="#e6eef8"/>
          <line x1="${x + 14}" y1="${y}" x2="${x + 14}" y2="${y + th}"/>
          <line x1="${x + 48}" y1="${y}" x2="${x + 48}" y2="${y + th}"/>
          <line x1="${x + 96}" y1="${y}" x2="${x + 96}" y2="${y + th}"/>`;
        const headers = ["ITEM", "PART NUMBER", "DESCRIPTION", "QTY"];
        const xs = [x + 7, x + 31, x + 72, x + 104];
        headers.forEach((hTxt, hi) => {
          svg += `<text x="${xs[hi]}" y="${y + 4.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="2.9" font-weight="bold" fill="#183357" stroke="none">${hTxt}</text>`;
        });
        rowsData.forEach((r, ri) => {
          const ry = y + (ri + 1) * rh;
          svg += `<line x1="${x}" y1="${ry}" x2="${x + tw}" y2="${ry}"/>`;
          r.forEach((cell, ci) => {
            svg += `<text x="${xs[ci]}" y="${ry + 4.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="2.9" fill="#14181f" stroke="none">${esc(cell)}</text>`;
          });
        });
        svg += `</g>`;
        break;
      }
      // Dimension lines, tables and the sheet format of a SOLIDWORKS drawing.
      case "Saved Linework": {
        const dashes = { hidden: "2 1", centre: "6 1.2 1 1.2" };
        for (const s of e.strokes)
          svg += `<path d="${esc(s.d)}" fill="none" stroke="${esc(s.color || "#11161d")}" stroke-width="0.18"${dashes[s.dash] ? ` stroke-dasharray="${dashes[s.dash]}"` : ""}/>`;
        for (const f of e.fills) svg += `<path d="${esc(f.d)}" fill="${esc(f.color || "#11161d")}"/>`;
        break;
      }
      case "Model View": {
        if (e.crop) {
          // The part of the saved sheet picture that shows this view. The
          // picture holds the sheet centred.
          const [sw, sh] = e.crop, ph = Math.max(sh, sw / e.shape), pw = ph * e.shape;
          svg += `<svg x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" viewBox="${e.from[0]} ${e.from[1]} ${e.w} ${e.h}"><image href="${esc(e.img)}" x="${(sw - pw) / 2}" y="${(sh - ph) / 2}" width="${pw}" height="${ph}"/></svg>`;
          if (isSel || !opts.exportMode)
            svg += `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="none" stroke="${isSel ? "#1280ff" : "#c77700"}" stroke-width="0.3" stroke-dasharray="3 2"/>`;
          svg += `<text x="${e.x + e.w / 2}" y="${e.y + e.h + 3}" text-anchor="middle" font-family="Tahoma, Arial" font-size="2.4" fill="#a05f00">${esc(e.note)}</text>`;
          break;
        }
        if (e.lines) {
          const path = (list) => list.map((l) => `M${l[0]} ${l[1]}L${l[2]} ${l[3]}`).join("");
          const clip = e.round && `view-clip-${idx}`;
          svg += `<g transform="translate(${e.x} ${e.y})" fill="none" stroke="#11161d" stroke-linecap="round">
            <rect width="${Math.max(e.w, 0.1)}" height="${Math.max(e.h, 0.1)}" fill="#fff" fill-opacity="0" stroke="none"/>
            ${clip ? `<clipPath id="${clip}"><circle cx="${e.c[0]}" cy="${e.c[1]}" r="${e.round}"/></clipPath><circle cx="${e.c[0]}" cy="${e.c[1]}" r="${e.round}" stroke-width="0.25"/>` : ""}
            ${e.hatch?.length ? `<path ${clip ? `clip-path="url(#${clip})"` : ""} d="${e.hatch.map((loop) => "M" + loop.map((p) => p.join(" ")).join("L") + "Z").join("")}" fill="url(#ansi31)" fill-rule="evenodd" stroke="none"/>` : ""}
            ${e.hidden.length ? `<path d="${path(e.hidden)}" stroke-width="0.25" stroke-dasharray="2 1"/>` : ""}
            <path d="${path(e.lines)}" stroke-width="0.5"/>
            ${e.thin?.length ? `<path d="${path(e.thin)}" stroke-width="0.25"/>` : ""}
            ${e.alternate?.length ? `<path d="${path(e.alternate)}" stroke-width="0.3" stroke-dasharray="6 1.2 1 1.2 1 1.2"/>` : ""}
            ${e.breakLines ? `<path d="${e.breakLines.map((l) => "M" + l.map((p) => p.join(" ")).join("L")).join("")}" stroke-width="0.25"/>` : ""}
          </g>`;
          if (isSel) svg += `<rect x="${e.x - 3}" y="${e.y - 3}" width="${e.w + 6}" height="${e.h + 6}" fill="none" stroke="#1280ff" stroke-width="0.45" stroke-dasharray="3 2"/>`;
          const own = e.factor || e.ownScale;
          const words = [e.caption, own && e.scaleValue ? "SCALE " + scaleText(e.scaleValue).replace(":", " : ") : "", e.error && !opts.exportMode ? "⚠ " + e.error : ""].filter(Boolean);
          words.forEach((t, i) => (svg += `<text x="${e.x + e.c[0]}" y="${e.y + e.h + 7 + i * 5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="4" font-weight="bold" fill="#14181f">${esc(t)}</text>`));
          break;
        }
        svg += `<image href="${e.img}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" preserveAspectRatio="xMidYMid meet"/>`;
        if (isSel) {
          svg += `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" fill="none" stroke="#1280ff" stroke-width="0.45" stroke-dasharray="3 2"/>`;
        }
        svg += `<text x="${e.x + e.w / 2}" y="${e.y + e.h + 4.5}" text-anchor="middle" font-family="Tahoma, Arial" font-size="3.6" font-weight="bold" fill="#14181f">${esc(e.label)}</text>`;
        break;
      }
    }
    svg += `</g>`;
  });

  if (preview && !opts.exportMode) svg += preview;

  return { W, H, inner: svg };
}

export function buildStandaloneSvg(doc) {
  const { W, H, inner } = renderSheetSvgContent(doc, { exportMode: true });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
}

export function exportDrawingPng(doc, callback) {
  const svgStr = buildStandaloneSvg(doc);
  const { W, H } = renderSheetSvgContent(doc, { exportMode: true });
  const scale = 2400 / W;
  const img = new Image();
  const blob = new Blob([svgStr], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = Math.round(W * scale);
    c.height = Math.round(H * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    c.toBlob((pngBlob) => callback(pngBlob), "image/png");
  };
  img.src = url;
}

// Hit test a 2D entity in sheet mm coordinates
export function hitTestEntity(entities, pt, tol = 4) {
  // What lies on a view is picked before the view itself.
  const over = hitAmong(entities, pt, tol, false);
  return over < 0 ? hitAmong(entities, pt, tol, true) : over;
}
function hitAmong(entities, pt, tol, views) {
  for (let i = entities.length - 1; i >= 0; i--) {
    const e = entities[i];
    if ((e.type === "Model View") !== views) continue;
    if (annotation[e.type]) {
      if (annotationHit(e, pt, 1)) return i;
    } else if (e.type === "Model Dimension") {
      continue;
    } else if (e.type === "Circle" || e.type === "Detail View") {
      const d = dist(pt, [e.cx, e.cy]);
      if (Math.abs(d - e.r) <= tol || (d <= e.r && e.type === "Circle")) return i;
    } else if (e.type === "Rectangle" || e.type === "Center Rectangle") {
      const minX = Math.min(e.x1, e.x2),
        maxX = Math.max(e.x1, e.x2);
      const minY = Math.min(e.y1, e.y2),
        maxY = Math.max(e.y1, e.y2);
      if (
        pt[0] >= minX - tol &&
        pt[0] <= maxX + tol &&
        pt[1] >= minY - tol &&
        pt[1] <= maxY + tol
      )
        return i;
    } else if (e.type === "Line" || e.type === "Hidden Line" || e.type === "Centerline" || e.type === "Polygon") {
      const pts = e.type === "Polygon" ? [...e.points, e.points[0]] : e.points;
      for (let k = 0; k < pts.length - 1; k++) {
        if (distPointToSeg(pt, pts[k], pts[k + 1]) <= tol) return i;
      }
      if (e.type === "Polygon" && pointInPoly(pt, e.points)) return i;
    } else if (e.type === "Straight Slot") {
      if (distPointToSeg(pt, e.p1, e.p2) <= (e.r || 8) + tol) return i;
    } else if (e.type === "3 Point Arc") {
      if (
        dist(pt, e.p1) <= tol ||
        dist(pt, e.p2) <= tol ||
        dist(pt, e.p3) <= tol
      )
        return i;
      const arc = arcFrom3Pts(e.p1, e.p2, e.p3);
      if (arc && Math.abs(dist(pt, [arc.cx, arc.cy]) - arc.r) <= tol) {
        const angle = Math.atan2(pt[1] - arc.cy, pt[0] - arc.cx);
        const turn = arc.sweep ? angle - arc.start : arc.start - angle;
        if ((turn + 2 * Math.PI) % (2 * Math.PI) <= arc.span) return i;
      }
    } else if (e.type === "Note") {
      if (
        pt[0] >= e.x - tol &&
        pt[0] <= e.x + (e.wide || (e.text?.length || 6) * 3) + tol &&
        Math.abs(pt[1] - e.y) <= 5
      )
        return i;
    } else if (e.type === "Balloon") {
      if (dist(pt, [e.cx, e.cy]) <= 7) return i;
    } else if (e.type === "Center Mark" || e.type === "Datum Feature") {
      if (dist(pt, [e.x, e.y]) <= 10) return i;
    } else if (e.type === "Section Line") {
      if (e.bend ? Math.min(distPointToSeg(pt, e.p1, e.bend), distPointToSeg(pt, e.bend, e.p2)) <= tol + 2 : distPointToSeg(pt, e.p1, e.p2) <= tol + 2) return i;
    } else if (e.type === "Dimension") {
      if (e.mode === "diameter" && dist(pt, [e.tx, e.ty]) <= 10) return i;
      if (e.ox != null && dist(pt, [e.ox, e.oy]) <= 12) return i;
    } else if (e.type === "BOM Table") {
      if (pt[0] >= e.x && pt[0] <= e.x + 112 && pt[1] >= e.y && pt[1] <= e.y + ((e.rows?.length || 0) + 1) * 6.5)
        return i;
    } else if (e.type === "Model View") {
      if (
        pt[0] >= e.x &&
        pt[0] <= e.x + e.w &&
        pt[1] >= e.y &&
        pt[1] <= e.y + e.h
      )
        return i;
    }
  }
  return -1;
}

function distPointToSeg(p, a, b) {
  const vx = b[0] - a[0],
    vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return dist(p, a);
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2),
  );
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

function pointInPoly(p, vs) {
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i][0],
      yi = vs[i][1];
    const xj = vs[j][0],
      yj = vs[j][1];
    const intersect =
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Collect snap vertices (endpoints, centers, corners) from existing 2D entities
export function collectSnapPoints(entities) {
  const pts = [];
  for (const e of entities) {
    if (e.type === "Model View" && e.lines)
      pts.push(...e.circles.map((c) => [e.x + c.x, e.y + c.y]), ...[...e.lines, ...e.hidden].filter((l) => !e.circles.some((c) => onCircle(c, l))).flatMap((l) => [[e.x + l[0], e.y + l[1]], [e.x + l[2], e.y + l[3]]]));
    if (annotation[e.type]) continue;
    if (e.points) pts.push(...e.points);
    if (e.p1) pts.push(e.p1);
    if (e.p2) pts.push(e.p2);
    if (e.p3) pts.push(e.p3);
    if (e.cx != null && e.cy != null) pts.push([e.cx, e.cy]);
    if (e.x1 != null) {
      pts.push(
        [e.x1, e.y1],
        [e.x2, e.y1],
        [e.x2, e.y2],
        [e.x1, e.y2],
        [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2],
      );
    }
  }
  return pts;
}

export function previewMarkup(tool, pts, cur, unitFactor = 1, unitLen = "mm") {
  if (!pts.length || !cur) return "";
  const fmt = (v) => (v * unitFactor).toFixed(2);
  let out = "";
  const a = pts[0];
  const last = pts[pts.length - 1];

  // H/V inference guide
  if (Math.abs(cur[1] - last[1]) < 0.05 && Math.abs(cur[0] - last[0]) > 0.5) {
    out += `<line x1="0" y1="${cur[1]}" x2="700" y2="${cur[1]}" stroke="#4e94e4" stroke-width="0.22" stroke-dasharray="2 1.5"/>`;
  } else if (Math.abs(cur[0] - last[0]) < 0.05 && Math.abs(cur[1] - last[1]) > 0.5) {
    out += `<line x1="${cur[0]}" y1="0" x2="${cur[0]}" y2="500" stroke="#4e94e4" stroke-width="0.22" stroke-dasharray="2 1.5"/>`;
  }

  let dimTxt = "";
  if (tool === "Line" || tool === "Hidden Line" || tool === "Centerline" || tool === "Polygon") {
    const dash =
      tool === "Hidden Line"
        ? 'stroke-dasharray="2.8 1.8"'
        : tool === "Centerline"
          ? 'stroke-dasharray="6 1.5 1.5 1.5"'
          : "";
    out += `<polyline fill="none" stroke="#1280ff" stroke-width="0.5" ${dash} points="${[...pts, cur].map((p) => p.join(",")).join(" ")}"/>`;
    dimTxt = `L ${fmt(dist(last, cur))} ${unitLen}`;
  } else if (tool === "Rectangle") {
    const x = Math.min(a[0], cur[0]),
      y = Math.min(a[1], cur[1]);
    const w = Math.abs(cur[0] - a[0]),
      h = Math.abs(cur[1] - a[1]);
    out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgba(18,128,255,0.08)" stroke="#1280ff" stroke-width="0.5"/>`;
    dimTxt = `${fmt(w)} × ${fmt(h)} ${unitLen}`;
  } else if (tool === "Center Rectangle") {
    const dx = Math.abs(cur[0] - a[0]),
      dy = Math.abs(cur[1] - a[1]);
    out += `<rect x="${a[0] - dx}" y="${a[1] - dy}" width="${dx * 2}" height="${dy * 2}" fill="rgba(18,128,255,0.08)" stroke="#1280ff" stroke-width="0.5"/>`;
    dimTxt = `${fmt(dx * 2)} × ${fmt(dy * 2)} ${unitLen}`;
  } else if (tool === "Circle" || /^(Detail|Crop) View$/.test(tool)) {
    const r = dist(a, cur);
    out += `<circle cx="${a[0]}" cy="${a[1]}" r="${r}" fill="rgba(18,128,255,0.08)" stroke="#1280ff" stroke-width="0.5" ${/^(Detail|Crop) View$/.test(tool) ? 'stroke-dasharray="3 2"' : ""}/>`;
    dimTxt = `Ø ${fmt(r * 2)} ${unitLen}`;
  } else if (tool === "3 Point Arc") {
    if (pts.length === 1) {
      out += `<line x1="${a[0]}" y1="${a[1]}" x2="${cur[0]}" y2="${cur[1]}" stroke="#1280ff" stroke-width="0.4" stroke-dasharray="2 1.5"/>`;
      dimTxt = `Chord ${fmt(dist(a, cur))} ${unitLen}`;
    } else {
      const arc = arcFrom3Pts(pts[0], pts[1], cur);
      if (arc) {
        out += `<path d="M ${pts[0][0]} ${pts[0][1]} A ${arc.r} ${arc.r} 0 ${arc.largeArc} ${arc.sweep} ${pts[1][0]} ${pts[1][1]}" fill="none" stroke="#1280ff" stroke-width="0.55"/>`;
        dimTxt = `R ${fmt(arc.r)} ${unitLen}`;
      }
    }
  } else if (tool === "Straight Slot") {
    const len = dist(a, cur);
    const ang = (Math.atan2(cur[1] - a[1], cur[0] - a[0]) * 180) / Math.PI;
    out += `<g transform="translate(${a[0]} ${a[1]}) rotate(${ang})">
      <rect x="-8" y="-8" width="${len + 16}" height="16" rx="8" fill="rgba(18,128,255,0.08)" stroke="#1280ff" stroke-width="0.5"/>
    </g>`;
    dimTxt = `Slot ${fmt(len)} ${unitLen}`;
  } else if (tool === "Balloon") {
    out += `<line x1="${a[0]}" y1="${a[1]}" x2="${cur[0]}" y2="${cur[1]}" stroke="#1280ff" stroke-width="0.4"/>`;
    out += `<circle cx="${cur[0]}" cy="${cur[1]}" r="5.2" fill="#fff8d1" stroke="#1280ff" stroke-width="0.45"/>`;
  } else if (tool === "Section View") {
    out += `<line x1="${a[0]}" y1="${a[1]}" x2="${cur[0]}" y2="${cur[1]}" stroke="#c92420" stroke-width="0.55" stroke-dasharray="5 1.5 1.5 1.5"/>`;
  }

  if (dimTxt) {
    const bw = dimTxt.length * 2.1 + 4;
    out += `<g transform="translate(${cur[0] + 4} ${cur[1] - 7})">
      <rect x="0" y="0" width="${bw}" height="5.4" rx="0.8" fill="#ffffe6" stroke="#7c8ea6" stroke-width="0.25"/>
      <text x="2" y="3.8" font-family="Tahoma, Arial" font-size="3.1" fill="#162840">${esc(dimTxt)}</text>
    </g>`;
  }
  return out;
}
