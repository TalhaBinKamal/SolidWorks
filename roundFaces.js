import { Box3, Vector3 } from "three";

// A regular polygon is not necessarily a circle. Only look for the sample
// counts produced by round features, and check the actual feature dimensions.
export function roundIntent(item, repair = false) {
  const radii = [],
    slots = [];
  let turned = false;
  function visit(f) {
    if (!f) return;
    if (f.type === "Member" && (f.section === 1 || f.section === 6)) {
      radii.push(f.width / 2);
      if (f.section === 1) radii.push(f.width / 2 - f.wall);
    }
    if (f.type === "EndCap" && f.round) radii.push(f.width / 2);
    if (f.type === "SheetMetal" && f.profile) visit(f.profile);
    if (f.type === "Sketch") {
      for (const e of f.entities || []) {
        if (e.kind === "circle") radii.push(e.r);
        if (e.kind === "slot") slots.push(e.r);
      }
      if (f.revolve) turned = true;
    }
    if (
      [
        "Base",
        "Hub",
        "Bearing",
        "Flange",
        "HexNut",
        "Upright",
        "Cylinder",
      ].includes(f.type)
    )
      radii.push(f.radius, f.bore, f.hole, f.radiusBottom, f.radiusTop);
    for (const op of f.ops || []) visit(op.item);
  }
  visit(item);
  return {
    radii: radii.filter((r) => r > 0 && Number.isFinite(r)),
    slots,
    turned,
    repair,
    sphere:
      item?.type === "Sphere" && !item.ops?.length && !item.shell
        ? item.radius
        : null,
  };
}

const tau = Math.PI * 2;
const sideKey = (a, b) => (a < b ? a + ":" + b : b + ":" + a);
const next = (ring, i) => ring[(i + 1) % ring.length];

// CSG splits a chord where the tool meets the triangulated stock. Retain
// its true corners, ignoring only intermediate collinear split points.
function corners(ring, points, tol) {
  const result = ring.map((i) => points[i]);
  for (let i = result.length - 1; i >= 0 && result.length >= 3; i--) {
    const a = result.at(i - 1),
      axis = next(result, i).clone().sub(a).normalize();
    const d = result[i].clone().sub(a);
    if (d.addScaledVector(axis, -axis.dot(d)).length() <= tol)
      result.splice(i, 1);
  }
  return result;
}

function circleLoop(face, ring, points, tol) {
  if (ring.length < 72) return;
  const samples = corners(ring, points, tol);
  const n = samples.length;
  if (n !== 72 && n !== 96) return;
  const center = new Vector3();
  for (const p of samples) center.add(p);
  center.divideScalar(n);
  const radius = samples.reduce((sum, p) => sum + p.distanceTo(center), 0) / n;
  const x = samples[0].clone().sub(center).normalize();
  const axis = face.normal.clone().normalize();
  x.projectOnPlane(axis).normalize();
  const y = axis.clone().cross(x).normalize();
  if (y.dot(samples[1].clone().sub(center)) < 0) {
    y.negate();
    axis.negate();
  }
  for (let i = 0; i < n; i++) {
    const t = (tau * i) / n;
    const expected = center
      .clone()
      .addScaledVector(x, radius * Math.cos(t))
      .addScaledVector(y, radius * Math.sin(t));
    if (samples[i].distanceTo(expected) > tol * 2) return;
  }
  return { face, ring, center, radius, axis, x, n };
}

function snapRadius(r, intent, tol) {
  return (
    intent.radii.find((v) => Math.abs(v - r) < tol * 2) ??
    Math.round(r * 1e6) / 1e6
  );
}

