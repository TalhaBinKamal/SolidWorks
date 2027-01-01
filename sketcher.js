import {
  offsetSpline,
  offsetChain,
  construct,
  sketchTools,
  trace,
  transformEntity,
  arc,
} from "./sketchCurves";
import { arcGeometry } from "./dimensions";
import { formPoints, jogLine } from "./curveForms";
import { arcPath, dimensionSvg, referenceSvg, driveDimension, measureDimension, resolveReference } from "./dimensions";
import {
  analyseSketch,
  closeConstraints,
  isGenerated,
  relationIds,
  satisfied,
} from "./sketchSolver";
import { rebuildOffsets } from "./sketchOffsets";
import { pickReferenceOf } from "./sketchRelations";
import * as T from "three";

// ============================================================================
// SOLIDWORKS 2014 PARAMETRIC 2D SKETCH, SMART DIMENSION & RELATION ENGINE
// ============================================================================

const tau = Math.PI * 2;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const midPt = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

export function nextEntId(sketch) {
  if(!sketch._nextId){
    sketch._nextId=(sketch.entities||[]).reduce((n,e)=>Math.max(n,/^e\d+$/.test(e.id)?+e.id.slice(1):0),1);
  }
  sketch._nextId++;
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
  const solid = ents.filter(
    (e) => !e.construction && e.kind !== "centerline" && e.kind !== "point",
  );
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
  } else if (
    first.kind === "ellipse" ||
    first.kind === "arc" ||
    first.kind === "spline"
  ) {
    const loops = extractClosedLoopsFromLines(ents);
    f.kind = first.kind;
    f.closed = first.kind === "ellipse" || !!first.closed || !!loops.length;
    f.points = loops[0] || trace(first);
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
// A chain shares both endpoint coordinates. Horizontal and vertical
// relations additionally share one coordinate across an entire segment.
function lineJoints(sketch, byId) {
  if (!sketch.relations.some((r) => r.type === "Coincident" && r.endA))
    return null;
  const joins = [];
  for (const coord of ["x", "y"]) {
    const parent = new Map(),
      points = [];
    function find(x) {
      if (parent.get(x) !== x) parent.set(x, find(parent.get(x)));
      return parent.get(x);
    }
    function point(id, end) {
      const key = id + ":" + end;
      if (!parent.has(key)) {
        parent.set(key, key);
        points.push({ key, e: byId.get(id), field: coord + end, end });
      }
      return key;
    }
    const connect = (i, j) => parent.set(find(i), find(j));
    const fixed = new Set(),
      origin = new Set();
    const line = (e) => e && ["line", "centerline"].includes(e.kind);
    for (const r of sketch.relations) {
      if (!line(byId.get(r.a))) continue;
      if (r.type === "Fix") fixed.add(r.a);
      if (r.toOrigin) origin.add(r.a);
      if (r.type === "Coincident" && r.endA && line(byId.get(r.b)))
        connect(point(r.a, r.endA), point(r.b, r.endB));
      if (r.type === (coord === "x" ? "Vertical" : "Horizontal"))
        connect(point(r.a, 1), point(r.a, 2));
    }
    const dims = new Set(
      sketch.dimensions
        .filter(
          (d) =>
            !d.driven &&
            d.kind === "lineLength" &&
            d.orient !== (coord === "x" ? "V" : "H"),
        )
        .map((d) => d.entityId),
    );
    const groups = new Map();
    for (const p of points) {
      const root = find(p.key);
      if (!groups.has(root)) groups.set(root, []);
      p.weight =
        (p.end === 1 && origin.has(p.e.id)) || fixed.has(p.e.id)
          ? 3
          : dims.has(p.e.id) && p.end === 2
            ? 2
            : p.end === 2
              ? 1
              : 0;
      groups.get(root).push(p);
    }
    for (const group of groups.values())
      if (group.length > 1)
        joins.push(group.sort((a, b) => b.weight - a.weight));
  }
  return () => {
    for (const group of joins) {
      const v = group[0].e[group[0].field];
      for (const p of group) p.e[p.field] = v;
    }
  };
}

// drag: { ids, ref } keeps the dragged geometry under the pointer and skips
// the slower freedom analysis until the drag ends.
export function solveSketch(sketch, { drag } = {}) {
  ensureSketchEntities(sketch);
  const byId = new Map(sketch.entities.map((e) => [e.id, e]));
  sketch.relations = sketch.relations.filter((r) =>
    [...relationIds(r), r.ra?.id, r.rb?.id, r.rc?.id].every(
      (id) => !id || byId.has(id),
    ),
  );
  const entry = structuredClone(sketch.entities);
  if (!drag && !satisfied(sketch)) propagate(sketch, byId);
  const start = structuredClone(entry);
  let conflicts = closeConstraints(sketch, entry, drag);
  // Rebuilt offsets can move geometry attached to them, so repeat until calm.
  if (sketch.relations.some(isGenerated))
    for (let round = 0; round < 8; round++) {
      const { moved, failed } = rebuildOffsets(sketch);
      if (failed.length || (round === 7 && moved > 1e-6))
        conflicts.relations.push(
          ...(failed.length
            ? failed
            : sketch.relations.flatMap((r, i) => (isGenerated(r) ? [i] : []))),
        );
      if (conflicts.relations.length + conflicts.dimensions.length) {
        sketch.entities.forEach((e, i) => {
          for (const k of Object.keys(e)) delete e[k];
          Object.assign(e, start[i]);
        });
        break;
      }
      if (moved < 1e-9) break;
      for (const r of sketch.relations)
        if (isGenerated(r)) {
          const i = entry.findIndex((e) => e.id === r.b);
          entry[i] = structuredClone(sketch.entities.find((e) => e.id === r.b));
        }
      conflicts = closeConstraints(sketch, entry, drag);
    }
  sketch._conflicts = conflicts.relations.length + conflicts.dimensions.length
    ? conflicts
    : undefined;
  if (!sketch._conflicts) delete sketch._conflicts;
  for (const d of sketch.dimensions) {
    if (d.driven) {
      const measured = measureDimension(sketch, d);
      if (Number.isFinite(measured)) d.value = measured;
    }
  }
  if (!drag) {
    const { defined } = analyseSketch(sketch);
    for (const e of sketch.entities) e._defined = defined.has(e.id);
  }
  sketch._status = !sketch.entities.length
    ? "Empty Sketch"
    : sketch._conflicts
      ? "Over Defined"
      : sketch.entities.every((e) => e._defined)
        ? "Fully Defined"
        : "Under Defined";
  syncLegacySketchFields(sketch);
  return sketch._status;
}

// Ordered passes give familiar results: the first entity of a relation stays
// put and the second follows. The solver then closes any remaining error.
function propagate(sketch, byId) {
  // Pattern copies and offsets are placed by the solver, as whole shapes.
  const followers = new Set(
    sketch.relations
      .filter((r) => r.type === "Pattern" || r.type === "Offset")
      .map((r) => r.b),
  );
  const join=lineJoints(sketch,byId);
  // Run 6 relaxation passes to enforce relations + smart dimensions cleanly
  for (let pass = 0; pass < 6; pass++) {
    // 1. Geometric Relations
    for (const rel of sketch.relations) {
      const a = byId.get(rel.a);
      const b = rel.b ? byId.get(rel.b) : null;
      if (!a || rel.ra || rel.rb) continue;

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
          if (a.kind === "circle" || a.kind === "point") {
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
              a.x1 = rel.right ? -w : 0;
              a.y1 = rel.top ? -h : 0;
              a.x2 = a.x1+w;
              a.y2 = a.y1+h;
            }
          } else if (a.kind === "line" || a.kind === "centerline") {
            a.x1 = 0;
            a.y1 = 0;
          }
        } else if (!rel.endA && b && a.kind === "line" && b.kind === "line") {
          b.x1 = a.x2;
          b.y1 = a.y2;
        }
      } else if (rel.type === "Midpoint" && b) {
        b.cx = (a.x1 + a.x2) / 2;
        b.cy = (a.y1 + a.y2) / 2;
      } else if (rel.type === "Tangent" && b) {
        if (a.kind === "line" && b.kind === "circle") {
          const len = dist([a.x1, a.y1], [a.x2, a.y2]) || 1;
          const nx = (a.y1 - a.y2) / len,
            ny = (a.x2 - a.x1) / len;
          const offset = (b.cx - a.x1) * nx + (b.cy - a.y1) * ny;
          const move = (Math.sign(offset) || 1) * b.r - offset;
          b.cx += nx * move;
          b.cy += ny * move;
        } else if (a.kind === "circle" && b.kind === "circle") {
          const ang = Math.atan2(b.cy - a.cy, b.cx - a.cx);
          const gap = dist([a.cx, a.cy], [b.cx, b.cy]);
          const inner = Math.abs(a.r - b.r),
            outer = a.r + b.r;
          const reach =
            Math.abs(gap - inner) < Math.abs(gap - outer) ? inner : outer;
          b.cx = a.cx + Math.cos(ang) * reach;
          b.cy = a.cy + Math.sin(ang) * reach;
        }
      }
    }

    // 2. Smart Dimensions (Parametrically drive geometry!)
    for (const d of sketch.dimensions) {
      if (d.driven) continue;
      const val = Math.max(1e-7, Number(d.value) || 0.1);
      const ent = byId.get(d.entityId);
      if (!ent) continue;

      if (d.kind === "offset" || (d.kind === "spacing" && followers.has(d.entityB)))
        continue;
      if (["spacing", "angle", "diameter", "radius"].includes(d.kind)) {
        driveDimension(sketch, d, val);
      } else if (d.kind === "rectWidth" && ent.kind === "rect") {
        const size = ent.preserveDirection && ent.x2 < ent.x1 ? -val : val;
        if (ent.centered) {
          const cx = (ent.x1 + ent.x2) / 2;
          ent.x1 = cx - size / 2;
          ent.x2 = cx + size / 2;
        } else {
          const x1Pinned = sketch.dimensions.some(
            (q) =>
              !q.driven &&
              q.kind === "spacing" &&
              q.refs?.[1]?.id === ent.id &&
              ((q.refs[1].type === "edge" && q.refs[1].i === 3) ||
                (q.refs[1].type === "vertex" &&
                  (q.refs[1].i === 0 || q.refs[1].i === 3))),
          );
          const x2Pinned = sketch.dimensions.some(
            (q) =>
              !q.driven &&
              q.kind === "spacing" &&
              q.refs?.[1]?.id === ent.id &&
              ((q.refs[1].type === "edge" && q.refs[1].i === 1) ||
                (q.refs[1].type === "vertex" &&
                  (q.refs[1].i === 1 || q.refs[1].i === 2))),
          );
          if (x2Pinned && !x1Pinned) ent.x1 = ent.x2 - size;
          else ent.x2 = ent.x1 + size;
        }
      } else if (d.kind === "rectHeight" && ent.kind === "rect") {
        const size = ent.preserveDirection && ent.y2 < ent.y1 ? -val : val;
        if (ent.centered) {
          const cy = (ent.y1 + ent.y2) / 2;
          ent.y1 = cy - size / 2;
          ent.y2 = cy + size / 2;
        } else {
          const y1Pinned = sketch.dimensions.some(
            (q) =>
              !q.driven &&
              q.kind === "spacing" &&
              q.refs?.[1]?.id === ent.id &&
              ((q.refs[1].type === "edge" && (q.refs[1].i || 0) === 0) ||
                (q.refs[1].type === "vertex" &&
                  ((q.refs[1].i || 0) === 0 || q.refs[1].i === 1))),
          );
          const y2Pinned = sketch.dimensions.some(
            (q) =>
              !q.driven &&
              q.kind === "spacing" &&
              q.refs?.[1]?.id === ent.id &&
              ((q.refs[1].type === "edge" && q.refs[1].i === 2) ||
                (q.refs[1].type === "vertex" &&
                  (q.refs[1].i === 2 || q.refs[1].i === 3))),
          );
          if (y2Pinned && !y1Pinned) ent.y1 = ent.y2 - size;
          else ent.y2 = ent.y1 + size;
        }
      } else if (d.kind === "lineLength" && (ent.kind === "line" || ent.kind === "centerline" || ent.kind === "slot")) {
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
      } else if (d.kind === "ellipseRadius" && ent.kind === "ellipse") {
        const [cx, cy] = ent.controls[0],
          q = ent.controls[d.index];
        const k = val / (dist(q, ent.controls[0]) || 1);
        ent.controls[d.index] = [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k];
      } else if (d.kind === "slotWidth" && ent.kind === "slot") {
        ent.r = val / 2;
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
      }
    }
    join?.();
    for(const r of sketch.relations){
      const e=byId.get(r.a);
      if(r.toOrigin&&e?.kind==="rect"){
        if(r.right){e.x1-=e.x2;e.x2=0;}
        if(r.top){e.y1-=e.y2;e.y2=0;}
      }
    }
  }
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
  if (src.kind === "spline" || src.kind === "ellipse") {
    // Validate both sides before changing the sketch.
    const copies = dirs.map(sign => offsetSpline(src, sign * distance));
    for (const e of copies) sketch.entities.push({ ...e, id: nextEntId(sketch) });
    solveSketch(sketch);
    return true;
  }
  for (const sgn of dirs) {
    const d = distance * sgn;
    if (src.kind === "rect") {
      const minX = Math.min(src.x1, src.x2) - d;
      const maxX = Math.max(src.x1, src.x2) + d;
      const minY = Math.min(src.y1, src.y2) - d;
      const maxY = Math.max(src.y1, src.y2) + d;
      if (maxX - minX > 1e-6 && maxY - minY > 1e-6) {
        sketch.entities.push({
          id: nextEntId(sketch),
          kind: "rect",
          centered: src.centered,
          x1: minX,
          y1: minY,
          x2: maxX,
          y2: maxY,
          fillets: (src.fillets || [0, 0, 0, 0]).map((r) =>
            r ? Math.max(0, r + d) : 0,
          ),
        });
      }
    } else if (src.kind === "arc") {
      const g = arcGeometry(src);
      if (g && g.r + d > 0)
        sketch.entities.push({
          id: nextEntId(sketch),
          ...arc(g.a, g.r + d, g.start, g.delta),
        });
    } else if (src.kind === "circle") {
      if (src.r + d > 1e-6) {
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
      if (src.r + d > 1e-6) {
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

export function mirrorSketchEntities(sketch, targetIds, axis = null) {
  ensureSketchEntities(sketch);
  // If a centerline exists, mirror across that centerline!
  const cl = typeof axis === "object" && axis ? axis : !axis && sketch.entities.find((e) => e.kind === "centerline");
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

  // The copies follow later edits through Symmetric relations. A mirror line
  // that is not stored in this sketch leaves independent copies.
  const axisId = cl && sketch.entities.some((e) => e.id === cl.id) ? cl.id : null;
  const linked = axisId
    ? { c: axisId }
    : cl
      ? null
      : { rc: { type: "fixed", a: [0, 0], b: axis === "X" ? [1, 0] : [0, 1] } };
  // A line along the mirror axis is its own reflection.
  const onAxis = (e) =>
    e.kind === "line" &&
    [[e.x1, e.y1], [e.x2, e.y2]].every((p) => dist(p, mirrorPt(p)) < 1e-6);
  for (const s of sources) {
    if ((cl && s.id===cl.id) || onAxis(s)) continue;
    const copy = {
      ...transformEntity(s, mirrorPt),
      id: nextEntId(sketch),
    };
    sketch.entities.push(copy);
    const redrawn = (s.fitted && !s.law) || sketch.relations.some((r) => isGenerated(r) && r.b === s.id);
    if (linked && s.kind === copy.kind)
      sketch.relations.push({
        type: "Symmetric",
        ...(redrawn && { generated: true }),
        a: s.id,
        b: copy.id,
        ends: true,
        ...linked,
      });
  }
  solveSketch(sketch);
  return sources.some(s=>(!cl||s.id!==cl.id)&&!onAxis(s));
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
  const r = Math.max(e.r || 8, 1e-6);
  s.absarc(e.x1, e.y1, r, ang + Math.PI / 2, ang + (3 * Math.PI) / 2, false);
  s.absarc(e.x2, e.y2, r, ang - Math.PI / 2, ang + Math.PI / 2, false);
  s.closePath();
  return s;
}

export function wirePoints(e) {
  if (e.kind === "rect" && e.fillets?.[0])
    return rectToShape(e)
      .getPoints(48)
      .map((p) => [p.x, p.y]);
  return trace(e);
}
function extractClosedLoopsFromLines(ents) {
  const segs = ents
    .filter(
      (e) =>
        !e.construction &&
        !e.closed &&
        ["line", "arc", "spline"].includes(e.kind),
    )
    .map(trace);
  const loops = [];
  const near = (a, b) => dist(a, b) < 1e-5;
  while (segs.length) {
    const chain = segs.shift().slice();
    while (true) {
      if (chain.length >= 4 && near(chain[0], chain.at(-1))) {
        loops.push(chain.slice(0, -1));
        break;
      }
      const idx = segs.findIndex(
        (s) => near(chain.at(-1), s[0]) || near(chain.at(-1), s.at(-1)),
      );
      if (idx === -1) break;
      const edge = segs.splice(idx, 1)[0];
      if (!near(chain.at(-1), edge[0])) edge.reverse();
      chain.push(...edge.slice(1));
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
    if (e.construction) continue;
    if (e.kind === "ellipse" || (e.kind === "spline" && e.closed)) {
      raw.push(new T.Shape(trace(e).map((p) => new T.Vector2(...p))));
      continue;
    }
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
      if (ptInPoly2(samplePt, items[j].pts)) {
        if (items[j].isHole) break;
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

// Walls on one or both sides of a contour. Connected segments make one wall
// with mitered corners. `thinType` is 0 one side, 1 centered, 2 both sides.
export function extractThinFeatureShapes(f, thickness = f.thinWall || 3) {
  ensureSketchEntities(f);
  const list = f.entities.filter((e) => !e.construction);
  const open = list.filter((e) => ["line", "arc", "spline"].includes(e.kind) && !e.closed);
  const ends = open.flatMap((e) => {
    const p = trace(e);
    return [p[0], p.at(-1)];
  });
  const joined = ends.some(
    (p, i) => ends.some((q, j) => i >> 1 !== j >> 1 && dist(p, q) < 1e-5),
  );
  if (f.thinType == null && !joined && open.every((e) => e.kind === "line") &&
      list.every((e) => ["line", "circle", "rect"].includes(e.kind)))
    return centeredThinShapes(f, thickness);
  const [out, inner] =
    f.thinType === 0
      ? f.thinReverse ? [0, thickness] : [thickness, 0]
      : f.thinType === 2
        ? [thickness, f.thinWall2 ?? thickness]
        : [thickness / 2, thickness / 2];
  const wall = (pts, closed) => {
    const at = (d) => (Math.abs(d) < 1e-9 ? pts : offsetChain(pts, d, closed)).map((p) => new T.Vector2(...p));
    const a = at(out), b = at(-inner);
    if (!closed) return new T.Shape([...a, ...b.reverse()]);
    const s = new T.Shape(a);
    s.holes.push(new T.Path(b.reverse()));
    return s;
  };
  const clean = (pts) => pts.filter((p, i) => !i || dist(p, pts[i - 1]) > 1e-6);
  const shapes = [];
  const chains = open.map((e) => clean(trace(e)));
  while (chains.length) {
    let chain = chains.shift();
    for (let grew = true; grew; ) {
      grew = false;
      for (let i = 0; i < chains.length; i++) {
        const c = chains[i];
        const near = (p, q) => dist(p, q) < 1e-5;
        if (near(chain.at(-1), c[0])) chain = [...chain, ...c.slice(1)];
        else if (near(chain.at(-1), c.at(-1))) chain = [...chain, ...c.slice(0, -1).reverse()];
        else if (near(chain[0], c.at(-1))) chain = [...c.slice(0, -1), ...chain];
        else if (near(chain[0], c[0])) chain = [...c.slice(1).reverse(), ...chain];
        else continue;
        chains.splice(i, 1);
        grew = true;
        break;
      }
    }
    const closed = chain.length > 3 && dist(chain[0], chain.at(-1)) < 1e-5;
    if (closed) chain = chain.slice(0, -1);
    if (chain.length > 1) shapes.push(wall(chain, closed));
  }
  for (const e of list)
    if (!open.includes(e) && e.kind !== "point" && e.kind !== "centerline") {
      const pts = clean(wirePoints(e));
      if (pts.length > 3 && dist(pts[0], pts.at(-1)) < 1e-5) pts.pop();
      shapes.push(wall(pts, true));
    }
  return shapes;
}

// Build a thin-wall closed ribbon shape around open lines/contours for SolidWorks Thin Feature!
function centeredThinShapes(f, thickness = 3) {
  ensureSketchEntities(f);
  const shapes = [];
  const half = Math.max(0.25, thickness / 2);
  for (const e of f.entities) {
    if (e.construction) continue;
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
  let shapes = extractSketchShapes(f);
  // An open profile can still turn into a thin body.
  if (!shapes.length) shapes = extractThinFeatureShapes(f);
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

export function getSketchLoops2D(f) {
  const shapes = extractSketchShapes(f);
  const loops = [];
  for (const s of shapes) {
    const outer = s.getPoints(64).map((p) => [p.x, p.y]);
    if (outer.length >= 3) loops.push(outer);
    for (const h of s.holes || []) {
      const holePts = h.getPoints(48).map((p) => [p.x, p.y]);
      if (holePts.length >= 3) loops.push(holePts);
    }
  }
  return loops;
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
      if (Math.abs(distSeg(pt, [e.x1, e.y1], [e.x2, e.y2]) - e.r) <= tol) return { entity: e, part: "edge" };
    } else if (e.kind === "polygon") {
      const pts = [...e.points, e.points[0]];
      for (let k = 0; k < pts.length - 1; k++) {
        if (distSeg(pt, pts[k], pts[k + 1]) <= tol) return { entity: e, part: "edge" };
      }
    } else if (e.kind === "point") {
      if (dist(pt, [e.cx, e.cy]) <= tol) return { entity: e, part: "center" };
    } else if (["arc", "ellipse", "spline"].includes(e.kind)) {
      const pts = trace(e);
      if (pts.some((q, k) => k && distSeg(pt, pts[k - 1], q) <= tol))
        return { entity: e, part: "edge" };
    }
  }
  return null;
}

// The straight line under a picked point.
export function jogTarget(sketch, p, tol = 1e-3) {
  const line = sketch?.entities.find((e) => (e.kind === "line" || e.kind === "centerline") && distSeg(p, [e.x1, e.y1], [e.x2, e.y2]) <= tol);
  if (!line) throw Error("Start the jog on a line.");
  return line;
}

// Internal samples of a fitted offset are not user-placed snap targets.
function visibleControls(e) {
  const list = e.kind === "spline" && formPoints(e);
  if (list) return list.map((i) => e.controls[i]);
  if (!e.fitted) return e.controls;
  return e.closed ? [] : [e.controls[0], e.controls.at(-1)];
}

export function collectSketchSnaps(sketch) {
  const snaps = [{ pt: [0, 0], kind: "origin" }];
  if (!sketch?.entities) return snaps;
  for (const e of sketch.entities) {
    if (e.kind === "arc") {
      const g = arcGeometry(e);
      if (g) snaps.push({ pt: g.a, kind: "center" });
      snaps.push(
        { pt: [e.x1, e.y1], kind: "endpoint" },
        { pt: [e.x2, e.y2], kind: "endpoint" },
      );
    } else if (e.kind === "point")
      snaps.push({ pt: [e.cx, e.cy], kind: "endpoint" });
    else if (e.controls) {
      for (const p of visibleControls(e)) snaps.push({ pt: p, kind: "endpoint" });
    } else if (
      e.kind === "line" ||
      e.kind === "centerline" ||
      e.kind === "slot"
    ) {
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
        ...trace(e).slice(1).map((q,i)=>({pt:midPt(trace(e)[i],q),kind:"midpoint"})),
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
function relationBadge(x, y, glyph, title = "", conflict = false) {
  return `<g class="sw-rel-badge" transform="translate(${x - 7} ${y - 7})">
    <title>${title}</title>
    <rect width="14" height="14" rx="2" fill="${conflict ? "#d02b20" : "#2ea84a"}" stroke="${conflict ? "#7c130c" : "#145c25"}" stroke-width="1"/>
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
  pickedRefs = [],
  showRelations = true,
  unitFactor = 1,
  unitLen = "mm",
  dimPreview = null,
  dimReferences = [],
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
  // Entities named by conflicting constraints turn red.
  const conflicts = new Set();
  for (const i of sketch?._conflicts?.relations || [])
    for (const k of ["a", "b"]) conflicts.add(sketch.relations[i]?.[k]);
  for (const i of sketch?._conflicts?.dimensions || [])
    for (const k of ["entityId", "entityB"]) conflicts.add(sketch.dimensions[i]?.[k]);
  const renderEntity = (e, isOther = false) => {
    const isSel = !isOther && selectedIds.includes(e.id);
    const color = isOther
      ? "#6e86a3"
      : isSel
        ? "#1890ff"
        : conflicts.has(e.id)
          ? "#d02b20"
        : e.kind === "centerline"
          ? "#1a5cb8"
          : e._defined
            ? "#11161d"
            : "#135ec4";
    const sw = isSel ? 2.8 : e.kind === "centerline" ? 1.5 : 2.1;
    const fill =
      isOther ||
      e.construction ||
      (e.kind === "spline" && !e.closed) ||
      e.kind === "line" ||
      e.kind === "centerline" ||
      e.kind === "arc"
        ? "none"
        : "rgba(96,158,230,0.14)";

    if (e.kind === "point") {
      const [x, y] = pt([e.cx, e.cy]);
      return `<path d="M${x - 4} ${y - 4}l8 8m0 -8l-8 8" stroke="${color}" stroke-width="${sw}"/>`;
    }
    if (e.controls) {
      // A selected curve shows the handles that steer it.
      const handles = isSel && e.form === "bezier" ? e.controls.flatMap((q, i) => {
        if (i % 3 === 0) return [];
        const [x, y] = pt(q), [u, v] = pt(e.controls[i % 3 === 1 ? i - 1 : i + 1]);
        return [`<path d="M${u} ${v}L${x} ${y}" stroke="#8a97a8" stroke-width="1"/><rect x="${x - 3}" y="${y - 3}" width="6" height="6" fill="#fff" stroke="${color}"/>`];
      }).join("") : isSel && ["conic", "parabola"].includes(e.form) ? `<polyline points="${e.controls.map(pt).join(" ")}" fill="none" stroke="#8a97a8" stroke-dasharray="4 3"/>` : "";
      const markers = handles + visibleControls(e)
        .map((q) => {
          const [x, y] = pt(q);
          return `<circle cx="${x}" cy="${y}" r="2.5" fill="${color}"/>`;
        })
        .join("");
      return (
        `<polyline data-sk-ent="${e.id}" fill="${fill}" stroke="${color}" stroke-width="${sw}" points="${trace(e).map(pt).join(" ")}"/>` +
        markers
      );
    }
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
      return `<path data-sk-ent="${e.id}" d="${arcPath(e, pt, scale)}" fill="none" stroke="${color}" stroke-width="${sw}"/>`;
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
    for (const e of sketch.entities) {
      const svg = renderEntity(e, false);
      str += e.construction ? `<g stroke-dasharray="9 3 2 3">${svg}</g>` : svg;
    }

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
        Midpoint: "M",
        Symmetric: "⇔",
        Collinear: "—",
        Coradial: "◉",
        Pattern: "P",
        Offset: "O",
        Fix: "⚓",
      };
      const badges = new Map();
      for (const [index, r] of sketch.relations.entries()) {
        const a = byId.get(r.a);
        if (!a) continue;
        let anchor = [0, 0];
        const at = r.ra && resolveReference(sketch, r.ra);
        if (r.type === "Coincident" && r.toOrigin) {
          anchor = [0, 0];
        } else if (at) {
          anchor = at.b ? midPt(at.a, at.b) : at.a;
        } else if (a.kind === "line" || a.kind === "centerline")
          anchor = midPt([a.x1, a.y1], [a.x2, a.y2]);
        else if (a.kind === "point") anchor = [a.cx, a.cy];
        else if (a.controls) anchor = a.controls[0];
        else if (a.kind === "circle")
          anchor = [a.cx + a.r * 0.72, a.cy + a.r * 0.72];
        else if (a.kind === "rect") anchor = [a.x1, a.y1];
        else if (a.kind === "arc") anchor = [a.x3, a.y3];
        else if (a.points) anchor = a.points[0];
        const [bx, by] = pt(anchor);
        // Several relations at one place sit side by side.
        const spot = Math.round(bx) + "," + Math.round(by);
        const shift = 16 * (badges.get(spot) || 0);
        badges.set(spot, (badges.get(spot) || 0) + 1);
        str += relationBadge(bx + 14 + shift, by + 14, glyphMap[r.type] || "R", r.type, sketch._conflicts?.relations.includes(index));
      }
    }

    sketch.dimensions.forEach((d, i) => {
      str += dimensionSvg(sketch, d, i, pt, scale, unitFactor, undefined,
        sketch._conflicts?.dimensions.includes(i) ? "#d02b20" : undefined);
    });
    const picked = pickedRefs.map((key) => pickReferenceOf(sketch, key)).filter(Boolean);
    if (picked.length) str += referenceSvg(sketch, picked, pt, scale);
    if (dimReferences.length)
      str += referenceSvg(sketch, dimReferences, pt, scale);
    if (dimPreview)
      str += dimensionSvg(sketch, dimPreview, -1, pt, scale, unitFactor);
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
    if (sketchTools[tool]) {
      const pts = [...points, cursor];
      let entity;
      try {
        if (tool === "Jog Line") {
          const line = jogTarget(sketch, pts[0]);
          str += jogLine(line, pts[0], pts[1]).map(renderEntity).join("");
        } else entity = construct(tool, pts, sketch);
      } catch {
        /* Incomplete preview */
      }
      if (entity) str += renderEntity(entity);
      else if (tool !== "Jog Line")
        str += `<polyline points="${pts.map(pt).join(" ")}" fill="none" stroke="#1460bb" stroke-width="1.5"/>`;
      dimLabel = sketchTools[tool][points.length] || sketchTools[tool][0];
      if (entity?.kind === "slot")
        dimLabel += " " + fmt(entity.r * 2) + " " + unitLen;
    } else if (tool === "Circle") {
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
