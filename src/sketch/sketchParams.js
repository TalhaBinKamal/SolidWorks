import { arcGeometry } from "./dimensions";
import { arc } from "./sketchCurves";
import { nextEntId } from "./sketcher";
import { lawPose, setLaw } from "./curveForms";

const formTitles = { parabola: "Parabola", conic: "Conic", bezier: "Spline" };
const formName = (e) => e.law ? (e.law.type === "ellipse" ? "Partial Ellipse" : "Equation Driven Curve") : formTitles[e.form];
const turn360 = (a) => ((a % 360) + 360) % 360;
// The ellipse of an arc in sketch coordinates. Scaling the curve scales its radii.
function ellipseArc(e) {
  const pose = lawPose(e), c = pose([0, 0]), u = pose([1, 0]), k = hypot(u[0] - c[0], u[1] - c[1]);
  return { c, k, rx: e.law.rx * k, ry: e.law.ry * k, ang: turn360(Math.atan2(u[1] - c[1], u[0] - c[0]) * DEG) };
}
// Copies keep the same rule as the curve they came from.
function reshape(sk, ent, fn, seen = new Set()) {
  if (seen.has(ent.id)) return;
  seen.add(ent.id);
  fn(ent);
  for (const r of sk?.relations || [])
    if (["Symmetric", "Pattern"].includes(r.type) && r.a === ent.id) {
      const copy = sk.entities.find((e) => e.id === r.b);
      if (copy?.form === ent.form) reshape(sk, copy, fn, seen);
    }
}

const DEG = 180 / Math.PI;
const RAD = Math.PI / 180;
const hypot = Math.hypot;

function entityTitle(kind) {
  return (
    {
      circle: "Circle",
      rect: "Rectangle",
      line: "Line",
      centerline: "Centerline",
      arc: "Arc",
      slot: "Straight Slot",
      ellipse: "Ellipse",
      polygon: "Polygon",
      point: "Point",
      spline: "Spline",
    }[kind] || "Sketch Entity"
  );
}

function entityIcon(kind) {
  return (
    {
      circle: "Circle",
      rect: "Rectangle",
      line: "Line",
      centerline: "Centerline",
      arc: "3 Point Arc",
      slot: "Straight Slot",
      ellipse: "Ellipse",
      polygon: "Polygon",
      point: "Point",
      spline: "Spline",
    }[kind] || "Sketch"
  );
}

function polygonStats(pts) {
  const n = pts.length;
  let cx = 0,
    cy = 0;
  for (const [x, y] of pts) {
    cx += x;
    cy += y;
  }
  cx /= n || 1;
  cy /= n || 1;
  const r =
    pts.reduce((sum, [x, y]) => sum + hypot(x - cx, y - cy), 0) / (n || 1);
  const side = n >= 2 ? hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) : 0;
  return { n, cx, cy, r, side };
}

