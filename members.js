import * as T from "three";
import { profileFrame } from "./extrusion";

const V = T.Vector3;
export const profiles = [
  "Rectangular tube",
  "Round pipe",
  "Angle",
  "Channel",
  "I beam",
  "Solid bar",
  "Round bar",
];
export const roundSection = (p) => p === 1 || p === 6;
export function memberFrame(f) {
  const start = new V(f.x1, f.y1, f.z1),
    end = new V(f.x2, f.y2, f.z2);
  const axis = end.clone().sub(start);
  const length = axis.length() - f.trimStart - f.trimEnd;
  if (axis.length() < 0.001 || length < 0.01)
    throw Error("Choose distinct endpoints and leave a positive cut length.");
  axis.normalize();
  const up = Math.abs(axis.y) > 0.9999 ? new V(0, 0, 1) : new V(0, 1, 0);
  const x = up
    .cross(axis)
    .normalize()
    .applyAxisAngle(axis, T.MathUtils.degToRad(f.roll));
  const y = axis.clone().cross(x).normalize();
  start.addScaledVector(axis, f.trimStart);
  end.addScaledVector(axis, -f.trimEnd);
  const frame = new T.Matrix4().makeBasis(x, y, axis).setPosition(start);
  return { start, end, frame, length, axis };
}

function section(f) {
  const a = f.width / 2,
    b = f.height / 2,
    t = f.wall,
    p = f.section;
  if (p < 5 && t >= Math.min(a, roundSection(p) ? a : b))
    throw Error("Reduce wall thickness below half the section size.");
  const s = new T.Shape(),
    h = new T.Path();
  const poly = (path, pts) => {
    path.setFromPoints(pts.map(([x, y]) => new T.Vector2(x, y)));
    path.closePath();
  };
  const rect = (x, y) => [
    [-x, -y],
    [x, -y],
    [x, y],
    [-x, y],
  ];
  if (roundSection(p)) {
    s.absarc(0, 0, a, 0, Math.PI * 2, false);
    if (p === 1) h.absarc(0, 0, a - t, 0, Math.PI * 2, true);
  } else if (p === 2) {
    poly(s, [
      [-a, -b],
      [a, -b],
      [a, -b + t],
      [-a + t, -b + t],
      [-a + t, b],
      [-a, b],
    ]);
  } else if (p === 3) {
    poly(s, [
      [-a, -b],
      [a, -b],
      [a, -b + t],
      [-a + t, -b + t],
      [-a + t, b - t],
      [a, b - t],
      [a, b],
      [-a, b],
    ]);
  } else if (p === 4) {
    poly(s, [
      [-a, -b],
      [a, -b],
      [a, -b + t],
      [t / 2, -b + t],
      [t / 2, b - t],
      [a, b - t],
      [a, b],
      [-a, b],
      [-a, b - t],
      [-t / 2, b - t],
      [-t / 2, -b + t],
      [-a, -b + t],
    ]);
  } else {
    poly(s, rect(a, b));
    if (p === 0) poly(h, rect(a - t, b - t).reverse());
  }
  if (p < 2) s.holes.push(h);
  return s;
}
export function memberGeometry(f) {
  const { frame, length } = memberFrame(f);
  const g = new T.ExtrudeGeometry(section(f), {
    depth: length,
    bevelEnabled: false,
    curveSegments: 36,
  });
  if (f.startMiter || f.endMiter) {
    const slope = (side) => {
      const t = Math.tan(T.MathUtils.degToRad(f[side + "Miter"] || 0));
      const angle = T.MathUtils.degToRad(f[side + "Turn"] || 0);
      return new T.Vector2(t * Math.cos(angle), t * Math.sin(angle));
    };
    const a = slope("start"),
      b = slope("end"),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const xy = new T.Vector2(p.getX(i), p.getY(i));
      const low = a.dot(xy),
        high = length + b.dot(xy);
      if (high - low < 0.01)
        throw Error("The miter planes intersect. Reduce the angles.");
      p.setZ(i, p.getZ(i) < length / 2 ? low : high);
    }
    g.computeVertexNormals();
  }
  return g.applyMatrix4(frame);
}

export function endpoints(a, b) {
  return { x1: a.x, y1: a.y, z1: a.z, x2: b.x, y2: b.y, z2: b.z };
}
export function sketchMembers(sk) {
  const frame = profileFrame(sk);
  const lines = [];
  const pt = ([x, y]) => new V(x, y, 0).applyMatrix4(frame);
  for (const e of sk.entities) {
    if (e.kind === "line")
      lines.push(endpoints(pt([e.x1, e.y1]), pt([e.x2, e.y2])));
    if (e.kind === "polygon" || e.kind === "rect") {
      const poly = e.points || [
        [e.x1, e.y1],
        [e.x2, e.y1],
        [e.x2, e.y2],
        [e.x1, e.y2],
      ];
      poly.forEach((a, i) =>
        lines.push(endpoints(pt(a), pt(poly[(i + 1) % poly.length]))),
      );
    }
  }
  if (!lines.length) throw Error("Select a sketch with straight segments.");
  return lines;
}

// Posts run through. Rails butt against the post faces without overlapping.
export function boxFrame(v) {
  const { span, rise, run, width: w, section, wall, height } = v;
  const d = roundSection(section) ? w : height;
  if (span <= 2 * w || run <= 2 * d || rise <= 2 * d)
    throw Error("Increase the frame size to clear the posts and rails.");
  const x = (span - w) / 2,
    z = (run - d) / 2;
  const members = [];
  function add(a, b, roll = 0) {
    members.push({
      type: "Member",
      command: "Primary Member",
      section,
      width: w,
      height,
      wall,
      roll,
      trimStart: 0,
      trimEnd: 0,
      ...endpoints(new V(...a), new V(...b)),
    });
  }
  for (const i of [-x, x])
    for (const j of [-z, z]) add([i, 0, j], [i, rise, j]);
  const railHeight = Math.max(w, d);
  if (rise <= 2 * railHeight)
    throw Error("Increase the height to clear the rails.");
  for (const y of v.lower ? [d / 2, rise - d / 2] : [rise - d / 2]) {
    const railY = y === d / 2 ? w / 2 : rise - w / 2;
    for (const j of [-z, z])
      add([-x + w / 2, railY, j], [x - w / 2, railY, j], 90);
    for (const i of [-x, x]) add([i, y, -z + d / 2], [i, y, z - d / 2]);
  }
  return members;
}

export function cutList(items) {
  const rows = new Map();
  for (const f of items) {
    if (f.type !== "Member") continue;
    const size = [f.width];
    if (!roundSection(f.section)) size.push(f.height);
    if (f.section < 5) size.push(f.wall);
    if (
      !Number.isInteger(f.section) ||
      !profiles[f.section] ||
      ![...size, f.startMiter ?? 0, f.endMiter ?? 0].every(Number.isFinite)
    )
      throw Error("Check the section and dimensions of each member.");
    let label = profiles[f.section] + " " + size.join(" × ");
    if (f.startMiter || f.endMiter)
      label += " (" + [f.startMiter || 0, f.endMiter || 0].join("° / ") + "°)";
    const length = memberFrame(f).length;
    const key = [
      label,
      length.toFixed(4),
      f.startTurn || 0,
      f.endTurn || 0,
    ].join(" ");
    if (!rows.has(key)) rows.set(key, { label, length, count: 0 });
    rows.get(key).count++;
  }
  return [...rows.values()];
}
