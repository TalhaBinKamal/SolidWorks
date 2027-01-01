import { pathPoints } from "./solidFeatures";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { profileFrame } from "./extrusion";
import { extractSketchShapes } from "../sketch/sketcher";

const V = T.Vector3,
  axisLabels = ["X", "Y", "Z"],
  degree = T.MathUtils.degToRad;
const requireValid = (ok, text) => {
  if (!ok) throw Error(text);
};
const select = (label, options, value = 0) => ({ label, options, value });
const len = (label, value, min = -100000) => ({
  label,
  value,
  min,
  max: 100000,
  dimension: true,
});
const count = (label, value, min = 2) => ({
  label,
  value,
  min,
  max: 100,
  step: 1,
});
const flag = (label, value = false) => ({ label, type: "checkbox", value });
const blockEdges = [];
for (let axis = 0; axis < 3; axis++)
  for (const a of [-1, 1])
    for (const b of [-1, 1]) blockEdges.push({ axis, a, b });
const edgeName = ({ axis, a, b }) =>
  axisLabels[axis] +
  " edge · " +
  (a === 1 ? "+" : "−") +
  axisLabels[(axis + 1) % 3] +
  " / " +
  (b === 1 ? "+" : "−") +
  axisLabels[(axis + 2) % 3];
const extents = (f) => [f.width, f.height, f.depth];
export function blockBlend(f) {
  const dimensions = extents(f),
    r = f.fillet || f.chamfer;
  const half = dimensions.map((x) => x / 2);
  requireValid(
    r < Math.min(...half),
    "Reduce the edge size below half the shortest side.",
  );
  if (f.edgeIndex) {
    const { axis, a, b } = blockEdges[f.edgeIndex - 1],
      x = (axis + 1) % 3,
      y = (axis + 2) % 3;
    const w = half[x],
      h = half[y];
    const s = new T.Shape();
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < 4; i++) {
      const [u, v] = corners[i];
      const corner = new T.Vector2(u * w, v * h);
      const push = (p) =>
        s.curves.length || i
          ? s.lineTo(...p.toArray())
          : s.moveTo(...p.toArray());
      if (u !== a || v !== b) {
        push(corner);
        continue;
      }
      const along = (k) =>
        new T.Vector2(corners[k][0] - u, corners[k][1] - v).setLength(r);
      const start = corner.clone().add(along((i + 3) % 4)),
        end = corner.clone().add(along((i + 1) % 4));
      push(start);
      if (f.fillet) {
        const center = start.clone().add(along((i + 1) % 4));
        const theta = start.clone().sub(center).angle();
        s.absarc(center.x, center.y, r, theta, theta + Math.PI / 2);
      } else s.lineTo(...end.toArray());
    }
    const unit = (i) => new V().setComponent(i, 1);
    return new T.ExtrudeGeometry(s, {
      depth: dimensions[axis],
      bevelEnabled: false,
      curveSegments: 24,
    })
      .translate(0, 0, -half[axis])
      .applyMatrix4(new T.Matrix4().makeBasis(unit(x), unit(y), unit(axis)));
  }
  if (f.fillet) return new RoundedBoxGeometry(...dimensions, 6, r);
  const points = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const sides = [x, y, z];
        for (let i = 0; i < 3; i++)
          points.push(
            new V(
              ...sides.map((sign, j) => sign * (half[j] - (j === i ? 0 : r))),
            ),
          );
      }
  const g = new ConvexGeometry(points);
  g.setAttribute(
    "uv",
    new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2),
  );
  return g;
}

