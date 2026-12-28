import * as T from "three";
import { extractSketchShapes } from "./sketcher";
import { profileFrame } from "./extrusion";

export const edges = ["Front", "Right", "Back", "Left"];
export const allowance = (f, b) =>
  T.MathUtils.degToRad(b.angle) * (f.radius + f.kFactor * f.thickness);
const V = T.Vector3;

export function sheetFrame(f) {
  if (f.frame) return new T.Matrix4().fromArray(f.frame);
  if (f.profile) return profileFrame(f.profile);
  return profileFrame({ plane: ["Top", "Front", "Right"][f.orientation] });
}

export function blank(f) {
  if (f.profile) {
    const shapes = extractSketchShapes(f.profile);
    if (shapes.length !== 1)
      throw Error("Choose a single closed sheet outline.");
    const { shape, holes } = shapes[0].extractPoints(48);
    for (const h of holes) {
      if (h[0].distanceTo(h.at(-1)) < 1e-6) h.pop();
      if (!T.ShapeUtils.isClockWise(h)) h.reverse();
    }
    const loop = shape.map((p) => new V(p.x, p.y, 0));
    if (loop[0].distanceTo(loop.at(-1)) < 1e-6) loop.pop();
    if (T.ShapeUtils.isClockWise(loop)) loop.reverse();
    const rect =
      loop.length === 4 &&
      loop.every((p, i) => {
        const q = loop[(i + 1) % loop.length];
        return Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6;
      });
    if (rect) {
      const box = new T.Box3().setFromPoints(loop),
        { min, max } = box;
      return {
        loop: [min, new V(max.x, min.y), max, new V(min.x, max.y)],
        holes,
        shape: shapes[0],
        rect,
      };
    }
    return { loop, holes, shape: shapes[0], rect };
  }
  const x = f.width / 2,
    y = f.depth / 2;
  return {
    loop: [new V(-x, -y), new V(x, -y), new V(x, y), new V(-x, y)],
    holes: [],
    rect: true,
  };
}

// Each bend starts at the edge of the web. Its length parameter measures
// the straight portion from the second tangent to the end of the flange.
export function nearestEdge(f, point) {
  const { loop } = blank(f);
  const d = [
    point.y - loop[0].y,
    loop[2].x - point.x,
    loop[2].y - point.y,
    point.x - loop[0].x,
  ];
  return d.indexOf(Math.min(...d));
}

export function sheetLayout(f) {
  const { loop, holes } = blank(f);
  const perimeter = [],
    bends = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length];
    perimeter.push(a);
    const bend = f.bends[i];
    if (!bend) continue;
    const out = b
      .clone()
      .sub(a)
      .normalize()
      .cross(new V(0, 0, 1));
    const ba = allowance(f, bend);
    const shift = (p, s) => p.clone().addScaledVector(out, s);
    perimeter.push(shift(a, ba + bend.length), shift(b, ba + bend.length), b);
    bends.push({
      edge: i,
      a: shift(a, ba / 2),
      b: shift(b, ba / 2),
      up: !bend.reverse,
      ba,
    });
  }
  const size = new T.Box3().setFromPoints(perimeter).getSize(new V());
  return { perimeter, holes, bends, size };
}

