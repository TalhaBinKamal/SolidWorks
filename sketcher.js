import * as T from "three";

// ============================================================================
// SOLIDWORKS 2014 PARAMETRIC 2D SKETCH, SMART DIMENSION & RELATION ENGINE
// ============================================================================

const tau = Math.PI * 2;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const midPt = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function nextEntId(sketch) {
  sketch._nextId = (sketch._nextId || 1) + 1;
  return "e" + sketch._nextId;
}

// Parse SolidWorks Modify dialog expressions: supports "50", "25+10", "120/2", "2in", "3cm", "45mm"
export function parseDimensionExpr(raw, unitFactor = 1) {
  let s = String(raw ?? "").trim().toLowerCase();
  if (!s) return NaN;
  let unitMult = 1 / unitFactor; // convert from active document unit back to internal mm
  if (s.endsWith("mm")) {
    s = s.slice(0, -2).trim();
    unitMult = 1;
  } else if (s.endsWith("cm")) {
    s = s.slice(0, -2).trim();
    unitMult = 10;
  } else if (s.endsWith("in") || s.endsWith('"')) {
    s = s.replace(/(in|")$/, "").trim();
    unitMult = 25.4;
  } else if (s.endsWith("m") && !s.endsWith("mm") && !s.endsWith("cm")) {
    s = s.slice(0, -1).trim();
    unitMult = 1000;
  } else if (s.endsWith("deg") || s.endsWith("°")) {
    s = s.replace(/(deg|°)$/, "").trim();
    unitMult = 1;
  }
  // Safe arithmetic evaluation (+, -, *, /, parentheses, decimals)
  if (!/^[0-9.+\-*/()\s]+$/.test(s)) return NaN;
  try {
    const val = Function('"use strict";return (' + s + ")")();
    return Number.isFinite(val) ? val * unitMult : NaN;
  } catch {
    return NaN;
  }
}

// Ensure a sketch feature has the modern multi-entity structure (upgrading legacy single-shape sketches seamlessly)
export function ensureSketchEntities(f) {
  if (!f) return f;
  if (!Array.isArray(f.entities)) {
    f.entities = [];
    if (f.kind === "Circle" && f.points?.[0]) {
      f.entities.push({
        id: nextEntId(f),
        kind: "circle",
        cx: f.points[0][0],
        cy: f.points[0][1],
        r: f.radius || 20,
      });
    } else if (f.kind === "Straight Slot" && f.points?.length >= 2) {
      f.entities.push({
        id: nextEntId(f),
        kind: "slot",
        x1: f.points[0][0],
        y1: f.points[0][1],
        x2: f.points[1][0],
        y2: f.points[1][1],
        r: f.radius || 8,
      });
    } else if (
      (f.kind === "Rectangle" || f.kind === "Center Rectangle") &&
      f.points?.length === 4
    ) {
      const xs = f.points.map((p) => p[0]);
      const ys = f.points.map((p) => p[1]);
      f.entities.push({
        id: nextEntId(f),
        kind: "rect",
        centered: f.kind === "Center Rectangle",
        x1: Math.min(...xs),
        y1: Math.min(...ys),
        x2: Math.max(...xs),
        y2: Math.max(...ys),
        fillets: [0, 0, 0, 0],
      });
    } else if (f.points?.length >= 2) {
      if (f.kind === "Polygon" && f.points.length >= 3) {
        f.entities.push({
          id: nextEntId(f),
          kind: "polygon",
          points: f.points.map((p) => [p[0], p[1]]),
        });
      } else {
        for (let i = 0; i < f.points.length - 1; i++) {
          f.entities.push({
            id: nextEntId(f),
            kind: f.kind === "Centerline" ? "centerline" : "line",
            x1: f.points[i][0],
            y1: f.points[i][1],
            x2: f.points[i + 1][0],
            y2: f.points[i + 1][1],
          });
        }
        if (f.closed && f.points.length >= 3) {
          const last = f.points[f.points.length - 1];
          f.entities.push({
            id: nextEntId(f),
            kind: "line",
            x1: last[0],
            y1: last[1],
            x2: f.points[0][0],
            y2: f.points[0][1],
          });
        }
      }
    }
  }
  f.dimensions ??= [];
  f.relations ??= [];
  syncLegacySketchFields(f);
  return f;
}

// Keep legacy fields (points, closed, radius, kind) synchronized for backward compatibility
export function syncLegacySketchFields(f) {
  const ents = f.entities || [];
  if (!ents.length) return;
  const solid = ents.filter((e) => e.kind !== "centerline" && e.kind !== "point");
  const first = solid[0] || ents[0];
  if (first.kind === "rect") {
    f.kind = first.centered ? "Center Rectangle" : "Rectangle";
    f.closed = true;
    f.points = [
      [first.x1, first.y1],
      [first.x2, first.y1],
      [first.x2, first.y2],
      [first.x1, first.y2],
    ];
    delete f.radius;
  } else if (first.kind === "circle") {
    f.kind = "Circle";
    f.closed = true;
    f.points = [[first.cx, first.cy]];
    f.radius = first.r;
  } else if (first.kind === "slot") {
    f.kind = "Straight Slot";
    f.closed = true;
    f.points = [
      [first.x1, first.y1],
      [first.x2, first.y2],
    ];
    f.radius = first.r;
  } else if (first.kind === "polygon") {
    f.kind = "Polygon";
    f.closed = true;
    f.points = first.points.map((p) => [p[0], p[1]]);
    delete f.radius;
  } else if (first.kind === "line" || first.kind === "centerline") {
    f.kind = first.kind === "centerline" ? "Centerline" : "Line";
    const loops = extractClosedLoopsFromLines(ents);
    f.closed = loops.length > 0;
    f.points = loops.length
      ? loops[0]
      : [
          [first.x1, first.y1],
          [first.x2, first.y2],
        ];
    delete f.radius;
  }
}

// ============================================================================
// PARAMETRIC CONSTRAINT & DIMENSION SOLVER
// ============================================================================
export function solveSketch(sketch) {
  ensureSketchEntities(sketch);
  const byId = new Map(sketch.entities.map((e) => [e.id, e]));

  // Run 6 relaxation passes to enforce relations + smart dimensions cleanly
  for (let pass = 0; pass < 6; pass++) {
    // 1. Geometric Relations
    for (const rel of sketch.relations) {
      const a = byId.get(rel.a);
      const b = rel.b ? byId.get(rel.b) : null;
      if (!a) continue;

      if (rel.type === "Horizontal" && (a.kind === "line" || a.kind === "centerline")) {
        const my = (a.y1 + a.y2) / 2;
        a.y1 = my;
        a.y2 = my;
      } else if (rel.type === "Vertical" && (a.kind === "line" || a.kind === "centerline")) {
        const mx = (a.x1 + a.x2) / 2;
        a.x1 = mx;
        a.x2 = mx;
      } else if (rel.type === "Equal" && b) {
        if (a.kind === "circle" && b.kind === "circle") {
          b.r = a.r;
        } else if (
          (a.kind === "line" || a.kind === "centerline") &&
          (b.kind === "line" || b.kind === "centerline")
        ) {
          const la = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
          const lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) || 1;
          const ang = Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
          b.x2 = b.x1 + Math.cos(ang) * la;
          b.y2 = b.y1 + Math.sin(ang) * la;
        }
      } else if (rel.type === "Concentric" && b) {
        if (a.kind === "circle" && b.kind === "circle") {
          b.cx = a.cx;
          b.cy = a.cy;
        }
      } else if (rel.type === "Parallel" && b && a.kind === "line" && b.kind === "line") {
        const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
        const lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
        b.x2 = b.x1 + Math.cos(ang) * lb;
        b.y2 = b.y1 + Math.sin(ang) * lb;
      } else if (rel.type === "Perpendicular" && b && a.kind === "line" && b.kind === "line") {
        const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1) + Math.PI / 2;
        const lb = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
        b.x2 = b.x1 + Math.cos(ang) * lb;
        b.y2 = b.y1 + Math.sin(ang) * lb;
      } else if (rel.type === "Coincident") {
        if (rel.toOrigin) {
          if (a.kind === "circle") {
            a.cx = 0;
            a.cy = 0;
          } else if (a.kind === "rect") {
            const w = a.x2 - a.x1,
              h = a.y2 - a.y1;
            if (a.centered) {
              a.x1 = -w / 2;
              a.x2 = w / 2;
              a.y1 = -h / 2;
              a.y2 = h / 2;
            } else {
              a.x1 = 0;
              a.y1 = 0;
              a.x2 = w;
              a.y2 = h;
            }
          } else if (a.kind === "line" || a.kind === "centerline") {
            a.x1 = 0;
            a.y1 = 0;
          }
        } else if (b && a.kind === "line" && b.kind === "line") {
          b.x1 = a.x2;
          b.y1 = a.y2;
        }
      } else if (rel.type === "Tangent" && b) {
        if (a.kind === "circle" && b.kind === "circle") {
          const ang = Math.atan2(b.cy - a.cy, b.cx - a.cx);
          b.cx = a.cx + Math.cos(ang) * (a.r + b.r);
          b.cy = a.cy + Math.sin(ang) * (a.r + b.r);
        }
      }
    }

    // 2. Smart Dimensions (Parametrically drive geometry!)
    for (const d of sketch.dimensions) {
      const val = Math.max(0.1, Number(d.value) || 0.1);
      const ent = byId.get(d.entityId);
      if (!ent) continue;

      if (d.kind === "diameter" && ent.kind === "circle") {
        ent.r = val / 2;
      } else if (d.kind === "radius" && (ent.kind === "arc" || ent.kind === "slot")) {
        ent.r = val;
      } else if (d.kind === "rectWidth" && ent.kind === "rect") {
        if (ent.centered) {
          const cx = (ent.x1 + ent.x2) / 2;
          ent.x1 = cx - val / 2;
          ent.x2 = cx + val / 2;
        } else {
          ent.x2 = ent.x1 + val;
        }
      } else if (d.kind === "rectHeight" && ent.kind === "rect") {
        if (ent.centered) {
          const cy = (ent.y1 + ent.y2) / 2;
          ent.y1 = cy - val / 2;
          ent.y2 = cy + val / 2;
        } else {
          ent.y2 = ent.y1 + val;
        }
      } else if (d.kind === "lineLength" && (ent.kind === "line" || ent.kind === "centerline")) {
        const dx = ent.x2 - ent.x1,
          dy = ent.y2 - ent.y1;
        const ang = Math.atan2(dy, dx);
        if (d.orient === "H") {
          ent.x2 = ent.x1 + Math.sign(dx || 1) * val;
        } else if (d.orient === "V") {
          ent.y2 = ent.y1 + Math.sign(dy || 1) * val;
        } else {
          ent.x2 = ent.x1 + Math.cos(ang) * val;
          ent.y2 = ent.y1 + Math.sin(ang) * val;
        }
      } else if (d.kind === "slotLength" && ent.kind === "slot") {
        const ang = Math.atan2(ent.y2 - ent.y1, ent.x2 - ent.x1);
        ent.x2 = ent.x1 + Math.cos(ang) * val;
        ent.y2 = ent.y1 + Math.sin(ang) * val;
      } else if (d.kind === "originX") {
        if (ent.kind === "circle") ent.cx = val * (d.sign || 1);
        else if (ent.kind === "rect") {
          const w = ent.x2 - ent.x1;
          ent.x1 = val * (d.sign || 1);
          ent.x2 = ent.x1 + w;
        }
      } else if (d.kind === "originY") {
        if (ent.kind === "circle") ent.cy = val * (d.sign || 1);
        else if (ent.kind === "rect") {
          const h = ent.y2 - ent.y1;
          ent.y1 = val * (d.sign || 1);
          ent.y2 = ent.y1 + h;
        }
      } else if (d.kind === "distance" && d.entityB) {
        const entB = byId.get(d.entityB);
        if (entB && ent.kind === "circle" && entB.kind === "circle") {
          if (d.orient === "H") entB.cx = ent.cx + Math.sign(entB.cx - ent.cx || 1) * val;
          else if (d.orient === "V") entB.cy = ent.cy + Math.sign(entB.cy - ent.cy || 1) * val;
          else {
            const ang = Math.atan2(entB.cy - ent.cy, entB.cx - ent.cx);
            entB.cx = ent.cx + Math.cos(ang) * val;
            entB.cy = ent.cy + Math.sin(ang) * val;
          }
        }
      } else if (d.kind === "angle" && d.entityB) {
        const entB = byId.get(d.entityB);
        if (entB && ent.kind === "line" && entB.kind === "line") {
          const a1 = Math.atan2(ent.y2 - ent.y1, ent.x2 - ent.x1);
          const lb = Math.hypot(entB.x2 - entB.x1, entB.y2 - entB.y1);
          const targetRad = a1 + (val * Math.PI) / 180;
          entB.x2 = entB.x1 + Math.cos(targetRad) * lb;
          entB.y2 = entB.y1 + Math.sin(targetRad) * lb;
        }
      }
    }
  }

  // Evaluate Defined Status per entity (Black = Fully Defined, Blue = Under Defined)
  let allDefined = sketch.entities.length > 0;
  for (const e of sketch.entities) {
    const myDims = sketch.dimensions.filter(
      (d) => d.entityId === e.id || d.entityB === e.id,
    );
    const myRels = sketch.relations.filter((r) => r.a === e.id || r.b === e.id);
    const isFixed = myRels.some((r) => r.type === "Fix");
    const anchoredOrigin =
      myRels.some((r) => r.type === "Coincident" && r.toOrigin) ||
      (e.kind === "circle" && Math.hypot(e.cx, e.cy) < 0.01) ||
      (e.kind === "rect" &&
        ((Math.abs(e.x1) < 0.01 && Math.abs(e.y1) < 0.01) ||
          (e.centered && Math.abs((e.x1 + e.x2) / 2) < 0.01 && Math.abs((e.y1 + e.y2) / 2) < 0.01))) ||
      (e.kind === "line" && Math.hypot(e.x1, e.y1) < 0.01);

    let defined = isFixed;
    if (!defined) {
      if (e.kind === "rect") {
        const hasW = myDims.some((d) => d.kind === "rectWidth");
        const hasH = myDims.some((d) => d.kind === "rectHeight");
        const hasPos =
          anchoredOrigin ||
          (myDims.some((d) => d.kind === "originX") &&
            myDims.some((d) => d.kind === "originY"));
        defined = hasW && hasH && hasPos;
      } else if (e.kind === "circle") {
        const hasD =
          myDims.some((d) => d.kind === "diameter") ||
          myRels.some((r) => r.type === "Equal");
        const hasPos =
          anchoredOrigin ||
          myRels.some((r) => r.type === "Concentric") ||
          (myDims.some((d) => d.kind === "originX") &&
            myDims.some((d) => d.kind === "originY"));
        defined = hasD && hasPos;
      } else if (e.kind === "line") {
        const hasLen =
          myDims.some((d) => d.kind === "lineLength") ||
          myRels.some((r) => r.type === "Equal");
        const hasDir =
          myRels.some((r) =>
            ["Horizontal", "Vertical", "Parallel", "Perpendicular"].includes(r.type),
          ) || myDims.some((d) => d.kind === "angle");
        defined = hasLen && hasDir && anchoredOrigin;
      } else if (e.kind === "slot") {
        defined = myDims.some((d) => d.kind === "slotLength") && anchoredOrigin;
      } else if (e.kind === "centerline") {
        defined = myRels.some((r) => r.type === "Horizontal" || r.type === "Vertical");
      }
    }
    e._defined = defined;
    if (!defined && e.kind !== "centerline" && e.kind !== "point") {
      allDefined = false;
    }
  }
  sketch._status = sketch.entities.length === 0
    ? "Empty Sketch"
    : allDefined
      ? "Fully Defined"
      : "Under Defined";

  syncLegacySketchFields(sketch);
  return sketch._status;
}