// Shell in the body's original frame, before placement, so changing the pose
// doesn't change wall thickness or which face is open.
export function cavityTool(f) {
  const t = f.shell,
    opening = f.opening;

  if (f.type === "Cylinder" || f.type === "Sphere") {
    requireValid(t < f.radius, "Use a wall thinner than the radius.");
    if (f.type === "Sphere") return new T.SphereGeometry(f.radius - t, 48, 32);

    const h = f.height - 2 * t + (opening ? t + 1 : 0);
    requireValid(h > (opening ? 1 : 0), "Reduce the wall thickness.");
    return new T.CylinderGeometry(f.radius - t, f.radius - t, h, 72).translate(
      0,
      ((opening === 1 ? 1 : opening === 2 ? -1 : 0) * (t + 1)) / 2,
      0,
    );
  }
  if (f.type === "Sketch") {
    const list = extractSketchShapes(f);
    requireValid(
      list.length === 1 &&
        !list[0].holes.length &&
        !f.thin &&
        !f.revolve &&
        !f.draft,
      "Use one straight, solid extrusion without internal contours.",
    );
    const s = list[0],
      pts = s.getPoints(48);
    if (pts[0].distanceTo(pts.at(-1)) < 1e-5) pts.pop();
    if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
    const inset = pts.map((p, i) => {
      const dir = (k) =>
        pts[(k + pts.length) % pts.length].clone().sub(p).normalize();
      const a = dir(i - 1),
        b = dir(i + 1);
      const cross = a.cross(b);
      requireValid(cross < -1e-9, "Use a convex extrusion for Shell.");
      return p.clone().addScaledVector(a.add(b), -t / cross);
    });
    requireValid(
      inset.every((p, i) => {
        const j = (i + 1) % pts.length;
        return inset[j].clone().sub(p).dot(pts[j].clone().sub(pts[i])) > 0;
      }),
      "Reduce the wall thickness to preserve the contour.",
    );
    const full = f.depth + (f.depth2 || 0),
      base =
        f.endCondition === "Mid Plane"
          ? -full / 2
          : f.reverse
            ? -f.depth
            : -(f.depth2 || 0);
    const h = full - 2 * t + (opening ? t + 1 : 0);
    requireValid(h > (opening ? 1 : 0), "Reduce the wall thickness.");
    return new T.ExtrudeGeometry(new T.Shape(inset), {
      depth: h,
      bevelEnabled: false,
    }).translate(0, 0, base + (opening === 2 ? -1 : t));
  }
  const dims = extents(f).map((d) => d - 2 * t);
  const offset = new V();
  if (opening) {
    const i = Math.floor((opening - 1) / 2);
    dims[i] += t;
    requireValid(dims[i] > 0, "Reduce the wall thickness.");
    dims[i] += 1;
    offset.setComponent(i, ((opening % 2 ? 1 : -1) * (t + 1)) / 2);
  }
  requireValid(
    dims.every((d) => d > 0),
    "Reduce the wall thickness.",
  );
  return new T.BoxGeometry(...dims).translate(...offset.toArray());
}

export function modifierPanel(cmd, f, face) {
  const block = f.type === "Block",
    cyl = f.type === "Cylinder";
  const point = face?.point?.clone().applyMatrix4(profileFrame(f).invert());
  const half = extents(f).map((x) => x / 2);
  const sketch = f.type === "Sketch" && f.depth && !f.revolve;
  const fields = {};
  let pickFace;
  if (cmd === "Shell") {
    requireValid(
      block || cyl || sketch || f.type === "Sphere",
      "Choose a block, cylinder, sphere or convex extrusion for Shell.",
    );
    const options = block
      ? ["Closed", "+X", "−X", "+Y", "−Y", "+Z", "−Z"]
      : cyl || sketch
        ? ["Closed", "End", "Start"]
        : ["Closed"];
    const fromFace = (support) => {
      if (!support) return;
      const normal = new V().fromArray(support.matrix, 8);
      if (typeof f.flip === "number")
        normal.setComponent(f.flip, -normal.getComponent(f.flip));
      normal.transformDirection(profileFrame(f).invert());
      const axis = normal.toArray().findIndex((x) => Math.abs(x) > 0.999);
      if (block && axis >= 0)
        return axis * 2 + (normal.getComponent(axis) > 0 ? 1 : 2);
      if ((cyl && axis === 1) || (sketch && axis === 2))
        return normal.getComponent(axis) > 0 ? 1 : 2;
    };
    const opening =
      fromFace(face?.support) ??
      f.opening ??
      (block ? 3 : options.length > 1 ? 1 : 0);
    if (options.length > 1)
      pickFace = (support) => {
        const value = fromFace(support);
        requireValid(
          value,
          block
            ? "Choose a flat block face."
            : "Choose an end face of the extrusion.",
        );
        return { opening: value };
      };
    fields.thickness = len("Wall thickness", f.shell || 3, 0);
    fields.opening = select("Remove face", options, opening);
  } else {
    requireValid(
      block ||
        cyl ||
        sketch ||
        ["Base", "Flange", "Upright", "Rib", "HexNut"].includes(f.type),
      "Choose a prismatic extrusion or cylinder for this edge treatment.",
    );
    fields.radius = len(
      cmd === "Fillet" ? "Radius" : "Distance",
      f.fillet || f.chamfer || 2.5,
      0,
    );
    if (block) {
      const distances = point
        ? blockEdges.map(({ axis, a, b }) => {
            const x = (axis + 1) % 3,
              y = (axis + 2) % 3;
            return Math.hypot(
              point.getComponent(x) - a * half[x],
              point.getComponent(y) - b * half[y],
            );
          })
        : [];
      const picked = distances.length
        ? distances.indexOf(Math.min(...distances)) + 1
        : 0;
      fields.edgeIndex = select(
        "Edges",
        ["All edges", ...blockEdges.map(edgeName)],
        picked || f.edgeIndex || 0,
      );
    }
  }
  return {
    pickFace,
    info:
      cmd === "Shell"
        ? pickFace
          ? "Click a face to remove, or choose Closed to retain every face. Zero thickness removes Shell."
          : "Use a wall thickness below the sphere radius. Zero removes Shell."
        : block
          ? "Pick a face near an edge before starting, or choose an edge from the list. Zero removes the treatment."
          : "Treat the end perimeters of this solid. Zero removes the treatment.",
    groups: [{ title: cmd + " parameters", fields }],
    plan(v) {
      const item =
        cmd === "Shell"
          ? { ...f, shell: v.thickness, opening: v.opening }
          : {
              ...f,
              fillet: cmd === "Fillet" ? v.radius : 0,
              chamfer: cmd === "Chamfer" ? v.radius : 0,
              edgeIndex: v.edgeIndex,
              blend: true,
            };
      return { replace: true, items: [item] };
    },
  };
}

