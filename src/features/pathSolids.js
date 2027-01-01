import * as T from "three";
import { meshOf } from "../surfaces/surfaces";

const V = T.Vector3,
  P = T.Vector2;
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
const rad = T.MathUtils.degToRad;
const volume = (pts) => {
  let v = 0;
  const c = new V();
  for (let i = 0; i < pts.length; i += 3)
    v += pts[i].dot(c.crossVectors(pts[i + 1], pts[i + 2]));
  return v / 6;
};
// Orient the shell outward and drop collapsed triangles.
function solid(points) {
  const out = [];
  for (let i = 0; i < points.length; i += 3)
    if (
      new T.Triangle(points[i], points[i + 1], points[i + 2]).getArea() > 1e-10
    )
      out.push(points[i], points[i + 1], points[i + 2]);
  const v = volume(out.map((p) => p.clone().sub(out[0])));
  need(Math.abs(v) > 1e-7, "The feature has no volume. Check its profiles.");
  if (v < 0) out.reverse();
  return meshOf(out);
}
function bridge(out, a, b) {
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    out.push(a[i], a[j], b[j], a[i], b[j], b[i]);
  }
}
function caps(out, flat, first, last) {
  const faces = T.ShapeUtils.triangulateShape(flat[0], flat.slice(1));
  const a = first.flat(),
    b = last.flat();
  for (const [i, j, k] of faces) out.push(a[i], a[k], a[j], b[i], b[j], b[k]);
}
export function shapeRings(shape, divisions = 48) {
  return [shape, ...(shape.holes || [])].map((s, k) => {
    const pts = s
      .getPoints(divisions)
      .filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-7);
    if (pts.length > 1 && pts[0].distanceTo(pts.at(-1)) < 1e-6) pts.pop();
    need(pts.length > 2, "Close the contour before using this feature.");
    if (T.ShapeUtils.isClockWise(pts) !== !!k) pts.reverse();
    return pts;
  });
}

