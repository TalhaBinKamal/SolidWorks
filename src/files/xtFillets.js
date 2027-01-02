// Rolling-ball fillets. Parasolid stores one as the path of the ball's centre
// (the spine), its radius, and the two surfaces that it touches. This makes the
// surface itself, as a spline that keeps Parasolid's own coordinates: u along the
// spine, and v from 0 to 1 across the fillet.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (a, d, t) => [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => {
  const n = size(a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const wrap = (x, low, period) => low + ((((x - low) % period) + period) % period);

// The values of the spline base functions that are not zero at t.
function basis(knots, degree, count, t) {
  let low = degree,
    high = count;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (knots[mid] <= t) low = mid;
    else high = mid;
  }
  const values = [1],
    left = [],
    right = [];
  for (let j = 1; j <= degree; j++) {
    left[j] = t - knots[low + 1 - j];
    right[j] = knots[low + j] - t;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const part = values[r] / (right[r + 1] + left[j - r] || 1);
      values[r] = saved + right[r + 1] * part;
      saved = left[j - r] * part;
    }
    values[j] = saved;
  }
  return { first: low - degree, values };
}

// For notes, in which numbers are left out.
const NAMES = {
  30: "line", 31: "circle", 32: "ellipse", 38: "intersection", 133: "trimmed curve", 134: "spline curve",
  50: "plane", 51: "cylinder", 52: "cone", 53: "sphere", 54: "torus", 56: "fillet", 59: "fillet bound",
  60: "offset", 67: "swept", 68: "spun", 124: "spline",
};
export const nameOf = (node) => (node ? NAMES[node.type] || "other" : "missing");

