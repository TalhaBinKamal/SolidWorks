import { Vector3 } from "three";
import { edgeKey, next, shells, TopologyError } from "../geometry/solidTopology.js";

// Both STEP protocols use the same oriented topology as XT. STEP additionally
// requires a coincident start/end vertex on a complete circular EDGE_CURVE.
export function* stepBodies(bodies, scale, add, real) {
  const refs = (ids) => ids.map((i) => "#" + i).join(",");
  const coords = (p, k = 1) =>
    p
      .toArray()
      .map((x) => real(x * k))
      .join(",");
  const point = (p) => add(`CARTESIAN_POINT('',(${coords(p, scale)}))`);
  const direction = (p) => add(`DIRECTION('',(${coords(p)}))`);
  const vertex = (id) => add(`VERTEX_POINT('',#${id})`);
  function placement({ center, axis, x }) {
    if (!x)
      x = (Math.abs(axis.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0))
        .cross(axis)
        .normalize();
    return add(
      `AXIS2_PLACEMENT_3D('',#${point(center)},#${direction(axis)},#${direction(x)})`,
    );
  }
  function curvedSurface(s) {
    const args = `'',#${placement(s)},${real(s.radius * scale)}`;
    if (s.kind === "sphere") return add(`SPHERICAL_SURFACE(${args})`);
    if (s.kind === "cone")
      return add(`CONICAL_SURFACE(${args},${real((s.angle * 180) / Math.PI)})`);
    return add(`CYLINDRICAL_SURFACE(${args})`);
  }
  for (const body of bodies) {
    let parts,
      closed = true;
    try {
      parts = shells(body);
    } catch (error) {
      // Retain STEP's support for open, imported surface meshes.
      if (!(error instanceof TopologyError)) throw error;
      closed = false;
      const points = body.vertices.map((v) => new Vector3(...v));
      const faces = body.triangles.map(([a, b, c]) => ({
        normal: points[b]
          .clone()
          .sub(points[a])
          .cross(points[c].clone().sub(points[a]))
          .normalize(),
        rings: [[a, b, c]],
      }));
      parts = [{ points, faces }];
    }
    for (const { points, faces } of parts) {
      const vertices = new Map(),
        edges = new Map();
      const getVertex = (i) => {
        if (!vertices.has(i)) {
          const p = point(points[i]);
          vertices.set(i, { p, v: vertex(p) });
        }
        return vertices.get(i);
      };
      const oriented = (id, positive) =>
        add(`ORIENTED_EDGE('',*,*,#${id},${positive ? ".T." : ".F."})`);
      function loopEdges(ring, arcs) {
        if (ring.circle) {
          const { circle, positive } = ring;
          if (!edges.has(circle)) {
            const curve = add(
              `CIRCLE('',#${placement(circle)},${real(circle.radius * scale)})`,
            );
            const v = vertex(
              point(
                circle.center.clone().addScaledVector(circle.x, circle.radius),
              ),
            );
            edges.set(circle, add(`EDGE_CURVE('',#${v},#${v},#${curve},.T.)`));
          }
          return [oriented(edges.get(circle), positive)];
        }
        return ring.map((a, i) => {
          const b = next(ring, i),
            key = edgeKey(a, b);
          if (!edges.has(key)) {
            const start = getVertex(a),
              end = getVertex(b);
            const arc = arcs?.get(key);
            if (arc) {
              const curve = add(
                `CIRCLE('',#${placement(arc)},${real(arc.radius * scale)})`,
              );
              const id = add(
                `EDGE_CURVE('',#${start.v},#${end.v},#${curve},${arc.start === a ? ".T." : ".F."})`,
              );
              edges.set(key, { id, a });
            } else {
              const dir = direction(
                points[b].clone().sub(points[a]).normalize(),
              );
              const vector = add(`VECTOR('',#${dir},1.)`);
              const line = add(`LINE('',#${start.p},#${vector})`);
              const id = add(
                `EDGE_CURVE('',#${start.v},#${end.v},#${line},.T.)`,
              );
              edges.set(key, { id, a });
            }
          }
          return oriented(edges.get(key).id, edges.get(key).a === a);
        });
      }
      const faceIds = faces.map(({ normal, surface, reverse, rings, arcs }) => {
        const bounds = rings.map((ring, i) => {
          const loop = add(`EDGE_LOOP('',(${refs(loopEdges(ring, arcs))}))`);
          const type = i || surface ? "FACE_BOUND" : "FACE_OUTER_BOUND";
          return add(`${type}('',#${loop},.T.)`);
        });
        const geom = surface
          ? curvedSurface(surface)
          : add(
              `PLANE('',#${placement({ center: rings[0].circle?.center || points[rings[0][0]], axis: normal })})`,
            );
        if (!bounds.length) {
          const pole = surface.center
            .clone()
            .addScaledVector(surface.axis, surface.radius);
          const v = add(`VERTEX_LOOP('',#${vertex(point(pole))})`);
          bounds.push(add(`FACE_BOUND('',#${v},.T.)`));
        }
        return add(
          `ADVANCED_FACE('',(${refs(bounds)}),#${geom},${reverse ? ".F." : ".T."})`,
        );
      });
      yield { body, faceIds, closed };
    }
  }
}
