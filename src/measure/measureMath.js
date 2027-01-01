import * as T from "three";
import { MeshBVH, ExtendedTriangle } from "three-mesh-bvh";
import { pointEntity, lineEntity } from "./measureGeometry";

const V = T.Vector3,
  tau = 2 * Math.PI;
const delta = (a, b) => a.clone().sub(b);
const unit = (a, b) => delta(a, b).normalize();
const clamp = (t) => Math.max(0, Math.min(1, t));
const deg = T.MathUtils.radToDeg;
const radians = T.MathUtils.degToRad;
const parallel = (a, b) => Math.abs(a.dot(b)) > 1 - 1e-7;
const closestOnLine = (p, [a, b]) =>
  new T.Line3(a, b).closestPointToPoint(p, true, new V());
const sum = (items, f) => items.reduce((v, e) => v + f(e), 0);
const point = (e) => e.kind === "point";
const arc = (e) => e.kind === "arc";
const line = (e) => e.kind === "line";
const face = (e) => e.kind === "face";

// Work on a copy. Building a spatial index on the actual display geometry
// would reorder its triangles and invalidate cached face selections.
const trees = new WeakMap();
function surface(e) {
  if (!trees.has(e.vertices)) {
    const g = new T.BufferGeometry().setFromPoints(e.vertices);
    g.boundsTree = new MeshBVH(g);
    trees.set(e.vertices, g);
  }
  return trees.get(e.vertices);
}

function segmentPair([a, b], [c, d]) {
  const u = delta(b, a),
    v = delta(d, c),
    w = delta(a, c);
  const aa = u.dot(u),
    bb = u.dot(v),
    cc = v.dot(v),
    dd = u.dot(w),
    ee = v.dot(w);
  const det = aa * cc - bb * bb;
  let s = det > 1e-14 * aa * cc ? clamp((bb * ee - cc * dd) / det) : 0;
  const t = clamp((bb * s + ee) / cc);
  s = clamp((bb * t - dd) / aa);
  return [a.clone().lerp(b, s), c.clone().lerp(d, t)];
}

function lineSurface(edge, body) {
  const segment = new T.Line3(...edge.path);
  const t = new ExtendedTriangle(),
    p = new V(),
    q = new V();
  const best = [new V(), new V()];
  let distance = Infinity;
  const vs = body.vertices;
  for (let i = 0; i < vs.length; i += 3) {
    t.set(vs[i], vs[i + 1], vs[i + 2]);
    t.needsUpdate = true;
    const d = t.closestPointToSegment(segment, p, q);
    if (d < distance) {
      best[0].copy(q);
      best[1].copy(p);
      distance = d;
    }
    if (d === 0) break;
  }
  return best;
}

function arcAt(e, t) {
  return delta(e.path[0], e.center).applyAxisAngle(e.normal, t).add(e.center);
}
function arcNearest(e, p, max) {
  const start = delta(e.path[0], e.center);
  const dir = delta(p, e.center).projectOnPlane(e.normal);
  if (max) dir.negate();
  const theta =
    (Math.atan2(start.clone().cross(dir).dot(e.normal), start.dot(dir)) + tau) %
    tau;
  if (theta <= e.sweep) return arcAt(e, theta);
  const a = e.path[0],
    b = e.path.at(-1);
  return a.distanceToSquared(p) < b.distanceToSquared(p) !== max ? a : b;
}
function nearest(e, p, max = false) {
  if (point(e)) return e.pos;
  if (e.kind === "plane")
    return p.clone().addScaledVector(e.normal, -delta(p, e.pos).dot(e.normal));
  if (line(e)) return closestOnLine(p, e.path);
  if (arc(e)) return arcNearest(e, p, max);
  if (e.sphere) {
    const dir = unit(p, e.center);
    if (dir.lengthSq() === 0) dir.x = 1;
    return e.center.clone().addScaledVector(dir, e.radius);
  }
  if (e.spine) {
    const c = closestOnLine(p, e.spine);
    const dir = delta(p, c).projectOnPlane(e.axis).normalize();
    if (!dir.lengthSq()) dir.copy(unit(e.edges[0].path[0], e.edges[0].center));
    return c.addScaledVector(dir, e.radius);
  }
  return surface(e).boundsTree.closestPointToPoint(p).point;
}