export function rotate(f, axis, theta, pivot) {
  const m = new T.Matrix4().makeRotationAxis(
    axis.isVector3 ? axis : new V().setComponent(axis, 1),
    theta,
  );
  const v = new V(f.x || 0, f.y || 0, f.z || 0)
    .sub(pivot)
    .applyMatrix4(m)
    .add(pivot);
  [f.x, f.y, f.z] = v.toArray();
  const e = new T.Euler(
    ...["rx", "ry", "rz"].map((k) => degree(f[k] || 0)),
    "ZYX",
  );
  e.setFromRotationMatrix(
    m.multiply(new T.Matrix4().makeRotationFromEuler(e)),
    "ZYX",
  );
  [f.rx, f.ry, f.rz] = [e.x, e.y, e.z].map(T.MathUtils.radToDeg);
  for (const op of f.ops || []) rotate(op.item, axis, theta, pivot);
}
export function translate(f, axis, step) {
  const k = "xyz"[axis];
  f[k] = (f[k] || 0) + step;
  for (const op of f.ops || []) translate(op.item, axis, step);
}
// `whole` repeats the body with everything done to it and offers no features.
export function patternPanel(cmd, f, size, datums = [], whole = false) {
  const linear = cmd === "Linear Pattern",
    mirror = cmd === "Mirror";
  const groups = [];
  const ops = f.ops || [];
  // A Hole Wizard feature may contain a bore, a head and multiple locations.
  // Transform all of its tools together at each pattern position.
  const seeds = [];
  for (let i = 0; i < ops.length;) {
    const count = ops[i].holeSpec?.count || 1;
    seeds.push(ops.slice(i, i + count));
    i += count;
  }
  let mirrorFace, pickedAxis;
  const directions = [];
  const direction = (key, index) => {
    if (index < 3) return new V().setComponent(index, 1);
    requireValid(directions[key], "Pick a direction on the model.");
    return directions[key];
  };
  if (ops.length && !whole)
    groups.push({
      title: "Features and bodies",
      fields: {
        seed: select("Seed", [
          "Entire body",
          ...seeds.map(([op], i) => op.item.name || "Feature " + (i + 1)),
        ]),
      },
    });
  if (mirror)
    groups.push({
      title: "Mirror face / plane",
      fields: {
        plane: select("Mirror plane", [
          "Right Plane",
          "Top Plane",
          "Front Plane",
          "Selected face",
        ]),
      },
    });
  else if (linear)
    groups.push(
      {
        title: "Direction 1",
        fields: {
          picking: select("Pick direction", ["Direction 1", "Direction 2"]),
          axis: select("Direction", [...axisLabels, "Picked direction"]),
          flip1: flag("Reverse direction"),
          spacing: len("Spacing", +(size.x + 5).toFixed(3)),
          count: count("Instances", 3),
        },
      },
      {
        title: "Direction 2",
        fields: {
          axis2: select("Direction", [...axisLabels, "Picked direction"], 1),
          flip2: flag("Reverse direction"),
          pitch: len("Spacing", +(size.y + 5).toFixed(3)),
          rows: count("Instances", 1, 1),
        },
      },
    );
  else
    groups.push(
      {
        title: "Pattern axis",
        fields: {
          ...(datums.length
            ? {
                datum: select("Reference", [
                  "Custom",
                  ...datums.map(
                    (ref, i) => (ref.direction ? "Axis " : "Point ") + (i + 1),
                  ),
                ]),
              }
            : {}),
          axis: select("Axis", ["Y", "Z", "X", "Picked axis"]),
          cx: len("Center X", 0),
          cy: len("Center Y", 0),
          cz: len("Center Z", 0),
        },
      },
      {
        title: "Parameters",
        fields: {
          count: count("Instances", 4),
          angle: { label: "Total angle (°)", value: 360, min: 0.01, max: 360 },
          reverse: flag("Reverse direction"),
        },
      },
    );
  return {
    info: mirror
      ? "Select a flat face in the graphics area or a reference plane below."
      : linear
        ? "Pick a straight edge or a flat face normal for the active direction. Counts include the seed."
        : "Select a straight edge, circular rim or planar face to set the axis. Counts include the seed.",
    pickReference(ref, v) {
      const { support } = ref;
      if (mirror) {
        requireValid(support, "Pick a flat mirror face.");
        mirrorFace = support.matrix;
        return { plane: 3 };
      }
      const edge = ref.edge;
      const axis = edge?.straight
        ? edge.b.clone().sub(edge.a).normalize()
        : edge?.ring?.normal.clone() ||
          (support && new V().fromArray(support.matrix, 8));
      requireValid(axis, "Pick a straight edge, circular rim or flat face.");
      if (linear) {
        const field = v.picking ? "axis2" : "axis";
        directions[field] = axis;
        return { [field]: 3 };
      }
      pickedAxis = axis;
      const center =
        edge?.ring?.center ||
        (edge?.straight ? edge.a : new V().fromArray(support.matrix, 12));
      return { datum: 0, axis: 3, cx: center.x, cy: center.y, cz: center.z };
    },
    groups,
    plan(v) {
      const rows = v.rows || 1,
        n = v.count || 2;
      requireValid(
        Number.isInteger(n) && Number.isInteger(rows) && n * rows <= 200,
        "Use up to 200 instances.",
      );
      if (linear)
        requireValid(
          v.spacing &&
            (rows === 1 ||
              (v.pitch &&
                Math.abs(
                  direction("axis", v.axis).dot(direction("axis2", v.axis2)),
                ) < 0.9999999)),
          "Use different axes and nonzero spacing.",
        );
      const targets = v.seed ? seeds[v.seed - 1] : [{ item: f }];
      const copies = [];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < n; i++) {
          if (!i && !j) continue;
          for (const { item: seed } of targets) {
            const c = structuredClone(seed);
            if (mirror) {
              requireValid(
                typeof c.flip !== "number" || c.flip === v.plane,
                "Choose the existing mirror plane or the original body.",
              );
              if (v.plane === 3) {
                requireValid(mirrorFace, "Pick a flat mirror face.");
                // Reflection through a picked plane is a proper rotation and
                // translation followed by the built-in reflection across X=0.
                const normal = new V().fromArray(mirrorFace, 8);
                const center = new V().fromArray(mirrorFace, 12);
                const reflect = (p) =>
                  p.reflect(normal).multiply(new V(-1, 1, 1));
                const basis = new T.Matrix4().makeBasis(
                  ...[0, 1, 2].map((k) => reflect(new V().setComponent(k, 1))),
                );
                const q = new T.Quaternion().setFromRotationMatrix(basis);
                const axis = new V(q.x, q.y, q.z);
                if (axis.lengthSq() > 1e-14)
                  rotate(
                    c,
                    axis.normalize(),
                    2 * Math.acos(T.MathUtils.clamp(q.w, -1, 1)),
                    new V(),
                  );
                const d = normal.multiplyScalar(2 * normal.dot(center));
                [-d.x, d.y, d.z].forEach((value, k) => translate(c, k, value));
                c.flip = 0;
              } else c.flip = typeof c.flip !== "number" ? v.plane : null;
            } else if (linear) {
              const offset = direction("axis", v.axis)
                .clone()
                .multiplyScalar(i * v.spacing * (v.flip1 ? -1 : 1));
              if (j)
                offset.addScaledVector(
                  direction("axis2", v.axis2),
                  j * v.pitch * (v.flip2 ? -1 : 1),
                );
              offset.toArray().forEach((d, k) => {
                if (d) translate(c, k, d);
              });
            } else {
              const theta =
                ((degree(v.angle) * i) / (v.angle === 360 ? n : n - 1)) *
                (v.reverse ? -1 : 1);
              const ref = datums[v.datum - 1];
              requireValid(
                ref?.direction || v.axis !== 3 || pickedAxis,
                "Pick a pattern axis on the model.",
              );
              rotate(
                c,
                ref?.direction
                  ? new V(...ref.direction).normalize()
                  : v.axis === 3
                    ? pickedAxis
                    : [1, 2, 0][v.axis],
                theta,
                ref ? new V(...ref.center) : new V(v.cx, v.cy, v.cz),
              );
            }
            c.name =
              (seed.name || "Feature") +
              "-" +
              (mirror ? "Mirror" : linear ? "LP" : "CP") +
              (copies.length + 1);
            copies.push(c);
          }
        }
      if (v.seed) {
        requireValid(
          copies.length <= 32,
          "Use up to 32 repeated solid operations.",
        );
        return {
          replace: true,
          items: [
            {
              ...f,
              ops: [
                ...ops,
                ...copies.map((item, i) => ({
                  cut: targets[i % targets.length].cut,
                  item,
                })),
              ],
            },
          ],
        };
      }
      return { copies: true, items: copies };
    },
  };
}

