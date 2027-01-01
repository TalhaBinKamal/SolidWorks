import * as T from "three";
import { extractSketchShapes } from "../sketch/sketcher";
import { profileFrame } from "../features/extrusion";
import { foldTriangles, foldLayout, foldPoint } from "./sheetFolds";
import { loftedSheet, loftedLayout } from "./loftedBend";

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

// The bends of a flange in order. A miter flange can have several, drawn by
// its profile. Their lengths run between the corners of that profile, which
// lies on the outside of the first bend.
function flangeParts(f, b) {
  const first = bendSpec(f, b), sign = b.reverse ? -1 : 1;
  const parts = [{ angle: first.angle, sign, r: first.r, straight: first.straight, ba: allowance(f, b) }];
  for (const c of b.chain || []) {
    const r = c.radius ?? first.r, inward = !c.reverse;
    const cut = (r + (inward ? f.thickness : 0)) * halfTan(c.angle);
    parts.at(-1).straight -= cut;
    parts.push({ angle: c.angle, sign: inward ? sign : -sign, r, straight: c.length - cut, ba: allowance(f, { angle: c.angle, radius: r, length: 1e6 }) });
  }
  if (parts.some((p) => p.straight < (b.hem ? 0 : 0.01))) throw Error("Make the flange longer than its bend, or reduce the bend radius.");
  return parts;
}
// The middle of the sheet along a flange: distance out from the web, height,
// direction and developed length.
function stations(f, b) {
  const out = [{ x: 0, z: 0, theta: 0, s: 0, part: -1 }];
  let { x, z, theta, s } = out[0], part = 0;
  for (const p of flangeParts(f, b)) {
    const R = p.r + f.thickness / 2, n = Math.ceil(p.angle / 5), total = T.MathUtils.degToRad(p.angle) * p.sign;
    const x0 = x, z0 = z, t0 = theta, s0 = s;
    for (let k = 1; k <= n; k++) {
      theta = t0 + (total * k) / n;
      x = x0 + p.sign * R * (Math.sin(theta) - Math.sin(t0));
      z = z0 + p.sign * R * (Math.cos(t0) - Math.cos(theta));
      s = s0 + (p.ba * k) / n;
      out.push({ x, z, theta, s, part });
    }
    part++;
    if (p.straight > 0) {
      x += p.straight * Math.cos(theta);
      z += p.straight * Math.sin(theta);
      s += p.straight;
      out.push({ x, z, theta, s, part });
    }
    part++;
  }
  return out;
}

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
    const at = (k) => foldPoint(f, loop[i].clone().lerp(loop[(i + 1) % loop.length], k), allowance);
    const p = f.folds?.length ? point : new V(point.x, point.y, 0);
    const d = Math.min(...[0, 1, 2, 3].map((k) => new T.Line3(at(k / 4), at((k + 1) / 4)).closestPointToPoint(p, true, new V()).distanceTo(p)));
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
  const points = [], marks = new Map(), miters = new Map();
  side.forEach((s, i) => {
    const c = corner[i], d = corner[(i + 1) % n];
    if (!rect && s.bend && d.clone().sub(c).dot(s.u) < 1e-6) throw Error("This edge is too short for the flange.");
    points.push(c);
    if (!s.bend) return;
    if (s.bend.miter) {
      // Ends next to another miter flange follow the line halfway between.
      const end = (other, at, dir) => {
        if (!other.bend?.miter || !!other.bend.reverse !== !!s.bend.reverse) return [0, at];
        const turn = Math.atan2(s.u.clone().cross(other.u).z * dir, s.u.dot(other.u)) / 2;
        if (Math.abs(turn) < 1e-6) return [0, at];
        return [Math.tan(turn), at.clone().addScaledVector(s.u, (-dir * s.bend.gap) / (2 * Math.cos(turn)))];
      };
      const [k0, a] = end(side[(i + n - 1) % n], c, -1), [k1, b] = end(side[(i + 1) % n], d, 1);
      const { startOffset = 0, endOffset = 0 } = s.bend;
      a.addScaledVector(s.u, startOffset);
      b.addScaledVector(s.u, -endOffset);
      if (b.clone().sub(a).dot(s.u) < 1) throw Error("The miter flange leaves no width on this edge.");
      if (a.distanceTo(c) > 1e-7) points.push(a);
      marks.set(points.length - 1, i);
      miters.set(i, [k0, k1]);
      if (b.distanceTo(d) > 1e-7) points.push(b);
      return;
    }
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
  return { loop: ring, marks: kept, miters, holes, outline: loop };
}

// Closed corners. A corner lies between edge i and the next edge. Each flange
// grows along its edge until it meets, covers or tucks under the other.
export const cornerTypes = ["Butt", "Overlap", "Underlap"];
export function cornerProblem(f, i) {
  const { loop } = blank(f), n = loop.length, j = (i + 1) % n;
  const a = f.bends[i], b = f.bends[j];
  if (!a || !b) return "Both edges of the corner need a flange.";
  if ([a, b].some((x) => x.hem || x.miter || x.chain?.length)) return "Close corners between plain edge flanges.";
  if (Math.abs(a.angle - 90) > 1e-6 || Math.abs(b.angle - 90) > 1e-6) return "Both flanges must be bent by 90°.";
  if (!!a.reverse !== !!b.reverse || a.endOffset || b.startOffset) return "Both flanges must reach the corner on the same side of the sheet.";
  const u = loop[j].clone().sub(loop[i]).normalize(), v = loop[(j + 1) % n].clone().sub(loop[j]).normalize();
  return Math.abs(u.clone().cross(v).z - 1) < 1e-6 ? "" : "The edges must meet at a square outside corner.";
}
function cornerReach(f, i) {
  if (!f.corners || i == null) return [0, 0];
  const n = blank(f).loop.length, out = [0, 0];
  const grow = (corner, first) => {
    const c = f.corners[corner];
    if (!c || cornerProblem(f, corner)) return 0;
    const other = bendSpec(f, f.bends[first ? (corner + 1) % n : corner]);
    const over = c.type === 1 ? first : c.type === 2 ? !first : null;
    return Math.max(0, over === null ? other.r - c.gap / Math.SQRT2 : over ? other.r + f.thickness * (c.ratio ?? 1) : other.r - c.gap);
  };
  out[0] = grow((i + n - 1) % n, false);
  out[1] = grow(i, true);
  return out;
}
// Cross breaks are drawn from corner to corner and keep the sheet flat.
function crossLines(f) {
  return (f.breaks || []).flatMap((c) => {
    let ring;
    if (c.face == null) {
      const { min, max } = new T.Box3().setFromPoints(web(f).loop);
      ring = [min, new V(max.x, min.y), max, new V(min.x, max.y)];
    }
    else {
      const { loop, marks } = web(f), i = [...marks.keys()].find((k) => marks.get(k) === c.face);
      if (i == null || !f.bends[c.face]) return [];
      const a = loop[i], b = loop[(i + 1) % loop.length], u = b.clone().sub(a).normalize(), o = u.clone().cross(new V(0, 0, 1));
      const path = stations(f, f.bends[c.face]), from = path.filter((q) => q.part === 0).at(-1).s, to = path.at(-1).s;
      ring = [[a, from], [b, from], [b, to], [a, to]].map(([p, s]) => p.clone().addScaledVector(o, s));
    }
    if (ring.length !== 4) return [];
    return [[ring[0], ring[2], c], [ring[1], ring[3], c]].map(([a, b, c]) => ({ a, b, face: c.face, up: !c.reverse }));
  });
}
// Cross break lines on both sides of the sheet as it stands.
export function crossBreakLines(f) {
  if (!f.breaks?.length) return [];
  const out = [];
  for (const { a, b, face } of crossLines(f))
    for (const h of [f.thickness / 2 + 0.005, -f.thickness / 2 - 0.005])
      out.push(...[a, b].map((p) => onSheet(f, face, p, h)));
  return out;
}
function onSheet(f, edge, p, h) {
  if (edge == null || f.flat || f.bends[edge].unfolded) return p.clone().setZ(h);
  const { loop, marks } = web(f), i = [...marks.keys()].find((k) => marks.get(k) === edge);
  const a = loop[i], u = loop[(i + 1) % loop.length].clone().sub(a).normalize(), o = u.clone().cross(new V(0, 0, 1));
  const d = p.clone().sub(a), path = stations(f, f.bends[edge]), end = path.at(-1), back = d.dot(o) - end.s;
  return a.clone().addScaledVector(u, d.dot(u))
    .addScaledVector(o, end.x + back * Math.cos(end.theta) - h * Math.sin(end.theta))
    .setZ(end.z + back * Math.sin(end.theta) + h * Math.cos(end.theta));
}
export const webOutline = (f) => web(f).loop;
// The bent strips, for laying a cut sheet flat again.
export function flangeStrips(f) {
  const { loop, marks, miters } = web(f);
  return [...marks].map(([i, edge]) => {
    const a = loop[i], b = loop[(i + 1) % loop.length], u = b.clone().sub(a).normalize();
    // How far the ends reach past the edge: closed corners after the bend,
    // miters in proportion to the distance from the web.
    const reach = cornerReach(f, edge), slope = miters.get(edge) || [0, 0];
    const parts = flangeParts(f, f.bends[edge]).flatMap((p) => [
      { angle: T.MathUtils.degToRad(p.angle) * p.sign, R: p.r + f.thickness / 2, length: p.ba },
      ...(p.straight > 0 ? [{ angle: 0, length: p.straight }] : []),
    ]);
    return { a, u, out: u.clone().cross(new V(0, 0, 1)), width: a.distanceTo(b), parts, reach, slope };
  });
}

// A new end point of a mitered edge, `x` away from the web.
const mitered = (p, u, k, x) => (k ? p.clone().addScaledVector(u, k * x) : p);
export function sheetLayout(f) {
  if (f.sections) return loftedLayout(f);
  const { loop, marks, miters, holes } = web(f);
  const perimeter = [],
    bends = [];
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i],
      b = loop[(i + 1) % loop.length];
    perimeter.push(a);
    const bend = f.bends[marks.get(i)];
    if (!bend) continue;
    const u = b.clone().sub(a).normalize(), out = u.clone().cross(new V(0, 0, 1));
    const [k0, k1] = miters.get(marks.get(i)) || [0, 0];
    const path = stations(f, bend), parts = flangeParts(f, bend);
    const at = (p, k, q) => mitered(p, u, k, q.x).clone().addScaledVector(out, q.s);
    const [e0, e1] = cornerReach(f, marks.get(i));
    if (e0 || e1) {
      const s1 = path.filter((q) => q.part === 0).at(-1).s, s2 = path.at(-1).s;
      const to = (p, s, e) => p.clone().addScaledVector(out, s).addScaledVector(u, e);
      const ring = [[a, s1, 0], [a, s1, -e0], [a, s2, -e0], [b, s2, e1], [b, s1, e1], [b, s1, 0]];
      perimeter.push(...ring.filter(([, , e], k) => e || ![1, 4].includes(k)).map((x) => to(...x)), b);
    }
    const shown = e0 || e1 ? [] : k0 || k1 ? path.slice(1) : path.slice(-1);
    if (shown.length) perimeter.push(...shown.map((q) => at(a, -k0, q)), ...shown.toReversed().map((q) => at(b, k1, q)), b);
    let s = 0;
    for (const p of parts) {
      const mid = s + p.ba / 2, near = path.reduce((x, q) => (Math.abs(q.s - mid) < Math.abs(x.s - mid) ? q : x));
      bends.push({
        edge: marks.get(i),
        a: at(a, -k0, { x: near.x, s: mid }),
        b: at(b, k1, { x: near.x, s: mid }),
        up: p.sign > 0,
        ba: p.ba,
        angle: p.angle,
      });
      s += p.ba + p.straight;
    }
  }
  const flat = f.folds?.length ? foldLayout(f, { perimeter, holes, bends }, allowance) : { perimeter, holes, bends };
  flat.breaks = crossLines(f);
  const size = new T.Box3().setFromPoints(flat.perimeter).getSize(new V());
  return { ...flat, size };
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
    if (next && !(bend.miter && next.miter) && next.reverse === bend.reverse && !bend.endOffset && !next.startOffset) {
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
  if (f.sections) return loftedSheet(f);
  const { shape } = blank(f);
  const t = f.thickness,
    frame = sheetFrame(f);
  if (shape && !f.bends.some(Boolean) && !f.folds?.length) {
    return new T.ExtrudeGeometry(shape, {
      depth: t,
      bevelEnabled: false,
      curveSegments: 48,
    })
      .translate(0, 0, -t / 2)
      .applyMatrix4(frame);
  }
  const { loop, marks, miters, holes, outline } = web(f);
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
    const strips = [[base(a, 0), base(b, 0), base(b, t), base(a, t)]], parts = [-1];
    const [k0, k1] = miters.get(marks.get(i)) || [0, 0];
    const [e0, e1] = cornerReach(f, marks.get(i));
    if (bend) {
      const u = b.clone().sub(a).normalize(), flat = f.flat || bend.unfolded;
      const path = stations(f, bend);
      const ends = e0 || e1 ? [path.filter((q) => q.part === 0).at(-1), path.at(-1)] : path.slice(-1);
      for (const q of flat && !k0 && !k1 ? ends : path.slice(1)) {
        parts.push(flat ? 0 : q.part);
        strips.push(strips[0].map((p, j) => {
          const h = j < 2 ? -t / 2 : t / 2;
          const x = flat ? q.s : q.x - h * Math.sin(q.theta);
          const end = mitered(p, u, j % 3 ? k1 : -k0, flat ? q.x : x);
          return end.clone().addScaledVector(out, x).addScaledVector(z, flat ? 0 : q.z + h * Math.cos(q.theta) - h);
        }));
      }
    }
    if (e0 || e1) {
      // The straight part is wider than its bend, so build it on its own.
      const q = strips.pop(), p = strips.at(-1), u = b.clone().sub(a).normalize();
      parts.pop();
      const to = (v, e) => v.clone().addScaledVector(u, e);
      const poly = (k, l) => {
        // k is the corner on the side of a, l the one on the side of b.
        const ring = [p[k], p[l], ...(e1 ? [to(p[l], e1)] : []), to(q[l], e1), to(q[k], -e0), ...(e0 ? [to(p[k], -e0)] : [])];
        const apex = e1 ? 3 : 2;
        return Array.from({ length: ring.length - 2 }, (_, i) => [0, i + 1, i + 2].map((x) => ring[(apex + x) % ring.length]));
      };
      for (const t of poly(0, 1)) vertices.push(...t);
      endFace();
      for (const t of poly(3, 2)) vertices.push(...t.reverse());
      endFace();
      quad(to(p[1], e1), to(p[2], e1), to(q[2], e1), to(q[1], e1));
      endFace();
      quad(to(p[3], -e0), to(p[0], -e0), to(q[0], -e0), to(q[3], -e0));
      endFace();
      quad(to(q[0], -e0), to(q[1], e1), to(q[2], e1), to(q[3], -e0));
      endFace();
      if (e1) {
        quad(p[1], p[2], to(p[2], e1), to(p[1], e1));
        endFace();
      }
      if (e0) {
        quad(p[3], p[0], to(p[0], -e0), to(p[3], -e0));
        endFace();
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
        if (j === strips.length - 1 || (parts[j + 1] !== parts[j] && (side % 2 === 0 || k0 || k1)))
          endFace();
      }
    }
    if (e0 || e1) continue;
    quad(...strips.at(-1));
    endFace();
  }
  const bent = f.folds?.length ? foldTriangles(f, vertices, ends, allowance) : { points: vertices, ends };
  const g = new T.BufferGeometry().setFromPoints(bent.points).applyMatrix4(frame);
  g.computeVertexNormals();
  g.setAttribute(
    "uv",
    new T.BufferAttribute(new Float32Array(bent.points.length * 2), 2),
  );
  if (!f.flat) g.userData.faceEnds = bent.ends;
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

function roundLoop(loop) {
  const box = new T.Box3().setFromPoints(loop), c = box.getCenter(new V()), r = (box.max.x - box.min.x) / 2;
  return loop.every((p) => Math.abs(p.distanceTo(c) - r) < 2e-3) ? { cx: c.x, cy: c.y, r } : null;
}
export function flatDXF(f, { perimeter, holes, bends, breaks = [], forms = [], cut } = sheetLayout(f)) {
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
    const middle = cut && loop.length >= 16 && roundLoop(loop);
    const circle = middle ||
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
  for (const { a, b } of breaks) line(a, b, "CROSS_BREAK");
  for (const loop of forms) loop.forEach((p, i) => line(p, loop[(i + 1) % loop.length], "FORM"));
  return [...data, 0, "ENDSEC", 0, "EOF", ""].join("\r\n");
}
