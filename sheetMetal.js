import * as T from "three";
import { extractSketchShapes } from "./sketcher";
import { profileFrame } from "./extrusion";

export const edges = ["Front", "Right", "Back", "Left"];
const V = T.Vector3;
const halfTan = (deg) => Math.tan(T.MathUtils.degToRad(Math.min(deg, 90)) / 2);

// Turn what the PropertyManager stores into the bend that is built:
// inside radius, straight length after the bend and how far the base is cut
// back. Bends saved before positions existed start at the edge and measure
// the straight portion.
export function bendSpec(f, b) {
  const t = f.thickness;
  let angle = b.angle,
    r = b.radius ?? f.radius,
    straight = b.length;
  if (b.hem) {
    angle = b.hem === "rolled" || b.hem === "teardrop" ? b.angle : 180;
    r = b.hem === "closed" ? 0.01 : b.hem === "open" ? b.gap / 2 : b.hemRadius;
    const a = T.MathUtils.degToRad(angle);
    straight = b.hem === "rolled" ? 0
      : b.hem === "teardrop" ? (r * (1 - Math.cos(a))) / -Math.sin(a)
        : b.length - r - t;
  } else {
    const k = halfTan(angle);
    if (b.measure === "outer") straight -= (r + t) * k;
    if (b.measure === "inner") straight -= r * k;
  }
  if (!(straight >= 0) || (!b.hem && straight < 0.01))
    throw Error("Make the flange longer than its bend, or reduce the bend radius.");
  const k = halfTan(angle);
  const setback = b.position === "inside" ? (r + t) * k : b.position === "outside" ? r * k : 0;
  return { angle, r, straight, setback };
}
export const allowance = (f, b) => {
  const { angle, r } = bendSpec(f, b);
  if (!b.hem && f.allowanceType === 1) return f.allowanceValue;
  if (!b.hem && f.allowanceType === 2) {
    const ba = 2 * (r + f.thickness) * Math.tan(T.MathUtils.degToRad(Math.min(angle, 179)) / 2) - f.allowanceValue;
    if (ba <= 0) throw Error("Reduce the bend deduction for this radius and angle.");
    return ba;
  }
  return T.MathUtils.degToRad(angle) * (r + f.kFactor * f.thickness);
};

export function sheetFrame(f) {
  const frame = f.frame ? new T.Matrix4().fromArray(f.frame)
    : f.profile ? profileFrame(f.profile)
      : profileFrame({ plane: ["Top", "Front", "Right"][f.orientation] });
  // The sheet lies on one side of its sketch plane. Older parts are centered.
  return f.side ? frame.multiply(new T.Matrix4().makeTranslation(0, 0, (f.side * f.thickness) / 2)) : frame;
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
    return { loop, holes, shape: shapes[0], rect, curved: !!shapes[0].curves?.some((c) => !c.isLineCurve) };
  }
  const x = f.width / 2,
    y = f.depth / 2;
  return {
    loop: [new V(-x, -y), new V(x, -y), new V(x, y), new V(-x, y)],
    holes: [],
    rect: true,
  };
}

// Only straight edges take a flange. A short edge of a curve does not.
export function straightEdges(f) {
  const { loop, rect } = blank(f);
  if (rect) return [0, 1, 2, 3];
  const n = loop.length;
  const dir = (i) => loop[(i + 1) % n].clone().sub(loop[(i + n) % n]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = dir(i), before = dir((i + n - 1) % n), after = dir((i + 1) % n);
    const turn = (v) => T.MathUtils.radToDeg(d.angleTo(v));
    const curve = (v) => turn(v) < 12 && Math.abs(d.length() - v.length()) < 1e-3 * d.length();
    if (!curve(before) && !curve(after)) out.push(i);
  }
  return out;
}
export const edgeName = (f, i) => (blank(f).rect ? edges[i] : "Edge " + (i + 1));
export function nearestEdge(f, point) {
  const { loop } = blank(f);
  let best = 0, low = Infinity;
  for (const i of straightEdges(f)) {
    const seg = new T.Line3(loop[i], loop[(i + 1) % loop.length]);
    const d = seg.closestPointToPoint(new V(point.x, point.y, 0), true, new V()).distanceTo(new V(point.x, point.y, 0));
    if (d < low) [best, low] = [i, d];
  }
  return best;
}