// Recover the axial section of a complete wall. Distance to the chord
// (rather than to the true circle) lets us check every intermediate vertex,
// including new vertices introduced by boolean operations.
function wallProfile(a, b, patch, points, intent, tol) {
  if (a.n !== b.n || a.axis.dot(b.axis) > -1 + 1e-9) return;
  const axis = a.axis.clone();
  const delta = b.center.clone().sub(a.center);
  const height = Math.abs(axis.dot(delta));
  if (height < tol || axis.clone().cross(delta).length() > tol) return;
  const inside = axis.dot(delta) > 0;
  if (!inside) axis.negate();
  const y = axis.clone().cross(a.x).normalize();
  const pitch = tau / a.n,
    cos = Math.cos(pitch / 2);
  const samples = new Map();
  for (const face of patch) {
    if (face.rings.length !== 1) return;
    const ring = face.rings[0];
    const mid = new Vector3();
    for (const i of ring) mid.add(points[i]);
    mid.divideScalar(ring.length).sub(a.center);
    const t =
      (Math.floor(Math.atan2(mid.dot(y), mid.dot(a.x)) / pitch) + 0.5) * pitch;
    const radial = a.x
      .clone()
      .multiplyScalar(Math.cos(t))
      .addScaledVector(y, Math.sin(t));
    if (face.normal.dot(radial) < 0 !== inside) return;
    for (const i of ring) {
      const p = points[i].clone().sub(a.center);
      const h = p.dot(axis),
        r = p.dot(radial) / cos;
      if (h < -tol || h > height + tol || r <= 0) return;
      // A wall polygon cannot span more than one side of the profile.
      if (p.addScaledVector(axis, -h).length() > r + tol) return;
      if (samples.has(i) && Math.abs(samples.get(i).r - r) > tol) return;
      samples.set(i, { h, r });
    }
  }
  const levels = [];
  for (const { h, r } of [...samples.values()].sort((p, q) => p.h - q.h)) {
    const last = levels.at(-1);
    if (!last || h - last.h > tol) levels.push({ h, r });
    else if (Math.abs(last.r - r) > tol * 2) return;
  }
  if (levels.length < 2 || levels.length > 16) return;
  if (
    Math.abs(a.radius - levels[0].r) > tol * 2 ||
    Math.abs(b.radius - levels.at(-1).r) > tol * 2
  )
    return;
  if (
    !intent.repair &&
    !intent.turned &&
    !levels.some((l) => intent.radii.some((r) => Math.abs(r - l.r) < 2 * tol))
  )
    return;
  // Equal radii must be identical in both rim records and the cylinder.
  levels[0] = { h: 0, r: a.radius };
  levels[levels.length - 1] = { h: height, r: b.radius };
  const profile = [];
  for (const level of levels) {
    const last = profile.at(-1);
    if (last && Math.abs(level.r - last.r) < tol) level.r = last.r;
    if (profile.length >= 2) {
      const prev = profile.at(-2);
      const expected =
        prev.r + ((level.r - prev.r) * (last.h - prev.h)) / (level.h - prev.h);
      if (Math.abs(last.r - expected) < tol) profile.pop();
    }
    profile.push(level);
  }
  // No edge may cross a change of slope (e.g. the end of a countersink).
  for (const face of patch) {
    const hs = face.rings[0].map((i) => samples.get(i).h);
    if (
      profile.some(
        (p) => p.h > Math.min(...hs) + tol && p.h < Math.max(...hs) - tol,
      )
    )
      return;
  }
  const circles = profile.map(({ h, r }) => ({
    center: a.center.clone().addScaledVector(axis, h),
    axis,
    radius: snapRadius(r, intent, tol),
    x: a.x,
  }));
  const faces = [];
  for (let i = 1; i < circles.length; i++) {
    const low = circles[i - 1],
      high = circles[i];
    const rise = high.radius - low.radius;
    const angle = Math.atan2(Math.abs(rise), profile[i].h - profile[i - 1].h);
    const surface = {
      ...(rise < 0 ? high : low),
      axis: rise < 0 ? axis.clone().negate() : axis,
      kind: rise === 0 ? "cylinder" : "cone",
      angle,
    };
    faces.push({
      surface,
      reverse: inside,
      rings: [
        { circle: low, positive: !inside },
        { circle: high, positive: inside },
      ],
    });
  }
  a.face.rings[a.face.rings.indexOf(a.ring)] = {
    circle: circles[0],
    positive: inside,
  };
  b.face.rings[b.face.rings.indexOf(b.ring)] = {
    circle: circles.at(-1),
    positive: !inside,
  };
  return faces;
}