export function getEntityParams(ent) {
  if (!ent) return null;
  const title = entityTitle(ent.kind);
  const icon = entityIcon(ent.kind);
  if (ent.kind === "circle") {
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "d", label: "Diameter (Ø)", value: ent.r * 2, unit: "len", min: 0.1, primary: true },
        { key: "r", label: "Radius (R)", value: ent.r, unit: "len", min: 0.05, primary: true },
        { key: "cx", label: "Center X", value: ent.cx, unit: "len" },
        { key: "cy", label: "Center Y", value: ent.cy, unit: "len" },
      ],
    };
  }
  if (ent.kind === "rect") {
    const w = Math.abs(ent.x2 - ent.x1);
    const h = Math.abs(ent.y2 - ent.y1);
    const cx = (ent.x1 + ent.x2) / 2;
    const cy = (ent.y1 + ent.y2) / 2;
    const fillet = ent.fillets?.[0] || 0;
    return {
      title: ent.centered ? "Center Rectangle" : "Corner Rectangle",
      icon: ent.centered ? "Center Rectangle" : "Rectangle",
      kind: ent.kind,
      fields: [
        { key: "w", label: "Width", value: w, unit: "len", min: 0.1, primary: true },
        { key: "h", label: "Height", value: h, unit: "len", min: 0.1, primary: true },
        { key: "cx", label: "Center X", value: cx, unit: "len" },
        { key: "cy", label: "Center Y", value: cy, unit: "len" },
        { key: "fillet", label: "Corner Fillet", value: fillet, unit: "len", min: 0 },
      ],
    };
  }
  if (ent.kind === "line" || ent.kind === "centerline") {
    const dx = ent.x2 - ent.x1;
    const dy = ent.y2 - ent.y1;
    const len = hypot(dx, dy);
    const ang = ((Math.atan2(dy, dx) * DEG) % 360 + 360) % 360;
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "len", label: "Length", value: len, unit: "len", min: 0.05, primary: true },
        { key: "ang", label: "Angle", value: ang, unit: "deg", primary: true },
        { key: "x1", label: "Start X", value: ent.x1, unit: "len" },
        { key: "y1", label: "Start Y", value: ent.y1, unit: "len" },
        { key: "x2", label: "End X", value: ent.x2, unit: "len" },
        { key: "y2", label: "End Y", value: ent.y2, unit: "len" },
      ],
    };
  }
  if (ent.kind === "arc") {
    const g = arcGeometry(ent);
    if (!g) return null;
    const startAng = ((g.start * DEG) % 360 + 360) % 360;
    const sweep = Math.abs(g.delta * DEG);
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "r", label: "Radius (R)", value: g.r, unit: "len", min: 0.05, primary: true },
        { key: "d", label: "Diameter (Ø)", value: g.r * 2, unit: "len", min: 0.1 },
        { key: "sweep", label: "Sweep Angle", value: sweep, unit: "deg", min: 0.5, max: 359.5 },
        { key: "startAng", label: "Start Angle", value: startAng, unit: "deg" },
        { key: "cx", label: "Center X", value: g.a[0], unit: "len" },
        { key: "cy", label: "Center Y", value: g.a[1], unit: "len" },
      ],
    };
  }
  if (ent.kind === "slot") {
    const dx = ent.x2 - ent.x1;
    const dy = ent.y2 - ent.y1;
    const len = hypot(dx, dy);
    const ang = ((Math.atan2(dy, dx) * DEG) % 360 + 360) % 360;
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "len", label: "Slot Length", value: len, unit: "len", min: 0.1, primary: true },
        { key: "w", label: "Slot Width", value: ent.r * 2, unit: "len", min: 0.1, primary: true },
        { key: "cx", label: "Center X", value: (ent.x1 + ent.x2) / 2, unit: "len" },
        { key: "cy", label: "Center Y", value: (ent.y1 + ent.y2) / 2, unit: "len" },
        { key: "ang", label: "Angle", value: ang, unit: "deg" },
      ],
    };
  }
  if (ent.form === "conic")
    return { title: "Conic", icon: "Conic", kind: ent.kind, fields: [{ key: "rho", label: "Rho", value: ent.rho, unit: "num", min: 0.05, max: 0.95, primary: true }] };
  if (ent.law?.type === "ellipse") {
    const { c, rx, ry, ang } = ellipseArc(ent);
    return {
      title: "Partial Ellipse",
      icon: "Partial Ellipse",
      kind: ent.kind,
      fields: [
        { key: "rx", label: "First Radius", value: rx, unit: "len", min: 0.05, primary: true },
        { key: "ry", label: "Second Radius", value: ry, unit: "len", min: 0.05, primary: true },
        { key: "start", label: "Start Angle", value: turn360(ent.law.start * DEG), unit: "deg" },
        { key: "sweep", label: "Sweep", value: Math.abs(ent.law.delta) * DEG, unit: "deg" },
        { key: "cx", label: "Center X", value: c[0], unit: "len" },
        { key: "cy", label: "Center Y", value: c[1], unit: "len" },
        { key: "ang", label: "Angle", value: ang, unit: "deg" },
      ],
    };
  }
  if (ent.kind === "ellipse" && ent.controls?.length >= 3) {
    const [c, p1, p2] = ent.controls;
    const rx = hypot(p1[0] - c[0], p1[1] - c[1]);
    const ry = hypot(p2[0] - c[0], p2[1] - c[1]);
    const ang = ((Math.atan2(p1[1] - c[1], p1[0] - c[0]) * DEG) % 360 + 360) % 360;
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "rx", label: "Major Radius", value: rx, unit: "len", min: 0.05, primary: true },
        { key: "ry", label: "Minor Radius", value: ry, unit: "len", min: 0.05, primary: true },
        { key: "cx", label: "Center X", value: c[0], unit: "len" },
        { key: "cy", label: "Center Y", value: c[1], unit: "len" },
        { key: "ang", label: "Angle", value: ang, unit: "deg" },
      ],
    };
  }
  if (ent.kind === "polygon" && ent.points?.length >= 3) {
    const st = polygonStats(ent.points);
    return {
      title: `Polygon (${st.n} sides)`,
      icon,
      kind: ent.kind,
      fields: [
        { key: "d", label: "Diameter (Ø)", value: st.r * 2, unit: "len", min: 0.1, primary: true },
        { key: "r", label: "Radius (R)", value: st.r, unit: "len", min: 0.05, primary: true },
        { key: "side", label: "Side Length", value: st.side, unit: "len", min: 0.05 },
        { key: "cx", label: "Center X", value: st.cx, unit: "len" },
        { key: "cy", label: "Center Y", value: st.cy, unit: "len" },
      ],
    };
  }
  if (ent.kind === "point") {
    return {
      title,
      icon,
      kind: ent.kind,
      fields: [
        { key: "cx", label: "X Coordinate", value: ent.cx, unit: "len", primary: true },
        { key: "cy", label: "Y Coordinate", value: ent.cy, unit: "len", primary: true },
      ],
    };
  }
  return null;
}

function clearOriginLock(sk, ent) {
  if (!sk?.relations) return;
  sk.relations = sk.relations.filter(
    (r) => !(r.type === "Coincident" && r.toOrigin && r.a === ent.id),
  );
}

function upsertDrivingDim(sk, ent, kind, value, addDim = false, extra = {}) {
  if (!sk?.dimensions) return;
  const match = sk.dimensions.find((d) => {
    if (d.driven || d.entityId !== ent.id) return false;
    if (kind === "diameter" || kind === "radius") {
      return d.kind === "diameter" || d.kind === "radius";
    }
    if (kind === "ellipseRadius") {
      return d.kind === "ellipseRadius" && d.index === extra.index;
    }
    return d.kind === kind;
  });
  if (match) {
    if (kind === "diameter" || kind === "radius") {
      match.kind = kind;
      match.value = value;
    } else {
      match.value = value;
      if (kind === "lineLength") match.orient = extra.orient || "A";
    }
    return;
  }
  if (addDim) {
    sk.dimensions.push({
      entityId: ent.id,
      kind,
      value,
      name: "D" + (sk.dimensions.length + 1) + "@" + (sk.name || "Sketch"),
      ...extra,
    });
  }
}

function syncExistingOriginDim(sk, ent, kind, coord) {
  const existing = sk?.dimensions?.find(
    (d) => !d.driven && d.entityId === ent.id && d.kind === kind,
  );
  if (existing) {
    existing.value = Math.abs(coord);
    existing.sign = Math.sign(coord) || 1;
  }
}

