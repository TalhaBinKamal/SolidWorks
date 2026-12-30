import * as T from "three";

const V = T.Vector3;
const radians = T.MathUtils.degToRad;
export const newPlane = (ref = 0) => ({
  ref,
  offset: 0,
  flip: false,
  tilt: 0,
  turn: 0,
  color: "#779fda",
});
export function initialOffset(box, ref) {
  const axis = [2, 1, 0][ref];
  if (box.isEmpty() || axis == null) return 0;
  const lo = box.min.getComponent(axis),
    hi = box.max.getComponent(axis);
  return lo >= -1e-5 || hi <= 1e-5 ? Number(((lo + hi) / 2).toFixed(5)) : 0;
}
export function newSection() {
  return {
    active: false,
    planes: [newPlane()],
    caps: true,
    keepColor: false,
    zonal: false,
    excluded: [],
  };
}

// Offset is measured along the reference normal. Rotations pass through
// the projected center of the part so an angled cut stays near the model.
export function planeFrame(spec, center) {
  const frame = new T.Matrix4();
  if (spec.ref === 1) frame.makeRotationX(-Math.PI / 2);
  if (spec.ref === 2) frame.makeRotationY(Math.PI / 2);
  if (spec.ref === 3 && spec.face) frame.fromArray(spec.face);
  const axis = new V().setFromMatrixColumn(frame, 2);
  const zero = new V().setFromMatrixPosition(frame);
  const pivot = center
    .clone()
    .addScaledVector(axis, axis.dot(zero.clone().sub(center)) + spec.offset);
  frame
    .multiply(new T.Matrix4().makeRotationX(radians(spec.tilt)))
    .multiply(new T.Matrix4().makeRotationY(radians(spec.turn)))
    .setPosition(pivot);
  const normal = new V()
    .setFromMatrixColumn(frame, 2)
    .multiplyScalar(spec.flip ? 1 : -1);
  return {
    axis,
    pivot,
    frame,
    plane: new T.Plane().setFromNormalAndCoplanarPoint(normal, pivot),
  };
}

function contains(poly, p) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

// Intersect triangles without touching the source mesh. A consistent
// half-open rule handles vertices lying on a plane and shared edges.
export function sliceMesh(mesh, frame) {
  const g = mesh.geometry,
    p = g.attributes.position;
  const local = frame.clone().invert().multiply(mesh.matrixWorld);
  const coords = Array.from({ length: p.count }, (_, i) =>
    new V().fromBufferAttribute(p, i).applyMatrix4(local),
  );
  const nodes = new Map(),
    segments = new Set(),
    outlines = [];
  const node = (a, b) => {
    const t = a.z / (a.z - b.z),
      x = a.x + t * (b.x - a.x),
      y = a.y + t * (b.y - a.y);
    // Adjacent strips may round to opposite sides of a grid boundary.
    const eps = 1e-5,
      ix = Math.floor(x / eps),
      iy = Math.floor(y / eps);
    for (let u = -1; u <= 1; u++) {
      for (let v = -1; v <= 1; v++) {
        const match = nodes.get(ix + u + ":" + (iy + v));
        if (
          match &&
          Math.abs(match.pt.x - x) <= eps &&
          Math.abs(match.pt.y - y) <= eps
        )
          return match;
      }
    }
    const result = { pt: new T.Vector2(x, y), links: new Map() };
    nodes.set(ix + ":" + iy, result);
    return result;
  };
  const count = g.index?.count ?? p.count;
  const at = (i) => coords[g.index ? g.index.getX(i) : i];
  for (let i = 0; i < count; i += 3) {
    const a = at(i),
      b = at(i + 1),
      c = at(i + 2);
    const side = a.z >= -1e-8;
    if (b.z >= -1e-8 === side && c.z >= -1e-8 === side) continue;
    const points = [];
    for (const [s, t] of [
      [a, b],
      [b, c],
      [c, a],
    ])
      if (s.z >= -1e-8 !== t.z >= -1e-8) points.push(node(s, t));
    const [u, v] = points;
    if (u === v) continue;
    // Two triangles touching at a tangent edge contribute no boundary.
    if (u.links.has(v)) {
      segments.delete(u.links.get(v));
      u.links.delete(v);
      v.links.delete(u);
    } else {
      const e = { u, v };
      u.links.set(v, e);
      v.links.set(u, e);
      segments.add(e);
    }
  }
  const xyz = (v) => [v.pt.x, v.pt.y, 0];
  for (const { u, v } of segments) outlines.push(...xyz(u), ...xyz(v));
  const loops = [];
  for (const first of segments) {
    let next = first.u,
      edge = first;
    const loop = [];
    while (edge) {
      loop.push(next.pt);
      segments.delete(edge);
      next = edge.u === next ? edge.v : edge.u;
      if (next === first.u) break;
      edge = [...next.links.values()].find((e) => segments.has(e));
    }
    if (next === first.u && loop.length >= 3) {
      const area = Math.abs(T.ShapeUtils.area(loop));
      if (area > 1e-8) loops.push({ loop, area, holes: [], depth: 0 });
    }
  }
  // Odd nesting is a void. Even nesting (e.g. a shaft inside a bore)
  // starts another region. Earcut triangulates the rings together.
  loops.sort((a, b) => b.area - a.area);
  for (let i = 0; i < loops.length; i++) {
    const current = loops[i];
    for (let j = i - 1; j >= 0; j--) {
      const parent = loops[j];
      if (!contains(parent.loop, current.loop[0])) continue;
      current.depth = parent.depth + 1;
      if (current.depth % 2) parent.holes.push(current.loop);
      break;
    }
  }
  const triangles = [];
  for (const { loop, depth, holes } of loops) {
    if (depth % 2) continue;
    const faces = T.ShapeUtils.triangulateShape(loop, holes);
    const pts = loop.concat(...holes);
    for (const face of faces)
      for (const i of face) triangles.push(pts[i].x, pts[i].y, 0);
  }
  return { triangles, outlines, loops };
}

