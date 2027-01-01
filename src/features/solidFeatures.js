import * as T from "three";
import { spacePath } from "../sketch/sketch3d";
import {
  SUBTRACTION,
  ADDITION,
  INTERSECTION,
} from "three-bvh-csg";
import {
  extractSketchShapes,
  extractThinFeatureShapes,
  wirePoints,
} from "../sketch/sketcher";
import { profileFrame } from "./extrusion";
import { loftSolid, sweepSolid } from "./pathSolids";
import {
  applyTools,
  boundsOf,
  draftWalls,
  pickedFace,
  planeCut,
  pieces,
  csg,
  trianglesIn,
} from "../geometry/solidOps";
import { supportFromHit } from "../geometry/faces";
import { meshOf, triangles } from "../surfaces/surfaces";
import { distance, offsetChain } from "../sketch/sketchCurves";
import { geometry } from "./model";
import { curveCommands, spaceOf } from "../geometry/curves3d";
import { keepSplits, reshapeCommands, reshaped } from "./reshape";
import { reshapePanel } from "./reshapePanels";

const V = T.Vector3,
  P = T.Vector2,
  rad = T.MathUtils.degToRad;
const requireShape = (ok, message) => {
  if (!ok) throw Error(message);
};
const bounds = (g) =>
  new T.Box3().setFromBufferAttribute(g.attributes.position);
function boolean(a, b, mode) {
  requireShape(
    bounds(a).intersectsBox(bounds(b)),
    "The feature does not intersect the target.",
  );
  const g = csg(a, b, mode);
  requireShape(g.attributes.position.count, "The feature leaves no solid.");
  return g;
}
function loop(s) {
  const pts = s
    .getPoints(48)
    .filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-7);
  if (pts.length > 1 && pts[0].distanceTo(pts.at(-1)) < 1e-6) pts.pop();
  requireShape(
    pts.length >= 3 && Math.abs(T.ShapeUtils.area(pts)) > 0.00001,
    "Close the contour before using this feature.",
  );
  if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
  return pts;
}
const center = (pts) => new T.Box3().setFromPoints(pts).getCenter(new V());
function cap(points, ring, flat, reverse) {
  const faces = T.ShapeUtils.triangulateShape(flat, []);
  for (const face of faces) {
    if (reverse) face.reverse();
    points.push(...face.map((i) => ring[i]));
  }
}
function bridge(points, a, b) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    points.push(a[i], a[j], b[j], a[i], b[j], b[i]);
  }
}
function profile(sk, kind, size) {
  if (sk) {
    const shapes = extractSketchShapes(sk);
    requireShape(
      shapes.length === 1 && !shapes[0].holes.length,
      "Use one closed section without holes.",
    );
    return loop(shapes[0]);
  }
  const a = size / 2;
  if (kind === "Square")
    return [new P(-a, -a), new P(a, -a), new P(a, a), new P(-a, a)];
  return loop(new T.Shape().absarc(0, 0, a, 0, Math.PI * 2));
}
function section(sk, kind, size, frame) {
  const normal = new V().setFromMatrixColumn(frame, 2);
  if (sk) {
    const dots = sk.entities.filter((e) => !e.construction);
    if (dots.length === 1 && dots[0].kind === "point")
      return {
        points: [new V(dots[0].cx, dots[0].cy, 0).applyMatrix4(frame)],
        normal,
      };
  }
  return {
    points: profile(sk, kind, size).map((p) =>
      new V(p.x, p.y, 0).applyMatrix4(frame),
    ),
    normal,
  };
}
function loft(f) {
  const list = f.sections || [];
  const base = profileFrame(list[0] || { plane: "Top" });
  const sections = list.length
    ? list.map((sk) => section(sk, null, 0, profileFrame(sk)))
    : [section(null, f.bottomKind, f.bottomSize, base)];
  const made = list.length < 2;
  if (made)
    sections.push(
      section(
        list[0],
        f.topKind,
        f.topSize,
        base.clone().multiply(new T.Matrix4().makeTranslation(0, 0, f.height)),
      ),
    );
  return loftSolid(sections, {
    startNormal: f.smooth || f.startNormal,
    endNormal: f.smooth || f.endNormal,
    startLength: f.startLength,
    endLength: f.endLength,
    twist: f.twist,
    endScale: made ? f.endScale : 1,
    closed: f.closedLoft && !made,
    guides: (f.guides || []).map(pathPoints),
  });
}
export function pathPoints(sk) {
  if (sk.space) return spacePath(spaceOf(sk, geometry)).map((p) => p.applyMatrix4(profileFrame(sk)));
  const list = sk.entities
    .filter(
      (e) => !e.construction && ["line", "arc", "spline"].includes(e.kind),
    )
    .map(wirePoints);
  const loops = sk.entities.filter(
    (e) =>
      !e.construction &&
      ["circle", "ellipse", "rect", "slot", "polygon"].includes(e.kind),
  );
  if (!list.length && loops.length === 1) list.push(wirePoints(loops[0]));
  requireShape(list.length, "Select a connected line, arc or spline path.");
  const pts = list.shift().slice();
  const near = (a, b) => distance(a, b) < 1e-5;
  while (list.length) {
    const ix = list.findIndex((arr) =>
      [arr[0], arr.at(-1)].some((p) => near(p, pts.at(-1)) || near(p, pts[0])),
    );
    requireShape(ix >= 0, "Use one continuous path without gaps.");
    const next = list.splice(ix, 1)[0].slice();
    if ([next[0], next.at(-1)].some((p) => near(p, pts.at(-1)))) {
      if (!near(next[0], pts.at(-1))) next.reverse();
      pts.push(...next.slice(1));
    } else {
      if (!near(next.at(-1), pts[0])) next.reverse();
      pts.unshift(...next.slice(0, -1));
    }
  }
  const frame = profileFrame(sk);
  return pts.map((p) => new V(...p, 0).applyMatrix4(frame));
}
const thinOrSolid = (sk, f) =>
  f.thin
    ? extractThinFeatureShapes({ ...sk, ...thinFields(f) })
    : extractSketchShapes(sk);