// The flat web after material is removed for bends and reliefs. Each marked
// segment carries the bend that grows from it.
function web(f) {
  const { loop, holes, rect } = blank(f);
  const n = loop.length, z = new V(0, 0, 1);
  const side = loop.map((a, i) => {
    const b = loop[(i + 1) % n], bend = f.bends[i];
    const u = b.clone().sub(a).normalize(), out = u.clone().cross(z);
    const spec = bend && bendSpec(f, bend);
    const partial = !!(bend?.startOffset || bend?.endOffset);
    return { a, b, u, out, bend, spec, partial, length: b.distanceTo(a), insetStart: spec && !bend.startOffset ? spec.setback : 0, insetEnd: spec && !bend.endOffset ? spec.setback : 0 };
  });
  // Corners move to where the cut back edges cross.
  const corner = side.map((s, i) => {
    const q = side[(i + n - 1) % n];
    if (!s.insetStart && !q.insetEnd) return s.a.clone();
    const p = s.a.clone().addScaledVector(s.out, -s.insetStart);
    const along = s.u.dot(q.out);
    if (Math.abs(along) < 1e-9) return p;
    const o = s.a.clone().addScaledVector(q.out, -q.insetEnd);
    return p.addScaledVector(s.u, o.sub(p).dot(q.out) / along);
  });
  const points = [], marks = new Map();
  side.forEach((s, i) => {
    const c = corner[i], d = corner[(i + 1) % n];
    if (!rect && s.bend && d.clone().sub(c).dot(s.u) < 1e-6) throw Error("This edge is too short for the flange.");
    points.push(c);
    if (!s.bend) return;
    if (!s.partial) {
      marks.set(points.length - 1, i);
      return;
    }
    const { startOffset = 0, endOffset = 0 } = s.bend;
    const from = startOffset, to = s.length - endOffset;
    if (to - from < 1) throw Error("Reduce the offsets to leave a flange width.");
    const ratio = s.bend.relief ?? 0.5, t = f.thickness;
    const wide = s.bend.reliefType === 2 ? 0 : ratio * t, deep = s.spec.setback + (wide ? wide + s.spec.r : 0);
    const at = (x, inset) => s.a.clone().addScaledVector(s.u, x).addScaledVector(s.out, -inset);
    if (from > 0) {
      if (from <= wide) throw Error("Increase the start offset to leave room for the relief.");
      if (wide) points.push(at(from - wide, 0), at(from - wide, deep), at(from, deep));
      else if (s.spec.setback) points.push(at(from, 0));
    }
    if (from > 0) points.push(at(from, s.spec.setback));
    marks.set(points.length - 1, i);
    if (endOffset > 0) {
      points.push(at(to, s.spec.setback));
      if (endOffset <= wide) throw Error("Increase the end offset to leave room for the relief.");
      if (wide) points.push(at(to, deep), at(to + wide, deep), at(to + wide, 0));
      else if (s.spec.setback) points.push(at(to, 0));
    }
  });
  const ring = [], kept = new Map();
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    if (p.distanceTo(q) < 1e-7) return;
    if (marks.has(i)) kept.set(ring.length, marks.get(i));
    ring.push(p);
  });
  return { loop: ring, marks: kept, holes, outline: loop };
}

export function sheetLayout(f) {
  const { loop, marks, holes } = web(f);
  const perimeter = [],
    bends = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length];
    perimeter.push(a);
    const bend = f.bends[marks.get(i)];
    if (!bend) continue;
    const out = b.clone().sub(a).normalize().cross(new V(0, 0, 1));
    const ba = allowance(f, bend), { straight, angle } = bendSpec(f, bend);
    const shift = (p, s) => p.clone().addScaledVector(out, s);
    perimeter.push(shift(a, ba + straight), shift(b, ba + straight), b);
    bends.push({
      edge: marks.get(i),
      a: shift(a, ba / 2),
      b: shift(b, ba / 2),
      up: !bend.reverse,
      ba,
      angle,
    });
  }
  const size = new T.Box3().setFromPoints(perimeter).getSize(new V());
  return { perimeter, holes, bends, size };
}

function checkBends(f, outline) {
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const bend = f.bends[i];
    if (!bend) continue;
    const { angle, straight, r } = bendSpec(f, bend);
    const next = f.bends[(i + 1) % n];
    const a = outline[i], b = outline[(i + 1) % n], c = outline[(i + 2) % n];
    const turn = b.clone().sub(a).cross(c.clone().sub(b)).z;
    if (next && next.reverse === bend.reverse && !bend.endOffset && !next.startOffset) {
      if (turn < 0) throw Error("Flanges meet at an inside corner. Add an offset to one of them.");
      if (angle > 90 && bendSpec(f, next).angle > 90 && straight + r > 0)
        throw Error("Adjacent flanges or hems past 90° would intersect. Add an offset to one of them.");
    }
    if (angle <= 90 || n !== 4) continue;
    const other = f.bends[(i + 2) % 4];
    const reach = (x) => {
      if (!x) return 0;
      const s = bendSpec(f, x);
      return s.angle > 90 && x.reverse === bend.reverse ? s.straight * -Math.cos(T.MathUtils.degToRad(s.angle)) : 0;
    };
    if (reach(bend) + reach(other) >= outline[i].distanceTo(outline[(i + 3) % 4]))
      throw Error("Shorten the return to keep it inside the web.");
  }
}