export function placementPanel(cmd, f, items, box) {
  const byCurve = cmd === "Curve Driven Pattern";
  const list = items.filter(
    (s) =>
      s.type === "Sketch" &&
      !s.depth &&
      !s.revolve &&
      !s.hidden &&
      s.entities.some(
        (e) =>
          !e.construction &&
          (byCurve
            ? ["line", "arc", "spline"].includes(e.kind)
            : ["point", "circle"].includes(e.kind)),
      ),
  );
  requireValid(
    list.length,
    byCurve
      ? "Draw an open line, arc or spline path in a separate sketch."
      : "Add a separate sketch with points or circles at the copy locations.",
  );
  return {
    info: "Select a driving sketch in the graphics area or flyout tree. Copies are positioned by the seed center.",
    pickReference({ item }) {
      requireValid(list.includes(item), "Choose a compatible driving sketch.");
      return { sketchIndex: list.indexOf(item) };
    },
    groups: [
      {
        title: "Driving sketch",
        fields: {
          sketchIndex: select(
            "Sketch",
            list.map((s) => s.name),
          ),
          ...(byCurve ? { count: count("Locations", 5) } : {}),
        },
      },
    ],
    plan(v) {
      const sk = list[v.sketchIndex],
        m = profileFrame(sk);
      const pivot = box.getCenter(new V());
      let pts;
      if (byCurve) {
        const path = pathPoints(sk);
        const curve = new T.CurvePath();
        for (let i = 1; i < path.length; i++)
          curve.add(new T.LineCurve3(path[i - 1], path[i]));
        pts = Array.from({ length: v.count }, (_, i) =>
          curve.getPoint(i / (v.count - 1)),
        );
      } else
        pts = sk.entities
          .filter(
            (e) => !e.construction && ["point", "circle"].includes(e.kind),
          )
          .map((e) => new V(e.cx, e.cy, 0).applyMatrix4(m));
      requireValid(pts.length <= 200, "Use up to 200 sketch locations.");
      const locations = pts.filter(
        (p, i) =>
          p.distanceTo(pivot) > 0.0001 &&
          !pts.slice(0, i).some((q) => p.distanceTo(q) < 0.0001),
      );
      requireValid(
        locations.length,
        "Add at least one location away from the original.",
      );
      const copies = locations.map((p, i) => {
        const c = structuredClone(f);
        p.sub(pivot)
          .toArray()
          .forEach((d, k) => translate(c, k, d));
        c.name = f.name + "-Pattern" + (i + 1);
        return c;
      });
      return { copies: true, items: copies };
    },
  };
}