const thinFields = ({ thinWall, thinWall2, thinType, thinReverse }) => ({
  thinWall,
  thinWall2,
  thinType,
  thinReverse,
});
function sweep(f) {
  const points = f.path
    ? pathPoints(f.path)
    : f.helix
      ? Array.from({ length: Math.ceil(32 * f.turns) + 1 }, (_, i) => i).map(
          (i, _, arr) => {
            const t = i / (arr.length - 1),
              theta = 2 * Math.PI * t * f.turns * (f.clockwise ? -1 : 1);
            return new V(
              f.coil * Math.cos(theta),
              f.pitch * f.turns * t,
              f.coil * Math.sin(theta),
            );
          },
        )
      : [
          new V(),
          new V(0, f.height * 0.45, 0),
          new V(f.span * 0.5, f.height * 0.85, 0),
          new V(f.span, f.height, 0),
        ];
  if (f.orient != null) {
    const circle = (r) => new T.Path().absarc(0, 0, r, 0, 2 * Math.PI, true);
    const round = new T.Shape().absarc(0, 0, f.radius, 0, 2 * Math.PI);
    if (!f.profile && f.thin && f.thinWall < f.radius)
      round.holes.push(circle(f.radius - f.thinWall));
    const shapes = f.profile ? thinOrSolid(f.profile, f) : [round];
    requireShape(shapes.length, "Choose a closed sweep profile.");
    const frame = profileFrame(f.profile || { plane: "Front" });
    const z = new V().setFromMatrixColumn(frame, 2),
      o = new V().setFromMatrixPosition(frame);
    const off = (p) => Math.abs(p.clone().sub(o).dot(z));
    let path = points;
    // Start at the end of the path that touches the profile plane.
    if (f.profile && off(path.at(-1)) < off(path[0]) - 1e-5)
      path = [...path].reverse();
    const first = path[1].clone().sub(path[0]).normalize();
    const centered =
      !f.profile || f.centered || Math.abs(first.dot(z)) < 0.02;
    const made = shapes.map((shape) =>
      sweepSolid(shape, frame, path, {
        twist: f.twist,
        keepNormal: f.orient === 1 && !centered,
        centered,
        guide: f.guide && pathPoints(f.guide),
      }),
    );
    return made.length === 1 ? made[0] : applyTools(made[0], made.slice(1), ADDITION);
  }
  const s = f.profile
    ? extractSketchShapes(f.profile)
    : [new T.Shape().absarc(0, 0, f.radius, 0, 2 * Math.PI)];
  requireShape(s.length === 1, "Choose a single closed sweep profile.");
  const shape = s[0];
  if (f.profile) {
    const c = new T.Box2()
      .setFromPoints(shape.getPoints(48))
      .getCenter(new P());
    const centered = (ring) => ring.getPoints(48).map((p) => p.sub(c));
    const result = new T.Shape(centered(shape));
    result.holes = shape.holes.map((h) => new T.Path(centered(h)));
    s[0] = result;
  }
  requireShape(
    points[0].distanceTo(points.at(-1)) > 0.00001,
    "Select an open path with distinct endpoints.",
  );
  const curve =
    points.length === 2
      ? new T.LineCurve3(...points)
      : new T.CatmullRomCurve3(points);
  const steps =
    points.length === 2 ? 1 : Math.min(640, Math.max(64, points.length));
  requireShape(
    s[0].getPoints(32).length * steps < 200000,
    "Simplify the profile or shorten the path.",
  );
  return new T.ExtrudeGeometry(s, {
    steps,
    extrudePath: curve,
    bevelEnabled: false,
    curveSegments: 32,
  });
}
function draft(f, build) {
  const g = build(f.source),
    box = boundsOf(g);
  let pull, origin;
  if (f.neutral) {
    const patch = pickedFace(g, f.neutral);
    pull = patch.normal.clone();
    origin = patch.vertices[0].clone();
    // A picked end face is the start of the taper. Material lies behind it.
    pull.negate();
  } else {
    pull = new V().setComponent(f.axis, 1);
    origin = (f.reverse ? box.max : box.min).clone();
  }
  const select = f.faces?.length
    ? new Set(f.faces.flatMap((ref) => trianglesIn(g, pickedFace(g, ref))))
    : null;
  return draftWalls(g, {
    origin,
    pull,
    select,
    angle: f.angle * (f.outward ? -1 : 1),
  });
}
function domeFace(g, ref) {
  const patch = pickedFace(g, ref);
  requireShape(!patch.curved, "Pick a planar face for the dome.");
  const support = supportFromHit(
    { object: new T.Mesh(g), rayDirection: patch.normal.clone().negate() },
    patch,
  );
  return support;
}
function dome(f, body) {
  const face = f.faceRef && body ? domeFace(body, f.faceRef) : f.face;
  const profile = face.loops;
  requireShape(profile.length === 1, "Pick a face without inner loops.");
  const a = loop(new T.Shape(profile[0].map((p) => new P(...p))));
  const base = a.map((p) => new V(p.x, p.y, 0));
  const c = center(base),
    out = [];
  for (let i = 0; i < a.length; i++) {
    const p = a[i],
      q = a[(i + 1) % a.length],
      o = new P(c.x, c.y);
    requireShape(
      p.clone().sub(o).cross(q.clone().sub(o)) > 1e-7,
      "Pick a face whose whole outline is visible from its center.",
    );
  }
  const height = f.height * (f.reverse ? -1 : 1);
  const span = base.reduce((n, p) => n + p.distanceTo(c), 0) / base.length;
  // A continuous dome is a spherical cap. It meets the face at an angle.
  const round = f.elliptical === false && f.height < span;
  const R = (span ** 2 + f.height ** 2) / (2 * f.height),
    full = Math.asin(Math.min(1, span / R));
  const at = (t) =>
    round
      ? [
          Math.sin(full * (1 - t)) / Math.sin(full),
          (Math.cos(full * (1 - t)) * R - (R - f.height)) / f.height,
        ]
      : [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];
  let prev = base.map((p) => p.clone().setZ(-Math.sign(height) * 0.005));
  cap(out, prev, a, true);
  for (let i = 1; i < 20; i++) {
    const [scale, rise] = at(i / 20);
    const next = base.map((p) =>
      p
        .clone()
        .sub(c)
        .multiplyScalar(scale)
        .add(c)
        .setZ(height * rise),
    );
    bridge(out, prev, next);
    prev = next;
  }
  c.z = height;
  prev.forEach((p, i) => out.push(p, prev[(i + 1) % prev.length], c));
  if (f.reverse) out.reverse();
  return meshOf(out).applyMatrix4(new T.Matrix4().fromArray(face.matrix));
}
// Grow a web from an open sketch until it meets the body on every side.
function ribToBody(f, body) {
  const frame = profileFrame(f.path),
    inverse = frame.clone().invert();
  const flat = pathPoints(f.path).map((p) => p.applyMatrix4(inverse));
  const pts = flat.map((p) => new P(p.x, p.y));
  const box = boundsOf(body).applyMatrix4(inverse);
  const reach = box.getSize(new V()).length() * 2 + 20;
  const extend = (p, q) =>
    p.clone().add(p.clone().sub(q).setLength(reach));
  const line = [extend(pts[0], pts[1]), ...pts, extend(pts.at(-1), pts.at(-2))];
  const t = f.thickness,
    [low, high] = [
      [-t / 2, t / 2],
      [0, t],
      [-t, 0],
    ][f.side || 0];
  let tool, direction;
  if (f.direction === 1) {
    // Normal to the sketch: a ribbon that drops onto the body.
    const wall = (d) => offsetChain(line.map((p) => p.toArray()), d, false);
    const shape = new T.Shape(
      [...wall(high), ...wall(low).reverse()].map((p) => new P(...p)),
    );
    tool = new T.ExtrudeGeometry(shape, { depth: reach, bevelEnabled: false });
    if (f.reverse) tool.translate(0, 0, -reach);
    direction = new V(0, 0, f.reverse ? -1 : 1);
  } else {
    const chord = pts.at(-1).clone().sub(pts[0]).normalize();
    const side = new P(-chord.y, chord.x).multiplyScalar(f.reverse ? -1 : 1);
    direction = new V(side.x, side.y, 0);
    const shape = new T.Shape([
      ...line,
      ...line
        .map((p) => p.clone().addScaledVector(side, reach))
        .reverse(),
    ]);
    tool = new T.ExtrudeGeometry(shape, {
      depth: high - low,
      bevelEnabled: false,
    }).translate(0, 0, low);
  }
  tool.applyMatrix4(frame);
  requireShape(
    boundsOf(tool).intersectsBox(boundsOf(body)),
    "The rib does not reach the body. Flip the material side.",
  );
  const rest = pieces(csg(tool, body, SUBTRACTION));
  // Keep the piece that contains the middle of the sketched line.
  const half = Math.floor((pts.length - 1) / 2);
  const mid = pts[half].clone().lerp(pts[half + 1], 0.5);
  const across = pts[half + 1].clone().sub(pts[half]).normalize();
  const probe =
    f.direction === 1
      ? new V(
          mid.x - (across.y * (low + high)) / 2,
          mid.y + (across.x * (low + high)) / 2,
          0,
        )
      : new V(mid.x, mid.y, (low + high) / 2);
  probe.applyMatrix4(frame);
  const q = new V();
  const web = rest.find((points) => {
    for (let i = 0; i < points.length; i += 3)
      if (
        new T.Triangle(points[i], points[i + 1], points[i + 2])
          .closestPointToPoint(probe, q)
          .distanceTo(probe) < 2e-3
      )
        return true;
  });
  requireShape(
    web,
    "The sketched line lies inside the body. Draw the rib in open space.",
  );
  const limit = boundsOf(body).expandByScalar(Math.max(t, 1e-3) + 1e-3);
  requireShape(
    web.every((p) => limit.containsPoint(p)),
    "The body does not bound the rib. Flip the material side or extend the sketch toward the walls.",
  );
  return meshOf(web);
}
function rib(f, body) {
  if (f.path && body && f.upToBody) return ribToBody(f, body);
  const shape = new T.Shape();
  if (f.path) {
    const points = pathPoints(f.path);
    requireShape(
      points.length === 2,
      "Select a single straight line for the rib.",
    );
    const frame = profileFrame(f.path),
      start = points[0].applyMatrix4(frame.clone().invert()),
      end = points[1].applyMatrix4(frame.clone().invert());
    const L = start.distanceTo(end),
      b = f.thickness / 2;
    shape.setFromPoints([new P(0, -b), new P(L, -b), new P(L, b), new P(0, b)]);
    return new T.ExtrudeGeometry(shape, {
      depth: f.height,
      bevelEnabled: false,
    })
      .translate(0, 0, f.reverse ? -f.height : 0)
      .rotateZ(Math.atan2(end.y - start.y, end.x - start.x))
      .translate(...start.toArray())
      .applyMatrix4(frame);
  }
  shape.setFromPoints([new P(), new P(f.width, 0), new P(0, f.height)]);
  return new T.ExtrudeGeometry(shape, {
    depth: f.thickness,
    bevelEnabled: false,
  }).translate(0, 0, -f.thickness / 2);
}