export function sheetGeometry(f) {
  const { loop, shape, holes, rect } = blank(f);
  if (!rect && f.bends.some(Boolean))
    throw Error("Edge flanges require a rectangular outside boundary.");
  for (let i = 0; i < 4; i++) {
    const bend = f.bends[i],
      opposite = f.bends[(i + 2) % 4];
    if (bend?.angle !== 180) continue;
    const other =
      opposite?.angle === 180 && opposite.reverse === bend.reverse
        ? opposite.length
        : 0;
    if (bend.length + other >= loop[i].distanceTo(loop[(i + 3) % 4]))
      throw Error("Shorten the return to keep it inside the web.");
    if (
      [1, 3].some((n) => {
        const b = f.bends[(i + n) % 4];
        return b?.angle === 180 && b.reverse === bend.reverse;
      })
    )
      throw Error("Adjacent open hems on the same side would intersect.");
  }
  const t = f.thickness,
    frame = sheetFrame(f);
  if (shape && !f.bends.some(Boolean)) {
    return new T.ExtrudeGeometry(shape, {
      depth: t,
      bevelEnabled: false,
      curveSegments: 48,
    })
      .translate(0, 0, -t / 2)
      .applyMatrix4(frame);
  }
  const vertices = [],
    ends = [];
  const quad = (a, b, c, d) => vertices.push(a, b, c, a, c, d);
  const endFace = () => ends.push(vertices.length / 3);
  const z = new V(0, 0, 1);
  const base = (p, h) => p.clone().addScaledVector(z, h - t / 2);
  if (holes.length) {
    const faces = T.ShapeUtils.triangulateShape(loop, holes);
    const pts = loop.concat(...holes).map((p) => new V(p.x, p.y, 0));
    for (const h of [t, 0]) {
      for (const face of faces) {
        const verts = face.map((i) => base(pts[i], h));
        vertices.push(...(h ? verts : verts.reverse()));
      }
      endFace();
    }
    for (const ring of holes) {
      const wall = ring.map((p) => new V(p.x, p.y, 0));
      for (let j = 0; j < wall.length; j++) {
        const a = wall[j],
          b = wall[(j + 1) % wall.length];
        quad(base(a, 0), base(b, 0), base(b, t), base(a, t));
        if (wall.length < 16) endFace();
      }
      if (wall.length >= 16) endFace();
    }
  } else {
    quad(...loop.map((p) => base(p, t)));
    endFace();
    quad(...loop.map((p) => base(p, 0)).reverse());
    endFace();
  }
  for (let i = 0; i < 4; i++) {
    const a = loop[i],
      b = loop[(i + 1) % 4];
    const out = b.clone().sub(a).normalize().cross(z);
    const bend = f.bends[i];
    const strips = [[base(a, 0), base(b, 0), base(b, t), base(a, t)]];
    if (bend) {
      const sign = bend.reverse ? -1 : 1;
      const angle = T.MathUtils.degToRad(bend.angle);
      if (f.flat || bend.unfolded) {
        const length = bend.length + allowance(f, bend);
        strips.push(
          strips[0].map((p) => p.clone().addScaledVector(out, length)),
        );
      } else {
        const n = Math.ceil(bend.angle / 5);
        const station = (theta, length) =>
          strips[0].map((p, j) => {
            const r = f.radius + (j < 2 === sign > 0 ? t : 0);
            return p
              .clone()
              .addScaledVector(
                out,
                r * Math.sin(theta) + length * Math.cos(theta),
              )
              .addScaledVector(
                z,
                sign * (r * (1 - Math.cos(theta)) + length * Math.sin(theta)),
              );
          });
        for (let k = 1; k <= n; k++) strips.push(station((angle * k) / n, 0));
        strips.push(station(angle, bend.length));
      }
    }
    // Join corresponding stations directly to avoid touching or overlapping
    // solids at the bend. Each curved skin is one selectable face.
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      for (let j = 1; j < strips.length; j++) {
        const p = strips[j - 1],
          q = strips[j];
        quad(p[side], p[next], q[next], q[side]);
        if (
          j === strips.length - 1 ||
          (j === strips.length - 2 && side % 2 === 0)
        )
          endFace();
      }
    }
    quad(...strips.at(-1));
    endFace();
  }
  const g = new T.BufferGeometry().setFromPoints(vertices).applyMatrix4(frame);
  g.computeVertexNormals();
  g.setAttribute(
    "uv",
    new T.BufferAttribute(new Float32Array(vertices.length * 2), 2),
  );
  if (!f.flat) g.userData.faceEnds = ends;
  return g;
}

export function flatDXF(f) {
  if (f.ops?.length || f.shell || f.flip != null)
    throw Error(
      "Export the uncut blank or use a base sketch containing the cutouts.",
    );
  const { perimeter, holes, bends } = sheetLayout(f);
  const data = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$INSUNITS",
    "70",
    "4",
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];
  const line = (a, b, layer) => {
    if (a.distanceTo(b) < 1e-7) return;
    data.push(0, "LINE", 8, layer, 10, a.x, 20, a.y, 11, b.x, 21, b.y);
  };
  // Match complete contours to actual sketch circles. A regular polygon
  // without a circle in the source sketch must stay a polygon.
  const circles = f.profile?.entities.filter((e) => e.kind === "circle") || [];
  for (const loop of [perimeter, ...holes]) {
    const circle =
      loop.length >= 16 &&
      circles.find(({ cx, cy, r }) =>
        loop.every((p) => Math.abs(Math.hypot(p.x - cx, p.y - cy) - r) < 1e-7),
      );
    if (circle) {
      data.push(
        0,
        "CIRCLE",
        8,
        "CUT",
        10,
        circle.cx,
        20,
        circle.cy,
        40,
        circle.r,
      );
    } else {
      loop.forEach((p, i) => line(p, loop[(i + 1) % loop.length], "CUT"));
    }
  }
  for (const { a, b, up } of bends) line(a, b, up ? "BEND_UP" : "BEND_DOWN");
  return [...data, 0, "ENDSEC", 0, "EOF", ""].join("\r\n");
}
