import * as T from "three";
import { bodyFeatures } from "./dimxpert";
import { cylinderAxis, facePatch, meshTriangles } from "../geometry/faces";
import { components } from "../assembly/assembly";

// Evaluate tools: Deviation Analysis along edges, and Hole Alignment.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};

// --- Deviation Analysis ----------------------------------------------------
// The faces of a mesh are flat triangles. The normal of the real face at its
// border comes from the cylinder, or from how the triangles turn.
function borderNormal(tri, patch, point) {
  if (!patch.curved) return tri.normal.clone();
  const cyl = cylinderAxis(patch);
  if (cyl) {
    const n = point.clone().sub(cyl.center);
    n.addScaledVector(cyl.axis, -n.dot(cyl.axis)).normalize();
    return n.dot(tri.normal) < 0 ? n.negate() : n;
  }
  let next = null;
  for (const e of tri.edges) for (const t of e.faces) {
    if (t === tri || t.patch !== patch) continue;
    const c = t.normal.dot(tri.normal);
    if (c > 0.85 && c < 0.9999999 && (!next || c < next.dot(tri.normal))) next = t.normal;
  }
  return next ? tri.normal.clone().multiplyScalar(1.5).addScaledVector(next, -0.5).normalize() : tri.normal.clone();
}
const patchOf = (mesh, tri) => tri.patch || facePatch({ object: mesh, faceIndex: meshTriangles(mesh.geometry).indexOf(tri) });
// The whole edge between two faces that lies nearest to a picked point.
export function edgeAt(mesh, patch, point) {
  let best, limit = Infinity;
  const seg = new T.Line3(), q = new V();
  for (const e of patch.boundary) {
    const d = seg.set(e.a, e.b).closestPointToPoint(point, true, q).distanceTo(point);
    if (e.faces.length === 2 && d < limit) [best, limit] = [e, d];
  }
  need(best, "Pick a face near an edge that it shares with another face.");
  const pair = (e) => e.faces.map((t) => patchOf(mesh, t));
  const both = pair(best), list = [best];
  const pool = patch.boundary.filter((e) => e !== best && e.faces.length === 2 && pair(e).every((p) => both.includes(p)));
  for (let i = 0; i < list.length; i++)
    for (let j = pool.length - 1; j >= 0; j--)
      if ([list[i].a, list[i].b].some((p) => [pool[j].a, pool[j].b].some((r) => r.distanceTo(p) < 1e-5))) list.push(...pool.splice(j, 1));
  return { mesh, patches: both, segments: list };
}
// The angle between the two faces at evenly spaced points of an edge. It is
// zero where they are tangent.
export function deviation({ mesh, patches, segments }, count) {
  const lengths = segments.map((e) => e.a.distanceTo(e.b)), total = lengths.reduce((a, b) => a + b, 0);
  // Walk the segments from end to end.
  const left = segments.map((e, i) => ({ e, L: lengths[i] })), same = (p, q) => p.distanceTo(q) < 1e-5;
  const uses = (p) => segments.filter((e) => same(e.a, p) || same(e.b, p)).length;
  const first = segments.flatMap((e) => [e.a, e.b]).find((p) => uses(p) === 1) || segments[0].a;
  const walk = [];
  for (let at = first; left.length; ) {
    const i = left.findIndex(({ e }) => same(e.a, at) || same(e.b, at));
    if (i < 0) break;
    const [{ e, L }] = left.splice(i, 1), to = same(e.a, at) ? e.b : e.a;
    walk.push({ e, L, from: at, to });
    at = to;
  }
  return Array.from({ length: count }, (_, k) => {
    let s = (total * (k + 0.5)) / count, w = 0;
    while (w < walk.length - 1 && s > walk[w].L) s -= walk[w++].L;
    const { e, L, from, to } = walk[w], point = from.clone().lerp(to, L ? Math.min(1, s / L) : 0);
    const [a, b] = e.faces.map((t) => borderNormal(t, patches.find((p) => p === patchOf(mesh, t)), point));
    return { point, normal: a.clone().add(b).normalize(), angle: T.MathUtils.radToDeg(a.angleTo(b)) };
  });
}