// Slice triangles at fixed stations before mapping the flat sketch around a
// cylinder. Curved caps and straight edges then share the same subdivisions.
// The wall of a cylinder body or of an extruded circle, axis along local Y.
export function cylinderOf(f) {
  if (typeof f.flip === "number" || f.fillet || f.chamfer || f.edgeBlends?.length) return null;
  if (f.type === "Cylinder")
    return f.radiusTop ? null : { radius: f.radius, height: f.height, frame: profileFrame(f) };
  const list = (f.entities || []).filter((e) => !e.construction);
  if (f.type !== "Sketch" || f.revolve || f.thin || f.draft || list.length !== 1 || list[0].kind !== "circle")
    return null;
  const total = f.depth + (f.depth2 || 0);
  if (!(total > 0) || f.endPlane || f.until) return null;
  const low = f.endCondition === "Mid Plane" ? -total / 2 : f.reverse ? -f.depth : -(f.depth2 || 0);
  const e = list[0];
  return {
    radius: e.r,
    height: total,
    frame: profileFrame(f)
      .multiply(new T.Matrix4().makeTranslation(e.cx, e.cy, low + total / 2 + (f.faceOffset || 0)))
      .multiply(new T.Matrix4().makeRotationX(Math.PI / 2)),
  };
}
function wrapped(f, build) {
  const cyl = cylinderOf(f.source);
  requireShape(cyl, "The wrapped body is no longer a plain cylinder.");
  const shapes = extractSketchShapes(f.profile);
  requireShape(shapes.length, "Choose a closed sketch.");
  const g = new T.ExtrudeGeometry(shapes, {
    depth: f.depth + 0.1,
    curveSegments: 28,
    bevelEnabled: false,
  });
  const box = bounds(g),
    size = box.getSize(new V()),
    c = box.getCenter(new V());
  requireShape(
    size.x < 2 * Math.PI * cyl.radius,
    "The sketch exceeds the circumference.",
  );
  requireShape(
    size.y + Math.abs(f.shift) * 2 < cyl.height,
    "Keep the wrap inside the cylinder ends.",
  );
  requireShape(!f.cut || f.depth < cyl.radius, "Reduce the deboss depth.");
  const source = triangles(g),
    points = [];
  const step = (cyl.radius * Math.PI) / 36;
  const map = (p) => {
    const theta = rad(f.angle) + (p.x - c.x) / cyl.radius;
    const r = cyl.radius + p.z - (f.cut ? f.depth : 0.1);
    return new V(r * Math.sin(theta), p.y - c.y + f.shift, r * Math.cos(theta));
  };
  function emit(poly) {
    if (poly.length < 3) return;
    const ring = poly.map(map);
    for (let k = 2; k < ring.length; k++)
      points.push(ring[0], ring[k - 1], ring[k]);
  }
  for (let i = 0; i < source.length; i += 3) {
    let poly = source.slice(i, i + 3);
    const xs = poly.map((p) => p.x),
      max = Math.max(...xs);
    for (
      let x = (Math.floor(Math.min(...xs) / step) + 1) * step;
      x < max - 1e-6;
      x += step
    ) {
      const low = [],
        high = [];
      poly.forEach((p, j) => {
        const q = poly[(j + 1) % poly.length];
        if (p.x <= x + 1e-7) low.push(p);
        if (p.x >= x - 1e-7) high.push(p);
        if (Math.min(p.x, q.x) < x - 1e-7 && Math.max(p.x, q.x) > x + 1e-7) {
          const v = p.clone().lerp(q, (x - p.x) / (q.x - p.x));
          low.push(v);
          high.push(v);
        }
      });
      emit(low);
      poly = high;
    }
    emit(poly);
  }
  const tool = meshOf(points).applyMatrix4(cyl.frame);
  return boolean(build(f.source), tool, f.cut ? SUBTRACTION : ADDITION);
}