// ============================================================================
// SKETCH TOOLS: FILLET, TRIM, OFFSET, MIRROR
// ============================================================================
export function applySketchFillet(sketch, radius = 5, targetId = null) {
  ensureSketchEntities(sketch);
  let applied = false;
  for (const e of sketch.entities) {
    if (targetId && e.id !== targetId) continue;
    if (e.kind === "rect") {
      const maxR = Math.min(Math.abs(e.x2 - e.x1), Math.abs(e.y2 - e.y1)) * 0.45;
      const r = Math.min(radius, maxR);
      e.fillets = [r, r, r, r];
      applied = true;
    }
  }
  if (applied) solveSketch(sketch);
  return applied;
}

export function offsetSketchEntity(sketch, targetId, distance = 8, bidirectional = false) {
  ensureSketchEntities(sketch);
  const src = sketch.entities.find((e) => e.id === targetId) || sketch.entities[0];
  if (!src) return false;
  const dirs = bidirectional ? [1, -1] : [1];
  for (const sgn of dirs) {
    const d = distance * sgn;
    if (src.kind === "rect") {
      const minX = Math.min(src.x1, src.x2) - d;
      const maxX = Math.max(src.x1, src.x2) + d;
      const minY = Math.min(src.y1, src.y2) - d;
      const maxY = Math.max(src.y1, src.y2) + d;
      if (maxX - minX > 1 && maxY - minY > 1) {
        sketch.entities.push({
          id: nextEntId(sketch),
          kind: "rect",
          centered: src.centered,
          x1: minX,
          y1: minY,
          x2: maxX,
          y2: maxY,
          fillets: (src.fillets || [0, 0, 0, 0]).map((r) => Math.max(0, r + d)),
        });
      }
    } else if (src.kind === "circle") {
      if (src.r + d > 0.5) {
        sketch.entities.push({
          id: nextEntId(sketch),
          kind: "circle",
          cx: src.cx,
          cy: src.cy,
          r: src.r + d,
        });
      }
    } else if (src.kind === "line" || src.kind === "centerline") {
      const dx = src.x2 - src.x1,
        dy = src.y2 - src.y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * d,
        ny = (dx / len) * d;
      sketch.entities.push({
        id: nextEntId(sketch),
        kind: src.kind,
        x1: src.x1 + nx,
        y1: src.y1 + ny,
        x2: src.x2 + nx,
        y2: src.y2 + ny,
      });
    } else if (src.kind === "slot") {
      if (src.r + d > 0.5) {
        sketch.entities.push({
          id: nextEntId(sketch),
          kind: "slot",
          x1: src.x1,
          y1: src.y1,
          x2: src.x2,
          y2: src.y2,
          r: src.r + d,
        });
      }
    }
  }
  solveSketch(sketch);
  return true;
}