export function applyEntityParam(sk, ent, key, val, { addDim = false } = {}) {
  if (!ent || !Number.isFinite(val)) return false;

  if (key === "rho" && ent.form === "conic") {
    reshape(sk, ent, (e) => { e.rho = Math.min(0.95, Math.max(0.05, val)); });
    return true;
  }
  if (ent.law?.type === "ellipse") {
    const { c, k, ang } = ellipseArc(ent);
    if (key === "cx" || key === "cy") {
      const d = key === "cx" ? [val - c[0], 0] : [0, val - c[1]];
      ent.controls = ent.controls.map((p) => [p[0] + d[0], p[1] + d[1]]);
    } else if (key === "ang") {
      const t = (val - ang) * RAD, cos = Math.cos(t), sin = Math.sin(t);
      ent.controls = ent.controls.map(([x, y]) => [c[0] + cos * (x - c[0]) - sin * (y - c[1]), c[1] + sin * (x - c[0]) + cos * (y - c[1])]);
    } else {
      const law = ent.law, sweep = Math.min(359.9, Math.max(0.1, Math.abs(val)));
      const patch = key === "start" ? { start: val * RAD } : key === "sweep" ? { delta: sweep * RAD * (Math.sign(law.delta) || 1) } : { [key]: Math.max(0.05, val) / k };
      reshape(sk, ent, (e) => setLaw(e, patch));
    }
    return true;
  }

  if (ent.kind === "circle") {
    if (key === "r" || key === "d") {
      const r = Math.max(0.05, key === "r" ? val : val / 2);
      ent.r = r;
      // Keep Equal peer synced if this circle is driven as b in an Equal relation
      for (const rel of sk.relations || []) {
        if (rel.type === "Equal" && rel.b === ent.id) {
          const peer = sk.entities.find((x) => x.id === rel.a);
          if (peer?.kind === "circle") peer.r = r;
        }
      }
      upsertDrivingDim(sk, ent, key === "r" ? "radius" : "diameter", key === "r" ? r : r * 2, addDim);
      return true;
    }
    if (key === "cx") {
      if (Math.abs(val) > 0.01) clearOriginLock(sk, ent);
      ent.cx = val;
      syncExistingOriginDim(sk, ent, "originX", val);
      return true;
    }
    if (key === "cy") {
      if (Math.abs(val) > 0.01) clearOriginLock(sk, ent);
      ent.cy = val;
      syncExistingOriginDim(sk, ent, "originY", val);
      return true;
    }
  }

  if (ent.kind === "rect") {
    if (key === "w") {
      const w = Math.max(0.1, val);
      if (ent.centered) {
        const cx = (ent.x1 + ent.x2) / 2;
        ent.x1 = cx - w / 2;
        ent.x2 = cx + w / 2;
      } else {
        ent.x2 = ent.x1 + w;
      }
      upsertDrivingDim(sk, ent, "rectWidth", w, addDim);
      return true;
    }
    if (key === "h") {
      const h = Math.max(0.1, val);
      if (ent.centered) {
        const cy = (ent.y1 + ent.y2) / 2;
        ent.y1 = cy - h / 2;
        ent.y2 = cy + h / 2;
      } else {
        ent.y2 = ent.y1 + h;
      }
      upsertDrivingDim(sk, ent, "rectHeight", h, addDim);
      return true;
    }
    if (key === "cx") {
      const w = Math.abs(ent.x2 - ent.x1);
      clearOriginLock(sk, ent);
      ent.x1 = val - w / 2;
      ent.x2 = val + w / 2;
      syncExistingOriginDim(sk, ent, "originX", ent.x1);
      return true;
    }
    if (key === "cy") {
      const h = Math.abs(ent.y2 - ent.y1);
      clearOriginLock(sk, ent);
      ent.y1 = val - h / 2;
      ent.y2 = val + h / 2;
      syncExistingOriginDim(sk, ent, "originY", ent.y1);
      return true;
    }
    if (key === "fillet") {
      const maxF = Math.max(0, Math.min(Math.abs(ent.x2 - ent.x1), Math.abs(ent.y2 - ent.y1)) / 2 - 0.05);
      const f = Math.max(0, Math.min(maxF, val));
      ent.fillets = [f, f, f, f];
      return true;
    }
  }

  if (ent.kind === "line" || ent.kind === "centerline") {
    if (key === "len") {
      const len = Math.max(0.05, val);
      const dx = ent.x2 - ent.x1,
        dy = ent.y2 - ent.y1;
      const ang = hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : 0;
      ent.x2 = ent.x1 + Math.cos(ang) * len;
      ent.y2 = ent.y1 + Math.sin(ang) * len;
      upsertDrivingDim(sk, ent, "lineLength", len, addDim, { orient: "A" });
      return true;
    }
    if (key === "ang") {
      const len = Math.max(0.05, hypot(ent.x2 - ent.x1, ent.y2 - ent.y1));
      const rad = val * RAD;
      // Clear conflicting H/V constraint if angle changes off-axis
      if (sk.relations) {
        sk.relations = sk.relations.filter(
          (r) => !(r.a === ent.id && (r.type === "Horizontal" || r.type === "Vertical")),
        );
      }
      ent.x2 = ent.x1 + Math.cos(rad) * len;
      ent.y2 = ent.y1 + Math.sin(rad) * len;
      return true;
    }
    if (["x1", "y1", "x2", "y2"].includes(key)) {
      if (key === "x1" || key === "y1") clearOriginLock(sk, ent);
      if (sk.relations) {
        sk.relations = sk.relations.filter(
          (r) => !(r.a === ent.id && (r.type === "Horizontal" || r.type === "Vertical")),
        );
      }
      ent[key] = val;
      const len = hypot(ent.x2 - ent.x1, ent.y2 - ent.y1);
      if (len > 0.01) upsertDrivingDim(sk, ent, "lineLength", len, false, { orient: "A" });
      return true;
    }
  }

  if (ent.kind === "arc") {
    const g = arcGeometry(ent);
    if (!g) return false;
    let center = g.a.slice();
    let r = g.r;
    let start = g.start;
    let delta = g.delta;
    if (key === "r" || key === "d") {
      r = Math.max(0.05, key === "r" ? val : val / 2);
      upsertDrivingDim(sk, ent, key === "r" ? "radius" : "diameter", key === "r" ? r : r * 2, addDim);
    } else if (key === "cx") {
      center[0] = val;
    } else if (key === "cy") {
      center[1] = val;
    } else if (key === "startAng") {
      start = val * RAD;
    } else if (key === "sweep") {
      const sign = Math.sign(delta) || 1;
      delta = sign * Math.max(0.5, Math.min(359.5, Math.abs(val))) * RAD;
    } else return false;
    const rebuilt = arc(center, r, start, delta);
    Object.assign(ent, {
      x1: rebuilt.x1,
      y1: rebuilt.y1,
      x2: rebuilt.x2,
      y2: rebuilt.y2,
      x3: rebuilt.x3,
      y3: rebuilt.y3,
    });
    return true;
  }

  if (ent.kind === "slot") {
    const cx = (ent.x1 + ent.x2) / 2;
    const cy = (ent.y1 + ent.y2) / 2;
    const dx = ent.x2 - ent.x1;
    const dy = ent.y2 - ent.y1;
    const len = hypot(dx, dy);
    const ang = len > 1e-6 ? Math.atan2(dy, dx) : 0;
    if (key === "len") {
      const nl = Math.max(0.1, val);
      ent.x1 = cx - (Math.cos(ang) * nl) / 2;
      ent.y1 = cy - (Math.sin(ang) * nl) / 2;
      ent.x2 = cx + (Math.cos(ang) * nl) / 2;
      ent.y2 = cy + (Math.sin(ang) * nl) / 2;
      upsertDrivingDim(sk, ent, "slotLength", nl, addDim);
      return true;
    }
    if (key === "w") {
      const nw = Math.max(0.1, val);
      ent.r = nw / 2;
      upsertDrivingDim(sk, ent, "slotWidth", nw, addDim);
      return true;
    }
    if (key === "cx") {
      const shift = val - cx;
      ent.x1 += shift;
      ent.x2 += shift;
      return true;
    }
    if (key === "cy") {
      const shift = val - cy;
      ent.y1 += shift;
      ent.y2 += shift;
      return true;
    }
    if (key === "ang") {
      const rad = val * RAD;
      ent.x1 = cx - (Math.cos(rad) * len) / 2;
      ent.y1 = cy - (Math.sin(rad) * len) / 2;
      ent.x2 = cx + (Math.cos(rad) * len) / 2;
      ent.y2 = cy + (Math.sin(rad) * len) / 2;
      return true;
    }
  }

  if (ent.kind === "ellipse" && ent.controls?.length >= 3) {
    const [c, p1, p2] = ent.controls;
    if (key === "cx") {
      const dx = val - c[0];
      ent.controls = ent.controls.map(([x, y]) => [x + dx, y]);
      return true;
    }
    if (key === "cy") {
      const dy = val - c[1];
      ent.controls = ent.controls.map(([x, y]) => [x, y + dy]);
      return true;
    }
    if (key === "rx") {
      const rx = Math.max(0.05, val);
      const cur = hypot(p1[0] - c[0], p1[1] - c[1]) || 1;
      const ux = (p1[0] - c[0]) / cur;
      const uy = (p1[1] - c[1]) / cur;
      ent.controls[1] = [c[0] + ux * rx, c[1] + uy * rx];
      upsertDrivingDim(sk, ent, "ellipseRadius", rx, addDim, { index: 1, orient: "A" });
      return true;
    }
    if (key === "ry") {
      const ry = Math.max(0.05, val);
      const cur = hypot(p2[0] - c[0], p2[1] - c[1]) || 1;
      const vx = (p2[0] - c[0]) / cur;
      const vy = (p2[1] - c[1]) / cur;
      ent.controls[2] = [c[0] + vx * ry, c[1] + vy * ry];
      upsertDrivingDim(sk, ent, "ellipseRadius", ry, addDim, { index: 2, orient: "A" });
      return true;
    }
    if (key === "ang") {
      const rx = hypot(p1[0] - c[0], p1[1] - c[1]) || 10;
      const ry = hypot(p2[0] - c[0], p2[1] - c[1]) || 6;
      const rad = val * RAD;
      ent.controls[1] = [c[0] + Math.cos(rad) * rx, c[1] + Math.sin(rad) * rx];
      ent.controls[2] = [c[0] - Math.sin(rad) * ry, c[1] + Math.cos(rad) * ry];
      return true;
    }
  }

  if (ent.kind === "polygon" && ent.points?.length >= 3) {
    const st = polygonStats(ent.points);
    if (key === "r" || key === "d" || key === "side") {
      let nr;
      if (key === "r") nr = Math.max(0.05, val);
      else if (key === "d") nr = Math.max(0.05, val / 2);
      else nr = Math.max(0.05, val / (2 * Math.sin(Math.PI / st.n)));
      const k = nr / (st.r || 1);
      ent.points = ent.points.map(([x, y]) => [
        st.cx + (x - st.cx) * k,
        st.cy + (y - st.cy) * k,
      ]);
      return true;
    }
    if (key === "cx") {
      const dx = val - st.cx;
      ent.points = ent.points.map(([x, y]) => [x + dx, y]);
      return true;
    }
    if (key === "cy") {
      const dy = val - st.cy;
      ent.points = ent.points.map(([x, y]) => [x, y + dy]);
      return true;
    }
  }

  if (ent.kind === "point") {
    if (key === "cx" || key === "cy") {
      clearOriginLock(sk, ent);
      ent[key] = val;
      return true;
    }
  }

  return false;
}