// Minimize over the true arc parameter, including endpoints. This also
// handles skew circles and partial arcs without measuring tessellation chords.
function arcPair(a, b, maxA, maxB) {
  const sign = maxA ? -1 : 1;
  const sample = (t) => {
    const p = arcAt(a, t),
      q = nearest(b, p, maxB);
    return { p, q, cost: sign * p.distanceToSquared(q) };
  };
  const step = a.sweep / 48;
  let best = sample(0),
    idx = 0;
  for (let i = 1; i <= 48; i++) {
    const test = sample(i * step);
    if (test.cost < best.cost) {
      best = test;
      idx = i;
    }
  }
  let lo = Math.max(0, (idx - 1) * step),
    hi = Math.min(a.sweep, (idx + 1) * step);
  for (let i = 0; i < 48; i++) {
    const l = (2 * lo + hi) / 3,
      r = (lo + 2 * hi) / 3;
    const left = sample(l),
      right = sample(r);
    if (left.cost < right.cost) hi = r;
    else lo = l;
    if (left.cost < best.cost) best = left;
    if (right.cost < best.cost) best = right;
  }
  return [best.p, best.q];
}

function circularPair(a, b, maxA, maxB) {
  // Solve parallel full circles analytically. Treat containment and
  // overlapping outlines separately so concentric bores give a radial gap.
  const d = delta(b.center, a.center).projectOnPlane(a.normal);
  const gap = d.length();
  const u = gap < 1e-10 ? unit(a.path[0], a.center) : d.normalize();
  const r = a.radius,
    s = b.radius;
  if (
    maxA === maxB &&
    !maxA &&
    gap > 1e-10 &&
    gap <= r + s &&
    gap >= Math.abs(r - s)
  ) {
    const x = (r * r - s * s + gap * gap) / (2 * gap);
    const v = new V().crossVectors(a.normal, u);
    const p = a.center
      .clone()
      .addScaledVector(u, x)
      .addScaledVector(v, Math.sqrt(Math.max(0, r * r - x * x)));
    return [
      p,
      p
        .clone()
        .addScaledVector(a.normal, delta(b.center, a.center).dot(a.normal)),
    ];
  }
  const x = maxA ? -r : r,
    y = maxB ? s : -s;
  if (!maxA && !maxB && gap < Math.abs(r - s)) {
    const sign = r > s ? 1 : -1;
    return [
      a.center.clone().addScaledVector(u, r * sign),
      b.center.clone().addScaledVector(u, s * sign),
    ];
  }
  return [
    a.center.clone().addScaledVector(u, x),
    b.center.clone().addScaledVector(u, y),
  ];
}
function planePair(a, b) {
  const distance = (p) => delta(p, a.pos).dot(a.normal);
  if (b.kind === "plane") {
    const d = a.normal.clone().projectOnPlane(b.normal);
    if (d.lengthSq() < 1e-12) return [nearest(a, b.pos), b.pos];
    const p = b.pos.clone().addScaledVector(d, -distance(b.pos) / d.lengthSq());
    return [p, p];
  }
  const pts = b.vertices || b.path;
  let best = pts[0],
    min = Math.abs(distance(best));
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i],
      dq = distance(q);
    if (Math.abs(dq) < min) {
      min = Math.abs(dq);
      best = q;
    }
    // Crossing tests must stay inside each triangle, including for bodies
    // with separate, disconnected regions on opposite sides of the plane.
    if (i % 3 && dq * distance(pts[i - 1]) < 0) {
      const p = q.clone().lerp(pts[i - 1], dq / (dq - distance(pts[i - 1])));
      return [p, p];
    }
  }
  return [nearest(a, best), best];
}