// Sweep along a polyline. Corners are mitered, as the section slides along
// one segment until it reaches the plane that bisects the bend.
export function sweepSolid(shape, frame, rawPath, options = {}) {
  let path = rawPath.filter((p, i, a) => !i || p.distanceTo(a[i - 1]) > 1e-6);
  need(path.length > 1, "Select a path with distinct points.");
  const closed = path.length > 3 && path[0].distanceTo(path.at(-1)) < 1e-5;
  if (closed) path.pop();
  const { twist = 0, guide, keepNormal, centered } = options;
  const flat = shapeRings(shape);
  const size = new T.Box2().setFromPoints(flat[0]).getSize(new P()).length();
  if (twist || guide) {
    need(
      !(twist % 360 && closed),
      "A closed path needs full turns of twist to meet its start.",
    );
    const full = closed ? [...path, path[0]] : path;
    const total = full
      .slice(1)
      .reduce((n, p, i) => n + p.distanceTo(full[i]), 0);
    const step = total / Math.max(48, Math.ceil(Math.abs(twist) / 5));
    // A mitered corner needs room before the next station.
    const room = full.map((p, i) => {
      const a = full[i - 1] || (closed ? full.at(-2) : null),
        b = full[i + 1] || (closed ? full[1] : null);
      if (!a || !b) return 0;
      const turn = p.clone().sub(a).angleTo(b.clone().sub(p));
      return size * Math.tan(Math.min(turn, 3) / 2) * 1.1;
    });
    path = full.slice(1).flatMap((p, i) => {
      const length = p.distanceTo(full[i]);
      const n = Math.max(1, Math.ceil(length / step));
      return Array.from({ length: n }, (_, k) => (k / n) * length)
        .filter((d) => !d || (d > room[i] && length - d > room[i + 1]))
        .map((d) => full[i].clone().lerp(p, d / length));
    });
    if (!closed) path.push(full.at(-1));
  }
  const n = path.length,
    spans = closed ? n : n - 1;
  need(
    flat.flat().length * n < 200000,
    "Simplify the profile or shorten the path.",
  );
  const dirs = Array.from({ length: spans }, (_, i) =>
    path[(i + 1) % n].clone().sub(path[i]).normalize(),
  );
  const out = [];
  let world = flat.map((ring) =>
    ring.map((p) => new V(p.x, p.y, 0).applyMatrix4(frame)),
  );
  const normal = new V().setFromMatrixColumn(frame, 2);
  if (centered) {
    // Center the section on the path and turn it square to the first segment.
    const c = new T.Box3().setFromPoints(world[0]).getCenter(new V());
    const turn = new T.Quaternion();
    if (Math.abs(normal.dot(dirs[0])) < 0.999999) {
      const z = dirs[0],
        up = Math.abs(z.y) > 0.9 ? new V(1, 0, 0) : new V(0, 1, 0);
      const x = up.cross(z).normalize();
      turn
        .setFromRotationMatrix(
          new T.Matrix4().makeBasis(x, z.clone().cross(x), z),
        )
        .multiply(new T.Quaternion().setFromRotationMatrix(frame).invert());
    }
    for (const p of world.flat())
      p.sub(c).applyQuaternion(turn).add(path[0]);
    normal.applyQuaternion(turn);
  }
  need(
    Math.abs(normal.dot(dirs[0])) > 0.02 || keepNormal,
    "The path leaves along the profile plane. Draw the profile on a plane that crosses the path.",
  );
  if (keepNormal) {
    const rings = path.map((p) =>
      world.map((r) => r.map((v) => v.clone().add(p).sub(path[0]))),
    );
    need(
      dirs.every(
        (d) => d.dot(normal) * dirs[0].dot(normal) > 1e-6,
      ),
      "The path turns back across the profile plane. Use Follow Path.",
    );
    for (let i = 0; i < spans; i++)
      rings[i].forEach((r, k) => bridge(out, r, rings[(i + 1) % n][k]));
    if (!closed) caps(out, flat, rings[0], rings.at(-1));
    return solid(out);
  }
  // Coordinates in the moving frame stay constant between bends.
  const axes = new T.Quaternion();
  const basis = world.map((r) =>
    r.map((p) => {
      const d = p.clone().sub(path[0]);
      return d.addScaledVector(dirs[0], -d.dot(dirs[0]));
    }),
  );
  const scales = path.map(() => 1);
  if (guide) {
    const hit = (o, d) => {
      let best;
      for (let i = 1; i < guide.length; i++) {
        const a = guide[i - 1].clone().sub(o).dot(d),
          b = guide[i].clone().sub(o).dot(d);
        if (a * b > 1e-9 && Math.min(Math.abs(a), Math.abs(b)) > 1e-4) continue;
        const t = Math.abs(a - b) < 1e-9 ? 0 : T.MathUtils.clamp(a / (a - b), 0, 1);
        const p = guide[i - 1].clone().lerp(guide[i], t);
        if (!best || p.distanceTo(o) < best) best = p.distanceTo(o);
      }
      return best;
    };
    const start = hit(path[0], dirs[0]);
    need(start > 1e-4, "Start the guide curve beside the path, in the profile plane.");
    path.forEach((p, i) => {
      const r = hit(p, dirs[Math.min(i, spans - 1)]);
      need(r > 1e-4, "The guide curve must run beside the whole path.");
      scales[i] = r / start;
    });
  }
  const turned = (i, span) => {
    const q = new T.Quaternion().setFromAxisAngle(
      dirs[span],
      rad(twist) * (i / spans),
    );
    return basis.map((r) =>
      r.map((p) =>
        p
          .clone()
          .applyQuaternion(axes)
          .applyQuaternion(q)
          .multiplyScalar(scales[i % n]),
      ),
    );
  };
  const miter = (i) => {
    const a = dirs[(i - 1 + spans) % spans],
      b = dirs[i % spans];
    need(
      a.dot(b) > -0.98,
      "The path doubles back on itself. Open the corner or round it.",
    );
    return a.clone().add(b).normalize();
  };
  const slide = (rings, i, span, plane) =>
    rings.map((r) =>
      r.map((p) =>
        p
          .clone()
          .addScaledVector(dirs[span], -p.dot(plane) / dirs[span].dot(plane))
          .add(path[i % n]),
      ),
    );
  let current = closed ? slide(turned(0, 0), 0, 0, miter(0)) : world;
  const first = current;
  const limit = Math.max(1e-6, size * 1e-7);
  for (let i = 0; i < spans; i++) {
    const end = !closed && i === spans - 1;
    const next =
      closed && i === spans - 1
        ? null
        : slide(turned(i + 1, i), i + 1, i, end ? dirs[i] : miter(i + 1));
    const target = next || first;
    for (let k = 0; k < current.length; k++)
      for (let j = 0; j < current[k].length; j++)
        need(
          target[k][j].clone().sub(current[k][j]).dot(dirs[i]) > -limit,
          "The profile folds over itself on a tight bend. Use a smaller profile or a larger bend radius.",
        );
    current.forEach((r, k) => bridge(out, r, target[k]));
    current = target;
    if (i + 1 < spans)
      axes.premultiply(
        new T.Quaternion().setFromUnitVectors(dirs[i], dirs[i + 1]),
      );
  }
  if (!closed) caps(out, flat, first, current);
  return solid(out);
}

