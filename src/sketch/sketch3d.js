import * as T from "three";
import { featureId } from "../features/featureLinks";

// A 3D sketch keeps shared points in space and the curves between them:
// space = { nodes: [[x, y, z]], curves: [{ kind, n: [node...], along, length }],
// corners: { node: radius }, dims: [{ type, a, b, value }] }.
// Arcs list [start, point on arc, end] and circles [center, rim, point across]. It stays a "Sketch" item without 2D entities, so
// sweeps, members and curve patterns can use it as a path.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const emptySpace = () => ({ nodes: [], curves: [], corners: {}, dims: [] });
const vec = (space, i) => new V(...space.nodes[i]);
const linesAt = (space, i) => space.curves.filter((c) => c.kind === "line" && c.n.includes(i));

// Points along an arc through three points, or a full circle around a center.
function roundPoints(space, c) {
  const [a, b, d] = c.n.map((i) => vec(space, i));
  let center, axis, turn;
  if (c.kind === "circle") {
    center = a;
    axis = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    turn = 2 * Math.PI;
  } else {
    const u = b.clone().sub(a), v = d.clone().sub(a), w = u.clone().cross(v), l = w.lengthSq();
    if (l < 1e-9) throw Error("Pick three points that are not in a line for an arc.");
    center = w.clone().cross(u).multiplyScalar(v.lengthSq()).add(v.clone().cross(w).multiplyScalar(u.lengthSq())).divideScalar(2 * l).add(a);
    axis = w.normalize();
    const p = a.clone().sub(center), q = d.clone().sub(center);
    turn = Math.atan2(p.clone().cross(q).dot(axis), p.dot(q));
    if (turn <= 0) turn += 2 * Math.PI;
  }
  const from = (c.kind === "circle" ? b : a).clone().sub(center), steps = Math.max(6, Math.ceil(T.MathUtils.radToDeg(turn) / 6));
  need(from.length() > 1e-4 && axis.lengthSq() > 0.5, "Give the curve a size.");
  return Array.from({ length: steps + 1 }, (_, k) => from.clone().applyAxisAngle(axis, (turn * k) / steps).add(center));
}
const radiusOf = (space, c) => {
  const p = roundPoints(space, c), n = Math.floor(p.length / 3);
  if (c.kind === "circle") return vec(space, c.n[0]).distanceTo(vec(space, c.n[1]));
  const a = p[0].distanceTo(p[n]), b = p[n].distanceTo(p[2 * n]), e = p[0].distanceTo(p[2 * n]), s = (a + b + e) / 2;
  return (a * b * e) / (4 * Math.sqrt(s * (s - a) * (s - b) * (s - e)));
};
// Where a filleted corner touches its two lines.
function corner(space, i) {
  const r = space.corners?.[i], pair = linesAt(space, i);
  if (!r || pair.length !== 2 || space.curves.some((c) => c.kind === "spline" && c.n.includes(i))) return null;
  const p = vec(space, i), [a, b] = pair.map((c) => vec(space, c.n[0] === i ? c.n[1] : c.n[0]).sub(p));
  const half = a.angleTo(b) / 2;
  if (half < 1e-3 || Math.PI / 2 - half < 1e-4) return null;
  const back = r / Math.tan(half), u = a.clone().normalize(), v = b.clone().normalize();
  return { pair, back, r, p, u, v, half, limits: [a.length(), b.length()] };
}
export function checkSpace(space) {
  for (const c of space.curves) {
    if (c.kind === "arc" || c.kind === "circle") roundPoints(space, c);
    if (c.kind !== "line") continue;
    const d = vec(space, c.n[0]).distanceTo(vec(space, c.n[1]));
    need(d > 1e-4, "A line has no length.");
    const used = c.n.reduce((n, i) => n + (corner(space, i)?.back || 0), 0);
    need(used < d - 1e-6, "A fillet is too large for the lines next to it.");
  }
}
// Every curve as points, with fillets in place.
export function spaceCurves(space) {
  const out = [];
  for (const c of space.curves) {
    if (c.construction) continue;
    if (c.kind === "derived") out.push(c);
    else if (c.kind === "line") {
      const ends = c.n.map((i, k) => {
        const p = vec(space, i), f = corner(space, i);
        return f ? p.addScaledVector(vec(space, c.n[1 - k]).sub(p).normalize(), f.back) : p;
      });
      out.push({ kind: "line", points: ends });
    } else if (c.kind === "arc" || c.kind === "circle") out.push({ kind: c.kind, points: roundPoints(space, c) });
    else if (c.kind === "spline" && c.n.length > 1)
      out.push({ kind: "spline", points: new T.CatmullRomCurve3(c.n.map((i) => vec(space, i)), false, "centripetal").getPoints(16 * (c.n.length - 1)) });
  }
  for (const i of Object.keys(space.corners || {})) {
    const f = corner(space, +i);
    if (!f || f.pair.some((c) => c.construction)) continue;
    const mid = f.u.clone().add(f.v).normalize(), center = f.p.clone().addScaledVector(mid, f.r / Math.sin(f.half));
    const a = f.p.clone().addScaledVector(f.u, f.back).sub(center), b = f.p.clone().addScaledVector(f.v, f.back).sub(center);
    const total = a.angleTo(b), axis = a.clone().cross(b).normalize(), steps = Math.max(4, Math.ceil(T.MathUtils.radToDeg(total) / 6));
    out.push({ kind: "arc", points: Array.from({ length: steps + 1 }, (_, k) => a.clone().applyAxisAngle(axis, (total * k) / steps).add(center)) });
  }
  return out;
}
export function spaceLines(space) {
  const out = spaceCurves(space).flatMap(({ points }) => points.slice(1).flatMap((p, i) => [points[i], p]));
  for (const c of space.curves)
    if (c.construction && c.kind === "line") {
      const [a, b] = c.n.map((i) => vec(space, i));
      for (let k = 0; k < 20; k += 2) out.push(a.clone().lerp(b, k / 20), a.clone().lerp(b, (k + 1) / 20));
    }
  for (const c of space.curves)
    if (c.kind === "point")
      for (const k of [0, 1, 2]) for (const s of [-1, 1]) out.push(vec(space, c.n[0]).add(new V().setComponent(k, s)));
  return out;
}
// The sketch as one path for a sweep or pattern.
export function spacePath(space) {
  const list = spaceCurves(space).map((c) => c.points);
  need(list.length, "Draw a connected path in the 3D sketch first.");
  const path = list.shift().slice(), near = (a, b) => a.distanceTo(b) < 1e-4;
  while (list.length) {
    const i = list.findIndex((l) => [l[0], l.at(-1)].some((p) => near(p, path[0]) || near(p, path.at(-1))));
    need(i >= 0, "Use one continuous path without gaps.");
    const next = list.splice(i, 1)[0].slice();
    if ([next[0], next.at(-1)].some((p) => near(p, path.at(-1)))) {
      if (!near(next[0], path.at(-1))) next.reverse();
      path.push(...next.slice(1));
    } else {
      if (!near(next.at(-1), path[0])) next.reverse();
      path.unshift(...next.slice(0, -1));
    }
  }
  return path;
}
export const spaceSegments = (space) => spaceCurves(space).filter((c) => c.kind === "line").map((c) => c.points);