function closest(a, b, maxA, maxB) {
  if (point(a)) return [a.pos, nearest(b, a.pos, maxB)];
  if (point(b)) return [nearest(a, b.pos, maxA), b.pos];
  if (arc(a) && arc(b) && a.closed && b.closed && parallel(a.normal, b.normal))
    return circularPair(a, b, maxA, maxB);
  if (arc(a)) return arcPair(a, b, maxA, maxB);
  if (arc(b)) return arcPair(b, a, maxB, maxA).reverse();
  if (a.kind === "plane") return planePair(a, b);
  if (b.kind === "plane") return planePair(b, a).reverse();
  if (line(a) && line(b)) return segmentPair(a.path, b.path);
  if (line(a)) return lineSurface(a, b);
  if (line(b)) return lineSurface(b, a).reverse();
  // Prefer a witness through the picked location on parallel faces.
  if (a.normal && b.normal && parallel(a.normal, b.normal)) {
    const q = nearest(b, a.pos);
    if (delta(q, a.pos).projectOnPlane(a.normal).lengthSq() < 1e-10)
      return [a.pos, q];
  }
  const p = {},
    q = {};
  surface(a).boundsTree.closestPointToGeometry(
    surface(b),
    new T.Matrix4(),
    p,
    q,
    1e-9,
  );
  return [p.point, q.point];
}

function pair(a, b, modes) {
  const [ma, mb] = modes;
  const cylinders = a.spine && b.spine;
  if (cylinders && parallel(a.axis, b.axis)) {
    const [ca, cb] = segmentPair(a.spine, b.spine);
    const rim = (e, c, m) =>
      m === "center"
        ? pointEntity(c)
        : {
            kind: "arc",
            closed: true,
            center: c,
            radius: e.radius,
            normal: e.axis,
            sweep: tau,
            path: [c.clone().add(delta(e.edges[0].path[0], e.edges[0].center))],
          };
    return closest(rim(a, ca, ma), rim(b, cb, mb), ma === "max", mb === "max");
  }
  const ref = (e, m) => {
    if (m === "center" && arc(e)) return pointEntity(e.center);
    if (m === "center" && cylinders) return lineEntity(...e.spine);
    return e;
  };
  return closest(ref(a, ma), ref(b, mb), ma === "max", mb === "max");
}

const vecNames = ["X", "Y", "Z"];
const measureRow = (label, value, kind = "length") => ({ label, value, kind });
const basis = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)];
export const worldFrame = { origin: new V(), axes: basis };
export function localFrame(normal, origin, up) {
  const z = normal.clone().normalize();
  const y = (up || basis[Math.abs(z.y) > 0.99 ? 2 : 1])
    .clone()
    .projectOnPlane(z)
    .normalize();
  const x = new V().crossVectors(y, z);
  return { origin, axes: [x, y, z] };
}

function angleBetween(a, b) {
  const direction = (e) =>
    line(e) ? unit(e.path[1], e.path[0]) : e.axis || e.normal;
  const x = direction(a),
    y = direction(b);
  if (!x || !y || arc(a) || arc(b)) return null;
  if (line(a) && line(b)) {
    for (const i of [0, 1])
      for (const j of [0, 1]) {
        if (a.path[i].distanceToSquared(b.path[j]) < 1e-12)
          return deg(
            unit(a.path[1 - i], a.path[i]).angleTo(
              unit(b.path[1 - j], b.path[j]),
            ),
          );
      }
  }
  const acute = deg(Math.acos(Math.min(1, Math.abs(x.dot(y)))));
  return !!a.normal !== !!b.normal ? 90 - acute : acute;
}

