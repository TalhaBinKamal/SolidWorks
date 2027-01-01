import * as T from "three";
import { spaceSegments } from "../sketch/sketch3d";
import { profileFrame } from "../features/extrusion";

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
// ISO sizes as width, height, wall. Custom keeps whatever was typed.
export const standardSizes = {
  0: [[20, 20, 2], [30, 30, 2.6], [40, 40, 4], [50, 30, 2.6], [60, 40, 3.2], [80, 40, 3.2], [100, 50, 4], [100, 60, 5], [120, 80, 8]],
  1: [[21.3, 21.3, 2.3], [26.9, 26.9, 3.2], [33.7, 33.7, 4], [42.4, 42.4, 3.2], [48.3, 48.3, 3.2], [60.3, 60.3, 3.6], [88.9, 88.9, 4]],
  2: [[20, 20, 3], [25, 25, 3], [35, 35, 5], [40, 40, 4], [50, 50, 5], [60, 60, 6], [80, 80, 8], [100, 100, 10]],
  // Parallel flange channels (UPE) and I beams (IPE), with the flange last.
  3: [[50, 80, 4, 7], [55, 100, 4.5, 7.5], [60, 120, 5, 8], [65, 140, 5, 9], [70, 160, 5.5, 9.5], [75, 180, 5.5, 10.5], [80, 200, 6, 11]],
  4: [[46, 80, 3.8, 5.2], [55, 100, 4.1, 5.7], [64, 120, 4.4, 6.3], [73, 140, 4.7, 6.9], [82, 160, 5, 7.4], [91, 180, 5.3, 8], [100, 200, 5.6, 8.5]],
};
export const sizeLabel = ([w, h, t], section) => section === 3 ? "UPE " + h : section === 4 ? "IPE " + h : (section === 1 ? "Ø" + w : w + " × " + h) + " × " + t;
export function memberFrame(f) {
  // Members made from a sketch follow its lines.
  if (f.profile) {
    const path = sketchMembers(f.profile)[f.segment];
    if (!path) throw Error("The sketch line of this member no longer exists.");
    f = { ...f, ...path };
  }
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
    u = f.flange ?? t,
    p = f.section;
  if (p < 5 && t >= Math.min(a, roundSection(p) ? a : b))
    throw Error("Reduce wall thickness below half the section size.");
  if ((p === 3 || p === 4) && u >= b) throw Error("Reduce the flange thickness below half the section height.");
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
      [a, -b + u],
      [-a + t, -b + u],
      [-a + t, b - u],
      [a, b - u],
      [a, b],
      [-a, b],
    ]);
  } else if (p === 4) {
    poly(s, [
      [-a, -b],
      [a, -b],
      [a, -b + u],
      [t / 2, -b + u],
      [t / 2, b - u],
      [a, b - u],
      [a, b],
      [-a, b],
      [-a, b - u],
      [-t / 2, b - u],
      [-t / 2, -b + u],
      [-a, -b + u],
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
  if (sk.space) lines.push(...spaceSegments(sk.space).map((p) => endpoints(...p.map((v) => v.clone().applyMatrix4(frame)))));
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
  const { span, rise, run, width: w, section, wall, flange, height } = v;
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
      ...(flange ? { flange } : {}),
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

// Corner treatment where exactly two members of a group meet. A miter cuts
// both along the plane halfway between them. A butt joint runs one member
// through and stops the other against its side.
export function joinCorners(members, mode) {
  if (!mode) return members;
  const out = members.map((m) => ({ ...m, trimStart: 0, trimEnd: 0 }));
  const ends = out.flatMap((m, i) => {
    const { start, end, frame } = memberFrame(m);
    return [{ i, side: "start", at: start, frame }, { i, side: "end", at: end, frame }];
  });
  const used = new Set();
  for (const a of ends) {
    if (used.has(a)) continue;
    const meet = ends.filter((b) => b.at.distanceTo(a.at) < 1e-3);
    meet.forEach((e) => used.add(e));
    if (meet.length !== 2 || meet[0].i === meet[1].i) continue;
    const [p, q] = meet;
    // Directions that point into the corner.
    const into = (e) => new V().setFromMatrixColumn(e.frame, 2).multiplyScalar(e.side === "end" ? 1 : -1);
    const u = into(p), v = into(q);
    if (u.clone().cross(v).length() < 1e-4) continue;
    if (mode === 1) {
      const n = u.clone().sub(v).normalize();
      for (const e of meet) slopeEnd(out[e.i], e, n);
      continue;
    }
    const [through, stop] = mode === 2 ? [p, q] : [q, p];
    if (Math.abs(u.dot(v)) > 1e-4) throw Error("Butt joints need members at 90°. Use End Miter here.");
    const key = (e) => (e.side === "end" ? "trimEnd" : "trimStart");
    out[through.i][key(through)] -= reach(out[stop.i], stop.frame, into(through));
    out[stop.i][key(stop)] += reach(out[through.i], through.frame, into(stop));
  }
  return out;
}
// Half the size of a section in a direction across it.
function reach(f, frame, d) {
  const x = Math.abs(d.dot(new V().setFromMatrixColumn(frame, 0))), y = Math.abs(d.dot(new V().setFromMatrixColumn(frame, 1)));
  return roundSection(f.section) ? f.width / 2 : (x * f.width + y * f.height) / 2;
}
// Cut one end along a plane through its axis point.
export function slopeEnd(f, { side, frame }, n) {
  const d = n.clone().transformDirection(frame.clone().invert());
  if (Math.abs(d.z) < 0.05) throw Error("The cut runs almost along the member.");
  const x = -d.x / d.z, y = -d.y / d.z;
  f[side + "Miter"] = T.MathUtils.radToDeg(Math.atan(Math.hypot(x, y)));
  f[side + "Turn"] = T.MathUtils.radToDeg(Math.atan2(y, x));
}
// Trim or extend an end to the first side of another member it runs into.
export function trimTo(f, side, target) {
  const plain = { ...f, trimStart: 0, trimEnd: 0 };
  const { start, end, axis, frame } = memberFrame(plain);
  const from = side === "end" ? start : end;
  const d = side === "end" ? axis.clone() : axis.clone().negate();
  const mesh = new T.Mesh(memberGeometry(target), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const hit = new T.Raycaster(from, d).intersectObject(mesh).find((h) => h.distance > 1e-3);
  if (!hit) throw Error("This member does not run into the trimming member.");
  const out = { ...f };
  out[side === "end" ? "trimEnd" : "trimStart"] = start.distanceTo(end) - hit.distance;
  delete out[side + "Miter"];
  delete out[side + "Turn"];
  slopeEnd(out, { side, frame }, hit.face.normal);
  if (Math.abs(out[side + "Miter"]) < 1e-3) out[side + "Miter"] = out[side + "Turn"] = 0;
  return out;
}

export function cutList(items) {
  const rows = new Map();
  for (const f of items) {
    if (f.type !== "Member") continue;
    const size = [f.width];
    if (!roundSection(f.section)) size.push(f.height);
    if (f.section < 5) size.push(f.wall);
    if (f.flange && f.flange !== f.wall) size.push(f.flange);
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
