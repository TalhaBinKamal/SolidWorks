import * as T from "three";
import { featureId } from "./featureLinks";

// A 3D sketch keeps shared points in space and the curves between them:
// space = { nodes: [[x, y, z]], curves: [{ kind, n: [node...], along, length }],
// corners: { node: radius } }. It stays a "Sketch" item without 2D entities, so
// sweeps, members and curve patterns can use it as a path.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const emptySpace = () => ({ nodes: [], curves: [], corners: {} });
const vec = (space, i) => new V(...space.nodes[i]);
const linesAt = (space, i) => space.curves.filter((c) => c.kind === "line" && c.n.includes(i));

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
    if (c.kind === "line") {
      const ends = c.n.map((i, k) => {
        const p = vec(space, i), f = corner(space, i);
        return f ? p.addScaledVector(vec(space, c.n[1 - k]).sub(p).normalize(), f.back) : p;
      });
      out.push({ kind: "line", points: ends });
    } else if (c.kind === "spline" && c.n.length > 1)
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

// Hold the relations and lengths of the lines. `pins` are points that the
// edit placed; the first point drawn stays put as well when it can.
export function solveSpace(space, pins = []) {
  const P = space.nodes.map((p) => new V(...p));
  const rules = space.curves.filter((c) => c.kind === "line" && (c.along != null || c.length));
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
      if (error < 1e-9) break;
    }
    return error < 1e-6 ? pos : null;
  };
  const first = space.curves[0]?.n[0] ?? 0;
  const pos = run(new Set([...pins, first])) || run(new Set(pins));
  need(pos, "These relations and lengths cannot all be met. Remove one first.");
  return { ...space, nodes: pos.map((p) => p.toArray().map((x) => +x.toFixed(9))) };
}
// Drop points that nothing uses any more.
export function tidySpace(space) {
  const used = [...new Set(space.curves.flatMap((c) => c.n))].sort((a, b) => a - b), at = new Map(used.map((i, k) => [i, k]));
  return {
    nodes: used.map((i) => space.nodes[i]),
    curves: space.curves.map((c) => ({ ...c, n: c.n.map((i) => at.get(i)) })),
    corners: Object.fromEntries(Object.entries(space.corners || {}).filter(([i]) => at.has(+i)).map(([i, r]) => [at.get(+i), r])),
  };
}

const planes = [["XY", 2], ["YZ", 0], ["ZX", 1]];
const axes = ["X", "Y", "Z"];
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
      if (mode === "Line") next.curves.push({ kind: "line", n: [last, i], ...(along != null ? { along } : {}) });
      else {
        const open = next.curves.at(-1);
        if (chain.length > 1 && open?.kind === "spline" && open.n.at(-1) === last) open.n.push(i);
        else next.curves.push({ kind: "spline", n: [last, i] });
      }
      chosen = next.curves.length - 1;
      chain.push(i);
      // Meeting an earlier point ends the chain, as on the desktop.
      if (old) chain = [];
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
    const d = c.kind === "line" ? " · " + Number(shown(vec(space, c.n[0]).distanceTo(vec(space, c.n[1]))).toFixed(2)) + " " + len : "";
    return (c.kind === "line" ? (c.construction ? "Centerline" : "Line") : c.kind === "spline" ? "Spline" : "Point") + (i + 1) + d + (c.along != null ? " · along " + axes[c.along] : "") + (c.length ? " · dimensioned" : "");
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
      if (chain.length && mode !== "Point") add([vec(space, chain.at(-1)), hoverAt.p], hoverAt.along != null ? 0xe0a800 : 0x8fa4bd);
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
    on("radius", line || space.curves.length > 1);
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
    input("tool").value = ["Line", "Spline", "Point"].indexOf(mode);
    input("plane").value = plane;
    form.querySelector(".pm-ok").disabled = !space.curves.length;
    tell(chain.length ? "Click the next point, or press Esc to end the chain. Tab changes the plane." : "Sketching on " + planes[plane][0] + ". Click a start point. Tab changes the plane.");
    draw();
  }
  const edit = (fn) => attempt(() => {
    const next = structuredClone(space), c = next.curves[chosen], pins = fn(next, c) || [];
    space = solveSpace(next, pins);
  });
  const mm = (k) => +input(k).value / factor;
  app.openPropertyManager(item ? "Edit 3D Sketch" : "3D Sketch", [
    { title: "Sketch Tools", fields: {
      tool: { label: "Tool", options: ["Line", "Spline", "Point"], value: 0 },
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
  const list = document.createElement("div");
  list.className = "blend-list entity-list";
  list.setAttribute("aria-label", "Sketch entities");
  groups[2].prepend(list);

  form.oninput = (e) => e.stopPropagation();
  form.onchange = ({ target: { name: k } }) => {
    if (k === "tool") { mode = ["Line", "Spline", "Point"][+input("tool").value]; return endChain(); }
    if (k === "plane") { plane = +input("plane").value; return refresh(); }
    if (/^n[xyz]$/.test(k)) return;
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