function splitPlane(f, g) {
  if (f.trimPlane) {
    const m = new T.Matrix4().fromArray(f.trimPlane.matrix);
    return {
      normal: new V().setFromMatrixColumn(m, 2),
      origin: new V()
        .setFromMatrixPosition(m)
        .addScaledVector(new V().setFromMatrixColumn(m, 2), f.offset || 0),
    };
  }
  const normal = new V().setComponent(f.axis, 1);
  return {
    normal,
    origin: bounds(g)
      .getCenter(new V())
      .addScaledVector(normal, f.offset),
  };
}

export function formGeometry(f, build) {
  if (reshapeCommands.includes(f.command)) {
    const g = build(f.source), out = reshaped(f, g, build);
    return ["Indent", "Face Fillet"].includes(f.command) ? keepSplits(g, out) : out;
  }
  const split = f.source && build(f.source);
  const out = solidForm(f, split ? (item) => (item === f.source ? split : build(item)) : build);
  return split && f.command !== "Wrap" ? keepSplits(split, out) : out;
}
function solidForm(f, build) {
  if (f.command === "Wrap") return wrapped(f, build);
  if (f.command === "Draft") return draft(f, build);
  if (f.command === "Intersect") {
    const a = build(f.source),
      b = build(f.other);
    // Regions: 0 common, 1 first only, 2 second only.
    const regions = f.regions || [0];
    requireShape(regions.length, "Choose at least one region to keep.");
    const parts = regions.map((r) =>
      r === 0
        ? boolean(a, b, INTERSECTION)
        : r === 1
          ? boolean(a, b, SUBTRACTION)
          : boolean(b, a, SUBTRACTION),
    );
    return parts.length === 3
      ? boolean(a, b, ADDITION)
      : parts.slice(1).reduce((g, part) => csg(g, part, ADDITION), parts[0]);
  }
  if (f.command === "Split") {
    const source = build(f.source);
    const { normal, origin } = splitPlane(f, source);
    return planeCut(source, normal, origin, f.upper);
  }
  const body = f.source && build(f.source);
  const g =
    f.command === "Dome"
      ? dome(f, body)
      : f.command === "Rib"
        ? rib(f, body)
        : f.command.startsWith("Swept")
          ? sweep(f)
          : loft(f);
  return body ? boolean(body, g, f.cut ? SUBTRACTION : ADDITION) : g;
}