// --- Hole Alignment ----------------------------------------------------------
function whole({ patch, d, o }) {
  const u = new V(...(Math.abs(d.y) > 0.9 ? [1, 0, 0] : [0, 1, 0])).cross(d).normalize(), v = d.clone().cross(u);
  const a = patch.vertices.map((p) => { const q = p.clone().sub(o); return Math.atan2(q.dot(v), q.dot(u)); }).sort((m, n) => m - n);
  return a.every((t, i) => (i ? t - a[i - 1] : t + 2 * Math.PI - a.at(-1)) < Math.PI / 2);
}
// Sets of holes in different components that run side by side, closer than the
// limit but not in line. Each has its largest distance between centers.
export function misaligned(groups, limit) {
  const holes = groups.flatMap(({ name, meshes }, part) => meshes.flatMap((m) => bodyFeatures(m).filter((x) => x.kind === "axis" && x.hole && whole(x)).map((x) => {
    const s = x.patch.vertices.map((p) => p.dot(x.d));
    return { ...x, mesh: m, part, name, span: Math.max(...s) - Math.min(...s) };
  })));
  const off = (a, b) => { const g = b.o.clone().sub(a.o); return g.addScaledVector(a.d, -g.dot(a.d)).length(); };
  const near = (a, b) => Math.abs(a.d.dot(b.d)) > 0.9998 && off(a, b) <= limit + 1e-9
    && Math.abs(b.o.clone().sub(a.o).dot(a.d)) - (a.span + b.span) / 2 <= Math.max(limit, 1);
  const parent = holes.map((_, i) => i), root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  holes.forEach((a, i) => holes.forEach((b, j) => { if (j > i && a.part !== b.part && near(a, b)) parent[root(i)] = root(j); }));
  const sets = new Map();
  holes.forEach((h, i) => sets.set(root(i), [...(sets.get(root(i)) || []), h]));
  return [...sets.values()].map((list) => ({ holes: list, deviation: Math.max(0, ...list.flatMap((a, i) => list.slice(i + 1).map((b) => off(a, b)))) }))
    .filter((s) => s.holes.length > 1 && s.deviation > 1e-3).sort((a, b) => b.deviation - a.deviation);
}