function resample(ring) {
  const sum = [0];
  ring.forEach((p, i) =>
    sum.push(sum[i] + p.distanceTo(ring[(i + 1) % ring.length])),
  );
  const params = sum.map((x) => x / sum.at(-1));
  return {
    params,
    at(t) {
      let i = params.findIndex((x) => x > t) - 1;
      if (i < 0) i = ring.length - 1;
      return ring[i]
        .clone()
        .lerp(
          ring[(i + 1) % ring.length],
          (t - params[i]) / (params[i + 1] - params[i]),
        );
    },
  };
}

// Skin two or more sections. Each section is { points: Vector3[], normal }.
// A section with one point closes the loft to a tip.
export function loftSolid(sections, options = {}) {
  const {
    startNormal,
    endNormal,
    startLength = 1,
    endLength = 1,
    twist = 0,
    endScale = 1,
    closed,
    guides = [],
  } = options;
  need(sections.length > 1, "Choose at least two profiles.");
  need(!closed || sections.length > 2, "A closed loft needs three profiles.");
  need(
    !closed || sections.every((s) => s.points.length > 2),
    "A closed loft cannot end at a point.",
  );
  need(
    sections.slice(1, -1).every((s) => s.points.length > 2),
    "Use a point only as the first or last profile.",
  );
  const center = (pts) =>
    new T.Box3().setFromPoints(pts).getCenter(new V());
  const centers = sections.map((s) => center(s.points));
  const normals = sections.map((s, i) => {
    const a = centers[Math.max(0, i - 1)],
      b = centers[Math.min(centers.length - 1, i + 1)];
    let flow = b.clone().sub(a);
    if (closed)
      flow = centers[(i + 1) % centers.length]
        .clone()
        .sub(centers.at(i - 1));
    need(flow.length() > 1e-5, "Move the profiles to different planes.");
    const n = s.normal.clone();
    if (n.dot(flow) < 0) n.negate();
    return n;
  });
  // Turn every loop the same way about the direction of travel.
  let reference;
  const rings = sections.map((s, i) => {
    if (s.points.length < 3) return s.points;
    const c = centers[i];
    let pts = s.points.map((p) => p.clone());
    const area = pts.reduce(
      (sum, p, k) =>
        sum.add(
          p
            .clone()
            .sub(c)
            .cross(pts[(k + 1) % pts.length].clone().sub(c)),
        ),
      new V(),
    );
    if (area.dot(normals[i]) < 0) pts.reverse();
    if (reference) {
      // Carry the start direction onto this plane before matching corners.
      const q = new T.Quaternion().setFromUnitVectors(
        reference.normal,
        normals[i],
      );
      const dir = reference.dir.clone().applyQuaternion(q);
      const score = pts.map((p) => p.clone().sub(c).normalize().dot(dir));
      const k = score.indexOf(Math.max(...score));
      pts = [...pts.slice(k), ...pts.slice(0, k)];
    }
    reference = {
      normal: normals[i],
      dir: pts[0].clone().sub(c).normalize(),
    };
    return pts;
  });
  // Put a vertex where each guide touches the first profile.
  const contact = (line) => {
    const { params } = resample(rings[0]);
    let best = { d: Infinity };
    rings[0].forEach((p, i) => {
      const side = new T.Line3(p, rings[0][(i + 1) % rings[0].length]);
      for (const q of [line[0], line.at(-1)]) {
        const t = side.closestPointToPointParameter(q, true);
        const d = side.at(t, new V()).distanceTo(q);
        if (d < best.d)
          best = { d, t: params[i] + t * (params[i + 1] - params[i]) };
      }
    });
    return best.t;
  };
  const params = [
    ...new Set(
      [
        ...rings.filter((r) => r.length > 2).flatMap((r) => resample(r).params),
        ...(rings[0].length > 2 ? guides.map(contact) : []),
      ].map((t) => +t.toFixed(7)),
    ),
  ]
    .sort((a, b) => a - b)
    .filter((t) => t < 1 - 1e-6);
  const grid = rings.map((r) => {
    if (r.length < 3) return params.map(() => r[0].clone());
    const s = resample(r);
    return params.map((t) => s.at(t));
  });
  if (endScale !== 1)
    grid.at(-1).forEach((p) =>
      p.sub(centers.at(-1)).multiplyScalar(endScale).add(centers.at(-1)),
    );
  const count = sections.length,
    spans = closed ? count : count - 1;
  const gaps = Array.from({ length: spans }, (_, i) =>
    centers[i].distanceTo(centers[(i + 1) % count]),
  );
  const curved =
    startNormal || endNormal || count > 2 || twist || guides.length || closed;
  const steps = curved ? (count > 4 ? 14 : 24) : 1;
  const tangent = (i, j) => {
    const at = (k) => grid[(k + count) % count][j];
    const slope = (k) =>
      at(k + 1)
        .clone()
        .sub(at(k))
        .divideScalar(gaps[(k + spans) % spans]);
    if (!closed && i === 0)
      return startNormal
        ? normals[0].clone().multiplyScalar(startLength * axial(0))
        : count === 2
          ? null
          : slope(0).multiplyScalar(1.5).addScaledVector(mid(1, j), -0.5);
    if (!closed && i === count - 1)
      return endNormal
        ? normals.at(-1).clone().multiplyScalar(endLength * axial(spans - 1))
        : count === 2
          ? null
          : slope(i - 1)
              .multiplyScalar(1.5)
              .addScaledVector(mid(i - 1, j), -0.5);
    return mid(i, j);
  };
  const axial = (k) =>
    Math.abs(
      centers[(k + 1) % count].clone().sub(centers[k]).dot(normals[k]),
    ) / gaps[k];
  const mid = (i, j) => {
    const a = gaps[(i - 1 + spans) % spans],
      b = gaps[i % spans];
    const at = (k) => grid[(k + count) % count][j];
    const left = at(i).clone().sub(at(i - 1)).divideScalar(a);
    const right = at(i + 1).clone().sub(at(i)).divideScalar(b);
    return left.multiplyScalar(b).addScaledVector(right, a).divideScalar(a + b);
  };
  const levels = [];
  for (let k = 0; k < spans; k++) {
    const last = (k + 1) % count,
      h = gaps[k];
    const tangents = params.map((_, j) => {
      const chord = grid[last][j].clone().sub(grid[k][j]).divideScalar(h);
      const a = tangent(k, j),
        b = tangent(last, j);
      const other = (m) =>
        chord.clone().multiplyScalar(1.5).addScaledVector(m, -0.5);
      return [a || (b ? other(b) : chord), b || (a ? other(a) : chord)];
    });
    for (let s = k ? 1 : 0; s <= steps; s++) {
      const t = s / steps;
      const a = 2 * t ** 3 - 3 * t ** 2 + 1,
        b = t ** 3 - 2 * t ** 2 + t,
        c = 3 * t ** 2 - 2 * t ** 3,
        d = t ** 3 - t ** 2;
      levels.push(
        params.map((_, j) =>
          new V()
            .addScaledVector(grid[k][j], a)
            .addScaledVector(tangents[j][0], b * h)
            .addScaledVector(grid[last][j], c)
            .addScaledVector(tangents[j][1], d * h),
        ),
      );
    }
  }
  if (guides.length) followGuides(levels, guides, closed);
  if (twist)
    levels.forEach((ring, i) => {
      const c = center(ring);
      const axis = normals[0]
        .clone()
        .lerp(normals.at(-1), i / (levels.length - 1))
        .normalize();
      for (const p of ring)
        p.sub(c)
          .applyAxisAngle(axis, rad(twist) * (i / (levels.length - 1)))
          .add(c);
    });
  const out = [];
  for (let i = 1; i < levels.length; i++) bridge(out, levels[i - 1], levels[i]);
  if (!closed)
    for (const [i, reverse] of [
      [0, true],
      [levels.length - 1, false],
    ]) {
      const ring = levels[i],
        source = sections[i ? count - 1 : 0];
      if (source.points.length < 3) continue;
      const n = normals[i ? count - 1 : 0];
      const u = (Math.abs(n.y) > 0.9 ? new V(1, 0, 0) : new V(0, 1, 0))
          .cross(n)
          .normalize(),
        w = n.clone().cross(u);
      const flat = ring.map((p) => new P(p.dot(u), p.dot(w)));
      for (const f of T.ShapeUtils.triangulateShape(flat, [])) {
        if (reverse) f.reverse();
        out.push(...f.map((j) => ring[j]));
      }
    }
  return solid(out);
}