export const formCommands = [
  ...reshapeCommands,
  ...curveCommands,
  "Wrap",
  "Swept Boss/Base",
  "Swept Cut",
  "Lofted Boss/Base",
  "Lofted Cut",
  "Boundary Boss/Base",
  "Boundary Cut",
  "Draft",
  "Rib",
  "Dome",
  "Intersect",
  "Split",
];
export function formPanel(command, ctx) {
  if ([...reshapeCommands, ...curveCommands].includes(command)) return reshapePanel(command, ctx);
  const { items, item, edit, face } = ctx;
  const base = edit ? item : {},
    groups = [];
  const num = (k, label, d, min = -360, max = 360) => ({
    label,
    value: base[k] ?? d,
    min,
    max,
  });
  const dim = (k, label, d, min = 0.01) => ({
    ...num(k, label, d, min, 100000),
    dimension: true,
  });
  const flag = (k, label, d = false) => ({
    label,
    type: "checkbox",
    value: base[k] ?? d,
  });
  const select = (label, options, value = 0) => ({ label, options, value });
  const add = (title, fields) => groups.push({ title, fields });
  const axes = select("Axis", ["X", "Y", "Z"], base.axis ?? 1);
  const sketches = items.filter(
    (f) => f.type === "Sketch" && !f.depth && !f.revolve && !f.hidden,
  );
  const solids = items.filter(
    (f) =>
      !sketches.includes(f) &&
      !f.hidden &&
      f.type !== "Surface" &&
      f.command !== "Parting Surfaces",
  );
  const targets = solids.map((s) => s.name);
  const profiles = sketches.filter((sk) => extractSketchShapes(sk).length);
  const paths = sketches.filter(
    (sk) =>
      !profiles.includes(sk) &&
      (sk.space || sk.entities.some(
        (e) => !e.construction && ["arc", "spline", "line"].includes(e.kind),
      )),
  );
  const labels = (list) => list.map((s) => s.name);
  const pos = (list) => Math.max(0, list.indexOf(item));
  const cut = command.endsWith(" Cut");
  // Built from sketches, rather than from the sample profiles of a new part.
  const driven = () => sketches.length > 0;
  const make = (v, parts = {}) => ({
    ...base,
    type: "Form",
    command,
    ...v,
    ...parts,
  });
  if (command === "Wrap") {
    const cylinders = edit
      ? [base.source]
      : solids.filter(cylinderOf);
    const sections = edit ? [base.profile] : profiles;
    requireShape(
      cylinders.length && sections.length,
      "Create a cylinder or an extruded circle, and a separate closed sketch first.",
    );
    add("Wrap parameters", {
      profileIndex: select("Sketch", labels(sections), pos(sections)),
      bodyIndex: select("Cylinder", labels(cylinders), pos(cylinders)),
      method: select("Type", ["Emboss", "Deboss"], base.cut ? 1 : 0),
      depth: dim("depth", "Depth", 2),
      angle: num("angle", "Position (°)", 0),
      shift: dim("shift", "Axial offset", 0, -100000),
    });
    return {
      groups,
      info: "Pick a sketch and a cylinder. Sketch X follows the circumference and Y follows the axis.",
      pickReference:
        !edit &&
        (({ item }) => {
          if (sections.includes(item))
            return { profileIndex: sections.indexOf(item) };
          requireShape(
            cylinders.includes(item),
            "Choose a closed profile or a straight cylinder.",
          );
          return { bodyIndex: cylinders.indexOf(item) };
        }),
      plan(v) {
        const profile = sections[v.profileIndex],
          source = cylinders[v.bodyIndex];
        return {
          items: [make(v, { profile, source, cut: !!v.method })],
          hide: edit ? [] : [profile, source],
        };
      },
    };
  }
  if (["Draft", "Split", "Intersect", "Dome"].includes(command)) {
    const source = edit ? base.source : item;
    requireShape(edit || solids.includes(source), "Select a solid body first.");
    const other = edit ? [base.other] : solids.filter((s) => s !== source);
    const faceOf = (ref) => ({
      tri: ref.hit.faceIndex,
      normal: ref.patch.normal.toArray(),
    });
    const sameFace = (a, b) => a.tri === b.tri;
    let info, pickReference, visible, finish = () => ({});
    if (command === "Draft") {
      let neutral = base.neutral || null;
      const faces = (base.faces || []).slice(),
        patches = new Map();
      axes.options = ["X", "Y", "Z", "Picked face"];
      if (neutral) axes.value = 3;
      add("Neutral plane", {
        picking: select("Pick", ["Neutral plane", "Faces to draft"], neutral ? 1 : 0),
        axis: axes,
        reverse: flag("reverse", "Neutral at high end"),
        angle: num("angle", "Draft (°)", 3, -80, 80),
        outward: flag("outward", "Draft outward"),
      });
      add("Faces to Draft", {
        allWalls: flag("allWalls", "All walls along the pull direction", !faces.length),
      });
      groups.at(-1).list = {
        label: "Faces to draft",
        entries: () => faces.map((_, i) => ({ label: "Face " + (i + 1) })),
        click: (i) => faces.splice(i, 1),
      };
      if (!edit && face?.support && face.patch) {
        neutral = { tri: face.faceIndex, normal: face.patch.normal.toArray() };
        axes.value = 3;
        groups[0].fields.picking.value = 1;
      }
      visible = (v) => ({ reverse: v.axis < 3 });
      pickReference = (ref, v) => {
        requireShape(ref.item === item && ref.patch, "Pick a face of the active solid.");
        const picked = faceOf(ref);
        if (!v.picking) {
          requireShape(!ref.patch.curved, "Pick a flat face for the neutral plane.");
          neutral = picked;
          return { axis: 3, picking: 1 };
        }
        const i = faces.findIndex((x) => patches.get(x) === ref.patch || sameFace(x, picked));
        if (i >= 0) faces.splice(i, 1);
        else {
          faces.push(picked);
          patches.set(picked, ref.patch);
        }
        return { allWalls: !faces.length };
      };
      info = "Pick the neutral plane, then the faces to taper. Faces keep their size where they meet the neutral plane.";
      finish = (v) => {
        requireShape(v.axis < 3 || neutral, "Pick a flat face for the neutral plane.");
        requireShape(v.allWalls || faces.length, "Pick the faces to draft.");
        return {
          neutral: v.axis === 3 ? neutral : undefined,
          axis: v.axis === 3 ? 1 : v.axis,
          faces: v.allWalls ? undefined : faces.slice(),
        };
      };
    } else if (command === "Split") {
      let plane = base.planeRef || base.trimPlane || null,
        pick = null;
      axes.options = ["X", "Y", "Z", "Picked plane"];
      if (plane) axes.value = 3;
      add("Trim plane", {
        axis: axes,
        offset: dim("offset", plane ? "From plane" : "From center", 0, -100000),
        ...(edit ? {} : { keep: select("Keep", ["Both bodies", "Back side", "Front side"]) }),
      });
      pickReference = (ref) => {
        requireShape(ref.support, "Pick a flat face or a reference plane.");
        plane = { matrix: ref.support.matrix };
        pick = { where: plane, item: ref.item, planeName: ref.support.planeName, kind: "plane" };
        return { axis: 3 };
      };
      info = "Cut with a principal plane through the center, or pick a face or reference plane. Each side becomes its own body.";
      finish = (v) => {
        requireShape(v.axis < 3 || plane, "Pick a flat face or a reference plane.");
        return v.axis < 3
          ? { trimPlane: undefined, planeRef: undefined }
          : { trimPlane: { matrix: plane.matrix }, planeRef: pick ? undefined : base.planeRef, axis: 0, pick };
      };
    } else if (command === "Intersect") {
      requireShape(other.length, "Create two overlapping solid bodies first.");
      const kept = base.regions || [0];
      add("Selections", { second: select("Second body", labels(other)) });
      add("Regions to keep", {
        common: flag("common", "Common volume", kept.includes(0)),
        firstOnly: flag("firstOnly", "Only " + source.name, kept.includes(1)),
        secondOnly: flag("secondOnly", "Only the second body", kept.includes(2)),
      });
      info = "Pick the second solid, then tick the regions that remain.";
      if (!edit)
        pickReference = ({ item }) => {
          requireShape(other.includes(item), "Pick a second solid body.");
          return { second: other.indexOf(item) };
        };
      finish = (v) => {
        const regions = [v.common ?? true, v.firstOnly, v.secondOnly].flatMap((on, i) => (on ? [i] : []));
        requireShape(regions.length, "Tick at least one region to keep.");
        return { regions };
      };
    } else {
      let picked = base.faceRef || null;
      if (!edit && face?.patch && face.support) picked = { tri: face.faceIndex, normal: face.patch.normal.toArray() };
      pickReference = (ref) => {
        requireShape(ref.item === item && ref.support, "Pick a flat face of the active solid.");
        picked = faceOf(ref);
        return {};
      };
      add("Dome parameters", {
        height: dim("height", "Height", 10),
        reverse: flag("reverse", "Reverse (recess)"),
        elliptical: flag("elliptical", "Elliptical dome", edit ? base.elliptical !== false : false),
      });
      info = "Select a planar face for a cap or recess. An elliptical dome leaves the face at a right angle.";
      finish = () => {
        const old = base.face || face?.support;
        requireShape(picked || old?.loops?.length, "Select a flat face for the dome.");
        return picked ? { faceRef: picked, face: undefined } : { face: old };
      };
    }
    return {
      groups,
      info,
      visible,
      pickReference,
      plan(v) {
        const second = command === "Intersect" ? other[v.second] : undefined;
        const { pick, ...rest } = finish(v);
        const { picking, allWalls, keep, common, firstOnly, secondOnly, ...fields } = v;
        const f = make(fields, { source, other: second, ...rest });
        if (command === "Dome") f.cut = v.reverse;
        const made =
          command === "Split" && !edit
            ? [false, true].filter((upper) => !keep || upper === (keep === 2)).map((upper) => ({ ...f, upper }))
            : [f];
        return {
          items: made,
          links: pick ? made.map((target) => ({ target, key: "planeRef", pick })) : [],
          hide: edit ? [] : [source, second].filter(Boolean),
        };
      },
    };
  }
  let info, resolve, pickProfile, ribFields, onSelect, hideExtra = () => [];
  if (command === "Rib") {
    const path = edit ? base.path : paths.includes(item) ? item : null;
    const choices = edit ? [] : paths;
    if (choices.length) {
      add("Profile", {
        ribPath: select(
          "Sketch",
          ["Triangular rib", ...labels(choices)],
          choices.indexOf(path) + 1,
        ),
      });
      pickProfile = (picked) => {
        requireShape(
          choices.includes(picked),
          "Pick a sketch containing one straight line.",
        );
        return { ribPath: choices.indexOf(picked) + 1 };
      };
    }
    const lined = path || choices.length;
    add("Rib dimensions", {
      ...(lined
        ? {
            extent: select("Extent", ["Up to the body", "Fixed height"], base.upToBody || (!edit && solids.length) ? 0 : 1),
            direction: select("Extrusion direction", ["Parallel to sketch", "Normal to sketch"], base.direction ?? 0),
            side: select("Thickness side", ["Both sides", "First side", "Second side"], base.side ?? 0),
            reverse: flag("reverse", "Flip material side"),
          }
        : {}),
      ...(!path || choices.length ? { width: dim("width", "Base", 40) } : {}),
      height: dim("height", "Height", 30),
      thickness: dim("thickness", "Thickness", 4),
    });
    info = path
      ? "Draw an open profile between walls. The rib grows until it meets the body."
      : "Triangular gusset in the front plane. For a straight web, preselect a single sketched line.";
    ribFields = (v) => {
      const drawn = choices.length ? v.ribPath > 0 : !!path;
      const grow = drawn && v.extent === 0 && (edit ? !!base.source : v.merge !== false);
      return { extent: drawn, direction: grow, side: grow, height: !grow };
    };
    resolve = (v) => {
      const drawn = choices.length ? choices[v.ribPath - 1] : path;
      const hasBody = edit ? !!base.source : v.merge;
      requireShape(!drawn || v.extent !== 0 || hasBody || v.height, "Merge the rib with a body.");
      return { path: drawn, upToBody: !!drawn && v.extent === 0 && !!hasBody, extent: undefined };
    };
  } else if (command.startsWith("Swept")) {
    // A closed sketch can also be the path, for example a seal around a lid.
    const closedPaths = profiles.filter((sk) => sk.entities.some((e) => !e.construction));
    const pathList = edit ? (base.path ? [base.path] : []) : [...paths, ...closedPaths];
    const profileList = edit ? (base.profile ? [base.profile] : []) : profiles;
    const guideList = edit ? (base.guide ? [base.guide] : []) : paths;
    let wantsPath = false;
    pickProfile = (picked) => {
      if (profileList.includes(picked) && !wantsPath) {
        wantsPath = !paths.length;
        return { profileIndex: profileList.indexOf(picked) + 1 };
      }
      wantsPath = false;
      requireShape(
        pathList.includes(picked),
        "Pick an open path or a closed profile sketch.",
      );
      return { pathIndex: pathList.indexOf(picked) };
    };
    add("Profile", {
      ...(profileList.length
        ? {
            profileIndex: select(
              "Section",
              ["Circular profile", ...labels(profileList)],
              edit || profiles.includes(item) ? 1 + pos(profileList) : 0,
            ),
          }
        : {}),
      radius: dim("radius", "Radius", base.helix ? 2 : 5),
    });
    add("Path", {
      ...(pathList.length
        ? { pathIndex: select("Path sketch", labels(pathList), pos(pathList)) }
        : {
            helix: flag("helix", "Helical path"),
            span: dim("span", "Spline span", 75),
            height: dim("height", "Spline rise", 55),
            coil: dim("coil", "Helix radius", 25),
            turns: num("turns", "Revolutions", 4, 0.1, 16),
            pitch: dim("pitch", "Pitch", 14),
            clockwise: flag("clockwise", "Clockwise"),
          }),
    });
    add("Options", {
      orient: select("Orientation", ["Follow path", "Keep normal constant"], base.orient ?? 0),
      twist: num("twist", "Twist along path (°)", 0, -36000, 36000),
      ...(guideList.length > (edit ? 0 : 1)
        ? { guideIndex: select("Guide curve", ["None", ...labels(guideList)], edit && base.guide ? 1 : 0) }
        : {}),
      centered: flag("centered", "Center profile on path"),
    });
    add("Thin Feature", {
      thin: flag("thin", "Thin Feature"),
      thinWall: dim("thinWall", "Thickness", 1),
    });
    info =
      "Pick a profile, then an open or closed path. The profile keeps its place relative to the path where the path starts at its plane.";
    resolve = (v) => {
      const path = pathList[v.pathIndex],
        profile = profileList[v.profileIndex - 1];
      if (v.helix && !profile)
        requireShape(
          v.coil > v.radius && (v.turns <= 1 || v.pitch > 2 * v.radius),
          "Increase coil radius or pitch to clear the wire.",
        );
      const guide = guideList[v.guideIndex - 1];
      requireShape(!path || path !== profile, "Choose different sketches for the profile and the path.");
      requireShape(!guide || guide !== path, "Choose different sketches for the path and the guide curve.");
      // Sweeps saved before these options keep their original shape.
      const legacy = edit && base.orient == null && !v.orient && !v.twist && !v.thin && !v.centered;
      return {
        path, profile, guide, orient: legacy ? undefined : v.orient, thinType: 0, thinReverse: true,
        thin: v.thin || undefined, guideIndex: undefined,
      };
    };
  } else {
    const tips = sketches.filter((sk) => {
      const list = sk.entities.filter((e) => !e.construction);
      return list.length === 1 && list[0].kind === "point";
    });
    const list = edit ? [...(base.sections || []), ...profiles, ...tips] : [...profiles, ...tips];
    const start = edit ? 0 : pos(list);
    const more = edit ? (base.sections || []).slice(2) : [];
    const guideList = [...(base.guides || []), ...paths.filter((p) => !base.guides?.some((g) => g.cadId === p.cadId))];
    const guides = (base.guides || []).slice();
    const several = edit ? (base.sections || []).length > 1 : list.length > 1;
    const fields = list.length
      ? {
          first: select("First profile", labels(list), start),
          ...(several
            ? {
                second: select(
                  "Second profile",
                  labels(list),
                  start === 0 ? 1 : 0,
                ),
              }
            : { endScale: num("endScale", "End scale", 0.65, 0.01, 100) }),
        }
      : {
          bottom: select(
            "First profile",
            ["Square", "Circle"],
            base.bottomKind === "Circle" ? 1 : 0,
          ),
          bottomSize: dim("bottomSize", "Start size", 60),
          top: select(
            "Second profile",
            ["Circle", "Square"],
            base.topKind === "Square" ? 1 : 0,
          ),
          topSize: dim("topSize", "End size", 34),
        };
    if (several) {
      fields.pickSection = select(
        "Pick profile",
        ["First", "Second", "Next", "Guide curve"],
        list.includes(item) ? 1 : 0,
      );
      if (list.length > 2) fields.addSection = select("Add profile", ["Choose…", ...labels(list)]);
      pickProfile = (picked, v) => {
        if (guideList.includes(picked)) {
          const i = guides.indexOf(picked);
          if (i >= 0) guides.splice(i, 1);
          else guides.push(picked);
          return {};
        }
        requireShape(list.includes(picked), "Pick a closed profile sketch, a point or a guide curve.");
        if (v.pickSection >= 2) {
          if (!more.includes(picked) && picked !== list[v.first] && picked !== list[v.second]) more.push(picked);
          return { pickSection: 2 };
        }
        return {
          [v.pickSection ? "second" : "first"]: list.indexOf(picked),
          pickSection: v.pickSection ? 2 : 1,
        };
      };
    }
    if (!several) fields.height = dim("height", "Separation", 55);
    add("Profiles", fields);
    onSelect = {
      addSection(i) {
        const sk = list[i - 1];
        if (sk && !more.includes(sk)) more.push(sk);
        return { addSection: 0 };
      },
      addGuide(i) {
        const sk = guideList[i - 1];
        if (sk && !guides.includes(sk)) guides.push(sk);
        return { addGuide: 0 };
      },
    };
    groups.at(-1).list = {
      label: "Click to remove this profile",
      entries: () => more.map((sk, i) => ({ label: i + 3 + " · " + sk.name })),
      click: (i) => more.splice(i, 1),
    };
    const between = command.startsWith("Boundary") ? 1 : 0;
    const startsNormal = edit ? !!(base.smooth || base.startNormal) : !!between,
      endsNormal = edit ? !!(base.smooth || base.endNormal) : !!between;
    add("Start/End Constraints", {
      startNormal: select("Start constraint", ["None", "Normal to profile"], startsNormal ? 1 : 0),
      startLength: num("startLength", "Start tangent length", 1, 0.05, 10),
      endNormal: select("End constraint", ["None", "Normal to profile"], endsNormal ? 1 : 0),
      endLength: num("endLength", "End tangent length", 1, 0.05, 10),
      twist: num("twist", "Twist (°)", 0, -180, 180),
    });
    if (several && guideList.length) {
      add("Guide Curves", { addGuide: select("Add guide", ["Choose…", ...labels(guideList)]) });
      groups.at(-1).list = {
        label: "Click to remove this guide",
        entries: () => guides.map((sk) => ({ label: sk.name })),
        click: (i) => guides.splice(i, 1),
      };
    }
    if (several) add("Options", { closedLoft: flag("closedLoft", "Close loft") });
    info =
      several
        ? "Pick the profiles in order. They can be tilted, and the first or last can be a single point."
        : list.length
          ? "The second section is a scaled copy on an offset plane."
          : "Draw closed sketches on separate planes for custom profiles.";
    hideExtra = () => [...more, ...guides];
    resolve = (v) => {
      const sections = several ? [list[v.first], list[v.second], ...more] : [list[v.first]].filter(Boolean);
      requireShape(
        new Set(sections).size === sections.length,
        "Choose different sketch profiles.",
      );
      requireShape(!v.closedLoft || sections.length > 2, "A closed loft needs at least three profiles.");
      return {
        bottomKind: ["Square", "Circle"][v.bottom],
        topKind: ["Circle", "Square"][v.top],
        sections,
        guides: guides.slice(),
        smooth: undefined,
        startNormal: !!v.startNormal,
        endNormal: !!v.endNormal,
        addSection: undefined,
        addGuide: undefined,
      };
    };
  }
  if (!edit) {
    if (cut) requireShape(solids.length, "Create a target body for the cut.");
    if (solids.length)
      add("Feature scope", {
        ...(!cut
          ? {
              merge: flag(
                "merge",
                "Merge result",
                (command === "Rib" ? !!item?.support || paths.length > 0 : driven()) ||
                  solids.some((s) => s.cadId && s.cadId === (item?.support?.body ?? null)),
              ),
            }
          : {}),
        target: select("Target body", targets, Math.max(0, solids.indexOf(item),
          solids.findIndex((s) => s.cadId && s.cadId === item?.support?.body))),
      });
  }
  return {
    groups,
    onSelect,
    visible: (v) => ({
      ...(ribFields ? ribFields(v) : {}),
      ...(v.thin != null ? { thinWall: v.thin } : {}),
      ...(v.startNormal != null ? { startLength: !!v.startNormal, endLength: !!v.endNormal } : {}),
    }),
    info:
      !edit && items.length
        ? info + " Pick a sketch or target in the view or flyout tree."
        : info,
    pickReference:
      !edit &&
      !!items.length &&
      (({ item: picked }, v) => {
        if (solids.includes(picked))
          return { target: solids.indexOf(picked), merge: true };
        requireShape(pickProfile, "Choose an available target solid.");
        return pickProfile(picked, v);
      }),
    plan(v) {
      const parts = resolve(v);
      let source = edit
          ? base.source
          : cut || v.merge
            ? solids[v.target]
            : undefined;
      // Merge result joins a body the feature touches. Without one, the
      // feature stays a body of its own.
      if (source && !edit && !cut && command !== "Rib" && driven()) {
        const box = bounds(geometry(make(v, { ...parts, source: undefined, cut: false }))).expandByScalar(1e-4);
        const touches = (s) => bounds(geometry(s)).intersectsBox(box);
        if (!touches(source)) source = solids.find(touches);
      }
      return {
        items: [make(v, { ...parts, source, cut })],
        hide: edit
          ? hideExtra().filter((sk) => items.includes(sk))
          : [
              source,
              parts.profile,
              parts.path,
              parts.guide,
              ...(parts.sections || []),
              ...hideExtra(),
            ].filter(Boolean),
      };
    },
  };
}