export function getCreateToolSpec(tool, is2D = false) {
  const cxDef = is2D ? 180 : 0;
  const cyDef = is2D ? 130 : 0;
  if (tool === "Circle" || tool === "Perimeter Circle") {
    return {
      title: tool,
      icon: tool,
      fields: [
        { key: "d", label: "Diameter (Ø)", value: 40, unit: "len", min: 0.1 },
        { key: "r", label: "Radius (R)", value: 20, unit: "len", min: 0.05 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
      ],
    };
  }
  if (tool === "Rectangle" || tool === "3 Point Corner Rectangle") {
    return {
      title: "Corner Rectangle",
      icon: "Rectangle",
      fields: [
        { key: "w", label: "Width", value: 60, unit: "len", min: 0.1 },
        { key: "h", label: "Height", value: 40, unit: "len", min: 0.1 },
        { key: "x1", label: "Corner X", value: is2D ? 140 : 0, unit: "len" },
        { key: "y1", label: "Corner Y", value: is2D ? 110 : 0, unit: "len" },
      ],
    };
  }
  if (tool === "Center Rectangle" || tool === "3 Point Center Rectangle") {
    return {
      title: "Center Rectangle",
      icon: "Center Rectangle",
      fields: [
        { key: "w", label: "Width", value: 60, unit: "len", min: 0.1 },
        { key: "h", label: "Height", value: 40, unit: "len", min: 0.1 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
      ],
    };
  }
  if (["Line", "Centerline", "Midpoint Line", "Hidden Line"].includes(tool)) {
    return {
      title: tool,
      icon: tool,
      fields: [
        { key: "len", label: "Length", value: 50, unit: "len", min: 0.05 },
        { key: "ang", label: "Angle", value: 0, unit: "deg" },
        { key: "x1", label: tool === "Midpoint Line" ? "Midpoint X" : "Start X", value: cxDef, unit: "len" },
        { key: "y1", label: tool === "Midpoint Line" ? "Midpoint Y" : "Start Y", value: cyDef, unit: "len" },
      ],
    };
  }
  if (tool === "Straight Slot" || tool === "Centerpoint Straight Slot") {
    return {
      title: tool,
      icon: tool,
      fields: [
        { key: "len", label: "Slot Length", value: 50, unit: "len", min: 0.1 },
        { key: "w", label: "Slot Width", value: 20, unit: "len", min: 0.1 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
        { key: "ang", label: "Angle", value: 0, unit: "deg" },
      ],
    };
  }
  if (tool === "Ellipse") {
    return {
      title: "Ellipse",
      icon: "Ellipse",
      fields: [
        { key: "rx", label: "Major Radius", value: 30, unit: "len", min: 0.05 },
        { key: "ry", label: "Minor Radius", value: 18, unit: "len", min: 0.05 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
        { key: "ang", label: "Angle", value: 0, unit: "deg" },
      ],
    };
  }
  if (tool === "Centerpoint Arc" || tool === "3 Point Arc") {
    return {
      title: tool,
      icon: tool,
      fields: [
        { key: "r", label: "Radius (R)", value: 25, unit: "len", min: 0.05 },
        { key: "startAng", label: "Start Angle", value: 0, unit: "deg" },
        { key: "sweep", label: "Sweep Angle", value: 180, unit: "deg", min: 0.5, max: 359.5 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
      ],
    };
  }
  if (tool === "Regular Polygon" || tool === "Polygon") {
    return {
      title: "Polygon",
      icon: "Polygon",
      fields: [
        { key: "sides", label: "Sides", value: 6, unit: "int", min: 3, max: 64 },
        { key: "d", label: "Diameter (Ø)", value: 40, unit: "len", min: 0.1 },
        { key: "cx", label: "Center X", value: cxDef, unit: "len" },
        { key: "cy", label: "Center Y", value: cyDef, unit: "len" },
      ],
    };
  }
  if (tool === "Point") {
    return {
      title: "Point",
      icon: "Point",
      fields: [
        { key: "cx", label: "X Coordinate", value: 0, unit: "len" },
        { key: "cy", label: "Y Coordinate", value: 0, unit: "len" },
      ],
    };
  }
  return null;
}

export function createSketchEntityFromValues(sk, tool, v, { addDim = true, construction = false } = {}) {
  const id = nextEntId(sk);
  let ent = null;
  const dims = [];

  if (tool === "Circle" || tool === "Perimeter Circle") {
    const r = Math.max(0.05, Number.isFinite(v.r) ? v.r : (v.d || 40) / 2);
    const cx = v.cx || 0,
      cy = v.cy || 0;
    ent = { id, kind: "circle", cx, cy, r, construction };
    if (Math.hypot(cx, cy) < 0.05) {
      sk.relations.push({ type: "Coincident", a: id, toOrigin: true });
    }
    if (addDim) dims.push(["diameter", r * 2]);
  } else if (tool === "Rectangle" || tool === "3 Point Corner Rectangle") {
    const w = Math.max(0.1, v.w || 60),
      h = Math.max(0.1, v.h || 40);
    const x1 = v.x1 || 0,
      y1 = v.y1 || 0;
    ent = { id, kind: "rect", centered: false, x1, y1, x2: x1 + w, y2: y1 + h, fillets: [0, 0, 0, 0], construction };
    if (Math.hypot(x1, y1) < 0.05) {
      sk.relations.push({ type: "Coincident", a: id, toOrigin: true });
    }
    if (addDim) dims.push(["rectWidth", w], ["rectHeight", h]);
  } else if (tool === "Center Rectangle" || tool === "3 Point Center Rectangle") {
    const w = Math.max(0.1, v.w || 60),
      h = Math.max(0.1, v.h || 40);
    const cx = v.cx || 0,
      cy = v.cy || 0;
    ent = {
      id,
      kind: "rect",
      centered: true,
      x1: cx - w / 2,
      y1: cy - h / 2,
      x2: cx + w / 2,
      y2: cy + h / 2,
      fillets: [0, 0, 0, 0],
      construction,
    };
    if (Math.hypot(cx, cy) < 0.05) {
      sk.relations.push({ type: "Coincident", a: id, toOrigin: true });
    }
    if (addDim) dims.push(["rectWidth", w], ["rectHeight", h]);
  } else if (["Line", "Centerline", "Midpoint Line"].includes(tool)) {
    const len = Math.max(0.05, v.len || 50);
    const rad = (v.ang || 0) * RAD;
    const x1 = v.x1 || 0,
      y1 = v.y1 || 0;
    const dx = Math.cos(rad) * len,
      dy = Math.sin(rad) * len;
    const p1 = tool === "Midpoint Line" ? [x1 - dx / 2, y1 - dy / 2] : [x1, y1];
    const p2 = tool === "Midpoint Line" ? [x1 + dx / 2, y1 + dy / 2] : [x1 + dx, y1 + dy];
    ent = {
      id,
      kind: tool === "Centerline" ? "centerline" : "line",
      x1: p1[0],
      y1: p1[1],
      x2: p2[0],
      y2: p2[1],
      construction: construction || tool === "Centerline",
    };
    if (Math.abs(p1[1] - p2[1]) < 0.05) sk.relations.push({ type: "Horizontal", a: id });
    else if (Math.abs(p1[0] - p2[0]) < 0.05) sk.relations.push({ type: "Vertical", a: id });
    if (addDim) dims.push(["lineLength", len, { orient: "A" }]);
  } else if (tool === "Straight Slot" || tool === "Centerpoint Straight Slot") {
    const len = Math.max(0.1, v.len || 50);
    const w = Math.max(0.1, v.w || 20);
    const cx = v.cx || 0,
      cy = v.cy || 0;
    const rad = (v.ang || 0) * RAD;
    ent = {
      id,
      kind: "slot",
      x1: cx - (Math.cos(rad) * len) / 2,
      y1: cy - (Math.sin(rad) * len) / 2,
      x2: cx + (Math.cos(rad) * len) / 2,
      y2: cy + (Math.sin(rad) * len) / 2,
      r: w / 2,
      construction,
    };
    if (addDim) dims.push(["slotLength", len], ["slotWidth", w]);
  } else if (tool === "Ellipse") {
    const rx = Math.max(0.05, v.rx || 30),
      ry = Math.max(0.05, v.ry || 18);
    const cx = v.cx || 0,
      cy = v.cy || 0;
    const rad = (v.ang || 0) * RAD;
    ent = {
      id,
      kind: "ellipse",
      controls: [
        [cx, cy],
        [cx + Math.cos(rad) * rx, cy + Math.sin(rad) * rx],
        [cx - Math.sin(rad) * ry, cy + Math.cos(rad) * ry],
      ],
      construction,
    };
    if (addDim) {
      dims.push(["ellipseRadius", rx, { index: 1, orient: "A" }]);
      dims.push(["ellipseRadius", ry, { index: 2, orient: "A" }]);
    }
  } else if (tool === "Centerpoint Arc" || tool === "3 Point Arc") {
    const r = Math.max(0.05, v.r || 25);
    const start = (v.startAng || 0) * RAD;
    const delta = Math.max(0.5, Math.min(359.5, Math.abs(v.sweep || 180))) * RAD;
    ent = { ...arc([v.cx || 0, v.cy || 0], r, start, delta), id, construction };
    if (addDim) dims.push(["radius", r]);
  } else if (tool === "Regular Polygon" || tool === "Polygon") {
    const sides = Math.max(3, Math.min(64, Math.round(v.sides || 6)));
    const r = Math.max(0.05, (v.d || 40) / 2);
    const cx = v.cx || 0,
      cy = v.cy || 0;
    const pts = Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * 2 * Math.PI;
      return [cx + Math.cos(t) * r, cy + Math.sin(t) * r];
    });
    ent = { id, kind: "polygon", form: "regular", points: pts, construction };
  } else if (tool === "Point") {
    ent = { id, kind: "point", cx: v.cx || 0, cy: v.cy || 0 };
  }

  if (!ent) return null;
  sk.entities.push(ent);
  for (const [kind, value, extra] of dims) {
    sk.dimensions.push({
      entityId: id,
      kind,
      value,
      name: "D" + (sk.dimensions.length + 1) + "@" + (sk.name || "Sketch"),
      ...(extra || {}),
    });
  }
  return ent;
}

// ============================================================================
// STANDALONE 2D ENGINEERING DRAWING ENTITY PARAMETERS
// ============================================================================
export function getDrawingEntityParams(ent) {
  if (!ent) return null;
  if (ent.type === "Circle" || ent.type === "Detail View") {
    return {
      title: ent.type,
      icon: ent.type,
      fields: [
        { key: "d", label: "Diameter (Ø)", value: ent.r * 2, unit: "len", min: 0.2 },
        { key: "r", label: "Radius (R)", value: ent.r, unit: "len", min: 0.1 },
        { key: "cx", label: "Center X", value: ent.cx, unit: "len" },
        { key: "cy", label: "Center Y", value: ent.cy, unit: "len" },
      ],
    };
  }
  if (ent.type === "Rectangle" || ent.type === "Center Rectangle") {
    return {
      title: ent.type,
      icon: ent.type,
      fields: [
        { key: "w", label: "Width", value: Math.abs(ent.x2 - ent.x1), unit: "len", min: 0.2 },
        { key: "h", label: "Height", value: Math.abs(ent.y2 - ent.y1), unit: "len", min: 0.2 },
        { key: "cx", label: "Center X", value: (ent.x1 + ent.x2) / 2, unit: "len" },
        { key: "cy", label: "Center Y", value: (ent.y1 + ent.y2) / 2, unit: "len" },
      ],
    };
  }
  if (["Line", "Hidden Line", "Centerline"].includes(ent.type) && ent.points?.length >= 2) {
    const [a, b] = ent.points;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const len = hypot(dx, dy);
    const ang = ((Math.atan2(dy, dx) * DEG) % 360 + 360) % 360;
    return {
      title: ent.type,
      icon: ent.type,
      fields: [
        { key: "len", label: "Length", value: len, unit: "len", min: 0.1 },
        { key: "ang", label: "Angle", value: ang, unit: "deg" },
        { key: "x1", label: "Start X", value: a[0], unit: "len" },
        { key: "y1", label: "Start Y", value: a[1], unit: "len" },
      ],
    };
  }
  if (ent.type === "Straight Slot" && ent.p1 && ent.p2) {
    const dx = ent.p2[0] - ent.p1[0],
      dy = ent.p2[1] - ent.p1[1];
    const len = hypot(dx, dy);
    const ang = ((Math.atan2(dy, dx) * DEG) % 360 + 360) % 360;
    return {
      title: "Straight Slot",
      icon: "Straight Slot",
      fields: [
        { key: "len", label: "Slot Length", value: len, unit: "len", min: 0.2 },
        { key: "w", label: "Slot Width", value: (ent.r || 8) * 2, unit: "len", min: 0.2 },
        { key: "cx", label: "Center X", value: (ent.p1[0] + ent.p2[0]) / 2, unit: "len" },
        { key: "cy", label: "Center Y", value: (ent.p1[1] + ent.p2[1]) / 2, unit: "len" },
        { key: "ang", label: "Angle", value: ang, unit: "deg" },
      ],
    };
  }
  if (ent.type === "Polygon" && ent.points?.length >= 3) {
    const st = polygonStats(ent.points);
    return {
      title: `Polygon (${st.n} sides)`,
      icon: "Polygon",
      fields: [
        { key: "d", label: "Diameter (Ø)", value: st.r * 2, unit: "len", min: 0.2 },
        { key: "r", label: "Radius (R)", value: st.r, unit: "len", min: 0.1 },
        { key: "cx", label: "Center X", value: st.cx, unit: "len" },
        { key: "cy", label: "Center Y", value: st.cy, unit: "len" },
      ],
    };
  }
  return null;
}

export function applyDrawingEntityParam(ent, key, val) {
  if (!ent || !Number.isFinite(val)) return false;
  if (ent.type === "Circle" || ent.type === "Detail View") {
    if (key === "r" || key === "d") {
      ent.r = Math.max(0.1, key === "r" ? val : val / 2);
      if (ent.type === "Circle") ent.name = `Circle Ø${(ent.r * 2).toFixed(1)}`;
      return true;
    }
    if (key === "cx" || key === "cy") {
      ent[key] = val;
      return true;
    }
  }
  if (ent.type === "Rectangle" || ent.type === "Center Rectangle") {
    const cx = (ent.x1 + ent.x2) / 2,
      cy = (ent.y1 + ent.y2) / 2;
    const w = Math.abs(ent.x2 - ent.x1),
      h = Math.abs(ent.y2 - ent.y1);
    if (key === "w") {
      const nw = Math.max(0.2, val);
      if (ent.type === "Center Rectangle") {
        ent.x1 = cx - nw / 2;
        ent.x2 = cx + nw / 2;
      } else {
        const minX = Math.min(ent.x1, ent.x2);
        ent.x1 = minX;
        ent.x2 = minX + nw;
      }
      return true;
    }
    if (key === "h") {
      const nh = Math.max(0.2, val);
      if (ent.type === "Center Rectangle") {
        ent.y1 = cy - nh / 2;
        ent.y2 = cy + nh / 2;
      } else {
        const minY = Math.min(ent.y1, ent.y2);
        ent.y1 = minY;
        ent.y2 = minY + nh;
      }
      return true;
    }
    if (key === "cx") {
      ent.x1 = val - w / 2;
      ent.x2 = val + w / 2;
      return true;
    }
    if (key === "cy") {
      ent.y1 = val - h / 2;
      ent.y2 = val + h / 2;
      return true;
    }
  }
  if (["Line", "Hidden Line", "Centerline"].includes(ent.type) && ent.points?.length >= 2) {
    const [a, b] = ent.points;
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const len = hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    if (key === "len") {
      const nl = Math.max(0.1, val);
      ent.points[1] = [a[0] + Math.cos(ang) * nl, a[1] + Math.sin(ang) * nl];
      return true;
    }
    if (key === "ang") {
      const rad = val * RAD;
      ent.points[1] = [a[0] + Math.cos(rad) * len, a[1] + Math.sin(rad) * len];
      return true;
    }
    if (key === "x1") {
      const shift = val - a[0];
      ent.points = ent.points.map(([x, y]) => [x + shift, y]);
      return true;
    }
    if (key === "y1") {
      const shift = val - a[1];
      ent.points = ent.points.map(([x, y]) => [x, y + shift]);
      return true;
    }
  }
  if (ent.type === "Straight Slot" && ent.p1 && ent.p2) {
    const cx = (ent.p1[0] + ent.p2[0]) / 2,
      cy = (ent.p1[1] + ent.p2[1]) / 2;
    const dx = ent.p2[0] - ent.p1[0],
      dy = ent.p2[1] - ent.p1[1];
    const len = hypot(dx, dy) || 1;
    const ang = Math.atan2(dy, dx);
    if (key === "len") {
      const nl = Math.max(0.2, val);
      ent.p1 = [cx - (Math.cos(ang) * nl) / 2, cy - (Math.sin(ang) * nl) / 2];
      ent.p2 = [cx + (Math.cos(ang) * nl) / 2, cy + (Math.sin(ang) * nl) / 2];
      return true;
    }
    if (key === "w") {
      ent.r = Math.max(0.1, val / 2);
      return true;
    }
    if (key === "cx") {
      const s = val - cx;
      ent.p1 = [ent.p1[0] + s, ent.p1[1]];
      ent.p2 = [ent.p2[0] + s, ent.p2[1]];
      return true;
    }
    if (key === "cy") {
      const s = val - cy;
      ent.p1 = [ent.p1[0], ent.p1[1] + s];
      ent.p2 = [ent.p2[0], ent.p2[1] + s];
      return true;
    }
    if (key === "ang") {
      const rad = val * RAD;
      ent.p1 = [cx - (Math.cos(rad) * len) / 2, cy - (Math.sin(rad) * len) / 2];
      ent.p2 = [cx + (Math.cos(rad) * len) / 2, cy + (Math.sin(rad) * len) / 2];
      return true;
    }
  }
  if (ent.type === "Polygon" && ent.points?.length >= 3) {
    const st = polygonStats(ent.points);
    if (key === "r" || key === "d") {
      const nr = Math.max(0.1, key === "r" ? val : val / 2);
      const k = nr / (st.r || 1);
      ent.points = ent.points.map(([x, y]) => [
        st.cx + (x - st.cx) * k,
        st.cy + (y - st.cy) * k,
      ]);
      return true;
    }
    if (key === "cx") {
      const s = val - st.cx;
      ent.points = ent.points.map(([x, y]) => [x + s, y]);
      return true;
    }
    if (key === "cy") {
      const s = val - st.cy;
      ent.points = ent.points.map(([x, y]) => [x, y + s]);
      return true;
    }
  }
  return false;
}

export function createDrawingEntityFromValues(drw, tool, v) {
  const n = (drw.entities?.length || 0) + 1;
  if (tool === "Circle") {
    const r = Math.max(0.5, Number.isFinite(v.r) ? v.r : (v.d || 40) / 2);
    return {
      type: "Circle",
      name: `Circle Ø${(r * 2).toFixed(1)}`,
      cx: v.cx ?? 180,
      cy: v.cy ?? 130,
      r,
      centerMark: true,
    };
  }
  if (tool === "Rectangle") {
    const x1 = v.x1 ?? 140,
      y1 = v.y1 ?? 110;
    const w = Math.max(0.5, v.w || 60),
      h = Math.max(0.5, v.h || 40);
    return { type: "Rectangle", name: "Rectangle" + n, x1, y1, x2: x1 + w, y2: y1 + h };
  }
  if (tool === "Center Rectangle") {
    const cx = v.cx ?? 180,
      cy = v.cy ?? 130;
    const w = Math.max(0.5, v.w || 60),
      h = Math.max(0.5, v.h || 40);
    return {
      type: "Center Rectangle",
      name: "CenterRect" + n,
      x1: cx - w / 2,
      y1: cy - h / 2,
      x2: cx + w / 2,
      y2: cy + h / 2,
    };
  }
  if (["Line", "Hidden Line", "Centerline"].includes(tool)) {
    const x1 = v.x1 ?? 150,
      y1 = v.y1 ?? 130;
    const len = Math.max(0.5, v.len || 50);
    const rad = (v.ang || 0) * RAD;
    return {
      type: tool,
      name: tool + n,
      points: [
        [x1, y1],
        [x1 + Math.cos(rad) * len, y1 + Math.sin(rad) * len],
      ],
    };
  }
  if (tool === "Straight Slot") {
    const cx = v.cx ?? 180,
      cy = v.cy ?? 130;
    const len = Math.max(0.5, v.len || 50);
    const w = Math.max(0.5, v.w || 20);
    const rad = (v.ang || 0) * RAD;
    return {
      type: "Straight Slot",
      name: "Slot" + n,
      p1: [cx - (Math.cos(rad) * len) / 2, cy - (Math.sin(rad) * len) / 2],
      p2: [cx + (Math.cos(rad) * len) / 2, cy + (Math.sin(rad) * len) / 2],
      r: w / 2,
    };
  }
  if (tool === "Polygon") {
    const sides = Math.max(3, Math.min(64, Math.round(v.sides || 6)));
    const r = Math.max(0.5, (v.d || 40) / 2);
    const cx = v.cx ?? 180,
      cy = v.cy ?? 130;
    return {
      type: "Polygon",
      name: "Polygon" + n,
      points: Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * 2 * Math.PI;
        return [cx + Math.cos(t) * r, cy + Math.sin(t) * r];
      }),
    };
  }
  return null;
}