// Pull the skin onto each guide. The pull fades to nothing at the next guide.
function followGuides(levels, guides, closed) {
  need(!closed, "Guide curves need an open loft.");
  const n = levels[0].length,
    top = levels.length - 1;
  const nearest = (line, p) => {
    let best, at = 0, far = Infinity, sum = 0;
    for (let i = 1; i < line.length; i++) {
      const seg = new T.Line3(line[i - 1], line[i]);
      const t = seg.closestPointToPointParameter(p, true);
      const q = seg.at(t, new V());
      if (q.distanceTo(p) < far) {
        far = q.distanceTo(p);
        best = q;
        at = sum + t * seg.distance();
      }
      sum += seg.distance();
    }
    return { point: best, at, far };
  };
  const anchors = guides.map((raw) => {
    let line = raw;
    const close = (ring) => {
      let best = { d: Infinity };
      ring.forEach((p, j) => {
        const d = nearest(line, p).far;
        if (d < best.d) best = { d, j };
      });
      return best;
    };
    const a = close(levels[0]),
      b = close(levels[top]);
    const size = new T.Box3()
      .setFromPoints(levels[0])
      .getSize(new V())
      .length();
    need(
      a.d < size * 0.02 + 1e-3 && b.d < size * 0.02 + 1e-3,
      "Each guide curve must touch the first and last profile.",
    );
    const s = nearest(line, levels[0][a.j]).at,
      e = nearest(line, levels[top][b.j]).at;
    if (s > e) line = [...line].reverse();
    return { j: a.j, line };
  });
  anchors.sort((a, b) => a.j - b.j);
  need(
    new Set(anchors.map((a) => a.j)).size === anchors.length,
    "Guide curves must touch the profile at different points.",
  );
  levels.forEach((ring, i) => {
    if (!i || i === top) return;
    const pulls = anchors.map(({ j, line }) => {
      const begin = nearest(line, levels[0][j]),
        end = nearest(line, levels[top][j]);
      // Find where the guide crosses the same station between the profiles.
      const a = begin.point,
        axis = end.point.clone().sub(a);
      const t =
        ring[j].clone().sub(a).dot(axis) / Math.max(1e-9, axis.lengthSq());
      const goal = t * axis.lengthSq();
      for (let k = 1; k < line.length; k++) {
        const x = line[k - 1].clone().sub(a).dot(axis),
          y = line[k].clone().sub(a).dot(axis);
        if ((x - goal) * (y - goal) <= 1e-9 && Math.abs(x - y) > 1e-12)
          return line[k - 1]
            .clone()
            .lerp(line[k], (goal - x) / (y - x))
            .sub(ring[j]);
      }
      return nearest(line, ring[j]).point.sub(ring[j]);
    });
    const moved = ring.map((p, j) => {
      if (anchors.length === 1) {
        const w = 0.5 + 0.5 * Math.cos((2 * Math.PI * (j - anchors[0].j)) / n);
        return p.clone().addScaledVector(pulls[0], w);
      }
      let k = anchors.findIndex((a) => a.j > j);
      if (k < 0) k = 0;
      const prev = (k - 1 + anchors.length) % anchors.length;
      const span = (anchors[k].j - anchors[prev].j + n) % n || n;
      const t = ((j - anchors[prev].j + n) % n) / span;
      return p
        .clone()
        .addScaledVector(pulls[prev], 1 - t)
        .addScaledVector(pulls[k], t);
    });
    levels[i] = moved;
  });
}