export function mirrorSketchEntities(sketch, targetIds, axis = "Y") {
  ensureSketchEntities(sketch);
  // If a centerline exists, mirror across that centerline!
  const cl = sketch.entities.find((e) => e.kind === "centerline");
  const mirrorPt = ([x, y]) => {
    if (cl) {
      const dx = cl.x2 - cl.x1,
        dy = cl.y2 - cl.y1;
      const l2 = dx * dx + dy * dy || 1;
      const t = ((x - cl.x1) * dx + (y - cl.y1) * dy) / l2;
      const px = cl.x1 + t * dx,
        py = cl.y1 + t * dy;
      return [2 * px - x, 2 * py - y];
    }
    return axis === "X" ? [x, -y] : [-x, y];
  };

  const sources = targetIds?.length
    ? sketch.entities.filter((e) => targetIds.includes(e.id) && e.kind !== "centerline")
    : sketch.entities.filter((e) => e.kind !== "centerline");

  for (const s of sources) {
    if (s.kind === "circle") {
      const [cx, cy] = mirrorPt([s.cx, s.cy]);
      sketch.entities.push({ id: nextEntId(sketch), kind: "circle", cx, cy, r: s.r });
    } else if (s.kind === "rect") {
      const [a1, b1] = mirrorPt([s.x1, s.y1]);
      const [a2, b2] = mirrorPt([s.x2, s.y2]);
      sketch.entities.push({
        id: nextEntId(sketch),
        kind: "rect",
        centered: s.centered,
        x1: Math.min(a1, a2),
        y1: Math.min(b1, b2),
        x2: Math.max(a1, a2),
        y2: Math.max(b1, b2),
        fillets: [...(s.fillets || [0, 0, 0, 0])],
      });
    } else if (s.kind === "line") {
      const [x1, y1] = mirrorPt([s.x1, s.y1]);
      const [x2, y2] = mirrorPt([s.x2, s.y2]);
      sketch.entities.push({ id: nextEntId(sketch), kind: "line", x1, y1, x2, y2 });
    } else if (s.kind === "slot") {
      const [x1, y1] = mirrorPt([s.x1, s.y1]);
      const [x2, y2] = mirrorPt([s.x2, s.y2]);
      sketch.entities.push({ id: nextEntId(sketch), kind: "slot", x1, y1, x2, y2, r: s.r });
    } else if (s.kind === "polygon") {
      sketch.entities.push({
        id: nextEntId(sketch),
        kind: "polygon",
        points: s.points.map(mirrorPt),
      });
    }
  }
  solveSketch(sketch);
  return sources.length > 0;
}