// Straight slots in the sketcher use two 96-segment semicircles. Check
// every point against both arcs and require two tangent connecting lines.
function slotLoop(face, ring, points, tol, intent) {
  if (ring.length < 194 || (!intent.repair && !intent.slots?.length)) return;
  const pts = corners(ring, points, tol);
  if (pts.length !== 194) return;
  const pitch = Math.PI / 96;
  const lengths = pts.map((p, i) => p.distanceTo(next(pts, i)));
  const chord = lengths.slice().sort((a, b) => a - b)[97];
  const first = lengths.findIndex((len) => Math.abs(len - chord) > tol * 2);
  if (first < 0) return;
  const sample = (i) => pts[(first + 1 + i) % 194];
  const centers = [0, 97].map((i) =>
    sample(i)
      .clone()
      .lerp(sample(i + 96), 0.5),
  );
  const long = centers[0].clone().sub(centers[1]).normalize();
  const small = sample(0).clone().sub(centers[0]);
  const radius = small.length();
  if (!intent.repair && !intent.slots.some((r) => Math.abs(r - radius) < tol))
    return;
  if (Math.abs(small.dot(long)) > tol) return;
  const axis = small.clone().cross(long).normalize();
  if (Math.abs(axis.dot(face.normal)) < 1 - 1e-9) return;
  for (let i = 0; i < 194; i++) {
    const t = (i % 97) * pitch;
    const sign = i < 97 ? 1 : -1;
    const expected = centers[i < 97 ? 0 : 1]
      .clone()
      .addScaledVector(small, sign * Math.cos(t))
      .addScaledVector(long, sign * radius * Math.sin(t));
    if (expected.distanceTo(sample(i)) > tol * 2) return;
  }
  const ids = [0, 96, 97, 193].map((i) =>
    ring.find((id) => points[id] === sample(i)),
  );
  return { face, ring, ids, axis, radius };
}

function slotWalls(a, b, patch, points, tol) {
  if (a.axis.dot(b.axis) > -1 + 1e-9 || Math.abs(a.radius - b.radius) > tol)
    return;
  const p = points[a.ids[0]];
  const height = points[b.ids[0]].clone().sub(p).dot(a.axis);
  if (Math.abs(height) < tol) return;
  const shift = a.axis.clone().multiplyScalar(height);
  const end = a.ids.map((id) => {
    const q = points[id].clone().add(shift);
    return b.ids.find((i) => points[i].distanceTo(q) < tol * 2);
  });
  if (new Set(end).size !== 4 || end.includes(undefined)) return;
  // Reject intersecting cuts and partial walls. Every original side must
  // bridge the two corresponding cap profiles.
  const bases = new Set(a.ring),
    tops = new Set(b.ring);
  for (const face of patch) {
    if (face.rings.length !== 1) return;
    const r = face.rings[0];
    if (
      !r.some((i) => bases.has(i)) ||
      !r.some((i) => tops.has(i)) ||
      !r.every((i) => bases.has(i) || tops.has(i))
    )
      return;
  }
  const walls = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const ring = [a.ids[j], a.ids[i], end[i], end[j]];
    if (i % 2) {
      const normal = points[ring[1]]
        .clone()
        .sub(points[ring[0]])
        .cross(shift)
        .normalize();
      walls.push({ normal, rings: [ring] });
    } else {
      const center = points[a.ids[i]].clone().lerp(points[a.ids[j]], 0.5);
      const x = points[a.ids[i]].clone().sub(center).normalize();
      const radius = points[a.ids[i]].distanceTo(center);
      const wall = {
        rings: [ring],
        reverse: height > 0,
        surface: {
          kind: "cylinder",
          center,
          radius,
          axis: a.axis,
          x: x.clone().cross(a.axis).normalize(),
        },
      };
      const startArc = { center, radius, x, axis: a.axis, start: a.ids[i] };
      const endArc = {
        ...startArc,
        center: center.clone().add(shift),
        start: end[i],
      };
      for (const [cap, key, arc] of [
        [a, sideKey(a.ids[i], a.ids[j]), startArc],
        [b, sideKey(end[i], end[j]), endArc],
      ]) {
        (cap.face.arcs ??= new Map()).set(key, arc);
        (wall.arcs ??= new Map()).set(key, arc);
      }
      walls.push(wall);
    }
  }
  a.face.rings[a.face.rings.indexOf(a.ring)] = a.ids;
  b.face.rings[b.face.rings.indexOf(b.ring)] = end.reverse();
  return walls;
}