export function sheetGeometry(f) {
  const { shape } = blank(f);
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
  const { loop, marks, holes, outline } = web(f);
  checkBends(f, outline);
  const vertices = [],
    ends = [];
  const quad = (a, b, c, d) => vertices.push(a, b, c, a, c, d);
  const endFace = () => ends.push(vertices.length / 3);
  const z = new V(0, 0, 1);
  const base = (p, h) => p.clone().addScaledVector(z, h - t / 2);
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
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length];
    const out = b.clone().sub(a).normalize().cross(z);
    const bend = f.bends[marks.get(i)];
    const strips = [[base(a, 0), base(b, 0), base(b, t), base(a, t)]];
    if (bend) {
      const { angle: degrees, r: inner, straight } = bendSpec(f, bend);
      const sign = bend.reverse ? -1 : 1;
      const angle = T.MathUtils.degToRad(degrees);
      if (f.flat || bend.unfolded) {
        const length = straight + allowance(f, bend);
        strips.push(
          strips[0].map((p) => p.clone().addScaledVector(out, length)),
        );
      } else {
        const n = Math.ceil(degrees / 5);
        const station = (theta, length) =>
          strips[0].map((p, j) => {
            const r = inner + (j < 2 === sign > 0 ? t : 0);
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
        if (straight > 0) strips.push(station(angle, straight));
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

// A base flange drawn as an open chain of one to three lines: the longest
// inner segment is the web and its neighbours become flanges.
export function openProfile(sk, depth, flip) {
  const lines = sk.entities.filter((e) => e.kind === "line").map((e) => [new V(e.x1, e.y1, 0), new V(e.x2, e.y2, 0)]);
  if (!lines.length || lines.length > 3 || sk.entities.some((e) => !["line", "centerline", "point"].includes(e.kind))) return null;
  const path = [...lines[0]];
  const rest = lines.slice(1);
  while (rest.length) {
    const near = (p) => rest.findIndex((l) => l.some((q) => q.distanceTo(p) < 1e-4));
    let k = near(path.at(-1));
    if (k < 0) {
      path.reverse();
      k = near(path.at(-1));
    }
    if (k < 0) return null;
    const [l] = rest.splice(k, 1);
    path.push(l[0].distanceTo(path.at(-1)) < 1e-4 ? l[1] : l[0]);
  }
  if (path[0].distanceTo(path.at(-1)) < 1e-4) return null;
  const w = path.length === 4 ? 1 : path.length === 3 && path[2].distanceTo(path[1]) > path[1].distanceTo(path[0]) ? 1 : 0;
  const a = path[w], b = path[w + 1];
  const x = b.clone().sub(a).normalize();
  // The sheet lies toward `up`, on the side the first bend turns to.
  const turn = (p, q, r) => q.clone().sub(p).cross(r.clone().sub(q)).z;
  const first = w ? turn(path[w - 1], a, b) : path[w + 2] ? turn(a, b, path[w + 2]) : 1;
  const s = (first < 0 ? -1 : 1) * (flip ? -1 : 1);
  const up = new V(-x.y, x.x, 0).multiplyScalar(s);
  const y = up.clone().cross(x);
  const mid = a.clone().add(b).multiplyScalar(0.5).addScaledVector(new V(0, 0, 1), depth / 2);
  const frame = profileFrame(sk).multiply(new T.Matrix4().makeBasis(x, y, up).setPosition(mid));
  const bends = [null, null, null, null];
  const bendTo = (from, corner, end) => {
    const d = end.clone().sub(corner), out = corner.clone().sub(from).normalize();
    const angle = T.MathUtils.radToDeg(d.angleTo(out));
    if (angle < 0.5) throw Error("Join lines that run straight on into one line.");
    const same = d.dot(up) > 0;
    return { length: d.length(), angle, reverse: !same, measure: same ? "outer" : "inner", position: same ? "inside" : "outside" };
  };
  if (path[w + 2]) bends[1] = bendTo(a, b, path[w + 2]);
  if (w) bends[3] = bendTo(b, a, path[w - 1]);
  return { width: a.distanceTo(b), depth, frame: frame.toArray(), bends };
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