// What a dimension between two picks measures. A pick is a list of nodes: two
// for a line, one for a point and none for the origin.
const spot = (pos, pick, k = 0) => (pick.length ? pos[pick[Math.min(k, pick.length - 1)]] : new V());
export function dimensionKind(pos, a, b) {
  if (a.length < 2 || b.length < 2) return "distance";
  const [u, v] = [a, b].map((r) => pos[r[1]].clone().sub(pos[r[0]]).normalize());
  return u.cross(v).length() < 1e-4 ? "distance" : "angle";
}
const offLine = (pos, line, p) => {
  const o = pos[line[0]], u = pos[line[1]].clone().sub(o).normalize();
  return p.clone().sub(o).cross(u).length();
};
export function measureSpace(pos, { type, a, b }) {
  if (type === "angle") {
    // Lines that meet are measured from their common point.
    const shared = a.find((i) => b.includes(i));
    const way = (r) => { const from = shared ?? r[0]; return pos[r.find((i) => i !== from)].clone().sub(pos[from]); };
    return T.MathUtils.radToDeg(way(a).angleTo(way(b)));
  }
  if (a.length > 1) return offLine(pos, a, spot(pos, b));
  return b.length > 1 ? offLine(pos, b, spot(pos, a)) : spot(pos, a).distanceTo(spot(pos, b));
}
// Move the free points of a rule along its slope until the rule holds.
function pull(pos, ids, held, f) {
  const c = f(pos), h = 1e-5, grad = [];
  let sum = 0;
  for (const i of ids)
    if (!held.has(i))
      for (const k of [0, 1, 2]) {
        const x = pos[i].getComponent(k);
        pos[i].setComponent(k, x + h);
        const g = (f(pos) - c) / h;
        pos[i].setComponent(k, x);
        grad.push([i, k, g]);
        sum += g * g;
      }
  if (sum > 1e-12) for (const [i, k, g] of grad) pos[i].setComponent(k, pos[i].getComponent(k) - (c * g) / sum);
  return Math.abs(c);
}