// ============================================================================
// SHAPE / CONTOUR EXTRACTION FOR 3D EXTRUSION, REVOLVE & THIN FEATURES
// ============================================================================
function rectToShape(e) {
  const s = new T.Shape();
  const minX = Math.min(e.x1, e.x2),
    maxX = Math.max(e.x1, e.x2);
  const minY = Math.min(e.y1, e.y2),
    maxY = Math.max(e.y1, e.y2);
  const r = Math.min(
    (e.fillets?.[0] || 0),
    (maxX - minX) * 0.45,
    (maxY - minY) * 0.45,
  );
  if (r > 0.05) {
    s.moveTo(minX + r, minY);
    s.lineTo(maxX - r, minY);
    s.absarc(maxX - r, minY + r, r, -Math.PI / 2, 0);
    s.lineTo(maxX, maxY - r);
    s.absarc(maxX - r, maxY - r, r, 0, Math.PI / 2);
    s.lineTo(minX + r, maxY);
    s.absarc(minX + r, maxY - r, r, Math.PI / 2, Math.PI);
    s.lineTo(minX, minY + r);
    s.absarc(minX + r, minY + r, r, Math.PI, Math.PI * 1.5);
  } else {
    s.moveTo(minX, minY);
    s.lineTo(maxX, minY);
    s.lineTo(maxX, maxY);
    s.lineTo(minX, maxY);
    s.closePath();
  }
  return s;
}

function slotToShape(e) {
  const s = new T.Shape();
  const dx = e.x2 - e.x1,
    dy = e.y2 - e.y1;
  const ang = Math.atan2(dy, dx);
  const r = Math.max(e.r || 8, 1);
  s.absarc(e.x1, e.y1, r, ang + Math.PI / 2, ang + (3 * Math.PI) / 2, false);
  s.absarc(e.x2, e.y2, r, ang - Math.PI / 2, ang + Math.PI / 2, false);
  s.closePath();
  return s;
}

function extractClosedLoopsFromLines(ents) {
  const segs = ents
    .filter((e) => e.kind === "line")
    .map((e) => ({ a: [e.x1, e.y1], b: [e.x2, e.y2], used: false }));
  const loops = [];
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.8;

  for (let i = 0; i < segs.length; i++) {
    if (segs[i].used) continue;
    segs[i].used = true;
    const chain = [segs[i].a, segs[i].b];
    let progressed = true;
    while (progressed) {
      progressed = false;
      const tail = chain[chain.length - 1];
      if (chain.length >= 3 && near(tail, chain[0])) {
        chain.pop();
        loops.push(chain);
        break;
      }
      for (const s of segs) {
        if (s.used) continue;
        if (near(tail, s.a)) {
          s.used = true;
          chain.push(s.b);
          progressed = true;
          break;
        }
        if (near(tail, s.b)) {
          s.used = true;
          chain.push(s.a);
          progressed = true;
          break;
        }
      }
    }
  }
  return loops;
}

function polyArea(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y);
  }
  return Math.abs(a) / 2;
}

