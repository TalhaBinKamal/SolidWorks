import * as T from "three";
import { ADDITION, SUBTRACTION, Brush, Evaluator, HOLLOW_INTERSECTION, HOLLOW_SUBTRACTION } from "three-bvh-csg";
import { toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { profileFrame } from "./extrusion";
import { extractSketchShapes } from "../sketch/sketcher";
import { trace } from "../sketch/sketchCurves";
import { meshTriangles } from "../geometry/faces";
import { applyBlend, blendTargets } from "./edgeBlends";
import { boundsOf, csg, halfSpace, moveFaces, pickedFace, pieces, trianglesIn } from "../geometry/solidOps";
import { meshOf, triangles } from "../surfaces/surfaces";

// Features that reshape a whole body or divide its faces.
const V = T.Vector3,
  rad = T.MathUtils.degToRad;
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
const unit = (i) => new V().setComponent(i, 1);
const smooth = (points) => toCreasedNormals(meshOf(points), 0.35);

// Cut every triangle where it crosses evenly spaced planes. Neighbors split at
// the same places, so a closed mesh stays closed.
function sliced(list, axis, levels) {
  const out = [];
  const part = (poly, level, above) => {
    const next = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const u = a.getComponent(axis) - level, v = b.getComponent(axis) - level;
      if (above ? u >= -1e-9 : u <= 1e-9) next.push(a);
      if ((u < -1e-9 && v > 1e-9) || (u > 1e-9 && v < -1e-9)) {
        // Interpolate in one order from both sides of an edge.
        const [p, q, s, t] = u < v ? [a, b, u, v] : [b, a, v, u];
        next.push(p.clone().lerp(q, s / (s - t)).setComponent(axis, level));
      }
    }
    return next;
  };
  for (let i = 0; i < list.length; i += 3) {
    let poly = list.slice(i, i + 3);
    const at = poly.map((p) => p.getComponent(axis)), high = Math.max(...at), low = Math.min(...at);
    for (const level of levels) {
      if (level <= low + 1e-9 || level >= high - 1e-9) continue;
      const below = part(poly, level, false);
      for (let k = 2; k < below.length; k++) out.push(below[0], below[k - 1], below[k]);
      poly = part(poly, level, true);
    }
    for (let k = 2; k < poly.length; k++) out.push(poly[0], poly[k - 1], poly[k]);
  }
  return out;
}

export const flexTypes = ["Bending", "Twisting", "Tapering", "Stretching"];
function flex(f, g) {
  const box = boundsOf(g), c = box.getCenter(new V()), span = box.getSize(new V()).toArray();
  // A bend goes through the thinner side unless it is turned.
  const axis = f.axis, [p1, p2] = [(axis + 1) % 3, (axis + 2) % 3];
  const normal = span[p1] < span[p2] !== !!f.turned ? p1 : p2, across = 3 - axis - normal;
  const a = box.min.getComponent(axis) + f.trim1, b = box.max.getComponent(axis) - f.trim2;
  const length = b - a;
  need(length > 1e-3, "The trim planes meet. Reduce their distances from the ends.");
  const o = [0, 1, 2].map((i) => c.getComponent(i) + (i === axis ? 0 : i === normal ? f.shift || 0 : 0));
  const angle = rad(f.angle) * (f.reverse ? -1 : 1);
  const bends = f.kind < 2;
  need(!bends || Math.abs(f.angle) > 1e-6, "Enter an angle.");
  const n = bends ? Math.min(240, Math.max(8, Math.ceil(Math.abs(f.angle) / 3))) : 1;
  const levels = Array.from({ length: n + 1 }, (_, i) => a + (length * i) / n);
  const R = f.kind === 0 ? length / angle : 0;
  if (f.kind === 0) {
    const reach = [box.min, box.max].map((p) => p.getComponent(normal) - o[normal]);
    need(
      Math.abs(angle) <= 2 * Math.PI + 1e-9 && reach.every((h) => R > 0 ? h < R - 1e-3 : h > R + 1e-3),
      "The bend is tighter than the thickness of the body. Reduce the angle or move the trim planes apart.",
    );
  }
  if (f.kind === 2) need(f.factor > -1 && f.factor <= 10, "Use a taper factor above -1.");
  if (f.kind === 3) need(length + f.distance > 1e-3, "The body would shrink to nothing.");
  const map = (p) => {
    const s = p.getComponent(axis), t = T.MathUtils.clamp((s - a) / length, 0, 1), over = s < a ? s - a : s > b ? s - b : 0;
    const u = p.getComponent(across) - o[across], h = p.getComponent(normal) - o[normal];
    const q = new V();
    const set = (x, y, z) => q.setComponent(axis, x).setComponent(across, y).setComponent(normal, z);
    if (f.kind === 0) {
      // The middle of the bend region stays in place.
      const phi = angle * (t - 0.5);
      return set(
        (a + b) / 2 + (R - h) * Math.sin(phi) + over * Math.cos(phi),
        o[across] + u,
        o[normal] + R - (R - h) * Math.cos(phi) + over * Math.sin(phi),
      );
    }
    if (f.kind === 1) {
      const phi = angle * t, x = Math.cos(phi), y = Math.sin(phi);
      return set(s, o[across] + u * x - h * y, o[normal] + u * y + h * x);
    }
    if (f.kind === 2) {
      const k = 1 + f.factor * t;
      return set(s, o[across] + u * k, o[normal] + h * k);
    }
    return set(s + f.distance * t, p.getComponent(across), p.getComponent(normal));
  };
  let points = sliced(triangles(g), axis, levels);
  // A twisted face is no longer flat across its width either.
  if (f.kind === 1)
    for (const k of [across, normal]) {
      const m = Math.min(12, Math.ceil((8 * span[k]) / Math.max(span[across], span[normal])));
      points = sliced(points, k, Array.from({ length: m - 1 }, (_, i) => box.min.getComponent(k) + (span[k] * (i + 1)) / m));
    }
  return smooth(points.map(map));
}