// --- Panels ------------------------------------------------------------------
const row = (text, click, title) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  b.title = title;
  b.onclick = click;
  return b;
};
const say = (app, text, bad) => {
  const el = app.form.querySelector(".work-status");
  el.textContent = text;
  el.classList.toggle("invalid", !!bad);
};
export function deviationCommand(app) {
  const meshes = app.model.children.filter((o) => o.isMesh && app.doc.items[o.userData.id]);
  need(meshes.length, "Create or show a body first.");
  const edges = [];
  app.openPropertyManager("Deviation Analysis", [{ title: "Analysis Parameters", fields: {} }, { title: "Sampling", fields: {
    count: { label: "Number of sample points", value: 10, min: 1, max: 200, step: 1 },
  } }, { title: "Results", fields: {} }], () => {}, {
    icon: "Deviation Analysis", status: true,
    info: "Pick faces near the edges to check. The deviation is the angle between the two faces along the edge. It is zero where they are tangent.",
    onPreview(v) {
      const [pick, , out] = app.form.querySelectorAll(".pm-group-content");
      pick.className = "pm-group-content blend-list";
      pick.replaceChildren(...edges.map((e, i) => row("Edge " + (i + 1), () => { edges.splice(i, 1); app.form.oninput(); }, "Remove this selection")));
      app.clearOverlay();
      if (!edges.length) {
        out.replaceChildren();
        say(app, "Pick an edge.", true);
        return app.render();
      }
      const sets = edges.map((e) => deviation(e, Math.max(1, Math.round(v.count)))), all = sets.flat().map((s) => s.angle);
      const top = Math.max(...all), low = Math.min(...all), size = new T.Box3().setFromObject(app.model).getSize(new V()).length();
      for (const s of sets.flat()) {
        const t = top - low < 1e-6 ? (top < 0.5 ? 0 : 1) : (s.angle - low) / (top - low);
        const a = new T.ArrowHelper(s.normal, s.point, size * 0.06, new T.Color().setHSL(0.33 * (1 - t), 0.85, 0.42), size * 0.02, size * 0.012);
        a.traverse((o) => { o.renderOrder = 80; if (o.material) o.material.depthTest = false; });
        app.overlay.add(a);
      }
      const table = document.createElement("table");
      table.className = "mp-table";
      const cells = (tag, list) => { const r = table.insertRow(); for (const c of list) { const el = document.createElement(tag); el.textContent = c; r.append(el); } };
      cells("th", ["", "Maximum", "Average", "Minimum"]);
      sets.forEach((s, i) => { const a = s.map((x) => x.angle); cells("td", ["Edge " + (i + 1), Math.max(...a), a.reduce((m, n) => m + n, 0) / a.length, Math.min(...a)].map((n, k) => (k ? n.toFixed(2) + "°" : n))); });
      out.replaceChildren(table);
      say(app, `Maximum deviation ${top.toFixed(2)}°`);
      app.render();
    },
    onCleanup() { app.setReferencePicker(null); app.clearOverlay(); app.render(); },
  });
  app.setReferencePicker(({ hit, patch }) => {
    need(patch && hit.object.isMesh, "Pick a face near an edge.");
    const e = edgeAt(hit.object, patch, hit.point);
    if (!edges.some((o) => o.segments.includes(e.segments[0]))) edges.push(e);
    app.form.oninput();
  });
}
export function alignmentCommand(app) {
  const groups = components(app.doc).map((c) => ({
    name: c.name, meshes: app.model.children.filter((o) => o.isMesh && !o.geometry.userData.surface && c.items.includes(app.doc.items[o.userData.id])),
  })).filter((c) => c.meshes.length);
  need(groups.length > 1, "Hole Alignment compares holes in two or more components.");
  const unit = app.unit();
  let shown = -1;
  app.openPropertyManager("Hole Alignment", [{ title: "Selected Components", fields: Object.fromEntries(groups.map((g, i) => ["part" + i, { type: "checkbox", label: g.name, value: true }])) },
    { title: "Hole Center Deviation", fields: { limit: { label: `Maximum distance (${unit.len})`, value: +(unit.factor).toPrecision(4), min: 1e-4, max: 1e4 } } },
    { title: "Results", fields: {} }], () => {}, {
    icon: "Hole Alignment", status: true,
    info: "Lists holes whose centers are closer than this distance but not in line. Holes in imported bodies are included.",
    onPreview(v) {
      const out = app.form.querySelectorAll(".pm-group-content")[2];
      const sets = misaligned(groups.filter((_, i) => v["part" + i]), v.limit / unit.factor);
      if (shown >= sets.length) shown = -1;
      out.className = "pm-group-content align-list";
      out.replaceChildren(...sets.flatMap((s, i) => [
        row(`Misalignment${i + 1}: ${+(s.deviation * unit.factor).toFixed(3)} ${unit.len}`, () => { shown = shown === i ? -1 : i; app.form.oninput(); if (shown >= 0) app.zoomOverlay(); }, "Show these holes"),
        ...(shown === i ? s.holes.map((h) => { const d = document.createElement("div"); d.textContent = `${h.name} · Hole Ø${+(2 * h.r * unit.factor).toPrecision(6)}`; return d; }) : []),
      ]));
      app.clearOverlay();
      sets.forEach((s, i) => {
        if (shown >= 0 && shown !== i) return;
        for (const h of s.holes) {
          const o = new T.Mesh(new T.BufferGeometry().setFromPoints(h.patch.vertices), new T.MeshBasicMaterial({ color: 0xe61919, transparent: true, opacity: 0.6, side: T.DoubleSide, depthTest: false }));
          o.renderOrder = 80;
          app.overlay.add(o);
        }
      });
      say(app, sets.length ? `${sets.length} misalignment${sets.length > 1 ? "s" : ""} found` : "No misaligned holes found.");
      app.render();
    },
    onCleanup() { app.clearOverlay(); app.render(); },
  });
}