function ptInPoly2(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    if (yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// Extracts outer THREE.Shapes with inner contours automatically punched as Shape.holes!
export function extractSketchShapes(f) {
  ensureSketchEntities(f);
  const raw = [];
  for (const e of f.entities) {
    if (e.kind === "rect") {
      raw.push(rectToShape(e));
    } else if (e.kind === "circle") {
      const s = new T.Shape();
      s.absarc(e.cx, e.cy, e.r, 0, tau, false);
      raw.push(s);
    } else if (e.kind === "slot") {
      raw.push(slotToShape(e));
    } else if (e.kind === "polygon" && e.points?.length >= 3) {
      const s = new T.Shape();
      s.setFromPoints(e.points.map((p) => new T.Vector2(p[0], p[1])));
      s.closePath();
      raw.push(s);
    }
  }
  for (const loop of extractClosedLoopsFromLines(f.entities)) {
    const s = new T.Shape();
    s.setFromPoints(loop.map((p) => new T.Vector2(p[0], p[1])));
    s.closePath();
    raw.push(s);
  }

  if (raw.length <= 1) return raw;

  // Sort largest area first; assign enclosed shapes as holes of their containing outer shape!
  const items = raw.map((s) => {
    const pts = s.getPoints(36);
    const area = polyArea(pts);
    return { shape: s, pts, area, isHole: false };
  });
  items.sort((a, b) => b.area - a.area);

  for (let i = 1; i < items.length; i++) {
    const samplePt = items[i].pts[0];
    for (let j = i - 1; j >= 0; j--) {
      if (items[j].isHole) continue;
      if (ptInPoly2(samplePt, items[j].pts)) {
        const holePath = new T.Path();
        const pts = items[i].pts.slice();
        if (!T.ShapeUtils.isClockWise(pts)) pts.reverse();
        holePath.setFromPoints(pts);
        items[j].shape.holes.push(holePath);
        items[i].isHole = true;
        break;
      }
    }
  }
  return items.filter((it) => !it.isHole).map((it) => it.shape);
}

// Build a thin-wall closed ribbon shape around open lines/contours for SolidWorks Thin Feature!
export function extractThinFeatureShapes(f, thickness = 3) {
  ensureSketchEntities(f);
  const shapes = [];
  const half = Math.max(0.25, thickness / 2);
  for (const e of f.entities) {
    if (e.kind === "line") {
      const dx = e.x2 - e.x1,
        dy = e.y2 - e.y1;
      const len = Math.hypot(dx, dy);
      if (len < 0.1) continue;
      const nx = (-dy / len) * half,
        ny = (dx / len) * half;
      const s = new T.Shape();
      s.moveTo(e.x1 + nx, e.y1 + ny);
      s.lineTo(e.x2 + nx, e.y2 + ny);
      s.lineTo(e.x2 - nx, e.y2 - ny);
      s.lineTo(e.x1 - nx, e.y1 - ny);
      s.closePath();
      shapes.push(s);
    } else if (e.kind === "circle") {
      const s = new T.Shape();
      s.absarc(e.cx, e.cy, e.r + half, 0, tau, false);
      if (e.r - half > 0.3) {
        const h = new T.Path();
        h.absarc(e.cx, e.cy, e.r - half, 0, tau, true);
        s.holes.push(h);
      }
      shapes.push(s);
    } else if (e.kind === "rect") {
      const outer = rectToShape({
        ...e,
        x1: Math.min(e.x1, e.x2) - half,
        x2: Math.max(e.x1, e.x2) + half,
        y1: Math.min(e.y1, e.y2) - half,
        y2: Math.max(e.y1, e.y2) + half,
      });
      const minX = Math.min(e.x1, e.x2) + half,
        maxX = Math.max(e.x1, e.x2) - half;
      const minY = Math.min(e.y1, e.y2) + half,
        maxY = Math.max(e.y1, e.y2) - half;
      if (maxX > minX + 0.5 && maxY > minY + 0.5) {
        const hp = new T.Path();
        hp.moveTo(minX, minY);
        hp.lineTo(minX, maxY);
        hp.lineTo(maxX, maxY);
        hp.lineTo(maxX, minY);
        hp.closePath();
        outer.holes.push(hp);
      }
      shapes.push(outer);
    }
  }
  return shapes;
}

export function getSketchCenterlineAxisX(f) {
  ensureSketchEntities(f);
  const cl = f.entities.find((e) => e.kind === "centerline");
  if (!cl) return null;
  return (cl.x1 + cl.x2) / 2;
}

export function getSketchBoundsX(f) {
  const shapes = extractSketchShapes(f);
  let minX = Infinity,
    maxX = -Infinity;
  for (const s of shapes) {
    for (const p of s.getPoints(32)) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
    }
  }
  return minX < Infinity ? { minX, maxX } : null;
}

// ============================================================================
// HIT TESTING & SNAPPING INSIDE ACTIVE SKETCH
// ============================================================================
function distSeg(p, a, b) {
  const vx = b[0] - a[0],
    vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  if (l2 < 1e-6) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

export function hitTestSketchEntity(sketch, pt, tol = 2.5) {
  ensureSketchEntities(sketch);
  for (let i = sketch.entities.length - 1; i >= 0; i--) {
    const e = sketch.entities[i];
    if (e.kind === "circle") {
      const d = Math.hypot(pt[0] - e.cx, pt[1] - e.cy);
      if (Math.abs(d - e.r) <= tol || d <= tol) return { entity: e, part: d <= tol ? "center" : "edge" };
    } else if (e.kind === "rect") {
      const minX = Math.min(e.x1, e.x2),
        maxX = Math.max(e.x1, e.x2);
      const minY = Math.min(e.y1, e.y2),
        maxY = Math.max(e.y1, e.y2);
      if (distSeg(pt, [minX, maxY], [maxX, maxY]) <= tol) return { entity: e, part: "top" };
      if (distSeg(pt, [minX, minY], [maxX, minY]) <= tol) return { entity: e, part: "bottom" };
      if (distSeg(pt, [minX, minY], [minX, maxY]) <= tol) return { entity: e, part: "left" };
      if (distSeg(pt, [maxX, minY], [maxX, maxY]) <= tol) return { entity: e, part: "right" };
    } else if (e.kind === "line" || e.kind === "centerline") {
      if (distSeg(pt, [e.x1, e.y1], [e.x2, e.y2]) <= tol) return { entity: e, part: "edge" };
    } else if (e.kind === "slot") {
      if (distSeg(pt, [e.x1, e.y1], [e.x2, e.y2]) <= e.r + tol) return { entity: e, part: "edge" };
    } else if (e.kind === "polygon") {
      const pts = [...e.points, e.points[0]];
      for (let k = 0; k < pts.length - 1; k++) {
        if (distSeg(pt, pts[k], pts[k + 1]) <= tol) return { entity: e, part: "edge" };
      }
    } else if (e.kind === "arc") {
      if (dist(pt, [e.x1, e.y1]) <= tol || dist(pt, [e.x2, e.y2]) <= tol || dist(pt, [e.x3, e.y3]) <= tol)
        return { entity: e, part: "edge" };
    }
  }
  return null;
}

export function collectSketchSnaps(sketch) {
  const snaps = [{ pt: [0, 0], kind: "origin" }];
  if (!sketch?.entities) return snaps;
  for (const e of sketch.entities) {
    if (e.kind === "line" || e.kind === "centerline") {
      snaps.push(
        { pt: [e.x1, e.y1], kind: "endpoint" },
        { pt: [e.x2, e.y2], kind: "endpoint" },
        { pt: midPt([e.x1, e.y1], [e.x2, e.y2]), kind: "midpoint" },
      );
    } else if (e.kind === "circle") {
      snaps.push(
        { pt: [e.cx, e.cy], kind: "center" },
        { pt: [e.cx + e.r, e.cy], kind: "quadrant" },
        { pt: [e.cx - e.r, e.cy], kind: "quadrant" },
        { pt: [e.cx, e.cy + e.r], kind: "quadrant" },
        { pt: [e.cx, e.cy - e.r], kind: "quadrant" },
      );
    } else if (e.kind === "rect") {
      snaps.push(
        { pt: [e.x1, e.y1], kind: "endpoint" },
        { pt: [e.x2, e.y1], kind: "endpoint" },
        { pt: [e.x2, e.y2], kind: "endpoint" },
        { pt: [e.x1, e.y2], kind: "endpoint" },
        { pt: [(e.x1 + e.x2) / 2, (e.y1 + e.y2) / 2], kind: "center" },
      );
    } else if (e.kind === "polygon") {
      for (const p of e.points) snaps.push({ pt: p, kind: "endpoint" });
    }
  }
  return snaps;
}

// ============================================================================
// AUTHENTIC SOLIDWORKS 2014 SVG SKETCH RENDERER
// ============================================================================
function arrowSvg(x, y, dx, dy) {
  const m = Math.hypot(dx, dy) || 1;
  const ux = dx / m,
    uy = dy / m;
  const l = 9,
    w = 3;
  return `<polygon points="${x},${y} ${x + ux * l - uy * w},${y + uy * l + ux * w} ${x + ux * l + uy * w},${y + uy * l - ux * w}"/>`;
}

function relationBadge(x, y, glyph, title = "") {
  return `<g class="sw-rel-badge" transform="translate(${x - 7} ${y - 7})">
    <title>${title}</title>
    <rect width="14" height="14" rx="2" fill="#2ea84a" stroke="#145c25" stroke-width="1"/>
    <text x="7" y="10.5" text-anchor="middle" font-family="Tahoma, Arial" font-size="9.5" font-weight="bold" fill="#ffffff">${glyph}</text>
  </g>`;
}

export function renderSketchSvg({
  w,
  h,
  scale,
  sketch,
  otherSketches = [],
  tool,
  points,
  cursor,
  snapInfo,
  selectedIds = [],
  showRelations = true,
  unitFactor = 1,
  unitLen = "mm",
  dimPreview = null,
  panX = 0,
  panY = 0,
  showGrid = true,
  supportLoops = [],
}) {
  const cx = w / 2 + panX,
    cy = h / 2 + panY;
  const step = scale * 5;
  const pt = ([x, y]) => [cx + x * scale, cy - y * scale];
  const fmt = (v) => (v * unitFactor).toFixed(2);

  let str =
    `<defs><pattern id="sw-grid" width="${step}" height="${step}" x="${cx}" y="${cy}" patternUnits="userSpaceOnUse">` +
    `<path d="M0 ${step} V0 H${step}" stroke="#c2d2e3" stroke-width="0.7" fill="none"/></pattern></defs>` +
    `<rect width="100%" height="100%" fill="url(#sw-grid)" fill-opacity="0.62"/>` +
    `<path stroke="#a3b7cd" stroke-dasharray="4 3" d="M0 ${cy} H${w} M${cx} 0 V${h}"/>` +
    // Authentic SolidWorks 2014 Red 2D Origin Arrows
    `<g stroke="#d12922" fill="#d12922" stroke-width="1.8" pointer-events="none">` +
    `<line x1="${cx}" y1="${cy}" x2="${cx + 28}" y2="${cy}"/>` +
    `<polygon points="${cx + 30},${cy} ${cx + 22},${cy - 3.5} ${cx + 22},${cy + 3.5}"/>` +
    `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - 28}"/>` +
    `<polygon points="${cx},${cy - 30} ${cx - 3.5},${cy - 22} ${cx + 3.5},${cy - 22}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="2.8" fill="#ffffff" stroke="#d12922" stroke-width="1.6"/>` +
    `</g>`;

  if (!showGrid)
    str = str.replace('fill="url(#sw-grid)"', 'fill="transparent"');
  for (const loop of supportLoops)
    str +=
      '<polygon points="' +
      loop.map(pt).join(" ") +
      '" stroke="#1c4265" stroke-width="1.3" fill="none" pointer-events="none"/>';
  const renderEntity = (e, isOther = false) => {
    const isSel = !isOther && selectedIds.includes(e.id);
    const color = isOther
      ? "#6e86a3"
      : isSel
        ? "#1890ff"
        : e.kind === "centerline"
          ? "#1a5cb8"
          : e._defined
            ? "#11161d"
            : "#135ec4";
    const sw = isSel ? 2.8 : e.kind === "centerline" ? 1.5 : 2.1;
    const fill =
      isOther || e.kind === "line" || e.kind === "centerline" || e.kind === "arc"
        ? "none"
        : "rgba(96,158,230,0.14)";

    if (e.kind === "rect") {
      const s = rectToShape(e);
      const pts = s.getPoints(16).map((p) => pt([p.x, p.y]));
      let out = `<polygon data-sk-ent="${e.id}" fill="${fill}" stroke="${color}" stroke-width="${sw}" points="${pts.join(" ")}"/>`;
      if (e.centered) {
        const [a1, b1] = pt([e.x1, e.y1]);
        const [a2, b2] = pt([e.x2, e.y2]);
        out += `<line x1="${a1}" y1="${b1}" x2="${a2}" y2="${b2}" stroke="#4e83c2" stroke-dasharray="5 3" stroke-width="1"/>`;
        out += `<line x1="${a2}" y1="${b1}" x2="${a1}" y2="${b2}" stroke="#4e83c2" stroke-dasharray="5 3" stroke-width="1"/>`;
      }
      if (!isOther) {
        for (const c of [
          [e.x1, e.y1],
          [e.x2, e.y1],
          [e.x2, e.y2],
          [e.x1, e.y2],
        ]) {
          const [vx, vy] = pt(c);
          out += `<circle cx="${vx}" cy="${vy}" r="2.6" fill="${e._defined ? "#111" : "#135ec4"}" stroke="#fff" stroke-width="0.7"/>`;
        }
      }
      return out;
    }
    if (e.kind === "circle") {
      const [sx, sy] = pt([e.cx, e.cy]);
      return `<g data-sk-ent="${e.id}">
        <circle cx="${sx}" cy="${sy}" r="${e.r * scale}" fill="${fill}" stroke="${color}" stroke-width="${sw}"/>
        <path d="M${sx - 5} ${sy} H${sx + 5} M${sx} ${sy - 5} V${sy + 5}" stroke="${color}" stroke-width="1.2"/>
      </g>`;
    }
    if (e.kind === "line" || e.kind === "centerline") {
      const [x1, y1] = pt([e.x1, e.y1]);
      const [x2, y2] = pt([e.x2, e.y2]);
      const dash = e.kind === "centerline" ? 'stroke-dasharray="9 3 2 3"' : "";
      return `<g data-sk-ent="${e.id}">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="${sw}" ${dash}/>
        ${
          !isOther
            ? `<circle cx="${x1}" cy="${y1}" r="2.8" fill="${color}" stroke="#fff" stroke-width="0.7"/><circle cx="${x2}" cy="${y2}" r="2.8" fill="${color}" stroke="#fff" stroke-width="0.7"/>`
            : ""
        }
      </g>`;
    }
    if (e.kind === "slot") {
      const s = slotToShape(e);
      const pts = s.getPoints(24).map((p) => pt([p.x, p.y]));
      const [x1, y1] = pt([e.x1, e.y1]);
      const [x2, y2] = pt([e.x2, e.y2]);
      return `<g data-sk-ent="${e.id}">
        <polygon fill="${fill}" stroke="${color}" stroke-width="${sw}" points="${pts.join(" ")}"/>
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#4e83c2" stroke-dasharray="6 3 2 3" stroke-width="1"/>
      </g>`;
    }
    if (e.kind === "polygon") {
      const pts = e.points.map(pt);
      return `<polygon data-sk-ent="${e.id}" fill="${fill}" stroke="${color}" stroke-width="${sw}" points="${pts.join(" ")}"/>`;
    }
    if (e.kind === "arc") {
      const [x1, y1] = pt([e.x1, e.y1]);
      const [x2, y2] = pt([e.x2, e.y2]);
      const [x3, y3] = pt([e.x3, e.y3]);
      return `<path data-sk-ent="${e.id}" d="M ${x1} ${y1} Q ${x3} ${y3} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${sw}"/>`;
    }
    return "";
  };

  // Inactive background sketches on the same plane
  for (const os of otherSketches) {
    ensureSketchEntities(os);
    for (const e of os.entities) str += renderEntity(e, true);
  }

  // Active sketch entities
  if (sketch) {
    ensureSketchEntities(sketch);
    for (const e of sketch.entities) str += renderEntity(e, false);

    // Green Geometric Relation Badges
    if (showRelations) {
      const byId = new Map(sketch.entities.map((e) => [e.id, e]));
      const glyphMap = {
        Horizontal: "H",
        Vertical: "V",
        Equal: "=",
        Concentric: "◎",
        Parallel: "//",
        Perpendicular: "⊥",
        Coincident: "●",
        Tangent: "T",
        Fix: "⚓",
      };
      for (const r of sketch.relations) {
        const a = byId.get(r.a);
        if (!a) continue;
        let anchor = [0, 0];
        if (r.type === "Coincident" && r.toOrigin) {
          anchor = [0, 0];
        } else if (a.kind === "line" || a.kind === "centerline")
          anchor = midPt([a.x1, a.y1], [a.x2, a.y2]);
        else if (a.kind === "circle") anchor = [a.cx + a.r * 0.72, a.cy + a.r * 0.72];
        else if (a.kind === "rect") anchor = [a.x1, a.y1];
        const [bx, by] = pt(anchor);
        str += relationBadge(bx + 14, by + 14, glyphMap[r.type] || "R", r.type);
      }
    }

    // Rendered Smart Dimensions (clickable / double-clickable to Modify!)
    const byId = new Map(sketch.entities.map((e) => [e.id, e]));
    sketch.dimensions.forEach((d, di) => {
      const ent = byId.get(d.entityId);
      if (!ent) return;
      const dColor = "#1a2028";
      const label =
        d.kind === "diameter"
          ? `Ø${fmt(d.value)}`
          : d.kind === "radius"
            ? `R${fmt(d.value)}`
            : d.kind === "angle"
              ? `${Number(d.value).toFixed(1)}°`
              : `${fmt(d.value)}`;

      if (d.kind === "diameter" && ent.kind === "circle") {
        const [scx, scy] = pt([ent.cx, ent.cy]);
        const [tx, ty] = pt([d.tx ?? ent.cx + ent.r + 18, d.ty ?? ent.cy + ent.r + 12]);
        const ang = Math.atan2(ty - scy, tx - scx);
        const ex = scx + Math.cos(ang) * ent.r * scale;
        const ey = scy + Math.sin(ang) * ent.r * scale;
        const dir = tx >= scx ? 1 : -1;
        const sx = tx + dir * 48;
        str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.2">
          <line x1="${ex}" y1="${ey}" x2="${tx}" y2="${ty}"/>
          <line x1="${tx}" y1="${ty}" x2="${sx}" y2="${ty}"/>
          ${arrowSvg(ex, ey, tx - ex, ty - ey)}
          <rect x="${Math.min(tx, sx) + 2}" y="${ty - 17}" width="46" height="15" rx="2" fill="rgba(255,255,255,0.88)" stroke="none"/>
          <text x="${(tx + sx) / 2}" y="${ty - 6}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11.5" font-weight="bold" stroke="none">${label}</text>
        </g>`;
      } else if ((d.kind === "rectWidth" || d.kind === "rectHeight") && ent.kind === "rect") {
        const minX = Math.min(ent.x1, ent.x2),
          maxX = Math.max(ent.x1, ent.x2);
        const minY = Math.min(ent.y1, ent.y2),
          maxY = Math.max(ent.y1, ent.y2);
        if (d.kind === "rectWidth") {
          const [x1, y1] = pt([minX, maxY]);
          const [x2, y2] = pt([maxX, maxY]);
          const oy = d.ty != null ? pt([0, d.ty])[1] : y1 - 28;
          const mx = (x1 + x2) / 2;
          str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.15">
            <line x1="${x1}" y1="${y1 - 3}" x2="${x1}" y2="${oy - 6}"/>
            <line x1="${x2}" y1="${y2 - 3}" x2="${x2}" y2="${oy - 6}"/>
            <line x1="${x1}" y1="${oy}" x2="${x2}" y2="${oy}"/>
            ${arrowSvg(x1, oy, 1, 0)}${arrowSvg(x2, oy, -1, 0)}
            <rect x="${mx - 24}" y="${oy - 8}" width="48" height="16" fill="#ffffff" stroke="none"/>
            <text x="${mx}" y="${oy + 4}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11.5" font-weight="bold" stroke="none">${label}</text>
          </g>`;
        } else {
          const [x1, y1] = pt([maxX, minY]);
          const [x2, y2] = pt([maxX, maxY]);
          const ox = d.tx != null ? pt([d.tx, 0])[0] : x1 + 32;
          const my = (y1 + y2) / 2;
          str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.15">
            <line x1="${x1 + 3}" y1="${y1}" x2="${ox + 6}" y2="${y1}"/>
            <line x1="${x2 + 3}" y1="${y2}" x2="${ox + 6}" y2="${y2}"/>
            <line x1="${ox}" y1="${y1}" x2="${ox}" y2="${y2}"/>
            ${arrowSvg(ox, y1, 0, -1)}${arrowSvg(ox, y2, 0, 1)}
            <rect x="${ox - 24}" y="${my - 8}" width="48" height="16" fill="#ffffff" stroke="none"/>
            <text x="${ox}" y="${my + 4}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11.5" font-weight="bold" stroke="none">${label}</text>
          </g>`;
        }
      } else if (d.kind === "lineLength" && (ent.kind === "line" || ent.kind === "centerline")) {
        const [x1, y1] = pt([ent.x1, ent.y1]);
        const [x2, y2] = pt([ent.x2, ent.y2]);
        const dx = x2 - x1,
          dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * 24,
          ny = (dx / len) * 24;
        const ax1 = x1 + nx,
          ay1 = y1 + ny,
          ax2 = x2 + nx,
          ay2 = y2 + ny;
        const mx = (ax1 + ax2) / 2,
          my = (ay1 + ay2) / 2;
        str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.15">
          <line x1="${x1}" y1="${y1}" x2="${ax1}" y2="${ay1}"/>
          <line x1="${x2}" y1="${y2}" x2="${ax2}" y2="${ay2}"/>
          <line x1="${ax1}" y1="${ay1}" x2="${ax2}" y2="${ay2}"/>
          ${arrowSvg(ax1, ay1, ax2 - ax1, ay2 - ay1)}
          ${arrowSvg(ax2, ay2, ax1 - ax2, ay1 - ay2)}
          <rect x="${mx - 24}" y="${my - 8}" width="48" height="16" fill="#ffffff" stroke="none"/>
          <text x="${mx}" y="${my + 4}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11.5" font-weight="bold" stroke="none">${label}</text>
        </g>`;
      } else if (d.kind === "originX" || d.kind === "originY") {
        const p2 =
          ent.kind === "circle"
            ? [ent.cx, ent.cy]
            : ent.kind === "rect"
              ? [ent.x1, ent.y1]
              : [0, 0];
        const [x1, y1] = pt([0, 0]);
        const [x2, y2] = pt(p2);
        const mx = (x1 + x2) / 2,
          my = d.kind === "originX" ? Math.min(y1, y2) - 24 : (y1 + y2) / 2;
        if (d.kind === "originX") {
          str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.1">
            <line x1="${x1}" y1="${y1}" x2="${x1}" y2="${my - 5}"/>
            <line x1="${x2}" y1="${y2}" x2="${x2}" y2="${my - 5}"/>
            <line x1="${x1}" y1="${my}" x2="${x2}" y2="${my}"/>
            ${arrowSvg(x1, my, x2 - x1, 0)}${arrowSvg(x2, my, x1 - x2, 0)}
            <rect x="${mx - 22}" y="${my - 8}" width="44" height="16" fill="#fff" stroke="none"/>
            <text x="${mx}" y="${my + 4}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11" font-weight="bold" stroke="none">${label}</text>
          </g>`;
        } else {
          const ox = Math.max(x1, x2) + 28;
          str += `<g class="sw-dim" data-dim-idx="${di}" style="cursor:pointer" stroke="${dColor}" fill="${dColor}" stroke-width="1.1">
            <line x1="${x1}" y1="${y1}" x2="${ox + 5}" y2="${y1}"/>
            <line x1="${x2}" y1="${y2}" x2="${ox + 5}" y2="${y2}"/>
            <line x1="${ox}" y1="${y1}" x2="${ox}" y2="${y2}"/>
            ${arrowSvg(ox, y1, 0, y2 - y1)}${arrowSvg(ox, y2, 0, y1 - y2)}
            <rect x="${ox - 22}" y="${my - 8}" width="44" height="16" fill="#fff" stroke="none"/>
            <text x="${ox}" y="${my + 4}" text-anchor="middle" font-family="Tahoma, Arial" font-size="11" font-weight="bold" stroke="none">${label}</text>
          </g>`;
        }
      }
    });
  }

  // Live drawing rubberband + Yellow SolidWorks inference badges + live dimension callout
  if (points?.length && cursor && tool !== "Smart Dimension") {
    const a = points[0];
    const last = points[points.length - 1];
    const [lx, ly] = pt(last);
    const [mx, my] = pt(cursor);

    if (Math.abs(cursor[1] - last[1]) < 0.05 && Math.abs(cursor[0] - last[0]) > 0.2) {
      str += `<line x1="0" y1="${my}" x2="${w}" y2="${my}" stroke="#4e94e4" stroke-dasharray="4 3" stroke-width="1"/>`;
      str += `<rect x="${(lx + mx) / 2 - 7}" y="${my - 20}" width="14" height="14" rx="2" fill="#ffe77a" stroke="#856514"/><text x="${(lx + mx) / 2}" y="${my - 9.5}" text-anchor="middle" font-size="10" font-weight="bold" fill="#18202b">H</text>`;
    } else if (Math.abs(cursor[0] - last[0]) < 0.05 && Math.abs(cursor[1] - last[1]) > 0.2) {
      str += `<line x1="${mx}" y1="0" x2="${mx}" y2="${h}" stroke="#4e94e4" stroke-dasharray="4 3" stroke-width="1"/>`;
      str += `<rect x="${mx + 8}" y="${(ly + my) / 2 - 7}" width="14" height="14" rx="2" fill="#ffe77a" stroke="#856514"/><text x="${mx + 15}" y="${(ly + my) / 2 + 3.5}" text-anchor="middle" font-size="10" font-weight="bold" fill="#18202b">V</text>`;
    }

    let dimLabel = "";
    if (tool === "Circle") {
      const r = dist(a, cursor);
      const [sx, sy] = pt(a);
      str += `<circle cx="${sx}" cy="${sy}" r="${r * scale}" stroke="#1460bb" stroke-width="2" fill="rgba(96,158,230,0.16)"/>`;
      dimLabel = `R ${fmt(r)}  (Ø ${fmt(r * 2)}) ${unitLen}`;
    } else if (tool === "Rectangle") {
      const pts = [
        [a[0], a[1]],
        [cursor[0], a[1]],
        [cursor[0], cursor[1]],
        [a[0], cursor[1]],
      ].map(pt);
      str += `<polygon fill="rgba(96,158,230,0.16)" stroke="#1460bb" stroke-width="2" points="${pts.join(" ")}"/>`;
      dimLabel = `${fmt(Math.abs(cursor[0] - a[0]))} × ${fmt(Math.abs(cursor[1] - a[1]))} ${unitLen}`;
    } else if (tool === "Center Rectangle") {
      const dx = Math.abs(cursor[0] - a[0]),
        dy = Math.abs(cursor[1] - a[1]);
      const pts = [
        [a[0] - dx, a[1] - dy],
        [a[0] + dx, a[1] - dy],
        [a[0] + dx, a[1] + dy],
        [a[0] - dx, a[1] + dy],
      ].map(pt);
      str += `<polygon fill="rgba(96,158,230,0.16)" stroke="#1460bb" stroke-width="2" points="${pts.join(" ")}"/>`;
      dimLabel = `${fmt(dx * 2)} × ${fmt(dy * 2)} ${unitLen}`;
    } else if (tool === "Straight Slot") {
      const [x1, y1] = pt(a),
        [x2, y2] = pt(cursor);
      const len = Math.hypot(x2 - x1, y2 - y1);
      const ang = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
      const pr = 8 * scale;
      str += `<g transform="translate(${x1} ${y1}) rotate(${ang})"><rect x="${-pr}" y="${-pr}" width="${len + pr * 2}" height="${pr * 2}" rx="${pr}" fill="rgba(96,158,230,0.16)" stroke="#1460bb" stroke-width="2"/></g>`;
      dimLabel = `L ${fmt(dist(a, cursor))} ${unitLen}`;
    } else {
      const dash = tool === "Centerline" ? 'stroke-dasharray="9 3 2 3"' : "";
      const pts = [...points, cursor].map(pt);
      str += `<polyline fill="none" stroke="#1460bb" stroke-width="2" ${dash} points="${pts.join(" ")}"/>`;
      const angDeg = ((Math.atan2(cursor[1] - last[1], cursor[0] - last[0]) * 180) / Math.PI + 360) % 360;
      dimLabel = `L ${fmt(dist(last, cursor))} ${unitLen}  ∠ ${angDeg.toFixed(1)}°`;
    }

    if (dimLabel) {
      str += `<g transform="translate(${mx + 14} ${my - 24})">
        <rect x="0" y="0" width="${dimLabel.length * 6.3 + 12}" height="18" rx="2" fill="#ffffe6" stroke="#7c8ea6"/>
        <text x="6" y="12.5" font-family="Tahoma, Arial" font-size="10.5" fill="#162840">${dimLabel}</text>
      </g>`;
    }
  }

  // Live Smart Dimension placement preview
  if (dimPreview && cursor) {
    const [mx, my] = pt(cursor);
    str += `<g transform="translate(${mx + 12} ${my - 22})">
      <rect x="0" y="0" width="${dimPreview.length * 6.8 + 14}" height="19" rx="2" fill="#e6f2ff" stroke="#1860c4"/>
      <text x="7" y="13" font-family="Tahoma, Arial" font-size="11" font-weight="bold" fill="#10386e">${dimPreview}</text>
    </g>`;
  }

  // Live yellow snap badge (Origin, Endpoint, Midpoint, Center)
  if (snapInfo) {
    const [sx, sy] = pt(snapInfo.pt);
    str += `<circle cx="${sx}" cy="${sy}" r="5.5" fill="none" stroke="#f58b1f" stroke-width="2"/>`;
    const badge =
      snapInfo.kind === "origin"
        ? "●"
        : snapInfo.kind === "midpoint"
          ? "┴"
          : snapInfo.kind === "center"
            ? "◎"
            : "●";
    str += `<rect x="${sx + 7}" y="${sy - 16}" width="13" height="13" rx="2" fill="#ffe77a" stroke="#856514"/>
      <text x="${sx + 13.5}" y="${sy - 6.5}" text-anchor="middle" font-size="9.5" font-weight="bold" fill="#18202b">${badge}</text>`;
  }

  return str;
}
