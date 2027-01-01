// Parasolid XT Format Reference, April 2008. Use the fixed 13006 text
// schema so the file needs neither embedded schema edits nor a newer kernel.
import { Vector3 } from "three";
import { shells, TopologyError, edgeKey, next } from "../geometry/solidTopology.js";

// All references are transmit indices. Reserve the nodes first so cyclic
// fin lists, paired edges and the two sides of a shell can refer forward.
function bodyRecords(records, body, { points, faces }) {
  const reserve = () => records.push("") - 1;
  const solid = reserve(),
    outside = reserve(),
    back = reserve(),
    front = reserve();
  const vertices = new Map(),
    edges = new Map();
  const vertex = (i) => {
    if (!vertices.has(i))
      vertices.set(i, {
        id: reserve(),
        point: reserve(),
        p: points[i],
        fin: 0,
      });
    return vertices.get(i);
  };
  // A periodic edge has no endpoint vertices. Both of its loops have a
  // single fin, traversed in opposite directions by cap and wall.
  function fullCircle({ circle, positive }) {
    if (!edges.has(circle))
      edges.set(circle, { circle, id: reserve(), line: reserve(), fins: [] });
    const edge = edges.get(circle);
    const fin = { id: reserve(), edge, positive, nextAtVertex: 0 };
    edge.fins.push(fin);
    return fin;
  }
  const facets = faces.map(({ normal, rings, surface, reverse, arcs }) => ({
    surface,
    reverse,
    id: reserve(),
    plane: reserve(),
    normal,
    loops: rings.map((ring) => ({
      id: reserve(),
      fins: ring.circle
        ? [fullCircle(ring)]
        : ring.map((a, i) => {
            const b = next(ring, i),
              key = edgeKey(a, b);
            const from = vertex(a),
              to = vertex(b);
            if (!edges.has(key))
              edges.set(key, {
                id: reserve(),
                line: reserve(),
                from,
                to,
                circle: arcs?.get(key),
                fins: [],
              });
            const edge = edges.get(key);
            const fin = {
              id: reserve(),
              edge,
              to,
              nextAtVertex: to.fin,
              positive: edge.circle ? edge.circle.start === a : undefined,
            };
            to.fin = fin.id;
            edge.fins.push(fin);
            return fin;
          }),
    })),
  }));
  const vs = [...vertices.values()],
    es = [...edges.values()];
  const vector = (v) => v.toArray().join(" ");
  const direction = (a, b) => vector(b.p.clone().sub(a.p).normalize());
  const count = records.length - 1;
  // BODY, REGION, SHELL. Coordinates and linear resolution are in metres.
  records[body] =
    `12 ${body} ${count} 0 0 0 0 0 0 1000 1e-8 0 0 0 1 0 1 1 ${back} ${facets[0].plane} ${es[0]?.line || 0} ${vs[0]?.point || 0} ${outside} ${es[0]?.id || 0} ${vs[0]?.id || 0} `;
  records[solid] = `19 ${solid} ${solid} 0 ${body} 0 ${outside} ${back} S`;
  records[outside] = `19 ${outside} ${outside} 0 ${body} ${solid} 0 ${front} V`;
  records[back] =
    `13 ${back} ${back} 0 ${body} 0 ${facets[0].id} 0 0 ${solid} 0 `;
  records[front] =
    `13 ${front} ${front} 0 0 0 0 0 0 ${outside} ${facets[0].id} `;
  vs.forEach(({ id, point, p, fin }, i) => {
    records[id] =
      `18 ${id} ${id} 0 ${fin} ${vs[i - 1]?.id || 0} ${vs[i + 1]?.id || 0} ${point} ?${body} `;
    records[point] =
      `29 ${point} ${point} 0 ${id} ${vs[i + 1]?.point || 0} ${vs[i - 1]?.point || 0} ${vector(p.clone().divideScalar(1000))} `;
  });
  const metres = (p) => vector(p.clone().divideScalar(1000));
  es.forEach(({ id, line, from, to, fins, circle }, i) => {
    if (
      fins.length !== 2 ||
      (circle ? fins[0].positive === fins[1].positive : fins[1].to !== from)
    )
      throw new TopologyError();
    const forward = circle ? fins.find((f) => f.positive) : fins[0];
    records[id] =
      `16 ${id} ${id} 0 ?${forward.id} ${es[i - 1]?.id || 0} ${es[i + 1]?.id || 0} ${line} 0 0 ${body} `;
    const header = `${line} ${line} 0 ${id} ${es[i + 1]?.line || 0} ${es[i - 1]?.line || 0} 0 +`;
    records[line] = circle
      ? `31 ${header}${metres(circle.center)} ${vector(circle.axis)} ${vector(circle.x)} ${circle.radius / 1000} `
      : `30 ${header}${metres(from.p)} ${direction(from, to)} `;
  });
  facets.forEach(({ id, plane, normal, loops, surface, reverse }, i) => {
    const neighbors = `${facets[i + 1]?.id || 0} ${facets[i - 1]?.id || 0}`;
    records[id] =
      `14 ${id} ${id} 0 ?${neighbors} ${loops[0]?.id || 0} ${back} ${plane} ${reverse ? "-" : "+"}0 0 ${neighbors} ${front} `;
    const header = `${plane} ${plane} 0 ${id} ${facets[i + 1]?.plane || 0} ${facets[i - 1]?.plane || 0} 0 +`;
    if (surface) {
      const { kind, center, axis, radius, x, angle } = surface;
      if (kind === "sphere")
        records[plane] =
          `53 ${header}${metres(center)} ${radius / 1000} ${vector(axis)} ${vector(x)} `;
      else {
        const base = `${header}${metres(center)} ${vector(axis)} ${radius / 1000} `;
        records[plane] =
          kind === "cone"
            ? `52 ${base}${Math.sin(angle)} ${Math.cos(angle)} ${vector(x)} `
            : `51 ${base}${vector(x)} `;
      }
    } else {
      const a = loops[0].fins[0];
      const origin = a.to?.p || a.edge.circle.center;
      const axis =
        Math.abs(normal.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      axis.cross(normal).normalize();
      records[plane] =
        `50 ${header}${metres(origin)} ${vector(normal)} ${vector(axis)} `;
    }
    loops.forEach((loop, j) => {
      records[loop.id] =
        `15 ${loop.id} ${loop.id} 0 ${loop.fins[0].id} ${id} ${loops[j + 1]?.id || 0} `;
      loop.fins.forEach((fin, k, ring) => {
        const { edge, to, nextAtVertex } = fin,
          plus = fin.positive ?? fin === edge.fins[0];
        const twin = edge.fins[fin === edge.fins[0] ? 1 : 0];
        records[fin.id] =
          `17 ${fin.id} 0 ${loop.id} ${next(ring, k).id} ${ring.at(k - 1).id} ${to?.id || 0} ${twin.id} ${edge.id} 0 ${nextAtVertex} ${plus ? "+" : "-"}`;
      });
    });
  });
}

export function writeXT(bodies) {
  const parts = bodies.flatMap(shells);
  if (!parts.length) throw Error("Show a closed solid to save as Parasolid.");
  const records = [""];
  if (parts.length > 1) records.push("");
  const ids = parts.map(() => records.push("") - 1);
  if (parts.length > 1)
    records[1] = `74 ${ids.length} 1 ${ids.length} 0 ${ids.join(" ")} `;
  parts.forEach((part, i) => bodyRecords(records, ids[i], part));
  const stream =
    "T51 : TRANSMIT FILE created by modeller version 130000017 SCH_1300000_130060 " +
    records.join("") +
    "1 0";
  // Physical lines may split tokens. A trailing blank would be discarded.
  const lines = [
    "**ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz".padEnd(80, "*"),
    "**PARASOLID !\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~0123456789".padEnd(80, "*"),
    "**PART1;",
    "APPL=SolidWorks Web 2;",
    "FORMAT=text;",
    "GUISE=transmit;",
    "**PART2;",
    "SCH=SCH_1300000_13006;",
    "USFLD_SIZE=0;",
    "**PART3;",
    "**END_OF_HEADER".padEnd(80, "*"),
  ];
  for (let i = 0; i < stream.length;) {
    let end = Math.min(i + 80, stream.length);
    if (stream[end - 1] === " ") end--;
    lines.push(stream.slice(i, end));
    i = end;
  }
  return lines.join("\n") + "\n";
}