// All distances are in mm and angles in degrees until formatted for display.
export function measure(items, { modes = ["center", "center"] } = {}) {
  const rows = [],
    report = { rows };
  const add = (...args) => rows.push(measureRow(...args));
  if (!items.length) return report;
  const [a, b, c] = items;
  if (items.length === 1) {
    if (a.kind === "plane") add("Offset", a.normal.dot(a.pos));
    if (a.length != null)
      add(
        arc(a) ? (a.closed ? "Circumference" : "Arc length") : "Length",
        a.length,
      );
    if (a.area != null) add(face(a) ? "Area" : "Surface area", a.area, "area");
    if (a.perimeter) add("Perimeter", a.perimeter);
    if (a.radius) {
      add("Diameter", 2 * a.radius);
      add("Radius", a.radius);
      if (arc(a) && !a.closed) add("Included angle", deg(a.sweep), "angle");
    }
    if (a.spine) add("Length", a.spine[0].distanceTo(a.spine[1]));
    if (a.size)
      vecNames.forEach((n, i) => add("Size " + n, a.size.getComponent(i)));
    if (point(a) || a.center) report.location = a.center || a.pos;
    if (line(a)) report.pair = a.path;
    if (arc(a)) {
      const p = a.pos || a.path[0];
      report.leader = a.closed
        ? [a.center.clone().multiplyScalar(2).sub(p), p]
        : [a.center, p];
    }
    return report;
  }
  if (items.length === 2) {
    const [p, q] = pair(a, b, modes);
    const curves = [a, b]
      .map((e, i) => (arc(e) || (a.spine && b.spine) ? modes[i] : null))
      .filter(Boolean);
    const name =
      curves.length && curves.every((m) => m === "center")
        ? curves.length === 2
          ? "Center distance"
          : "Distance"
        : curves.includes("max")
          ? curves.includes("min")
            ? "Custom distance"
            : "Maximum distance"
          : point(a) && point(b)
            ? "Distance"
            : "Minimum distance";
    report.pair = [p, q];
    add(name, p.distanceTo(q));
    const angle = angleBetween(a, b);
    if (angle != null) add("Angle", angle, "angle");
    if (line(a) && line(b) && angle > 0.01 && angle < 179.99) {
      for (const i of [0, 1])
        for (const j of [0, 1])
          if (a.path[i].distanceToSquared(b.path[j]) < 1e-10)
            report.corner = [a.path[1 - i], a.path[i], b.path[1 - j]];
    }
    if (
      a.normal &&
      b.normal &&
      !arc(a) &&
      !arc(b) &&
      parallel(a.normal, b.normal)
    )
      add("Normal distance", Math.abs(delta(b.pos, a.pos).dot(a.normal)));
    if (line(a) && line(b) && parallel(unit(...a.path), unit(...b.path)))
      add(
        "Normal distance",
        delta(b.pos, a.pos)
          .projectOnPlane(unit(...a.path))
          .length(),
      );
  }
  if (items.every(point)) {
    if (items.length > 2) {
      add(
        "Total distance",
        sum(items.slice(1), (e, i) => e.pos.distanceTo(items[i].pos)),
      );
      if (items.length === 3)
        add(
          "Angle",
          deg(unit(a.pos, b.pos).angleTo(unit(c.pos, b.pos))),
          "angle",
        );
      report.chain = items.map((e) => e.pos);
      if (items.length === 3) report.corner = report.chain;
    }
  }
  if (items.every((e) => e.length != null))
    add(
      "Total length",
      sum(items, (e) => e.length),
    );
  if (items.every((e) => e.area != null))
    add(
      "Total area",
      sum(items, (e) => e.area),
      "area",
    );
  if (!rows.length) {
    const edges = items.filter((e) => e.length != null),
      faces = items.filter((e) => e.area != null);
    if (edges.length)
      add(
        "Total length",
        sum(edges, (e) => e.length),
      );
    if (faces.length)
      add(
        "Total area",
        sum(faces, (e) => e.area),
        "area",
      );
  }
  return report;
}

export function displayRows(
  report,
  { frame = worldFrame, project, xyz = true } = {},
) {
  const rows = report.rows.slice();
  if (report.location) {
    const local = delta(report.location, frame.origin);
    frame.axes.forEach((v, i) =>
      rows.push(measureRow(vecNames[i], local.dot(v), "coordinate")),
    );
  }
  if (report.pair) {
    const v = delta(report.pair[1], report.pair[0]);
    if (xyz)
      frame.axes.forEach((axis, i) =>
        rows.push(measureRow("Δ" + vecNames[i], axis.dot(v), "delta")),
      );
    if (project) {
      rows.push(
        measureRow(
          "Projected distance",
          v.clone().projectOnPlane(project).length(),
        ),
      );
      rows.push(measureRow("Along normal", Math.abs(v.dot(project))));
    }
  }
  return rows;
}
export function formatValue(row, { unit, precision, angleUnit = "deg" }) {
  const { kind, value } = row;
  const isAngle = kind === "angle";
  const factor = isAngle
    ? angleUnit === "rad"
      ? radians(1)
      : 1
    : kind === "area"
      ? unit.factor ** 2
      : unit.factor;
  const v = value * factor;
  const suffix = isAngle
    ? angleUnit === "rad"
      ? " rad"
      : "°"
    : " " + unit.len + (kind === "area" ? "²" : "");
  return (
    (Math.abs(v) < 0.5 * 10 ** -precision ? 0 : v).toFixed(precision) + suffix
  );
}