// Hold the relations and lengths of the lines. `pins` are points that the
// edit placed; the first point drawn stays put as well when it can.
export function solveSpace(space, pins = []) {
  const P = space.nodes.map((p) => new V(...p));
  const rules = space.curves.filter((c) => c.kind === "line" && (c.along != null || c.length));
  const more = [];
  for (const d of space.dims || []) {
    const ids = [...new Set([...d.a, ...d.b])], scale = d.type === "angle" ? 0.2 : 1;
    more.push([ids, (pos) => (measureSpace(pos, d) - d.value) * scale]);
    if (d.type === "distance" && d.a.length > 1 && d.b.length > 1)
      more.push([ids, (pos) => measureSpace(pos, { ...d, b: [d.b[1]] }) - d.value]);
  }
  for (const c of space.curves) {
    const at = (pos) => pos.map((p) => p.toArray());
    if (c.kind === "arc" && c.radius) more.push([c.n, (pos) => radiusOf({ nodes: at(pos) }, c) - c.radius]);
    if (c.kind === "circle") {
      const [o, p, q] = c.n, r = (i) => (pos) => pos[o].distanceTo(pos[i]);
      more.push([c.n, (pos) => r(p)(pos) - (c.radius || r(q)(pos))], [c.n, (pos) => r(q)(pos) - (c.radius || r(p)(pos))]);
    }
  }
  const run = (held) => {
    const pos = P.map((p) => p.clone());
    const share = (i, j) => (held.has(i) ? (held.has(j) ? [0, 0] : [0, 1]) : held.has(j) ? [1, 0] : [0.5, 0.5]);
    let error = 0;
    for (let k = 0; k < 2000; k++) {
      error = 0;
      for (const { n: [i, j], along, length } of rules) {
        const [a, b] = share(i, j), d = pos[j].clone().sub(pos[i]), want = d.clone();
        if (along != null) for (const x of [0, 1, 2]) if (x !== along) want.setComponent(x, 0);
        if (length) {
          if (want.lengthSq() < 1e-12) want.setComponent(along ?? 0, 1);
          want.setLength(length);
        }
        const off = want.sub(d);
        error = Math.max(error, off.length());
        pos[i].addScaledVector(off, -a);
        pos[j].addScaledVector(off, b);
      }
      for (const [ids, f] of more) error = Math.max(error, pull(pos, ids, held, f));
      if (error < 1e-9) break;
    }
    return error < (more.length ? 1e-5 : 1e-6) ? pos : null;
  };
  const first = space.curves[0]?.n[0] ?? 0;
  const pos = run(new Set([...pins, first])) || run(new Set(pins));
  need(pos, "These relations and lengths cannot all be met. Remove one first.");
  return { ...space, nodes: pos.map((p) => p.toArray().map((x) => +x.toFixed(9))) };
}
// Drop points that nothing uses any more.
export function tidySpace(space) {
  const used = [...new Set(space.curves.flatMap((c) => c.n))].sort((a, b) => a - b), at = new Map(used.map((i, k) => [i, k]));
  const dims = (space.dims || []).filter((d) => [...d.a, ...d.b].every((i) => at.has(i)) && [d.a, d.b].every((r) => r.length < 2 || space.curves.some((c) => c.kind === "line" && r.every((i) => c.n.includes(i)))));
  return {
    dims: dims.map((d) => ({ ...d, a: d.a.map((i) => at.get(i)), b: d.b.map((i) => at.get(i)) })),
    nodes: used.map((i) => space.nodes[i]),
    curves: space.curves.map((c) => ({ ...c, n: c.n.map((i) => at.get(i)) })),
    corners: Object.fromEntries(Object.entries(space.corners || {}).filter(([i]) => at.has(+i)).map(([i, r]) => [at.get(+i), r])),
  };
}

