import * as T from "three";
import { Brush, Evaluator, SUBTRACTION, ADDITION } from "three-bvh-csg";
const tau = Math.PI * 2;
export const example = () => ({
  name: "Bearing Support",
  items: [
    {
      type: "Base",
      name: "Base-Extrude1",
      width: 160,
      length: 92,
      height: 12,
      hole: 6,
    },
    {
      type: "Upright",
      name: "Boss-Extrude1",
      radius: 39,
      bore: 21,
      height: 65,
      depth: 34,
    },
    ...[-1, 1].map((side, i) => ({
      type: "Rib",
      name: "Rib" + (i + 1),
      side,
      width: 10,
      height: 48,
    })),
    { type: "Hub", name: "Boss-Extrude2", radius: 32, bore: 21, length: 52 },
    {
      type: "Bearing",
      name: "Bushing",
      radius: 21,
      bore: 16,
      length: 54,
      color: "#b9c4d1",
    },
  ],
});
function hole(s, x, y, r) {
  let p = new T.Path();
  p.absarc(x, y, r, 0, tau, true);
  s.holes.push(p);
}
function extrude(s, d, b = 0) {
  return new T.ExtrudeGeometry(s, {
    depth: d - 2 * b,
    bevelEnabled: !!b,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 48,
  }).translate(0, 0, b);
}
function shape(f) {
  let s = new T.Shape(),
    g;
  const { width: w, height: h, radius: r, length: l, depth: d } = f;
  switch (f.type) {
    case "Base": {
      let x = w / 2,
        y = l / 2,
        a = 10;
      s.moveTo(-x + a, -y);
      s.lineTo(x - a, -y);
      s.absarc(x - a, -y + a, a, -tau / 4, 0);
      s.lineTo(x, y - a);
      s.absarc(x - a, y - a, a, 0, tau / 4);
      s.lineTo(-x + a, y);
      s.absarc(-x + a, y - a, a, tau / 4, tau / 2);
      s.lineTo(-x, -y + a);
      s.absarc(-x + a, -y + a, a, tau / 2, tau * 0.75);
      for (let i of [-1, 1])
        for (let j of [-1, 1]) hole(s, i * (x - 15), j * (y - 15), f.hole);
      return extrude(s, h, 0.8).rotateX(-tau / 4);
    }
    case "Upright":
      s.moveTo(-r, 12);
      s.lineTo(r, 12);
      s.lineTo(r, h);
      s.absarc(0, h, r, 0, tau / 2);
      s.closePath();
      hole(s, 0, h, f.bore);
      return extrude(s, d, 0.7).translate(0, 0, -d / 2);
    case "Rib":
      s.moveTo(38, 12);
      s.lineTo(71, 12);
      s.lineTo(38, 12 + h);
      s.closePath();
      return extrude(s, w, 0.6)
        .translate(0, 0, -w / 2)
        .rotateY(f.side === 1 ? 0 : Math.PI);
    case "Bearing":
    case "Hub":
      s.absarc(0, 0, r, 0, tau);
      hole(s, 0, 0, f.bore);
      return extrude(s, l, 0.45).translate(0, 65, -l / 2);
    case "Block":
      return new T.BoxGeometry(w, h, d);
    case "Cylinder":
      return new T.CylinderGeometry(r, r, h, 96);
    case "Sphere":
      return new T.SphereGeometry(r, 48, 32);
    case "Sketch": {
      let pts = f.points.map((p) => new T.Vector3(...p, 0));
      if (f.kind === "Circle") s.absarc(pts[0].x, pts[0].y, r, 0, tau);
      else s.setFromPoints(pts);
      if (f.revolve) {
        const profile = s
          .getPoints(48)
          .map((p) => new T.Vector2(p.x - f.axisX, p.y));
        if (T.ShapeUtils.isClockWise(profile)) profile.reverse();
        profile.push(profile[0].clone());
        return new T.LatheGeometry(profile, 96).translate(f.axisX, 0, 0);
      }
      if (!d)
        return new T.BufferGeometry().setFromPoints(
          f.kind === "Circle"
            ? s.getPoints(72)
            : f.closed
              ? [...pts, pts[0]]
              : pts,
        );
      return extrude(s, d);
    }
  }
}
export function geometry(f) {
  let g = shape(f);
  if (f.plane === "Top") g.rotateX(-tau / 4);
  if (f.plane === "Right") g.rotateY(tau / 4);
  g.rotateX(((f.rx || 0) * tau) / 360)
    .rotateY(((f.ry || 0) * tau) / 360)
    .rotateZ(((f.rz || 0) * tau) / 360)
    .translate(f.x || 0, f.y || 0, f.z || 0);
  if (f.ops?.length) {
    const ev = new Evaluator();
    ev.useGroups = false;
    for (const op of f.ops) {
      const a = new Brush(g),
        b = new Brush(geometry(op.item));
      g = ev.evaluate(a, b, op.cut ? SUBTRACTION : ADDITION).geometry;
    }
  }
  if (f.flip != null) {
    let a = [1, 1, 1];
    a[f.flip] = -1;
    g.scale(...a);
  }
  return g;
}
