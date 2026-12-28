// Parasolid XT Format Reference, April 2008. Use the fixed 13006 text
// schema so the file needs neither embedded schema edits nor a newer kernel.
import { Box3, Vector3 } from "three";

const edgeKey = (a, b) => (a < b ? a + ":" + b : b + ":" + a);
const invalid =
  "Parasolid export needs closed solids. Check for missing, overlapping or non-manifold faces.";
const next = (ring, i) => ring[(i + 1) % ring.length];

// Boolean cuts may leave a long edge opposite two or more shorter edges.
// Only split unmatched edges, and only at other boundary vertices.
function stitch(rings, points) {
  const use = new Map();
  for (const ring of rings)
    ring.forEach((a, i) => {
      const key = edgeKey(a, next(ring, i));
      use.set(key, (use.get(key) || 0) + 1);
    });
  const ends = new Set();
  for (const [key, n] of use) {
    if (n > 2) throw Error(invalid);
    if (n === 1) for (const id of key.split(":")) ends.add(+id);
  }
  if (!ends.size) return rings.map((ring) => ring.slice());
  const delta = new Vector3();
  return rings.map((ring) =>
    ring.flatMap((a, i) => {
      const b = next(ring, i);
      if (use.get(edgeKey(a, b)) === 2) return a;
      const axis = points[b].clone().sub(points[a]);
      const length = axis.length();
      axis.normalize();
      const split = [];
      for (const id of ends) {
        if (id === a || id === b) continue;
        delta.subVectors(points[id], points[a]);
        const d = delta.dot(axis);
        if (
          d > 0 &&
          d < length &&
          delta.addScaledVector(axis, -d).lengthSq() < 1e-10
        )
          split.push({ id, d });
      }
      return [a, ...split.sort((p, q) => p.d - q.d).map((p) => p.id)];
    }),
  );
}

// Pair half-edges and propagate winding through each connected shell.
function shells({ vertices, triangles }) {
  const points = vertices.map((v) => new Vector3(...v));
  const edges = new Map();
  const faces = stitch(triangles, points).map((ring) => ({
    ring,
    neighbors: [],
  }));
  for (const face of faces)
    face.ring.forEach((a, i) => {
      const b = next(face.ring, i),
        key = edgeKey(a, b);
      const other = edges.get(key);
      if (!other) edges.set(key, { face, a });
      else {
        edges.delete(key);
        face.neighbors.push([other.face, other.a === a]);
        other.face.neighbors.push([face, other.a === a]);
      }
    });
  if (edges.size) throw Error(invalid);
  const result = [];
  for (const seed of faces) {
    if (seed.flip !== undefined) continue;
    const group = [seed];
    seed.flip = false;
    for (const f of group)
      for (const [other, same] of f.neighbors) {
        const flip = same !== f.flip;
        if (other.flip === undefined) {
          other.flip = flip;
          group.push(other);
        } else if (other.flip !== flip) throw Error(invalid);
      }
    const origin = points[seed.ring[0]];
    let volume6 = 0;
    for (const f of group) {
      if (f.flip) f.ring.reverse();
      const a = points[f.ring[0]];
      const n = new Vector3();
      for (let i = 1; i < f.ring.length - 1; i++) {
        const b = points[f.ring[i]],
          c = points[f.ring[i + 1]];
        n.add(b.clone().sub(a).cross(c.clone().sub(a)));
      }
      if (!n.lengthSq()) throw Error(invalid);
      volume6 += n.dot(a.clone().sub(origin));
      f.normal = n.normalize();
    }
    if (!Number.isFinite(volume6) || Math.abs(volume6) < 1e-12)
      throw Error(invalid);
    if (volume6 < 0)
      for (const f of group) {
        f.ring.reverse();
        f.normal.negate();
      }
    // A void inside the same mesh must never become a second filled solid.
    // Use signed solid angles only for shells with nested bounds.
    const bounds = new Box3();
    for (const f of group)
      for (const i of f.ring) bounds.expandByPoint(points[i]);
    for (const prior of result) {
      if (
        (bounds.containsBox(prior.bounds) &&
          encloses(group, points, prior.origin)) ||
        (prior.bounds.containsBox(bounds) &&
          encloses(prior.group, points, origin))
      ) {
        throw Error(
          "This body has an enclosed cavity. Saving it as separate solids would fill the void. Keep a .scadweb copy.",
        );
      }
    }
    result.push({
      points,
      group,
      bounds,
      origin,
      faces: mergePlanes(group, points),
    });
  }
  return result.map(({ points, faces }) => ({ points, faces }));
}