const planes = [["XY", 2], ["YZ", 0], ["ZX", 1]];
const axes = ["X", "Y", "Z"];
const modes = ["Line", "3 Point Arc", "Circle", "Spline", "Point"];
const kindName = (c) => c.kind === "line" ? (c.construction ? "Centerline" : "Line") : { arc: "Arc", circle: "Circle", spline: "Spline" }[c.kind] || "Point";
export function sketch3dCommand(app, item, name) {
  const { doc, camera, form } = app, { factor, len } = app.unit();
  let space = structuredClone(item?.space || emptySpace());
  let past = [], chain = [], chosen = -1, plane = 0, mode = "Line", hoverAt = null;
  const shown = (n) => Number((n * factor).toPrecision(8));
  const num = (label, value = 0, min = -1e5) => ({ label: label + " (" + len + ")", value: shown(value), min, max: 1e5 });
  const holder = new T.Group();
  app.layer.add(holder);
  const hidden = item && app.model.children.find((o) => doc.items[o.userData.id] === item);
  if (hidden) hidden.visible = false;
  const input = (k) => form.elements.namedItem(k);
  const tell = (text, bad) => {
    const el = form.querySelector(".work-status");
    el.textContent = text;
    el.classList.toggle("invalid", !!bad);
  };
  const attempt = (fn) => {
    const before = { space, chain: chain.slice(), chosen };
    try {
      fn();
      checkSpace(space);
      past.push(before);
      refresh();
    } catch (error) {
      ({ space, chain, chosen } = before);
      refresh();
      tell(error.message, true);
    }
  };
  const nodeAt = (p) => space.nodes.findIndex((q) => new V(...q).distanceTo(p) < 1e-4);
  // Add the next point of the chain, and the line or spline leading to it.
  const place = (p, along) => {
    // Clicking the last point again, as a double-click does, ends the chain.
    if (chain.length && nodeAt(p) === chain.at(-1)) return endChain();
    attempt(() => {
    const next = structuredClone(space);
    let i = nodeAt(p);
    const old = i >= 0;
    if (!old) i = next.nodes.push(p.toArray()) - 1;
    const last = chain.at(-1);
    if (mode === "Point") {
      next.curves.push({ kind: "point", n: [i] });
      chain = [];
    } else if (last == null) chain = [i];
    else {
      if (mode === "Circle") {
        // The third node keeps the circle in the plane it was drawn on.
        const o = vec(next, last), r = vec(next, i).sub(o), n = new V().setComponent(planes[plane][1], 1);
        const across = n.cross(r);
        need(across.length() > 1e-6, "Move the rim point within the sketch plane.");
        next.nodes.push(o.add(across.setLength(r.length())).toArray());
        next.curves.push({ kind: "circle", n: [last, i, next.nodes.length - 1] });
      } else if (mode === "3 Point Arc") {
        if (chain.length < 2) { chain.push(i); space = next; return; }
        next.curves.push({ kind: "arc", n: [chain[0], i, chain[1]] });
      } else if (mode === "Line") next.curves.push({ kind: "line", n: [last, i], ...(along != null ? { along } : {}) });
      else {
        const open = next.curves.at(-1);
        if (chain.length > 1 && open?.kind === "spline" && open.n.at(-1) === last) open.n.push(i);
        else next.curves.push({ kind: "spline", n: [last, i] });
      }
      chosen = next.curves.length - 1;
      chain.push(i);
      // Meeting an earlier point ends the chain, as on the desktop.
      if (old || mode === "Circle" || mode === "3 Point Arc") chain = [];
    }
    space = next;
    });
  };
  const endChain = () => {
    chain = [];
    hoverAt = null;
    refresh();
  };
  const label = (c, i) => {
    const d = c.kind === "arc" || c.kind === "circle" ? " · R " + Number(shown(radiusOf(space, c)).toFixed(2)) + " " + len : c.kind === "line" ? " · " + Number(shown(vec(space, c.n[0]).distanceTo(vec(space, c.n[1]))).toFixed(2)) + " " + len : "";
    return kindName(c) + (i + 1) + d + (c.along != null ? " · along " + axes[c.along] : "") + (c.length ? " · dimensioned" : "");
  };
  function draw() {
    for (const o of holder.children.splice(0)) {
      o.geometry.dispose();
      o.material.dispose();
    }
    const add = (points, color, Type = T.LineSegments) => {
      if (!points.length) return;
      const o = new Type(new T.BufferGeometry().setFromPoints(points), Type === T.Points ? new T.PointsMaterial({ color, size: 7, sizeAttenuation: false, depthTest: false }) : new T.LineBasicMaterial({ color, depthTest: false }));
      o.renderOrder = 95;
      holder.add(o);
    };
    add(spaceLines(space), 0x165bc2);
    const c = space.curves[chosen];
    if (c) add(spaceLines({ ...space, corners: {}, curves: [{ ...c, construction: false }] }), 0x12b5ff);
    add(space.nodes.map((p) => new V(...p)), 0x123f8c, T.Points);
    if (hoverAt) {
      add([hoverAt.p], hoverAt.snap ? 0xff8a1e : 0x2fa84f, T.Points);
      const arc = mode === "3 Point Arc" && chain.length > 1;
      if (arc) try {
        const p = roundPoints({ nodes: [space.nodes[chain[0]], hoverAt.p.toArray(), space.nodes[chain[1]]] }, { kind: "arc", n: [0, 1, 2] });
        add(p.slice(1).flatMap((q, i) => [p[i], q]), 0x8fa4bd);
      } catch { /* The three points are still in a line. */ }
      if (chain.length && mode !== "Point" && !arc) add([vec(space, chain.at(-1)), hoverAt.p], hoverAt.along != null ? 0xe0a800 : 0x8fa4bd);
    }
    app.render();
  }
  function refresh() {
    const c = space.curves[chosen], line = c?.kind === "line";
    const on = (k, yes) => {
      const e = input(k);
      if (e) { e.closest(".pm-row").hidden = !yes; e.disabled = !yes; }
    };
    const set = (k, v) => { input(k).value = shown(v); };
    for (const k of ["length", "fixLength", "relation", "construction"]) on(k, line);
    for (const k of ["sx", "sy", "sz"]) on(k, !!c);
    for (const k of ["ex", "ey", "ez"]) on(k, !!c && c.n.length > 1);
    on("radius", line);
    const round = c?.kind === "arc" || c?.kind === "circle";
    for (const k of ["size", "fixSize"]) on(k, round);
    if (round) {
      set("size", radiusOf(space, c));
      input("fixSize").checked = !!c.radius;
    }
    if (c) {
      vec(space, c.n[0]).toArray().forEach((x, k) => set("s" + "xyz"[k], x));
      vec(space, c.n.at(-1)).toArray().forEach((x, k) => set("e" + "xyz"[k], x));
    }
    if (line) {
      set("length", vec(space, c.n[0]).distanceTo(vec(space, c.n[1])));
      input("fixLength").checked = !!c.length;
      input("relation").value = c.along == null ? 0 : c.along + 1;
      input("construction").checked = !!c.construction;
      set("radius", space.corners[c.n[1]] || space.corners[c.n[0]] || 0);
    }
    list.replaceChildren(...space.curves.map((x, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label(x, i);
      b.classList.toggle("active", i === chosen);
      b.onclick = () => { chosen = i === chosen ? -1 : i; refresh(); };
      return b;
    }));
    list.hidden = !space.curves.length;
    input("tool").value = modes.indexOf(mode);
    fillPicks();
    input("plane").value = plane;
    form.querySelector(".pm-ok").disabled = !space.curves.length;
    tell(chain.length && mode === "Circle" ? "Click a point on the circle." : chain.length && mode === "3 Point Arc" ? (chain.length > 1 ? "Click a point on the arc." : "Click the end of the arc.") : chain.length ? "Click the next point, or press Esc to end the chain. Tab changes the plane." : "Sketching on " + planes[plane][0] + ". Click a start point. Tab changes the plane.");
    draw();
  }
  const edit = (fn) => attempt(() => {
    const next = structuredClone(space), c = next.curves[chosen], pins = fn(next, c) || [];
    space = solveSpace(next, pins);
  });
  const mm = (k) => +input(k).value / factor;
  app.openPropertyManager(item ? "Edit 3D Sketch" : "3D Sketch", [
    { title: "Sketch Tools", fields: {
      tool: { label: "Tool", options: modes, value: 0 },
      plane: { label: "Sketch plane (Tab)", options: planes.map((p) => p[0]), value: 0 },
    } },
    { title: "Next Point", fields: { nx: num("X"), ny: num("Y"), nz: num("Z") } },
    { title: "Entities", fields: {
      relation: { label: "Relation", options: ["None", "Along X", "Along Y", "Along Z"], value: 0 },
      length: num("Length", 1, 0.001),
      fixLength: { label: "Dimension the length", type: "checkbox", value: false },
      construction: { label: "For construction", type: "checkbox", value: false },
      sx: num("Start X"), sy: num("Start Y"), sz: num("Start Z"),
      ex: num("End X"), ey: num("End Y"), ez: num("End Z"),
      radius: num("End fillet", 0, 0),
      size: num("Radius", 1, 0.001),
      fixSize: { label: "Dimension the radius", type: "checkbox", value: false },
    } },
    { title: "Dimension Between", fields: {
      first: { label: "First entity", options: ["Origin"], value: 0 },
      second: { label: "Second entity", options: ["Origin"], value: 0 },
      between: { label: "Value", value: 0, min: 0, max: 1e5 },
    } },
  ], () => {
    const made = tidySpace(space);
    app.change(() => {
      if (item) doc.items[doc.items.indexOf(item)] = { ...item, space: made };
      else doc.items.push({ type: "Sketch", name, plane: "Front", planeOffset: 0, entities: [], x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, space: made });
      // An id lets sweeps and members follow later edits.
      featureId(doc, item ? doc.items.find((f) => f.space === made) : doc.items.at(-1));
    });
  }, {
    icon: "3D Sketch", status: true,
    info: "Click points in the view. Lines drawn along an axis keep that relation. Points snap to the sketch, the origin and model corners.",
    onCleanup() {
      window.removeEventListener("keydown", keys, true);
      app.setReferencePicker(null);
      form.oninput = form.onchange = null;
      for (const o of holder.children.splice(0)) {
        o.geometry.dispose();
        o.material.dispose();
      }
      app.layer.remove(holder);
      if (hidden) hidden.visible = true;
      app.render();
    },
  });
  const groups = form.querySelectorAll(".pm-group-content");
  const buttons = (group, made) => {
    const row = document.createElement("div");
    row.className = "pm-tools";
    for (const [text, fn] of made) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = text;
      b.onclick = fn;
      row.append(b);
    }
    group.append(row);
    return row;
  };
  buttons(groups[0], [["End chain", endChain], ["Undo", () => {
    const last = past.pop();
    if (last) ({ space, chain, chosen } = last);
    refresh();
  }]]);
  const addPoint = () => {
    const p = new V(mm("nx"), mm("ny"), mm("nz"));
    place(p, alongOf(p));
  };
  buttons(groups[1], [["Add point", addPoint]]);
  buttons(groups[2], [["Delete entity", () => {
    if (!space.curves[chosen]) return tell("Select an entity in the list first.", true);
    attempt(() => {
      space = tidySpace({ ...structuredClone(space), curves: space.curves.filter((_, i) => i !== chosen) });
      chain = [];
      chosen = -1;
    });
  }]]);
  // Lines and points that a dimension can measure between.
  let picks = [];
  const fillPicks = () => {
    picks = [["Origin", []]];
    space.curves.forEach((c, i) => {
      const name = kindName(c) + (i + 1);
      if (c.kind === "line") picks.push([name, c.n]);
      if (c.kind === "point") picks.push([name, c.n]);
      else if (c.kind === "circle") picks.push([name + " center", [c.n[0]]]);
      else picks.push([name + " start", [c.n[0]]], [name + " end", [c.n.at(-1)]]);
    });
    for (const k of ["first", "second"]) {
      const field = input(k), was = field.selectedOptions[0]?.textContent;
      field.replaceChildren(...picks.map(([name], i) => new Option(name, i, false, name === was)));
    }
    measurePick();
    dimList.replaceChildren(...(space.dims || []).map((d, i) => {
      const b = document.createElement("button"), named = (r) => picks.find(([, n]) => n.join() === r.join())?.[0] || "Point";
      b.type = "button";
      b.textContent = named(d.a) + " to " + named(d.b) + " · " + (d.type === "angle" ? Number(d.value.toFixed(2)) + "°" : Number(shown(d.value).toFixed(3)) + " " + len) + " ×";
      b.title = "Delete this dimension";
      b.onclick = () => attempt(() => { space = { ...structuredClone(space), dims: space.dims.filter((_, k) => k !== i) }; });
      return b;
    }));
    dimList.hidden = !space.dims?.length;
  };
  const picked = () => ["first", "second"].map((k) => picks[+input(k).value]?.[1] || []);
  const measurePick = () => {
    const [a, b] = picked(), pos = space.nodes.map((p) => new V(...p));
    const same = a.join() === b.join(), type = same ? "distance" : dimensionKind(pos, a, b), value = same ? 0 : measureSpace(pos, { type, a, b });
    input("between").value = type === "angle" ? Number(value.toFixed(6)) : shown(value);
    const text = input("between").closest(".pm-row").querySelector("label, span");
    if (text?.firstChild) text.firstChild.textContent = type === "angle" ? "Angle (°)" : "Distance (" + len + ")";
    return { a, b, type, same };
  };
  const dimList = document.createElement("div");
  dimList.className = "blend-list entity-list";
  dimList.setAttribute("aria-label", "Dimensions");
  buttons(groups[3], [["Add dimension", () => {
    const value = +input("between").value, { a, b, type, same } = measurePick();
    if (same) return tell("Choose two different entities.", true);
    attempt(() => {
      need(type === "angle" ? value > 0 && value < 180 : value > 0, "Enter a value above zero" + (type === "angle" ? " and below 180." : "."));
      const next = structuredClone(space), key = (d) => [d.a.join(), d.b.join()].sort().join("/");
      const d = { type, a, b, value: type === "angle" ? value : value / factor };
      next.dims = [...(next.dims || []).filter((x) => key(x) !== key(d)), d];
      space = solveSpace(next);
    });
  }]]);
  groups[3].append(dimList);
  const list = document.createElement("div");
  list.className = "blend-list entity-list";
  list.setAttribute("aria-label", "Sketch entities");
  groups[2].prepend(list);

  form.oninput = (e) => e.stopPropagation();
  form.onchange = ({ target: { name: k } }) => {
    if (k === "tool") { mode = modes[+input("tool").value]; return endChain(); }
    if (k === "plane") { plane = +input("plane").value; return refresh(); }
    if (/^n[xyz]$/.test(k) || k === "between") return;
    if (k === "first" || k === "second") return void measurePick();
    if (!space.curves[chosen]) return;
    if (/^[se][xyz]$/.test(k))
      return edit((next, c) => {
        const i = k[0] === "s" ? c.n[0] : c.n.at(-1);
        next.nodes[i]["xyz".indexOf(k[1])] = mm(k);
        return [i];
      });
    if (k === "length" || k === "fixLength")
      return edit((next, c) => {
        const keep = input("fixLength").checked, value = k === "length" ? mm("length") : vec(next, c.n[0]).distanceTo(vec(next, c.n[1]));
        need(value > 0, "Enter a length above zero.");
        // Everything after the line moves along with its far end.
        const [a, b] = c.n, shift = vec(next, b).sub(vec(next, a)).setLength(value).add(vec(next, a)).sub(vec(next, b));
        const far = new Set([b]);
        for (let grew = true; grew; ) {
          grew = false;
          for (const x of next.curves)
            if (x !== c && x.n.some((i) => far.has(i)) && !x.n.includes(a)) for (const i of x.n) if (!far.has(i)) { far.add(i); grew = true; }
        }
        for (const i of far) next.nodes[i] = vec(next, i).add(shift).toArray();
        delete c.length;
        if (keep) c.length = value;
      });
    if (k === "size" || k === "fixSize")
      return edit((next, c) => {
        const r = k === "size" ? mm("size") : radiusOf(next, c);
        need(r > 0, "Enter a radius above zero.");
        if (c.kind === "circle")
          for (const i of c.n.slice(1)) { const o = vec(next, c.n[0]); next.nodes[i] = vec(next, i).sub(o).setLength(r).add(o).toArray(); }
        else if (k === "size") {
          // Keep both ends and move the middle point onto the new radius.
          const [a, m, b] = c.n.map((i) => vec(next, i)), mid = a.clone().add(b).multiplyScalar(0.5), half = a.distanceTo(b) / 2;
          need(r >= half - 1e-9, "The radius is too small to reach both ends.");
          const up = m.sub(mid), u = b.clone().sub(a).normalize();
          up.addScaledVector(u, -up.dot(u)).normalize();
          next.nodes[c.n[1]] = mid.addScaledVector(up, r - Math.sqrt(Math.max(0, r * r - half * half))).toArray();
        }
        delete c.radius;
        if (input("fixSize").checked) c.radius = r;
        return c.n;
      });
    if (k === "relation")
      return edit((next, c) => {
        delete c.along;
        if (+input("relation").value) c.along = +input("relation").value - 1;
      });
    if (k === "construction") return edit((next, c) => { c.construction = input("construction").checked; });
    if (k === "radius")
      return edit((next, c) => {
        const r = mm("radius"), i = [c.n[1], c.n[0]].find((n) => linesAt(next, n).length === 2);
        need(i != null, "A fillet needs a second line at the end of this one.");
        if (r > 0) next.corners[i] = r;
        else for (const n of c.n) delete next.corners[n];
      });
  };
  // Where the pointer meets the sketch plane through the last point.
  const locate = (e, tolerance, vertex) => {
    const rect = app.canvas.getBoundingClientRect(), ray = new T.Raycaster();
    const at = new T.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
    ray.setFromCamera(at, camera);
    const reach = Math.max(8, tolerance) / camera.zoom;
    let snap = vertex?.clone(), low = reach;
    for (const p of [new V(), ...space.nodes.map((q) => new V(...q))]) {
      const d = ray.ray.distanceToPoint(p);
      if (d < low) [snap, low] = [p, d];
    }
    if (snap) return { p: snap, snap: true };
    const last = chain.length ? vec(space, chain.at(-1)) : new V(), n = planes[plane][1];
    const normal = new V().setComponent(n, 1);
    const p = ray.ray.intersectPlane(new T.Plane().setFromNormalAndCoplanarPoint(normal, last), new V());
    if (!p) return null;
    const step = 10 ** Math.max(-3, Math.ceil(Math.log10(0.7 / (camera.zoom * factor)))) / factor;
    for (const k of [0, 1, 2]) p.setComponent(k, k === n ? last.getComponent(k) : Math.round(p.getComponent(k) / step) * step);
    let along;
    if (chain.length && mode === "Line") {
      const d = p.clone().sub(last), [u, v] = [0, 1, 2].filter((k) => k !== n);
      const close = (x) => Math.abs(d.getComponent(x)) < reach;
      const free = close(u) ? (close(v) ? null : v) : close(v) ? u : null;
      if (free != null) {
        along = free;
        p.setComponent(free === u ? v : u, last.getComponent(free === u ? v : u));
      }
    }
    return { p, along };
  };
  const alongOf = (p) => {
    if (!chain.length || mode !== "Line") return undefined;
    const d = p.clone().sub(vec(space, chain.at(-1))), big = [0, 1, 2].filter((k) => Math.abs(d.getComponent(k)) > 1e-6);
    return big.length === 1 ? big[0] : undefined;
  };
  app.setSpacePicker({
    move(e, tolerance) {
      if (!e) { hoverAt = null; return draw(); }
      hoverAt = locate(e, tolerance);
      if (hoverAt) hoverAt.p.toArray().forEach((x, k) => { input("n" + "xyz"[k]).value = Number(shown(x).toFixed(4)); });
      draw();
    },
    select(e, tolerance, vertex) {
      const at = locate(e, tolerance, vertex);
      if (!at) return tell("This plane is seen edge on. Press Tab to change it.", true);
      place(at.p, at.along ?? (at.snap ? undefined : alongOf(at.p)));
    },
  });
  function keys(e) {
    if (e.key === "Tab" && !e.target.closest?.("#prop-form")) {
      plane = (plane + 1) % 3;
      hoverAt = null;
      refresh();
    } else if (e.key === "Enter" && /^n[xyz]$/.test(e.target.name || "")) addPoint();
    else if (e.key === "Escape" && chain.length) endChain();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  window.addEventListener("keydown", keys, true);
  refresh();
}