// Halve edges longer than `limit` allows until the region is fine enough.
function refined(points, limit) {
  const key = (p) => p.toArray().map((x) => Math.round(x * 1e5)).join();
  for (let pass = 0; pass < 14; pass++) {
    const out = [];
    let split = false;
    for (let i = 0; i < points.length; i += 3) {
      const t = points.slice(i, i + 3);
      const mids = t.map((p, j) => {
        const q = t[(j + 1) % 3];
        // Both neighbors see the edge in the same order.
        const [a, b] = key(p) < key(q) ? [p, q] : [q, p];
        return a.distanceTo(b) > limit(a, b) ? a.clone().add(b).multiplyScalar(0.5) : null;
      });
      const count = mids.filter(Boolean).length;
      if (!count) {
        out.push(...t);
        continue;
      }
      split = true;
      if (count === 3) {
        out.push(t[0], mids[0], mids[2], mids[0], t[1], mids[1], mids[2], mids[1], t[2], ...mids);
      } else if (count === 1) {
        const j = mids.findIndex(Boolean), [a, b, c] = [0, 1, 2].map((k) => t[(j + k) % 3]);
        out.push(a, mids[j], c, mids[j], b, c);
      } else {
        const j = mids.findIndex((m) => !m), [a, b, c] = [0, 1, 2].map((k) => t[(j + k) % 3]);
        const p = mids[(j + 1) % 3], q = mids[(j + 2) % 3];
        out.push(q, p, c);
        if (a.distanceTo(p) < b.distanceTo(q)) out.push(a, b, p, a, p, q);
        else out.push(a, b, q, b, p, q);
      }
    }
    points = out;
    need(points.length < 900000, "The deformed region needs too many faces. Use a larger radius.");
    if (!split) break;
  }
  return points;
}
const fromSegment = (p, a, b) => {
  const d = b.clone().sub(a);
  return p.distanceTo(a.clone().addScaledVector(d, T.MathUtils.clamp(p.clone().sub(a).dot(d) / (d.lengthSq() || 1), 0, 1)));
};
export const sketchRun = (sk, n = 48) => {
  const frame = profileFrame(sk);
  const e = sk.entities.find((x) => !x.construction && ["line", "arc", "spline"].includes(x.kind));
  need(e, "Draw one line, arc or spline in the sketch.");
  const pts = trace(e).map((p) => new V(p[0], p[1], 0).applyMatrix4(frame));
  const sum = [0];
  for (let i = 1; i < pts.length; i++) sum.push(sum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return Array.from({ length: n + 1 }, (_, k) => {
    const d = (sum.at(-1) * k) / n;
    let i = Math.max(1, sum.findIndex((s) => s >= d - 1e-9));
    return pts[i - 1].clone().lerp(pts[i], (d - sum[i - 1]) / (sum[i] - sum[i - 1] || 1));
  });
};
export const deformTypes = ["Point", "Curve to curve", "Surface push"];
function deform(f, g, build) {
  // A stiffer shape keeps more of the region close to the full displacement.
  const fall = (d) => (d >= 1 ? 0 : (1 - d ** (2 + (f.stiffness || 0))) ** 2);
  let points = triangles(g), move;
  if (f.kind === 0) {
    need(f.point, "Pick the point to deform on a face.");
    const n = new V(...f.point.normal);
    let p = new V(...f.point.at);
    // Follow the face when the body changes size.
    const ray = new T.Ray(p.clone().addScaledVector(n, 1e4), n.clone().negate()), hit = new V();
    let far = Infinity, best = null;
    for (const t of meshTriangles(g))
      if (t.normal.dot(n) > 0.1 && ray.intersectTriangle(...t.verts, false, hit)) {
        const d = hit.distanceTo(p);
        if (d < far) (far = d), (best = hit.clone());
      }
    need(best, "The deformed face no longer lies under the picked point.");
    p = best;
    const step = n.multiplyScalar(f.depth * (f.reverse ? -1 : 1));
    points = refined(points, (a, b) => {
      const d = fromSegment(p, a, b);
      return d > f.radius ? Infinity : f.radius / 10;
    });
    move = (q) => q.clone().addScaledVector(step, fall(q.distanceTo(p) / f.radius));
  } else if (f.kind === 1) {
    const from = sketchRun(f.path), to = sketchRun(f.profile);
    if (from[0].distanceTo(to[0]) + from.at(-1).distanceTo(to.at(-1)) > from[0].distanceTo(to.at(-1)) + from.at(-1).distanceTo(to[0]) + 1e-9) to.reverse();
    const near = (q) => {
      let far = Infinity, at = 0;
      for (let i = 1; i < from.length; i++) {
        const d = from[i].clone().sub(from[i - 1]);
        const t = T.MathUtils.clamp(q.clone().sub(from[i - 1]).dot(d) / (d.lengthSq() || 1), 0, 1);
        const gap = from[i - 1].clone().addScaledVector(d, t).distanceTo(q);
        if (gap < far) (far = gap), (at = i - 1 + t);
      }
      return { far, at };
    };
    points = refined(points, (a, b) => {
      const d = Math.min(near(a).far, near(b).far, near(a.clone().lerp(b, 0.5)).far) - a.distanceTo(b) / 4;
      return d > f.radius ? Infinity : f.radius / 8;
    });
    move = (q) => {
      const { far, at } = near(q);
      if (far >= f.radius) return q.clone();
      const i = Math.min(from.length - 2, Math.floor(at));
      const a = to[i].clone().sub(from[i]), b = to[i + 1].clone().sub(from[i + 1]);
      return q.clone().addScaledVector(a.lerp(b, at - i), fall(far / f.radius));
    };
  } else {
    const tool = meshTriangles(build(f.other)).filter((t) => t.normal.lengthSq());
    const box = new T.Box3().setFromPoints(tool.flatMap((t) => t.verts));
    const dir = unit(f.axis).multiplyScalar(f.reverse ? -1 : 1), hit = new V();
    const fine = Math.max(...box.getSize(new V()).toArray()) / 28;
    points = refined(points, (a, b) =>
      box.clone().expandByScalar(fine).intersectsBox(new T.Box3().setFromPoints([a, b])) ? fine : Infinity,
    );
    let moved = false;
    const crossings = (q) => {
      // A slightly skewed ray avoids running along the edges of the tool.
      const ray = new T.Ray(q, dir), list = [];
      for (const t of tool) if (ray.intersectTriangle(...t.verts, false, hit)) list.push(hit.distanceTo(q));
      return [...new Set(list.map((d) => +d.toFixed(4)))].sort((a, b) => a - b);
    };
    move = (q) => {
      if (!box.containsPoint(q)) return q.clone();
      const list = crossings(q.clone().addScaledVector(new V(0.917, 0.613, 0.381), 1e-4));
      if (list.length % 2 === 0) return q.clone();
      moved = true;
      return q.clone().addScaledVector(dir, list.at(-1));
    };
    const seen = new Map();
    const out = points.map((p) => {
      const k = p.toArray().map((x) => Math.round(x * 1e5)).join();
      if (!seen.has(k)) seen.set(k, move(p));
      return seen.get(k);
    });
    need(moved, "The tool body does not reach into the target body.");
    return smooth(out);
  }
  return smooth(points.map(move));
}

// Form a pocket, or a wall of constant thickness, around a tool body.
function indent(f, g, build) {
  const tool = build(f.other);
  need(boundsOf(g).intersectsBox(boundsOf(tool)), "The tool body does not touch the target body.");
  const message = "Reduce the clearance or thickness. The offset of the tool body folds over itself.";
  const grown = (d) => (d > 1e-9 ? moveFaces(tool, () => d, message) : tool);
  const pocket = grown(f.clearance || 0);
  if (!f.cut) {
    const parts = pieces(csg(grown((f.clearance || 0) + f.thickness), g, SUBTRACTION)).map(meshOf);
    if (parts.length) {
      // The tool enters from the side that holds most of it.
      const size = (m) => Math.abs(triangles(m).reduce((n, p, i, l) => (i % 3 ? n : n + p.dot(l[i + 1].clone().cross(l[i + 2])) / 6), 0));
      const order = parts.map((m) => ({ m, v: size(m) })).sort((a, b) => b.v - a.v);
      const walls = (f.otherSide ?? f.flip === true) ? order.slice(0, 1) : order.slice(1);
      for (const { m } of walls) g = csg(g, m, ADDITION);
    }
  }
  const out = csg(g, pocket, SUBTRACTION);
  need(out.attributes.position.count, "The feature leaves no solid.");
  return out;
}

// Round between two faces, across anything that lies between them.
function faceFillet(f, g) {
  need(f.first && f.second, "Pick a face for each set.");
  const a = pickedFace(g, f.first), b = pickedFace(g, f.second);
  need(a !== b, "Pick two different faces.");
  const A = new Set(trianglesIn(g, a)), B = new Set(trianglesIn(g, b));
  const shared = blendTargets(g).targets.filter((t) =>
    t.segments.every((e) => e.faces.some((x) => A.has(x)) && e.faces.some((x) => B.has(x))),
  );
  if (shared.length) return applyBlend(g, { round: true, size: f.radius, edges: shared.map((t) => t.id) });
  need(!a.curved && !b.curved, "Faces that do not touch must both be flat.");
  const n = a.normal.clone(), m = b.normal.clone(), dot = n.dot(m);
  need(Math.abs(dot) < 0.9999, "Pick two faces that are not parallel.");
  const line = n.clone().cross(m).normalize();
  const p = a.vertices[0].dot(n), q = b.vertices[0].dot(m), k = 1 - dot * dot;
  const origin = n.clone().multiplyScalar((p - dot * q) / k).addScaledVector(m, (q - dot * p) / k);
  // Material behind both planes makes an outside corner, otherwise an inside one.
  const mid = (patch) => new T.Box3().setFromPoints(patch.vertices).getCenter(new V());
  const convex = mid(b).sub(origin).dot(n) < 0;
  need(convex === mid(a).sub(origin).dot(m) < 0, "These faces do not form one corner.");
  const s = convex ? 1 : -1, R = f.radius;
  const center = origin.clone().addScaledVector(n.clone().add(m), (-s * R) / (1 + dot));
  const phi = n.angleTo(m), steps = Math.max(6, Math.ceil(phi / 0.1));
  const spin = n.clone().cross(m).normalize();
  const arc = Array.from({ length: steps + 1 }, (_, i) =>
    center.clone().addScaledVector(n.clone().applyAxisAngle(spin, (phi * i) / steps), s * R),
  );
  const span = (patch) => {
    const l = patch.vertices.map((v) => v.dot(line));
    return [Math.min(...l), Math.max(...l)];
  };
  const [u, v] = [span(a), span(b)], low = Math.max(u[0], v[0]), high = Math.min(u[1], v[1]);
  need(high - low > 1e-3, "The two faces do not face each other.");
  const reach = (patch, point) => {
    const d = point.clone().sub(origin), len = d.length();
    return patch.vertices.some((x) => x.clone().sub(origin).dot(d) / len > len - 1e-4);
  };
  need(reach(a, arc[0]) && reach(b, arc.at(-1)), "The radius is larger than the faces. Reduce it.");
  const prism = (ring, grow) => {
    const x = n, y = line.clone().cross(n), c = ring.map((r) => new T.Vector2(r.clone().sub(origin).dot(x), r.clone().sub(origin).dot(y)));
    return new T.ExtrudeGeometry(new T.Shape(c), { depth: high - low + 2 * grow, bevelEnabled: false }).applyMatrix4(
      new T.Matrix4().makeBasis(x, y, line).setPosition(origin.clone().addScaledVector(line, low - origin.dot(line) - grow)),
    );
  };
  const pad = Math.min(0.02, R * 0.02);
  const outward = n.clone().add(m).normalize();
  if (!convex)
    return csg(g, prism([...arc, arc.at(-1).clone().addScaledVector(m, -pad), origin.clone().addScaledVector(outward, -2 * pad), arc[0].clone().addScaledVector(n, -pad)], 0), ADDITION);
  // Fill what an earlier bevel removed, then cut back to the arc.
  g = csg(g, prism([...arc, center.clone()], 0), ADDITION);
  return csg(g, prism([...arc, arc.at(-1).clone().addScaledVector(m, pad), origin.clone().addScaledVector(outward, 2 * pad), arc[0].clone().addScaledVector(n, pad)], pad), SUBTRACTION);
}

// --- Split Line -----------------------------------------------------------
// Splits leave the solid unchanged and number the faces they create. Later
// operations rebuild the mesh, so the body keeps its splits and repeats them.
const facesOf = (g, refs) => (refs?.length ? new Set(refs.flatMap((r) => trianglesIn(g, pickedFace(g, r)))) : null);
function region(f, g) {
  const frame = profileFrame(f.path);
  const box = boundsOf(g).clone().applyMatrix4(frame.clone().invert());
  const size = box.getSize(new V()).length() + 10;
  let shapes = extractSketchShapes(f.path);
  if (!shapes.length) {
    // An open curve runs past the part, and one side of it becomes the region.
    const list = f.path.entities.filter((e) => !e.construction && ["line", "arc", "spline"].includes(e.kind)).map((e) => trace(e).map((p) => new T.Vector2(...p)));
    need(list.length, "Draw a closed contour or a curve across the faces.");
    const run = list.shift(), near = (a, b) => a.distanceTo(b) < 1e-5;
    while (list.length) {
      const i = list.findIndex((l) => [l[0], l.at(-1)].some((p) => near(p, run[0]) || near(p, run.at(-1))));
      need(i >= 0, "Use one continuous curve for the split line.");
      const next = list.splice(i, 1)[0];
      if ([next[0], next.at(-1)].some((p) => near(p, run.at(-1)))) run.push(...(near(next[0], run.at(-1)) ? next : next.reverse()).slice(1));
      else run.unshift(...(near(next.at(-1), run[0]) ? next : next.reverse()).slice(0, -1));
    }
    const out = (a, b) => b.clone().sub(a).normalize().multiplyScalar(4 * size).add(b);
    const first = out(run[1], run[0]), last = out(run.at(-2), run.at(-1));
    const turn = last.clone().sub(first).normalize(), up = new T.Vector2(-turn.y, turn.x).multiplyScalar(6 * size);
    shapes = [new T.Shape([first, ...run, last, last.clone().add(up), first.clone().add(up)])];
  }
  const low = f.oneWay && !f.reverse ? -1e-3 : box.min.z - 5, high = f.oneWay && f.reverse ? 1e-3 : box.max.z + 5;
  need(high > low, "The sketch lies past the faces. Reverse the direction.");
  return new T.ExtrudeGeometry(shapes, { depth: high - low, bevelEnabled: false, curveSegments: 24 }).translate(0, 0, low).applyMatrix4(frame);
}
function run(g, tool, mode) {
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  ev.attributes = ["position", "normal"];
  return triangles(ev.evaluate(new Brush(g), new Brush(tool), mode).geometry);
}
// Number the triangles on one side of a split. `owns` picks the faces it divides.
function imprint(g, split, owns) {
  const labels = [], out = [];
  let list;
  if (split.pull) list = [triangles(g)];
  else {
    const bare = new T.BufferGeometry();
    const flat = g.index ? g.toNonIndexed() : g;
    for (const k of ["position", "normal"]) bare.setAttribute(k, flat.attributes[k]);
    list = [run(bare, split.tool, HOLLOW_SUBTRACTION), run(bare, split.tool, HOLLOW_INTERSECTION)];
  }
  const old = new Map();
  const label = (base, side) => {
    const key = base + ":" + side;
    if (!old.has(key)) old.set(key, 1000 + split.index * 1000 + old.size);
    return old.get(key);
  };
  let inside = 0, outside = 0;
  list.forEach((points, k) => {
    for (let i = 0; i < points.length; i += 3) {
      const t = points.slice(i, i + 3);
      const n = T.Triangle.getNormal(...t, new V());
      if (!n.lengthSq()) continue;
      const c = t[0].clone().add(t[1]).add(t[2]).divideScalar(3);
      const base = owns(c, n);
      const side = split.pull ? n.dot(split.pull) > 1e-4 : k;
      if (base != null) side ? inside++ : outside++;
      labels.push(base == null ? owns.keep(c, n) : side ? label(base, 1) : owns.keep(c, n));
      out.push(...t);
    }
  });
  const result = toCreasedNormals(meshOf(out), 0.22);
  result.userData.blendFaces = labels;
  return { result, inside, outside };
}
// Look up which original triangle a point of the new mesh came from.
function locator(g, chosen) {
  const list = meshTriangles(g).filter((t) => t.normal.lengthSq());
  const size = Math.max(boundsOf(g).getSize(new V()).length() / 24, 1e-3), cells = new Map();
  const cell = (v) => v.toArray().map((x) => Math.floor(x / size));
  const big = [];
  for (const t of list) {
    const box = new T.Box3().setFromPoints(t.verts).expandByScalar(1e-3), a = cell(box.min), b = cell(box.max);
    if ((b[0] - a[0] + 1) * (b[1] - a[1] + 1) * (b[2] - a[2] + 1) > 400) { big.push(t); continue; }
    for (let i = a[0]; i <= b[0]; i++) for (let j = a[1]; j <= b[1]; j++) for (let k = a[2]; k <= b[2]; k++) {
      const key = i + "," + j + "," + k;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
  }
  const q = new V();
  const find = (c, n) => {
    for (const t of [...(cells.get(cell(c).join()) || []), ...big])
      if (t.normal.dot(n) > 0.9 && new T.Triangle(...t.verts).closestPointToPoint(c, q).distanceTo(c) < 2e-3) return t;
    return null;
  };
  const owns = (c, n) => {
    const t = find(c, n);
    return t && (!chosen || chosen.has(t)) ? t.blend || 0 : null;
  };
  owns.keep = (c, n) => find(c, n)?.blend || 0;
  return owns;
}
function splitLine(f, g) {
  const faces = facesOf(g, f.faces);
  const earlier = g.userData.splits || [];
  const split = { index: earlier.length };
  if (f.kind === 1) {
    split.pull = f.pullRef ? pickedFace(g, f.pullRef).normal.clone() : unit(f.axis);
    need(!faces || [...faces].some((t) => t.normal.dot(split.pull) > 1e-4) && [...faces].some((t) => t.normal.dot(split.pull) <= 1e-4), "No silhouette crosses these faces in this direction.");
  } else if (f.kind === 2) {
    const m = new T.Matrix4().fromArray(f.trimPlane.matrix);
    split.tool = halfSpace(g, new V().setFromMatrixColumn(m, 2), new V().setFromMatrixPosition(m));
  } else split.tool = region(f, g);
  const { result, inside, outside } = imprint(g, split, locator(g, faces));
  need(inside && outside, "The split line does not cross the selected faces.");
  // Remember which skin was numbered, to repeat the split on a later mesh.
  result.userData.splits = [...earlier, { ...split, skin: faces ? [...faces].map((t) => t.verts.map((v) => v.clone())) : null }];
  return result;
}
// Repeat the splits of one body on a mesh made from it.
export function keepSplits(from, to) {
  const splits = from?.userData.splits;
  if (!splits || to === from || !to.attributes.position?.count) return to;
  let g = to;
  for (const s of splits) {
    const within = s.skin && skinTest(s.skin), base = locator(g, null);
    const owns = (c, n) => (!within || within(c, n) ? base(c, n) : null);
    owns.keep = base.keep;
    g = imprint(g, s, owns).result;
  }
  g.userData.splits = splits;
  return g;
}
export function moveSplits(g, matrix) {
  g.userData.splits = g.userData.splits.map((s) => ({
    ...s,
    tool: s.tool?.clone().applyMatrix4(matrix),
    pull: s.pull?.clone().transformDirection(matrix),
    skin: s.skin?.map((t) => t.map((v) => v.clone().applyMatrix4(matrix))) || null,
  }));
}
function skinTest(skin) {
  const g = meshOf(skin.flat()), find = locator(g, null);
  return (c, n) => find(c, n) != null;
}

export const reshapeCommands = ["Split Line", "Flex", "Deform", "Indent", "Face Fillet"];
export function reshaped(f, g, build) {
  if (f.command === "Flex") return flex(f, g);
  if (f.command === "Deform") return deform(f, g, build);
  if (f.command === "Indent") return indent(f, g, build);
  if (f.command === "Face Fillet") return faceFillet(f, g);
  return splitLine(f, g);
}