function encloses(faces, points, p) {
  let angle = 0;
  const unit = (i) => points[i].clone().sub(p).normalize();
  for (const { ring } of faces) {
    const a = unit(ring[0]);
    for (let i = 1; i < ring.length - 1; i++) {
      const b = unit(ring[i]),
        c = unit(ring[i + 1]);
      angle +=
        2 *
        Math.atan2(
          a.dot(b.clone().cross(c)),
          1 + a.dot(b) + b.dot(c) + c.dot(a),
        );
    }
  }
  return Math.abs(angle) > 2 * Math.PI;
}

// Cancel internal edges in each planar patch. A drilled face retains
// its inner loops. Keep triangles when boundaries meet at a single point.
function mergePlanes(group, points) {
  const out = [];
  for (const seed of group) {
    if (seed.used) continue;
    const patch = [seed],
      normal = seed.normal;
    const offset = normal.dot(points[seed.ring[0]]);
    seed.used = true;
    for (const f of patch)
      for (const [other] of f.neighbors) {
        if (
          !other.used &&
          normal.dot(other.normal) > 1 - 1e-12 &&
          other.ring.every(
            (i) => Math.abs(normal.dot(points[i]) - offset) < 1e-7,
          )
        ) {
          patch.push(other);
          other.used = true;
        }
      }
    const boundary = new Map();
    for (const { ring } of patch)
      ring.forEach((a, i) => {
        const b = next(ring, i),
          k = edgeKey(a, b);
        if (!boundary.delete(k)) boundary.set(k, [a, b]);
      });
    const links = new Map(boundary.values());
    if (!links.size || links.size !== boundary.size) {
      for (const f of patch) out.push({ normal: f.normal, rings: [f.ring] });
      continue;
    }
    const rings = [];
    while (links.size) {
      const start = links.keys().next().value;
      let a = start,
        area = 0;
      const ring = [];
      do {
        const b = links.get(a);
        if (b === undefined) throw Error(invalid);
        area += normal.dot(points[a].clone().cross(points[b]));
        ring.push(a);
        links.delete(a);
        a = b;
      } while (a !== start);
      if (area > 0) rings.unshift(ring);
      else rings.push(ring);
    }
    out.push({ normal, rings });
  }
  return out;
}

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
  const facets = faces.map(({ normal, rings }) => ({
    id: reserve(),
    plane: reserve(),
    normal,
    loops: rings.map((ring) => ({
      id: reserve(),
      fins: ring.map((a, i) => {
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
            fins: [],
          });
        const edge = edges.get(key);
        const fin = { id: reserve(), edge, to, nextAtVertex: to.fin };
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
    `12 ${body} ${count} 0 0 0 0 0 0 1000 1e-8 0 0 0 1 0 1 1 ${back} ${facets[0].plane} ${es[0].line} ${vs[0].point} ${outside} ${es[0].id} ${vs[0].id} `;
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
  es.forEach(({ id, line, from, to, fins }, i) => {
    if (fins.length !== 2 || fins[1].to !== from) throw Error(invalid);
    records[id] =
      `16 ${id} ${id} 0 ?${fins[0].id} ${es[i - 1]?.id || 0} ${es[i + 1]?.id || 0} ${line} 0 0 ${body} `;
    records[line] =
      `30 ${line} ${line} 0 ${id} ${es[i + 1]?.line || 0} ${es[i - 1]?.line || 0} 0 +${vector(from.p.clone().divideScalar(1000))} ${direction(from, to)} `;
  });
  facets.forEach(({ id, plane, normal, loops }, i) => {
    const neighbors = `${facets[i + 1]?.id || 0} ${facets[i - 1]?.id || 0}`;
    records[id] =
      `14 ${id} ${id} 0 ?${neighbors} ${loops[0].id} ${back} ${plane} +0 0 ${neighbors} ${front} `;
    const a = loops[0].fins[0];
    // A stitched boundary may be very slightly off-plane. Define an
    // exactly orthogonal placement independent of the first edge.
    const axis =
      Math.abs(normal.x) < 0.8 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    axis.cross(normal).normalize();
    records[plane] =
      `50 ${plane} ${plane} 0 ${id} ${facets[i + 1]?.plane || 0} ${facets[i - 1]?.plane || 0} 0 +${vector(a.to.p.clone().divideScalar(1000))} ${vector(normal)} ${vector(axis)} `;
    loops.forEach((loop, j) => {
      records[loop.id] =
        `15 ${loop.id} ${loop.id} 0 ${loop.fins[0].id} ${id} ${loops[j + 1]?.id || 0} `;
      loop.fins.forEach((fin, k, ring) => {
        const { edge, to, nextAtVertex } = fin,
          plus = fin === edge.fins[0];
        const twin = edge.fins[plus ? 1 : 0];
        records[fin.id] =
          `17 ${fin.id} 0 ${loop.id} ${next(ring, k).id} ${ring.at(k - 1).id} ${to.id} ${twin.id} ${edge.id} 0 ${nextAtVertex} ${plus ? "+" : "-"}`;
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
    "APPL=SolidWorks Web;",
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