// Where two cut faces meet, sort their boundary crossings along the
// intersection line. Alternate solid and empty intervals to preserve bores.
function seams(outlines, frame, plane) {
  const local = plane.clone().applyMatrix4(frame.clone().invert());
  const axis = new V(-local.normal.y, local.normal.x, 0);
  if (axis.lengthSq() < 1e-12) return [];
  const points = [];
  for (let i = 0; i < outlines.length; i += 6) {
    const a = new V().fromArray(outlines, i),
      b = new V().fromArray(outlines, i + 3);
    const da = local.distanceToPoint(a),
      db = local.distanceToPoint(b);
    if (da >= 0 !== db >= 0) points.push(a.lerp(b, da / (da - db)));
  }
  points.sort((a, b) => a.dot(axis) - b.dot(axis));
  if (points.length % 2) return [];
  return points.flatMap((p) => p.toArray());
}

function planarGeometry(values, frame) {
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(values, 3));
  return g.applyMatrix4(frame);
}
function dispose(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  group.clear();
}

export function createSectionLayer(scene, model) {
  const layers = new T.Group();
  scene.add(layers);
  let frames = [],
    openContours = false,
    state = newSection();
  function excluded(obj) {
    return state.excluded.includes(obj.userData.id);
  }
  const objectPlanes = new WeakMap();
  function planesFor(obj) {
    return excluded(obj)
      ? []
      : (objectPlanes.get(obj) ?? frames.map((f) => f.plane));
  }
  // A face coincident with the section can flicker as the GPU rounds
  // camera-space coordinates. For whole bodies on one side, move the GPU
  // plane clear of the body. Keep the exact plane for every actual cut.
  function classify(obj, plane) {
    const positions = obj.geometry?.attributes.position;
    if (!positions) return plane;
    const local = plane.clone().applyMatrix4(obj.matrixWorld.clone().invert());
    const pt = new V();
    let lo = Infinity,
      hi = -Infinity;
    const eps = 1e-5;
    for (let i = 0; i < positions.count; i++) {
      const d = local.distanceToPoint(pt.fromBufferAttribute(positions, i));
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
      if (lo < -eps && hi > eps) return plane;
    }
    const clear = plane.clone();
    clear.constant += lo >= -eps ? 1 : -1;
    return clear;
  }
  function visibleAt(hit) {
    const clips = planesFor(hit.object);
    return (
      !clips.length ||
      clips[state.zonal ? "some" : "every"](
        (p) => p.distanceToPoint(hit.point) >= -1e-6,
      )
    );
  }
  function update(next, editing = -1, showPlane = true) {
    state = next;
    openContours = false;
    dispose(layers);
    const box = new T.Box3().setFromObject(model),
      center = box.getCenter(new V());
    frames = state.active ? state.planes.map((s) => planeFrame(s, center)) : [];
    const zonal = state.zonal && frames.length > 1;
    for (const obj of model.children) {
      const clips = excluded(obj)
        ? []
        : frames.map(({ plane }) => classify(obj, plane));
      objectPlanes.set(obj, clips);
      obj.traverse((o) => {
        if (!o.material) return;
        const m = o.material;
        if (
          m.clippingPlanes?.length !== clips.length ||
          m.clipIntersection !== zonal
        )
          m.needsUpdate = true;
        m.clippingPlanes = clips;
        m.clipIntersection = zonal;
        m.clipShadows = true;
        if (m.isShaderMaterial) m.clipping = true;
      });
      if (!obj.isMesh || !clips.length) continue;
      frames.forEach(({ frame }, i) => {
        if (clips[i] !== frames[i].plane) return;
        const cut = sliceMesh(obj, frame);
        if (!cut.outlines.length) return;
        if (
          state.caps &&
          !obj.geometry.userData.surface &&
          cut.loops.reduce((n, ring) => n + ring.loop.length, 0) <
            cut.outlines.length / 6
        )
          openContours = true;
        const clippingPlanes = clips
          .filter((_, j) => i !== j)
          .map((p) => (zonal ? p.clone().negate() : p));
        const color =
          editing >= 0 || state.keepColor
            ? state.planes[i].color
            : (obj.userData.baseColor ?? obj.material.color);
        if (state.caps && cut.triangles.length) {
          const cap = new T.Mesh(
            planarGeometry(cut.triangles, frame),
            new T.MeshBasicMaterial({
              color,
              side: T.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: 1,
              polygonOffsetUnits: 1,
              clippingPlanes,
            }),
          );
          cap.userData.cap = true;
          layers.add(cap);
        }
        if (state.caps) {
          for (let j = i + 1; j < clips.length; j++) {
            const values = seams(cut.outlines, frame, clips[j]);
            if (!values.length) continue;
            const remaining = clippingPlanes.filter((_, k) => k !== j - 1);
            layers.add(
              new T.LineSegments(
                planarGeometry(values, frame),
                new T.LineBasicMaterial({
                  color: 0x253854,
                  clippingPlanes: remaining,
                }),
              ),
            );
          }
        }
        layers.add(
          new T.LineSegments(
            planarGeometry(cut.outlines, frame),
            new T.LineBasicMaterial({ color: 0x253854, clippingPlanes }),
          ),
        );
      });
    }
    if (frames[editing] && showPlane) {
      const side = Math.max(10, box.getSize(new V()).length() * 1.04);
      const g = new T.PlaneGeometry(side, side * 0.81);
      const plane = new T.Mesh(
        g,
        new T.MeshBasicMaterial({
          color: 0x83bbff,
          transparent: true,
          opacity: 0.12,
          side: T.DoubleSide,
          depthWrite: false,
        }),
      );
      plane.add(
        new T.LineSegments(
          new T.EdgesGeometry(g),
          new T.LineBasicMaterial({ color: 0x2266ac }),
        ),
      );
      plane.applyMatrix4(frames[editing].frame);
      layers.add(plane);
    }
    return frames[editing];
  }
  function capBefore(ray, distance) {
    if (!frames.length || !state.caps) return false;
    return ray
      .intersectObjects(
        layers.children.filter((o) => o.userData.cap),
        false,
      )
      .some(
        (h) =>
          h.distance < distance - 0.0001 &&
          h.object.material.clippingPlanes.every(
            (p) => p.distanceToPoint(h.point) >= 0,
          ),
      );
  }
  return {
    update,
    visibleAt,
    capBefore,
    planesFor,
    get openContours() {
      return openContours;
    },
  };
}
