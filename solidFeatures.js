import * as T from "three";
import {
  Brush,
  Evaluator,
  SUBTRACTION,
  ADDITION,
  INTERSECTION,
} from "three-bvh-csg";
import { extractSketchShapes, wirePoints } from "./sketcher";
import { profileFrame } from "./extrusion";
import { meshOf, triangles } from "./surfaces";
import { distance } from "./sketchCurves";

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
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  for (const g of [a, b]) {
    if (!g.attributes.uv)
      g.setAttribute(
        "uv",
        new T.BufferAttribute(
          new Float32Array(g.attributes.position.count * 2),
          2,
        ),
      );
  }
  const g = ev.evaluate(new Brush(a), new Brush(b), mode).geometry;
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
// Use every original vertex as a station so corners survive resampling.
function stations(ring) {
  const cumulative = [0];
  ring.forEach((p, i) =>
    cumulative.push(cumulative[i] + p.distanceTo(ring[(i + 1) % ring.length])),
  );
  const params = cumulative.map((x) => x / cumulative.at(-1));
  return {
    params,
    at(t) {
      const i = params.findIndex((x) => x > t) - 1;
      return ring[i]
        .clone()
        .lerp(
          ring[(i + 1) % ring.length],
          (t - params[i]) / (params[i + 1] - params[i]),
        );
    },
  };
}
function loft(f) {
  const first = f.sections?.[0],
    second = f.sections?.[1];
  const a = profile(first, f.bottomKind, f.bottomSize);
  const b = profile(second || first, f.topKind, f.topSize);
  const m = profileFrame(first || { plane: "Top" }),
    n = second
      ? profileFrame(second)
      : m.clone().multiply(new T.Matrix4().makeTranslation(0, 0, f.height));
  const normal = new V().setFromMatrixColumn(m, 2);
  const orient = normal.dot(new V().setFromMatrixColumn(n, 2));
  requireShape(
    Math.abs(orient) > 0.99999,
    "Use parallel sketch planes for the two sections.",
  );
  const displacement = new V()
    .setFromMatrixPosition(n)
    .sub(new V().setFromMatrixPosition(m))
    .dot(normal);
  requireShape(
    Math.abs(displacement) > 1e-5,
    "Move the second sketch to an offset plane.",
  );
  if (orient < 0) b.reverse();
  const toSpace = (pts, frame) =>
    pts.map((p) => new V(p.x, p.y, 0).applyMatrix4(frame));
  const p = toSpace(a, m),
    q = toSpace(b, n);
  const c = center(p),
    d = center(q);
  const ref = p[0].clone().sub(c).normalize();
  const scores = q.map((x) => x.clone().sub(d).normalize().dot(ref));
  const start = scores.indexOf(Math.max(...scores));
  b.push(...b.splice(0, start));
  const x = stations(a),
    y = stations(b);
  const params = [...x.params, ...y.params]
    .sort((i, j) => i - j)
    .filter((t, i, arr) => t < 1 - 1e-7 && (!i || t - arr[i - 1] > 1e-7));
  const aa = params.map(x.at),
    bb = params.map(y.at);
  const bottom = toSpace(aa, m),
    top = toSpace(bb, n);
  const out = [];
  cap(out, bottom, aa, true);
  const height = d.clone().sub(c),
    axis = normal.clone().multiplyScalar(displacement);
  const steps = f.smooth || f.twist ? 24 : 1;
  let prev = bottom;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps,
      u = f.smooth ? t * t * (3 - 2 * t) : t;
    const mid = c
      .clone()
      .addScaledVector(height, u)
      .addScaledVector(axis, t - u);
    const next = bottom.map((v, i) =>
      v
        .clone()
        .sub(c)
        .lerp(
          top[i]
            .clone()
            .sub(d)
            .multiplyScalar(f.endScale ?? 1),
          u,
        )
        .applyAxisAngle(normal, t * rad(f.twist || 0))
        .add(mid),
    );
    bridge(out, prev, next);
    prev = next;
  }
  cap(out, prev, bb, false);
  if (displacement < 0) out.reverse();
  return meshOf(out);
}
export function pathPoints(sk) {
  const list = sk.entities
    .filter(
      (e) => !e.construction && ["line", "arc", "spline"].includes(e.kind),
    )
    .map(wirePoints);
  requireShape(list.length, "Select a connected line, arc or spline path.");
  const pts = list.shift();
  while (list.length) {
    const ix = list.findIndex(
      (arr) =>
        distance(arr[0], pts.at(-1)) < 1e-5 ||
        distance(arr.at(-1), pts.at(-1)) < 1e-5,
    );
    requireShape(
      ix >= 0,
      "Use one continuous path, starting at the first segment.",
    );
    const next = list.splice(ix, 1)[0];
    if (distance(next[0], pts.at(-1)) > 1e-5) next.reverse();
    pts.push(...next.slice(1));
  }
  const frame = profileFrame(sk);
  return pts.map((p) => new V(...p, 0).applyMatrix4(frame));
}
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
    box = bounds(g),
    c = box.getCenter(new V()),
    sz = box.getSize(new V());
  const axis = "xyz"[f.axis],
    neutral = f.reverse ? box.max[axis] : box.min[axis];
  const p = g.attributes.position,
    v = new V();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const shrink = Math.abs(v[axis] - neutral) * Math.tan(rad(f.angle));
    for (const k of "xyz")
      if (k !== axis) {
        const factor = 1 - (2 * shrink) / sz[k];
        requireShape(
          factor > 0.001,
          "Reduce the draft angle to avoid crossing sides.",
        );
        v[k] = c[k] + (v[k] - c[k]) * factor;
      }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