export function restoreRounds(faces, points, intent) {
  if (!intent) return faces;
  const tol = Math.max(
    1e-5,
    points.reduce((m, p) => Math.max(m, p.length()), 0) * 2e-7,
  );
  if (intent.sphere) {
    const center = new Box3().setFromPoints(points).getCenter(new Vector3());
    if (
      points.every((p) => Math.abs(p.distanceTo(center) - intent.sphere) < tol)
    )
      return [
        {
          surface: {
            kind: "sphere",
            center,
            radius: intent.sphere,
            axis: new Vector3(0, 0, 1),
            x: new Vector3(1, 0, 0),
          },
          rings: [],
        },
      ];
  }
  if (
    !intent.radii.length &&
    !intent.slots?.length &&
    !intent.turned &&
    !intent.repair
  )
    return faces;
  const caps = new Set(),
    boundaries = new Map();
  for (const face of faces)
    for (const ring of face.rings) {
      // Bound simplification work for heavily fragmented imported contours.
      if (ring.length > 4096) continue;
      const loop =
        circleLoop(face, ring, points, tol) ||
        slotLoop(face, ring, points, tol, intent);
      if (!loop) continue;
      caps.add(face);
      ring.forEach((a, i) => boundaries.set(sideKey(a, next(ring, i)), loop));
    }
  if (!caps.size) return faces;
  const neighbors = new Map(),
    edges = new Map(),
    touches = new Map(),
    open = new Set();
  for (const face of faces) {
    if (caps.has(face)) continue;
    neighbors.set(face, []);
    touches.set(face, []);
    for (const ring of face.rings)
      ring.forEach((a, i) => {
        const key = sideKey(a, next(ring, i));
        if (boundaries.has(key)) touches.get(face).push(boundaries.get(key));
        const other = edges.get(key);
        if (other) {
          neighbors.get(face).push(other);
          neighbors.get(other).push(face);
          edges.delete(key);
        } else edges.set(key, face);
      });
  }
  for (const [key, face] of edges) if (!boundaries.has(key)) open.add(face);
  const visited = new Set(),
    result = [...caps];
  for (const seed of neighbors.keys()) {
    if (visited.has(seed)) continue;
    const patch = new Set([seed]),
      loops = new Map();
    for (const face of patch) {
      visited.add(face);
      for (const loop of touches.get(face))
        loops.set(loop, (loops.get(loop) || 0) + 1);
      for (const other of neighbors.get(face)) patch.add(other);
    }
    let wall;
    if (
      loops.size === 2 &&
      ![...patch].some((f) => open.has(f)) &&
      [...loops].every(([loop, n]) => n === loop.ring.length)
    ) {
      const [a, b] = loops.keys();
      if (a.ids && b.ids) wall = slotWalls(a, b, patch, points, tol);
      else if (!a.ids && !b.ids)
        wall = wallProfile(a, b, patch, points, intent, tol);
    }
    for (const face of wall || patch) result.push(face);
  }
  if (result.some((f) => f.surface)) alignCaps(result, points, tol);
  return result;
}

// On a rotated part, rounding triangle coordinates can leave a cap microns
// away from its circle. Make planar trim vertices lie on the intersection
// of their supporting planes, within the original welding tolerance.
function alignCaps(faces, points, tol) {
  const constraints = new Map();
  for (const face of faces) {
    if (face.surface) continue;
    const circle = face.rings.find((r) => r.circle)?.circle;
    if (circle) {
      face.normal = circle.axis
        .clone()
        .multiplyScalar(face.normal.dot(circle.axis) > 0 ? 1 : -1);
    }
    const n = face.normal;
    const d = n.dot(circle?.center ?? points[face.rings[0][0]]);
    for (const ring of face.rings) {
      if (ring.circle) continue;
      for (const id of ring) {
        if (!constraints.has(id)) constraints.set(id, []);
        constraints.get(id).push({ n, d });
      }
    }
  }
  for (const [id, planes] of constraints) {
    if (planes.length !== 3) continue;
    const [a, b, c] = planes;
    const bc = b.n.clone().cross(c.n);
    const det = a.n.dot(bc);
    if (Math.abs(det) < 1e-6) continue;
    const p = bc
      .multiplyScalar(a.d)
      .addScaledVector(c.n.clone().cross(a.n), b.d)
      .addScaledVector(a.n.clone().cross(b.n), c.d)
      .divideScalar(det);
    if (p.distanceTo(points[id]) < tol) points[id].copy(p);
  }
}