// Revolve in the sketch's local frame. Sweep whole contours (including their
// holes), preserving the start plane and closing the ends of partial turns.
export function revolveGeometry(shapes, f) {
  const axis =
    f.axisKind === 2
      ? f.axisId
        ? f.entities.find((e) => e.id === f.axisId)
        : f.entities.filter((e) => e.kind === "centerline")[f.axisIndex || 0]
      : null;
  requireShape(f.axisKind !== 2 || axis, "The axis of revolution was deleted. Edit the feature and choose another.");
  const o = axis
    ? new P(axis.x1, axis.y1)
    : f.axisKind === 1
      ? new P(0, f.axisX)
      : new P(f.axisX, 0);
  const v = axis
    ? new P(axis.x2, axis.y2).sub(o).normalize()
    : f.axisKind === 1
      ? new P(1, 0)
      : new P(0, 1);
  requireShape(
    v.lengthSq() > 0.9 && shapes.length,
    "Choose an axis and a closed profile.",
  );
  const u = new P(v.y, -v.x),
    out = [];
  const second = f.midTurn ? 0 : f.angle2 || 0,
    turn = f.angle + second;
  requireShape(turn < 360 + 1e-9, "The two directions exceed a full turn.");
  const angle = rad(turn),
    start = f.midTurn ? -angle / 2 : -rad(f.reverse ? f.angle : second);
  const count = Math.ceil(turn / 4);
  for (const shape of shapes) {
    const rings = [shape, ...shape.holes].map(loop);
    const radial = rings[0].map((p) => p.clone().sub(o).dot(u));
    const negative = radial.some((r) => r < -1e-6);
    requireShape(
      !negative || !radial.some((r) => r > 1e-6),
      "The axis crosses the sketch profile.",
    );
    const sign = negative ? -1 : 1;
    const local = rings.map((ring, k) => {
      const points = ring.map((p) => {
        const delta = p.clone().sub(o);
        return new P(Math.max(0, delta.dot(u) * sign), delta.dot(v));
      });
      if (T.ShapeUtils.isClockWise(points) !== !!k) points.reverse();
      return points;
    });
    const at = (p, t) => {
      const xy = o
        .clone()
        .addScaledVector(v, p.y)
        .addScaledVector(u, p.x * sign * Math.cos(t));
      return new V(xy.x, xy.y, sign * p.x * Math.sin(t));
    };
    for (const ring of local) {
      let prev = ring.map((p) => at(p, start));
      for (let k = 1; k <= count; k++) {
        const next = ring.map((p) => at(p, start + (angle * k) / count));
        bridge(out, prev, next);
        prev = next;
      }
    }
    if (turn < 360) {
      const faces = T.ShapeUtils.triangulateShape(local[0], local.slice(1)),
        pts = local.flat();
      for (const tri of faces) {
        out.push(
          ...tri.map((i) => at(pts[i], start + angle)),
          ...tri.reverse().map((i) => at(pts[i], start)),
        );
      }
    }
  }
  const valid = [];
  for (let i = 0; i < out.length; i += 3) {
    if (new T.Triangle(out[i], out[i + 1], out[i + 2]).getArea() > 1e-12)
      valid.push(out[i], out[i + 1], out[i + 2]);
  }
  return meshOf(valid);
}