function dome(f) {
  const profile = f.face.loops;
  requireShape(profile.length === 1, "Pick a face without inner loops.");
  const a = loop(new T.Shape(profile[0].map((p) => new P(...p))));
  const base = a.map((p) => new V(p.x, p.y, 0));
  const c = center(base),
    out = [];
  for (let i = 0; i < a.length; i++) {
    const p = a[i],
      q = a[(i + 1) % a.length];
    requireShape(
      q
        .clone()
        .sub(p)
        .cross(a[(i + 2) % a.length].clone().sub(q)) >= -1e-5,
      "Pick a convex planar face.",
    );
  }
  const height = f.height * (f.reverse ? -1 : 1);
  let prev = base.map((p) => p.clone().setZ(-Math.sign(height) * 0.005));
  cap(out, prev, a, true);
  for (let i = 1; i < 20; i++) {
    const t = (i * Math.PI) / 40;
    const next = base.map((p) =>
      p
        .clone()
        .sub(c)
        .multiplyScalar(Math.cos(t))
        .add(c)
        .setZ(height * Math.sin(t)),
    );
    bridge(out, prev, next);
    prev = next;
  }
  c.z = height;
  prev.forEach((p, i) => out.push(p, prev[(i + 1) % prev.length], c));
  if (f.reverse) out.reverse();
  return meshOf(out).applyMatrix4(new T.Matrix4().fromArray(f.face.matrix));
}
function rib(f) {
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
function wrapped(f, build) {
  const cyl = f.source;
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
  const tool = meshOf(points).applyMatrix4(profileFrame(cyl));
  return boolean(build(cyl), tool, f.cut ? SUBTRACTION : ADDITION);
}

export function formGeometry(f, build) {
  if (f.command === "Wrap") return wrapped(f, build);
  if (f.command === "Draft") return draft(f, build);
  if (f.command === "Intersect")
    return boolean(build(f.source), build(f.other), INTERSECTION);
  if (f.command === "Split") {
    const source = build(f.source),
      box = bounds(source).expandByScalar(1),
      axis = "xyz"[f.axis];
    const h = box.getCenter(new V())[axis] + f.offset;
    requireShape(
      h > box.min[axis] + 1 && h < box.max[axis] - 1,
      "Move the split plane inside the body.",
    );
    (f.upper ? box.min : box.max)[axis] = h;
    const tool = new T.BoxGeometry(...box.getSize(new V()).toArray()).translate(
      ...box.getCenter(new V()).toArray(),
    );
    return boolean(source, tool, INTERSECTION);
  }
  const g =
    f.command === "Dome"
      ? dome(f)
      : f.command === "Rib"
        ? rib(f)
        : f.command.startsWith("Swept")
          ? sweep(f)
          : loft(f);
  return f.source
    ? boolean(build(f.source), g, f.cut ? SUBTRACTION : ADDITION)
    : g;
}

export const formCommands = [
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
export function formPanel(command, { items, item, edit, face }) {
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
      sk.entities.some(
        (e) => !e.construction && ["arc", "spline", "line"].includes(e.kind),
      ),
  );
  const labels = (list) => list.map((s) => s.name);
  const pos = (list) => Math.max(0, list.indexOf(item));
  const cut = command.endsWith(" Cut");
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
      : solids.filter(
          (f) =>
            f.type === "Cylinder" &&
            f.flip == null &&
            !f.fillet &&
            !f.edgeBlends?.length &&
            !f.chamfer &&
            !f.radiusTop,
        );
    const sections = edit ? [base.profile] : profiles;
    requireShape(
      cylinders.length && sections.length,
      "Create a straight cylinder and a separate closed sketch first.",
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
    let info, pickFace, pickReference;
    if (command === "Draft") {
      add("Neutral plane", {
        axis: axes,
        reverse: flag("reverse", "Neutral at high end"),
        angle: num("angle", "Draft (°)", 3, -80, 80),
      });
      if (!edit) {
        pickFace = (support) => {
          const n = support.matrix.slice(8, 11);
          const axis = n.findIndex((x) => Math.abs(x) > 0.99999);
          requireShape(axis >= 0, "Pick a face normal to X, Y or Z.");
          return { axis, reverse: n[axis] > 0 };
        };
        if (
          face?.support &&
          face.support.matrix.slice(8, 11).some((x) => Math.abs(x) > 0.99999)
        ) {
          const initial = pickFace(face.support);
          axes.value = initial.axis;
          groups[0].fields.reverse.value = initial.reverse;
        }
      }
      info = edit
        ? "Tapers the entire body from one end of its bounding box."
        : "Pick a principal face to set the neutral end. Negative angles widen the body.";
    } else if (command === "Split") {
      add("Trim plane", {
        axis: axes,
        offset: dim("offset", "From center", 0, -100000),
      });
      info =
        "Cut at a plane parallel to a principal plane. Both sides become independent bodies.";
    } else if (command === "Intersect") {
      requireShape(other.length, "Create two overlapping solid bodies first.");
      add("Common region", { second: select("Second body", labels(other)) });
      info = "Pick the second solid to keep the shared volume.";
      if (!edit)
        pickReference = ({ item }) => {
          requireShape(other.includes(item), "Pick a second solid body.");
          return { second: other.indexOf(item) };
        };
    } else {
      if (!edit)
        pickFace = (support) => {
          face = { support };
          return {};
        };
      add("Dome parameters", {
        height: dim("height", "Height", 10),
        reverse: flag("reverse", "Reverse (recess)"),
      });
      info = "Select a convex planar face for a cap or recess.";
    }
    return {
      groups,
      info,
      pickFace,
      pickReference,
      plan(v) {
        const second = command === "Intersect" ? other[v.second] : undefined;
        const f = make(v, { source, other: second });
        if (command === "Dome") {
          f.face = base.face || face?.support;
          requireShape(
            f.face?.loops?.length,
            "Select a flat convex face for the dome.",
          );
          f.cut = v.reverse;
        }
        return {
          items:
            command === "Split" && !edit
              ? [
                  { ...f, upper: false },
                  { ...f, upper: true },
                ]
              : [f],
          hide: edit ? [] : [source, second].filter(Boolean),
        };
      },
    };
  }
  let info, resolve, pickProfile;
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
    add("Rib dimensions", {
      ...(path || choices.length
        ? { reverse: flag("reverse", "Reverse direction") }
        : {}),
      ...(!path || choices.length ? { width: dim("width", "Base", 40) } : {}),
      height: dim("height", "Height", 30),
      thickness: dim("thickness", "Thickness", 4),
    });
    info = path
      ? "Build a centered web along the selected sketch line."
      : "Triangular gusset in the front plane. For a straight web, preselect a single sketched line.";
    resolve = (v) => ({ path: choices.length ? choices[v.ribPath - 1] : path });
  } else if (command.startsWith("Swept")) {
    const pathList = edit ? (base.path ? [base.path] : []) : paths;
    const profileList = edit ? (base.profile ? [base.profile] : []) : profiles;
    pickProfile = (picked) => {
      if (profileList.includes(picked))
        return { profileIndex: profileList.indexOf(picked) + 1 };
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
        ? { pathIndex: select("Open sketch", labels(pathList), pos(pathList)) }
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
    info =
      "Centers the profile normal to the path. Draw a connected open sketch to sweep along it. Check bends for self-intersections.";
    resolve = (v) => {
      const path = pathList[v.pathIndex],
        profile = profileList[v.profileIndex - 1];
      if (v.helix && !profile)
        requireShape(
          v.coil > v.radius && (v.turns <= 1 || v.pitch > 2 * v.radius),
          "Increase coil radius or pitch to clear the wire.",
        );
      return { path, profile };
    };
  } else {
    const list = edit ? base.sections || [] : profiles;
    const start = pos(list);
    const fields = list.length
      ? {
          first: select("First sketch", labels(list), start),
          ...(list.length > 1
            ? {
                second: select(
                  "Second sketch",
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
    if (list.length > 1 && !edit) {
      fields.pickSection = select(
        "Pick profile",
        ["First", "Second"],
        list.includes(item) ? 1 : 0,
      );
      pickProfile = (picked, v) => {
        requireShape(list.includes(picked), "Pick a closed profile sketch.");
        return {
          [v.pickSection ? "second" : "first"]: list.indexOf(picked),
          pickSection: v.pickSection ? 0 : 1,
        };
      };
    }
    if (list.length < 2) fields.height = dim("height", "Separation", 55);
    add("Profiles", fields);
    add("Start and end constraints", {
      smooth: flag(
        "smooth",
        "Normal to profiles",
        command.startsWith("Boundary"),
      ),
      twist: num("twist", "Twist (°)", 0, -180, 180),
    });
    info =
      list.length >= 2
        ? "Choose two single closed profiles on parallel planes."
        : list.length
          ? "The second section is a scaled copy on an offset plane."
          : "Draw two closed sketches on parallel planes for custom profiles.";
    resolve = (v) => {
      if (list.length > 1)
        requireShape(
          v.first !== v.second,
          "Choose two different sketch profiles.",
        );
      return {
        bottomKind: ["Square", "Circle"][v.bottom],
        topKind: ["Circle", "Square"][v.top],
        sections: [list[v.first], list[v.second]].filter(Boolean),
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
                command === "Rib" && !!item?.support,
              ),
            }
          : {}),
        target: select("Target body", targets, pos(solids)),
      });
  }
  return {
    groups,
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
      const parts = resolve(v),
        source = edit
          ? base.source
          : cut || v.merge
            ? solids[v.target]
            : undefined;
      return {
        items: [make(v, { ...parts, source, cut })],
        hide: edit
          ? []
          : [
              source,
              parts.profile,
              parts.path,
              ...(parts.sections || []),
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
      ? f.entities.filter((e) => e.kind === "centerline")[f.axisIndex || 0]
      : null;
  requireShape(f.axisKind !== 2 || axis, "The axis centerline is missing.");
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
  const angle = rad(f.angle),
    start = f.midTurn ? -angle / 2 : f.reverse ? -angle : 0;
  const count = Math.ceil(f.angle / 4);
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
    if (f.angle < 360) {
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
