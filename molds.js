import * as T from "three";
import { Brush, Evaluator, SUBTRACTION } from "three-bvh-csg";
import { sliceMesh } from "./section";
import { triangles, meshOf } from "./surfaces";

const V = T.Vector3;
export function moldSection(g, f) {
  const bounds = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const center = bounds.getCenter(new V());
  const axis = new V().setComponent(f.axis, 1);
  const pivot = center.addScaledVector(axis, f.offset);
  const frame = new T.Matrix4()
    .makeRotationFromQuaternion(
      new T.Quaternion().setFromUnitVectors(new V(0, 0, 1), axis),
    )
    .setPosition(pivot);
  const { outlines, loops } = sliceMesh(new T.Mesh(g), frame);
  if (!loops.length)
    throw Error("Move the parting plane inside a closed solid.");
  return { frame, outlines, loops };
}

export function moldGeometry(f, build) {
  const g = build(f.source);
  if (f.command === "Parting Surfaces") {
    const { frame, loops } = moldSection(g, f);
    const paths = loops.filter((l) => l.depth === 0).map((l) => l.loop);
    const box = new T.Box2()
      .setFromPoints(paths.flat())
      .expandByScalar(f.margin);
    const { min, max } = box,
      s = new T.Shape();
    s.moveTo(min.x, min.y);
    s.lineTo(max.x, min.y);
    s.lineTo(max.x, max.y);
    s.lineTo(min.x, max.y);
    s.closePath();
    s.holes = paths.map((path) => new T.Path(path));
    return new T.ShapeGeometry(s).applyMatrix4(frame);
  }
  const bounds = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const center = bounds.getCenter(new V());
  const k = 1 + f.shrink / 100;
  g.translate(-center.x, -center.y, -center.z)
    .scale(k, k, k)
    .translate(center.x, center.y, center.z);
  if (f.command === "Scale") return g;
  const box = new T.Box3().setFromBufferAttribute(g.attributes.position);
  const split =
    f.command === "Tooling Split" ? center.getComponent(f.axis) + f.offset : 0;
  if (
    f.command === "Tooling Split" &&
    (split <= box.min.getComponent(f.axis) ||
      split >= box.max.getComponent(f.axis))
  )
    throw Error("The split must intersect the part.");
  box.expandByScalar(f.margin);
  if (f.command === "Tooling Split")
    (f.upper ? box.min : box.max).setComponent(f.axis, split);
  const size = box.getSize(new V()),
    mid = box.getCenter(new V());
  const stock = f.stock
    ? build(f.stock)
    : new T.BoxGeometry(...size.toArray()).translate(...mid.toArray());
  if (
    f.stock &&
    !new T.Box3()
      .setFromBufferAttribute(stock.attributes.position)
      .intersectsBox(new T.Box3().setFromBufferAttribute(g.attributes.position))
  )
    throw Error("The part and mold block do not intersect.");
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;
  const result = ev.evaluate(
    new Brush(stock),
    new Brush(g),
    SUBTRACTION,
  ).geometry;
  if (!result.attributes.position.count)
    throw Error("No stock remains after subtraction.");
  if (f.command === "Tooling Split" && f.gap) {
    const shift = new V().setComponent(
      f.axis,
      ((f.upper ? 1 : -1) * f.gap) / 2,
    );
    result.translate(...shift.toArray());
  }
  return result;
}

// Display-only inspection. Keep the part's material, face IDs and export
// geometry untouched, including when the inspection is saved and reopened.
export function inspection(g, f) {
  if (f.command === "Parting Lines") {
    const { frame, outlines, loops } = moldSection(g, f);
    const geom = new T.BufferGeometry()
      .setAttribute("position", new T.Float32BufferAttribute(outlines, 3))
      .applyMatrix4(frame);
    const lines = new T.LineSegments(
      geom,
      new T.LineBasicMaterial({
        color: 0xff5600,
        depthTest: false,
        depthWrite: false,
      }),
    );
    lines.renderOrder = 5;
    return { overlay: lines, summary: loops.length + " closed contour(s)" };
  }
  const pts = triangles(g),
    colors = [],
    totals = [0, 0, 0];
  const palette = [0x29ac55, 0xea5348, 0xf8cc35].map((c) => new T.Color(c));
  const normal = new V();
  const limit = Math.sin(T.MathUtils.degToRad(f.angle));
  for (let i = 0; i < pts.length; i += 3) {
    const tri = new T.Triangle(pts[i], pts[i + 1], pts[i + 2]);
    const dot =
      tri.getNormal(normal).getComponent(f.axis) * (f.reverse ? -1 : 1);
    const idx = dot > limit ? 0 : dot < -limit ? 1 : 2;
    totals[idx] += tri.getArea();
    for (let j = 0; j < 3; j++) colors.push(...palette[idx].toArray());
  }
  const geom = meshOf(pts);
  geom.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  const overlay = new T.Mesh(
    geom,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const area = totals.reduce((a, b) => a + b, 0);
  return {
    overlay,
    summary: totals
      .map(
        (t, i) =>
          ["Positive", "Negative", "Needs draft"][i] +
          " " +
          ((t * 100) / area).toFixed(1) +
          "%",
      )
      .join(" · "),
  };
}