// The curves and surfaces of one body, by their node numbers.
export function createGeometry(nodes) {
  const fields = (index) => nodes.get(index)?.fields;
  const spread = (knots, mults) => {
    const mult = fields(mults)?.mult || [];
    return (fields(knots)?.knots || []).flatMap((knot, i) => Array(mult[i] || 0).fill(knot));
  };
  // Even steps in every span of the knots.
  const steps = (knots, degree, count, each, most) => {
    const spans = [];
    for (let i = degree; i < count; i++) if (knots[i + 1] > knots[i]) spans.push([knots[i], knots[i + 1]]);
    const n = Math.max(1, Math.min(each, Math.floor(most / spans.length)));
    const list = spans.flatMap(([a, b]) => Array.from({ length: n }, (_, k) => a + ((b - a) * k) / n));
    return [...list, knots[count]];
  };

  // A curve: at gives a point, ts are parameters that follow its shape.
  const curves = new Map();
  const curveOf = (index, depth = 0) => {
    if (curves.has(index)) return curves.get(index);
    const made = depth < 8 ? makeCurve(nodes.get(index), depth) : undefined;
    // A curve that comes back to its start goes on from there.
    if (made?.ts && !made.parameter) {
      const { ts, at } = made,
        span = ts.at(-1) - ts[0];
      if (!made.period && size(sub(at(ts[0]), at(ts.at(-1)))) < 1e-8) {
        made.period = span;
        made.at = (t) => at(wrap(t, ts[0], span));
      }
      made.parameter = (p) => nearestOn(made, (x) => size(sub(x, p)));
    }
    curves.set(index, made);
    return made;
  };
  const makeCurve = (node, depth) => {
    const f = node?.fields;
    switch (node?.type) {
      case 30:
        return { line: true, at: (t) => along(f.pvec, f.direction, t), parameter: (p) => dot(sub(p, f.pvec), f.direction) };
      case 31:
      case 32: {
        const y = cross(f.normal, f.x_axis),
          [a, b] = node.type === 31 ? [f.radius, f.radius] : [f.major_radius, f.minor_radius];
        return {
          period: 2 * Math.PI,
          ts: Array.from({ length: 97 }, (_, k) => (k * Math.PI) / 48),
          at: (t) => along(along(f.centre, f.x_axis, a * Math.cos(t)), y, b * Math.sin(t)),
          parameter:
            a === b &&
            ((p) => {
              const d = sub(p, f.centre);
              return wrap(Math.atan2(dot(d, y), dot(d, f.x_axis)), 0, 2 * Math.PI);
            }),
        };
      }
      case 133: {
        const base = curveOf(f.basis_curve, depth + 1);
        if (!base) return;
        const [low, high] = [Math.min(f.parm_1, f.parm_2), Math.max(f.parm_1, f.parm_2)];
        if (!base.ts || base.period)
          return { at: base.at, ts: Array.from({ length: 65 }, (_, k) => low + ((high - low) * k) / 64) };
        const inside = base.ts.filter((t) => t > low && t < high);
        return { at: base.at, ts: [low, ...inside, high] };
      }
      case 134: {
        const n = fields(f.nurbs),
          points = fields(n?.bspline_vertices)?.vertices,
          knots = spread(n?.knots, n?.knot_mult);
        if (!points || knots.length !== n.n_vertices + n.degree + 1) return;
        const dim = n.vertex_dim,
          weighted = n.rational || dim === 4;
        const at = (t) => {
          const { first, values } = basis(knots, n.degree, n.n_vertices, clamp(t, knots[n.degree], knots[n.n_vertices]));
          const p = [0, 0, 0];
          let w = 0;
          values.forEach((value, i) => {
            const from = (first + i) * dim;
            for (let k = 0; k < 3; k++) p[k] += value * (points[from + k] || 0);
            w += value * (weighted ? points[from + dim - 1] : 1);
          });
          return p.map((x) => x / w);
        };
        return { at, ts: steps(knots, n.degree, n.n_vertices, n.degree * 4, 400) };
      }
      case 38: {
        const chart = fields(f.chart);
        // A point that comes twice in a row gives no direction.
        const list = [];
        for (const p of chart?.hvec || [])
          if (p?.every(Number.isFinite) && !(list.length && size(sub(p, list.at(-1))) < 1e-12)) list.push(p);
        if (list.length < 2) return;
        const ts = [chart.base_parameter || 0];
        for (let i = 1; i < list.length; i++)
          ts.push(ts[i - 1] + size(sub(list[i], list[i - 1])) * (chart.base_scale || 1));
        // A branch can end in a point that is not in the chart.
        for (const [end, first] of [[fields(f.start), true], [fields(f.end), false]]) {
          const p = end?.type === "T" && end.hvec?.[0];
          if (!p || !p.every(Number.isFinite)) continue;
          const gap = size(sub(p, list.at(first ? 0 : -1))) * (chart.base_scale || 1);
          if (gap < 1e-12) continue;
          if (first) list.unshift(p), ts.unshift(ts[0] - gap);
          else list.push(p), ts.push(ts.at(-1) + gap);
        }
        // Smooth between the points of the chart.
        const n = list.length,
          ring = size(sub(list[0], list[n - 1])) < 1e-8;
        const slope = list.map((p, i) => {
          let [a, b] = [i - 1, i + 1];
          let round = 0;
          if (ring && a < 0) (a = n - 2), (round = ts[n - 1] - ts[0]);
          else if (ring && b >= n) (b = 1), (round = ts[n - 1] - ts[0]);
          a = Math.max(0, a);
          b = Math.min(n - 1, b);
          const h1 = (i === 0 && round ? ts[n - 1] - ts[n - 2] : ts[i] - ts[a]) || 0,
            h2 = (i === n - 1 && round ? ts[1] - ts[0] : ts[b] - ts[i]) || 0;
          const d1 = h1 ? sub(p, list[a]).map((x) => x / h1) : null,
            d2 = h2 ? sub(list[b], p).map((x) => x / h2) : null;
          if (!d1 || !d2) return d1 || d2;
          return d1.map((x, k) => (x * h2 + d2[k] * h1) / (h1 + h2));
        });
        const at = (t) => {
          let i = 0,
            j = n - 1;
          while (j - i > 1) {
            const mid = (i + j) >> 1;
            if (ts[mid] <= t) i = mid;
            else j = mid;
          }
          const h = ts[j] - ts[i],
            s = clamp((t - ts[i]) / h, 0, 1);
          const [a, b, c, d] = [(1 + 2 * s) * (1 - s) ** 2, s * (1 - s) ** 2 * h, s * s * (3 - 2 * s), s * s * (s - 1) * h];
          return list[i].map((x, k) => a * x + b * slope[i][k] + c * list[j][k] + d * slope[j][k]);
        };
        // More parameters where the curve bends.
        const fine = [ts[0]];
        for (let i = 1; i < n; i++) {
          const bend = Math.acos(clamp(dot(unit(slope[i - 1]), unit(slope[i])), -1, 1));
          const parts = clamp(Math.ceil(bend / 0.08), 1, 16);
          for (let k = 1; k <= parts; k++) fine.push(ts[i - 1] + ((ts[i] - ts[i - 1]) * k) / parts);
        }
        return { at, ts: fine, chart: { ts, list, scale: chart.base_scale || 1 } };
      }
    }
  };

  // The parameter where a curve comes nearest, by any measure of distance.
  const nearestOn = (curve, measure) => {
    const { ts } = curve;
    curve.points ||= ts.map(curve.at);
    let best = 0,
      least = Infinity;
    for (let i = 0; i < ts.length; i++) {
      const d = measure(curve.points[i]);
      if (d < least) (least = d), (best = i);
    }
    const ring = curve.period;
    const value = (t) => measure(curve.at(t));
    let a = best ? ts[best - 1] : ring ? ts[0] - (ts.at(-1) - ts.at(-2)) : ts[0],
      b = best < ts.length - 1 ? ts[best + 1] : ring ? ts.at(-1) + ts[1] - ts[0] : ts.at(-1);
    const golden = (Math.sqrt(5) - 1) / 2;
    let c = b - golden * (b - a),
      d = a + golden * (b - a),
      fc = value(c),
      fd = value(d);
    for (let i = 0; i < 40 && b - a > 1e-12 * (1 + Math.abs(a)); i++)
      if (fc < fd) {
        (b = d), (d = c), (fd = fc);
        c = b - golden * (b - a);
        fc = value(c);
      } else {
        (a = c), (c = d), (fc = fd);
        d = a + golden * (b - a);
        fd = value(d);
      }
    let t = (a + b) / 2;
    if (value(t) > least) t = ts[best];
    return ring ? wrap(t, ts[0], ring) : t;
  };

  // The nearest point of a surface to p.
  const surfaces = new Map();
  const nearestTo = (index, p, depth = 0) => {
    if (!surfaces.has(index)) surfaces.set(index, depth < 8 ? makeSurface(nodes.get(index), depth) : undefined);
    return surfaces.get(index)?.(p);
  };
  // Nothing in the middle, where every side is as near.
  const onTube = (centre, p, radius) => {
    const out = sub(p, centre);
    return size(out) > radius * 1e-7 ? along(centre, unit(out), radius) : undefined;
  };
  const makeSurface = (node, depth) => {
    const f = node?.fields;
    const axial = (p, at = f.pvec) => {
      const h = dot(sub(p, at), f.axis),
        foot = along(at, f.axis, h);
      return { h, foot, out: sub(p, foot) };
    };
    switch (node?.type) {
      case 50:
        return (p) => along(p, f.normal, -dot(sub(p, f.pvec), f.normal));
      case 51:
        return (p) => onTube(axial(p).foot, p, f.radius);
      case 52:
        return (p) => {
          const { h, out } = axial(p);
          const away = size(out) ? unit(out) : f.x_axis;
          const [s, c] = [Math.abs(f.sin_half_angle), Math.abs(f.cos_half_angle)];
          const t = h * c + (size(out) - f.radius) * s;
          return along(along(f.pvec, f.axis, t * c), away, f.radius + t * s);
        };
      case 53:
        return (p) => onTube(f.centre, p, f.radius);
      case 54:
        return (p) => {
          const { out } = axial(p, f.centre);
          const ring = along(f.centre, size(out) ? unit(out) : f.x_axis, f.major_radius);
          // A torus that crosses itself also has the far side of its ring.
          return onTube(ring, p, f.minor_radius);
        };
      case 56: {
        // A fillet is part of the tube round its own spine.
        const curve = curveOf(f.spine, depth + 1),
          radius = Math.abs(f.range?.[0] || 0);
        if (!curve || Math.abs(Math.abs(f.range[1]) - radius) > 1e-9) return;
        return (p) => {
          const q = curve.at(curve.parameter(p));
          return radius ? onTube(q, p, radius) : q;
        };
      }
      case 60:
        // The side that p is on.
        return (p) => {
          const q = nearestTo(f.surface, p, depth + 1);
          return q && onTube(q, p, Math.abs(f.offset));
        };
      case 67: {
        const curve = curveOf(f.section, depth + 1);
        if (!curve) return;
        const d = unit(f.sweep);
        return (p) => {
          const level = (x) => along(x, d, dot(sub(p, x), d));
          const t = curve.line ? curve.parameter(p) : nearestOn(curve, (x) => size(sub(p, level(x))));
          return level(curve.at(t));
        };
      }
      case 68: {
        const curve = curveOf(f.profile, depth + 1);
        if (!curve?.ts) return;
        return (p) => {
          const own = axial(p, f.base);
          const away = size(own.out) ? unit(own.out) : f.x_axis;
          const turned = (x) => {
            const { foot, out } = axial(x, f.base);
            return along(foot, away, size(out));
          };
          return turned(curve.at(nearestOn(curve, (x) => size(sub(p, turned(x))))));
        };
      }
      case 124:
        return splineSurface(fields(f.nurbs));
    }
  };
  const splineSurface = (n) => {
    const points = fields(n?.bspline_vertices)?.vertices;
    if (!points) return;
    const [nu, nv, du, dv, dim] = [n.n_u_vertices, n.n_v_vertices, n.u_degree, n.v_degree, n.vertex_dim];
    const ku = spread(n.u_knots, n.u_knot_mult),
      kv = spread(n.v_knots, n.v_knot_mult);
    if (ku.length !== nu + du + 1 || kv.length !== nv + dv + 1) return;
    const weighted = n.rational || dim === 4;
    const low = [ku[du], kv[dv]],
      high = [ku[nu], kv[nv]],
      turn = [n.u_closed || n.u_periodic, n.v_closed || n.v_periodic].map((yes, k) => yes && high[k] - low[k]);
    const fit = (x, k) => (turn[k] ? wrap(x, low[k], turn[k]) : clamp(x, low[k], high[k]));
    const at = (u, v) => {
      const a = basis(ku, du, nu, fit(u, 0)),
        b = basis(kv, dv, nv, fit(v, 1));
      const p = [0, 0, 0];
      let w = 0;
      for (let i = 0; i <= du; i++)
        for (let j = 0; j <= dv; j++) {
          const from = ((a.first + i) * nv + b.first + j) * dim,
            value = a.values[i] * b.values[j];
          for (let k = 0; k < 3; k++) p[k] += value * points[from + k];
          w += value * (weighted ? points[from + dim - 1] : 1);
        }
      return p.map((x) => x / w);
    };
    let grid, last;
    const search = (p, start) => {
      let [u, v] = start,
        here = at(u, v),
        miss = size(sub(here, p));
      const e = [0, 1].map((k) => (high[k] - low[k]) * 1e-6);
      for (let i = 0; i < 30; i++) {
        // One-sided at an edge of the surface.
        const su = !turn[0] && u + e[0] > high[0] ? -e[0] : e[0],
          sv = !turn[1] && v + e[1] > high[1] ? -e[1] : e[1];
        const a = sub(at(u + su, v), here).map((x) => x / su),
          b = sub(at(u, v + sv), here).map((x) => x / sv),
          d = sub(p, here);
        const [aa, ab, bb, ad, bd] = [dot(a, a), dot(a, b), dot(b, b), dot(a, d), dot(b, d)];
        const det = aa * bb - ab * ab;
        if (!(det > 1e-14 * aa * bb)) break;
        let mu = (ad * bb - bd * ab) / det,
          mv = (bd * aa - ad * ab) / det;
        // Against an edge, move along it.
        if (!turn[0] && fit(u + mu, 0) === u) (mu = 0), (mv = bd / bb);
        if (!turn[1] && fit(v + mv, 1) === v) (mv = 0), (mu = ad / aa);
        let moved = false;
        for (let scale = 1; scale > 0.01; scale /= 2) {
          const to = [fit(u + mu * scale, 0), fit(v + mv * scale, 1)],
            there = at(...to),
            m = size(sub(there, p));
          if (m < miss) {
            moved = miss - m > 1e-13;
            [u, v] = to;
            (here = there), (miss = m);
            break;
          }
        }
        if (!moved) break;
      }
      return { uv: [u, v], here, miss };
    };
    return (p) => {
      let found = last && search(p, last.uv);
      // Start again when the last answer does not lead to this one.
      if (!found || found.miss > last.miss * 1.2 + 1e-9) {
        grid ||= steps(ku, du, nu, 3, 60).flatMap((u) =>
          steps(kv, dv, nv, 3, 60).map((v) => ({ uv: [u, v], p: at(u, v) })),
        );
        const near = (q) => (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
        let best = grid[0];
        for (const one of grid) if (near(one.p) < near(best.p)) best = one;
        const other = search(p, best.uv);
        if (!found || other.miss < found.miss) found = other;
      }
      last = found;
      return found.here;
    };
  };

  // Where a ball of this radius touches a surface, and by how much it misses.
  // Near a place where the contact is known, like gives the way to it and the
  // side of the base that an offset surface is on.
  const touch = (index, centre, radius, like) => {
    let offset = 0;
    for (let node = nodes.get(index); node?.type === 60; node = nodes.get(index)) {
      offset += node.fields.offset * (nodes.get(node.fields.surface)?.fields.sense === "-" ? -1 : 1);
      index = node.fields.surface;
    }
    offset = Math.abs(offset);
    const base = nearestTo(index, centre);
    if (!base) return;
    let way = sub(base, centre),
      far = size(way);
    if (far > 1e-9) way = unit(way);
    else if (like) way = like.way;
    else return;
    if (like) {
      if (dot(way, like.way) < 0) (way = way.map((x) => -x)), (far = -far);
      return { way, side: like.side, miss: far + like.side * offset - radius };
    }
    const options = [-1, 1].map((side) => {
      const d = far + side * offset;
      // Count the side along the way from the centre to the contact.
      return d < 0
        ? { way: way.map((x) => -x), side: -side, miss: -d - radius }
        : { way, side, miss: d - radius };
    });
    return Math.abs(options[0].miss) < Math.abs(options[1].miss) ? options[0] : options[1];
  };

  // Points on the edges of faces, to see which part of an endless spine they use.
  const edgePoints = (faces) => {
    const list = [];
    for (const face of faces) {
      const loops = new Set();
      for (let l = face.fields.loop; fields(l) && !loops.has(l); l = fields(l).next) loops.add(l);
      for (const l of loops) {
        const fins = new Set();
        for (let n = fields(l).fin; fields(n) && !fins.has(n); n = fields(n).forward) {
          fins.add(n);
          const edge = fields(fields(n).edge),
            first = fields(edge?.fin),
            other = fields(first?.other);
          const [from, to] = [other, first].map((fin) => fields(fields(fin?.vertex)?.point)?.pvec);
          if (from) list.push(from);
          if (to) list.push(to);
          const curve = curveOf(edge?.curve || 0),
            backward = nodes.get(edge?.curve)?.fields.sense === "-";
          const sampled = curve && !curve.line;
          // A curve can go on past both ends of its edge.
          let [low, high] = sampled ? [curve.ts[0], curve.ts.at(-1)] : [];
          if (sampled && from && to) {
            [low, high] = [from, to].map(curve.parameter);
            if (backward) [low, high] = [high, low];
            if (curve.period && high <= low + 1e-9 * curve.period) high += curve.period;
          }
          for (let k = 1; sampled && k < 16; k++) list.push(curve.at(low + ((high - low) * k) / 16));
          for (const fin of [first, other]) {
            const on = nodes.get(fin?.curve);
            if (on?.type === 133) list.push(on.fields.point_1, on.fields.point_2);
          }
        }
      }
    }
    return list.filter((p) => p?.every(Number.isFinite));
  };

  // The parameters of the spine that a fillet needs, and whether it goes round.
  // The path can go on far past the faces, where the ball no longer fits.
  const spineRange = (spine, faces) => {
    const { ts, period } = spine;
    const used = edgePoints(faces).map(spine.parameter).sort((a, b) => a - b);
    if (used.length < 2) return ts && { ts, ring: !!period };
    let low = used[0],
      high = used.at(-1);
    if (period) {
      // Leave out the widest gap.
      let gap = 0;
      used.forEach((t, i) => {
        const next = i + 1 < used.length ? used[i + 1] : used[0] + period;
        if (next - t > gap) (gap = next - t), (low = next);
      });
      if (gap < period / 10) return { ts, ring: true };
      if (low >= ts[0] + period) low -= period;
      high = low + period - gap;
    }
    const more = (high - low) * 0.01;
    (low -= more), (high += more);
    if (!ts) return high > low && { ts: [low, (low + high) / 2, high] };
    if (!period) (low = Math.max(low, ts[0])), (high = Math.min(high, ts.at(-1)));
    if (!(high > low)) return;
    const turns = period ? [-period, 0, period] : [0];
    const inside = turns.flatMap((turn) => ts.map((t) => t + turn)).filter((t) => t > low && t < high);
    return { ts: [low, ...inside.filter((t, i) => !i || t > inside[i - 1]), high] };
  };

  // The ball at one place of its spine: the arc between its two contacts.
  const arcAt = (centre, supports, radii, like, slack) => {
    let c = centre,
      hits;
    for (let i = 0; ; i++) {
      hits = supports.map((s, k) => touch(s, c, radii[k], like?.[k]));
      if (!hits[0] || !hits[1]) return;
      const [a, b] = hits;
      if (i >= 12 || Math.max(Math.abs(a.miss), Math.abs(b.miss)) < 1e-9 * radii[0]) break;
      // Move the centre until both distances are right.
      const s = dot(a.way, b.way),
        left = 1 - s * s;
      if (left < 1e-9) break;
      c = along(along(c, a.way, (a.miss - s * b.miss) / left), b.way, (b.miss - s * a.miss) / left);
    }
    const [a, b] = hits;
    // Written so that a value that is not a number fails too.
    if (!(Math.abs(a.miss) <= slack * radii[0] + 1e-9 && Math.abs(b.miss) <= slack * radii[1] + 1e-9)) return;
    if (!(size(sub(c, centre)) <= 3 * Math.max(...radii))) return;
    const ends = [along(c, a.way, radii[0]), along(c, b.way, radii[1])];
    const s = clamp(dot(a.way, b.way), -1, 1);
    if (s < -0.999) return;
    const middle = c.map((x, k) => x + (ends[0][k] - x + ends[1][k] - x) / (1 + s));
    return [ends[0], middle, ends[1], Math.sqrt((1 + s) / 2)];
  };

  // The parameter of a chart grows with the chord between its points, by a rate
  // that changes at each point so that the speed along the curve stays smooth.
  // The path's direction is square to both of the ball's contacts.
  const chartParameters = ({ ts, list, scale }, supports, radii) => {
    const real = [ts[0]];
    const read = (t) => {
      let i = 1;
      while (i < ts.length - 1 && ts[i] < t) i++;
      return real[i - 1] + ((t - ts[i - 1]) / (ts[i] - ts[i - 1])) * (real[i] - real[i - 1]);
    };
    let rate = scale;
    for (let i = 1; i < list.length; i++) {
      const chord = sub(list[i], list[i - 1]);
      real.push(real[i - 1] + size(chord) * rate);
      if (i + 1 === list.length) break;
      const [a, b] = supports.map((s, k) => touch(s, list[i], radii[k]));
      if (!a || !b || Math.abs(a.miss) > radii[0] * 0.02 || Math.abs(b.miss) > radii[1] * 0.02) continue;
      const way = unit(cross(a.way, b.way)),
        before = Math.abs(dot(unit(chord), way)),
        after = Math.abs(dot(unit(sub(list[i + 1], list[i])), way));
      if (before > 0.5 && after > 0.5) rate *= before / after;
    }
    return (t) => {
      const turns = Math.floor((t - ts[0]) / (ts.at(-1) - ts[0]) + 1e-9);
      if (turns < 0 || t > ts.at(-1)) t -= turns * (ts.at(-1) - ts[0]);
      else return read(t);
      return read(t) + turns * (real.at(-1) - real[0]);
    };
  };

  // A fillet from its path and the edges of its faces alone: the part of the tube
  // round the path that the edges lie on. Used when the contacts cannot be found.
  // Its v runs over the angle, so curves drawn on it do not fit.
  const tubePart = (spine, { ts, ring }, radius, faces) => {
    const at = ts.map(spine.at),
      last = at.length - 1;
    const way = at.map((_, i) => {
      const [a, b] = ring && (i === 0 || i === last) ? [last - 1, 1] : [Math.max(0, i - 1), Math.min(last, i + 1)];
      return unit(sub(at[b], at[a]));
    });
    // A direction square to the path that turns as little as possible.
    let side = Math.abs(way[0][0]) < 0.7 ? [1, 0, 0] : [0, 1, 0];
    const sides = way.map((d) => (side = unit(along(side, d, -dot(side, d)))));
    const angles = [];
    for (const p of edgePoints(faces)) {
      const out = sub(p, spine.at(spine.parameter(p)));
      if (Math.abs(size(out) - radius) > radius / 10) continue;
      let i = 0;
      at.forEach((c, k) => {
        if (size(sub(c, p)) < size(sub(at[i], p))) i = k;
      });
      angles.push(Math.atan2(dot(out, cross(sides[i], way[i])), dot(out, sides[i])));
    }
    if (angles.length < 2) return;
    angles.sort((a, b) => a - b);
    // The widest gap between the angles is where the tube is open.
    let gap = 0,
      low = 0;
    angles.forEach((a, i) => {
      const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
      if (next - a > gap) (gap = next - a), (low = next);
    });
    const margin = Math.min(0.05, gap / 4);
    low -= margin;
    const wide = 2 * Math.PI - gap + 2 * margin,
      parts = Math.ceil(wide / (Math.PI / 2)),
      w = Math.cos(wide / parts / 2);
    const vertices = at.flatMap((c, i) => {
      const up = cross(sides[i], way[i]);
      return Array.from({ length: 2 * parts + 1 }, (_, k) => {
        const a = low + (k * wide) / parts / 2,
          weight = k % 2 ? w : 1;
        const p = along(along(c, sides[i], (radius / weight) * Math.cos(a)), up, (radius / weight) * Math.sin(a));
        return [...p.map((x) => x * weight), weight];
      }).flat();
    });
    return { knots: [...ts], vertices, parts };
  };

  // Points along the edge between two surfaces, from a to b, or nothing when the
  // surfaces do not meet near the line between them.
  const meeting = (one, two, a, b) => {
    const length = size(sub(a, b)),
      close = Math.max(length * 1e-3, 1e-8);
    const onBoth = (p) => {
      for (let i = 0; i < 60; i++) {
        const q = nearestTo(one, p),
          r = q && nearestTo(two, q);
        if (!r) return;
        const miss = size(sub(q, r));
        p = along(r, sub(q, r), 0.5);
        if (miss < close / 10) return p;
      }
    };
    const between = (p, q, depth) => {
      const middle = along(p, sub(q, p), 0.5),
        there = onBoth(middle),
        chord = size(sub(q, p));
      // A bend of more than a half circle means another branch.
      if (!there || size(sub(there, middle)) > 0.5 * chord + close) return;
      if (depth >= 7 || (depth > 1 && size(sub(there, middle)) < close)) return [there];
      const left = between(p, there, depth + 1),
        right = left && between(there, q, depth + 1);
      return right && [...left, there, ...right];
    };
    if (!(length > 1e-9)) return;
    const points = between(a, b, 0);
    return points && [a, ...points, b];
  };

  // The spline of a fillet, or the reason why there is none.
  const fillet = ({ surface: supports, spine: path, range }, faces, asTube) => {
    const radii = range.map(Math.abs);
    const spine = curveOf(path);
    const finish = ({ knots, vertices, parts }) => {
      let { period } = spine;
      if (spine.chart) {
        const real = chartParameters(spine.chart, supports, radii);
        knots.forEach((t, i) => (knots[i] = real(t)));
        if (period) period = real(spine.ts.at(-1)) - real(spine.ts[0]);
      }
      if (!vertices.every(Number.isFinite) || !knots.every((t, i) => (i ? t > knots[i - 1] : Number.isFinite(t))))
        return "its points cannot be calculated";
      return { knots, vertices, period, parts };
    };
    const typeOf = (index) => nameOf(nodes.get(index));
    if (!spine || !radii.every((r) => r > 0)) return `no path of type ${typeOf(path)}`;
    const used = spineRange(spine, faces);
    if (!used) return "no part of the path is used";
    const tube = () => Math.abs(radii[0] - radii[1]) < 1e-9 && tubePart(spine, used, radii[0], faces);
    const quick = asTube && tube();
    if (quick) return finish(quick);
    // Between the points of a chart the path is only known roughly, and a small
    // ball could end up on the wrong side.
    const known = spine.chart?.list.map((c) => supports.map((s, k) => touch(s, c, radii[k])));
    const sure = known?.map((hits) => hits.every((hit, k) => hit && Math.abs(hit.miss) < 0.01 * radii[k]));
    const likeAt = (t) => {
      const { ts } = spine.chart;
      if (spine.period) t = wrap(t, ts[0], spine.period);
      let best = -1;
      ts.forEach((x, i) => {
        if (sure[i] && (best < 0 || Math.abs(x - t) < Math.abs(ts[best] - t))) best = i;
      });
      return known[best];
    };
    let slack = 0.02;
    const arc = (t) => arcAt(spine.at(t), supports, radii, known && likeAt(t), slack);
    let arcs = used.ts.map(arc);
    // A fillet that is a little off is better than a hole.
    if (arcs.filter(Boolean).length < 2) {
      slack = 0.1;
      arcs = used.ts.map(arc);
    }
    // Keep the longest part where the ball touches both sides.
    let best = [0, 0],
      from = 0;
    for (let i = 0; i <= arcs.length; i++) {
      if (arcs[i]) continue;
      if (i - from > best[1] - best[0]) best = [from, i];
      from = i + 1;
    }
    const kept = arcs.slice(...best),
      knots = used.ts.slice(...best);
    if (kept.length < 2) {
      const part = tube();
      if (part) return finish(part);
      return `the ball does not fit between ${supports.map(typeOf).join(" and ")} on a path of type ${typeOf(path)}`;
    }
    // A support can end between two places. Go up to its end.
    const reach = (good, bad) => {
      let hit;
      for (let i = 0; i < 12; i++) {
        const t = (good + bad) / 2,
          there = arc(t);
        if (there) (good = t), (hit = there);
        else bad = t;
      }
      return hit && [good, hit];
    };
    const head = best[0] > 0 && reach(knots[0], used.ts[best[0] - 1]),
      tail = best[1] < arcs.length && reach(knots.at(-1), used.ts[best[1]]);
    if (head) knots.unshift(head[0]), kept.unshift(head[1]);
    if (tail) knots.push(tail[0]), kept.push(tail[1]);
    const whole = kept.length === arcs.length;
    if (used.ring && whole) kept[kept.length - 1] = kept[0];
    // Add places until straight lines between them follow the surface.
    const close = Math.max(...radii) * 1e-3;
    const between = (t0, arc0, t1, arc1, depth) => {
      const t = (t0 + t1) / 2,
        there = depth < 7 && arc(t);
      if (!there) return [];
      const off = [0, 1, 2].map((k) => size(there[k].map((x, c) => x - (arc0[k][c] + arc1[k][c]) / 2)));
      if (Math.max(...off) < close) return [];
      return [
        ...between(t0, arc0, t, there, depth + 1),
        [t, there],
        ...between(t, there, t1, arc1, depth + 1),
      ];
    };
    for (let i = kept.length - 1; i > 0; i--) {
      const more = between(knots[i - 1], kept[i - 1], knots[i], kept[i], 0);
      knots.splice(i, 0, ...more.map(([t]) => t));
      kept.splice(i, 0, ...more.map(([, there]) => there));
    }
    // Parasolid counts v from the second surface when the spine runs forward.
    const turned = nodes.get(path).fields.sense !== "-";
    const vertices = kept.flatMap(([a, m, b, w]) => {
      const row = turned ? [b, m, a] : [a, m, b];
      return row.flatMap((p, k) => (k === 1 ? [...p.map((x) => x * w), w] : [...p, 1]));
    });
    return finish({ knots, vertices, parts: 1 });
  };
  return { fillet, meeting };
}
