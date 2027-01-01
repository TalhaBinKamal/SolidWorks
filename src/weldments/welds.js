import * as T from "three";
import { modelEdges } from "../geometry/modelEdges";
import { featureId } from "../features/featureLinks";

// Cosmetic weld beads, as in Weldments > Weld Bead. Only the two bodies, the
// picked spot and the sizes are kept. The path is found again from the
// geometry on every rebuild, so beads follow the parts they join.
const V = T.Vector3, TOL = 2e-3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const weldModes = ["Selection", "Both sides", "All around"];

function triangles(mesh, near) {
  const p = mesh.geometry.attributes.position, { index } = mesh.geometry, out = [];
  const at = (i) => new V().fromBufferAttribute(p, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
  const n = index?.count ?? p.count;
  for (let i = 0; i + 2 < n; i += 3) {
    const t = new T.Triangle(at(i), at(i + 1), at(i + 2));
    const box = new T.Box3().setFromPoints([t.a, t.b, t.c]);
    if (!box.intersectsBox(near)) continue;
    const normal = t.getNormal(new V());
    if (normal.lengthSq() > 0.5) out.push({ t, normal, box: box.expandByScalar(TOL) });
  }
  return out;
}
const touching = (list, p, tol = TOL) => {
  const q = new V();
  return list.filter((x) => x.box.containsPoint(p) && x.t.closestPointToPoint(p, q).distanceTo(p) < tol);
};
// The part of a line inside a triangle lying in the same plane.
function clip(a, b, { t, normal }) {
  if (Math.abs(a.clone().sub(t.a).dot(normal)) > TOL || Math.abs(b.clone().sub(t.a).dot(normal)) > TOL) return null;
  let lo = 0, hi = 1;
  for (const [p, q] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]]) {
    const inward = normal.clone().cross(q.clone().sub(p)).normalize();
    const x = a.clone().sub(p).dot(inward) + TOL / 4, y = b.clone().sub(p).dot(inward) + TOL / 4;
    if (x < 0 && y < 0) return null;
    if (x < 0) lo = Math.max(lo, x / (x - y));
    if (y < 0) hi = Math.min(hi, x / (x - y));
  }
  return hi - lo > 1e-6 ? [lo, hi] : null;
}
function seamsOn(mesh, mine, other, near) {
  const { index, attributes: { position: edges } } = modelEdges(mesh.geometry), out = [];
  for (let i = 0; i < index.count; i += 2) {
    const [a, b] = [0, 1].map((k) => new V().fromBufferAttribute(edges, index.getX(i + k)).applyMatrix4(mesh.matrixWorld));
    if (a.distanceTo(b) < TOL * 2 || !new T.Box3().setFromPoints([a, b]).intersectsBox(near)) continue;
    // Runs lying on each face of the other body.
    const runs = [];
    for (const x of other) {
      const c = clip(a, b, x);
      if (!c) continue;
      const run = runs.find((r) => r.normal.dot(x.normal) > 0.9999);
      run ? run.parts.push(c) : runs.push({ normal: x.normal, parts: [c] });
    }
    for (const { normal, parts } of runs) {
      parts.sort((x, y) => x[0] - y[0]);
      const joined = [];
      for (const [lo, hi] of parts) {
        const last = joined.at(-1);
        if (last && lo <= last[1] + 1e-4) last[1] = Math.max(last[1], hi);
        else joined.push([lo, hi]);
      }
      for (const [lo, hi] of joined) {
        const p = a.clone().lerp(b, lo), q = a.clone().lerp(b, hi), d = q.clone().sub(p).normalize(), mid = p.clone().lerp(q, 0.5);
        const faces = [];
        for (const x of touching(mine, mid)) if (Math.abs(x.normal.dot(d)) < 0.01 && !faces.some((n) => n.dot(x.normal) > 0.999)) faces.push(x.normal);
        // One face touches the other body. The bead lies against the next one.
        if (!faces.some((n) => n.dot(normal) < -0.99)) continue;
        for (const side of faces) {
          if (side.dot(normal) < -0.99) continue;
          const along = (n, toward) => {
            const v = n.clone().cross(d).normalize();
            return v.dot(toward) < 0 ? v.negate() : v;
          };
          const u = along(normal, side), w = along(side, normal), step = 0.05;
          // The surface of the other body carries on past the edge: a fillet weld.
          if (touching(other, mid.clone().addScaledVector(u, step), 0.01).some((x) => x.normal.dot(normal) > 0.99))
            out.push({ p, q, u, w, side });
          // Both bodies end here in one flush face: a butt weld.
          else if (touching(other, mid.clone().addScaledVector(w, -step), 0.01).some((x) => x.normal.dot(side) > 0.999))
            out.push({ p, q, u: w.clone().negate(), w, side, butt: true });
        }
      }
    }
  }
  return out;
}
// Every weldable edge between two bodies, joined into runs.
export function weldRuns(a, b) {
  for (const m of [a, b]) m.updateWorldMatrix(true, false);
  const near = new T.Box3().setFromObject(a).expandByScalar(0.1).intersect(new T.Box3().setFromObject(b).expandByScalar(0.1));
  if (near.isEmpty()) return [];
  const A = triangles(a, near), B = triangles(b, near);
  const list = seamsOn(a, A, B, near);
  const line = new T.Line3();
  for (const s of seamsOn(b, B, A, near)) {
    const mid = s.p.clone().lerp(s.q, 0.5);
    if (!list.some((x) => x.side.dot(s.side) > 0.99 && line.set(x.p, x.q).closestPointToPoint(mid, true, new V()).distanceTo(mid) < 0.01)) list.push(s);
  }
  const runs = [];
  while (list.length) {
    const run = [list.shift()];
    for (;;) {
      const end = run.at(-1).q, start = run[0].p;
      const turn = (s) => ({ ...s, p: s.q, q: s.p });
      let k = list.findIndex((s) => s.p.distanceTo(end) < 0.01 || s.q.distanceTo(end) < 0.01);
      if (k >= 0) {
        const [s] = list.splice(k, 1);
        run.push(s.p.distanceTo(end) < 0.01 ? s : turn(s));
        continue;
      }
      k = list.findIndex((s) => s.p.distanceTo(start) < 0.01 || s.q.distanceTo(start) < 0.01);
      if (k < 0) break;
      const [s] = list.splice(k, 1);
      run.unshift(s.q.distanceTo(start) < 0.01 ? s : turn(s));
    }
    run.closed = run.length > 1 && run[0].p.distanceTo(run.at(-1).q) < 0.01;
    runs.push(run);
  }
  return runs;
}
const lengthOf = (path) => path.reduce((n, s) => n + s.p.distanceTo(s.q), 0);
const spotOf = (mesh, f) => {
  const box = new T.Box3().setFromObject(mesh), size = box.getSize(new V());
  return box.min.clone().add(new V(...f).multiply(size));
};
export const spotIn = (mesh, p) => {
  const box = new T.Box3().setFromObject(mesh), size = box.getSize(new V());
  return p.clone().sub(box.min).toArray().map((x, i) => x / (size.getComponent(i) || 1));
};
// The runs one bead covers. `w.at` is where the first body was picked.
export function weldPaths(w, a, b) {
  const runs = weldRuns(a, b);
  need(runs.length, "These bodies do not touch along an edge. Pick two bodies that meet.");
  let run, k = 0;
  if (w.at) {
    const p = spotOf(a, w.at), n = w.normal && new V(...w.normal);
    let best = Infinity;
    for (const r of runs)
      r.forEach((s, i) => {
        // Edges of the picked face come before nearer edges of other faces.
        const d = new T.Line3(s.p, s.q).closestPointToPoint(p, true, new V()).distanceTo(p) + (n && s.side.dot(n) < 0.99 ? 1e5 : 0);
        if (d < best) [best, run, k] = [d, r, i];
      });
  } else {
    run = runs.reduce((x, r) => (lengthOf(r) > lengthOf(x) ? r : x));
    k = run.reduce((m, s, i) => (s.p.distanceTo(s.q) > run[m].p.distanceTo(run[m].q) + 1e-6 ? i : m), 0);
  }
  if (w.mode === 2) return [run];
  // A side runs on through smooth changes of direction only.
  const grow = (at) => {
    const out = [run[at]], n = run.length;
    const smooth = (x, y) => x.side.dot(y.side) > 0.94;
    for (let i = 1; i < n; i++) {
      const s = run[(at + i) % n];
      if ((!run.closed && at + i >= n) || !smooth(out.at(-1), s)) break;
      out.push(s);
    }
    for (let i = 1; i < n && out.length < n; i++) {
      const s = run[(at - i + n) % n];
      if ((!run.closed && at - i < 0) || !smooth(out[0], s) || out.includes(s)) break;
      out.unshift(s);
    }
    return out;
  };
  const one = grow(k);
  if (w.mode !== 1) return [one];
  // The far side is often a separate run when the plate ends are free.
  const far = runs.flatMap((r) => r.map((s, i) => ({ r, s, i }))).filter((x) => !one.includes(x.s) && x.s.side.dot(run[k].side) < -0.94);
  need(far.length, "There is no matching edge on the other side.");
  const mid = run[k].p.clone().lerp(run[k].q, 0.5);
  const near = far.reduce((x, y) => {
    const d = ({ s }) => new T.Line3(s.p, s.q).closestPointToPoint(mid, true, new V()).distanceTo(mid);
    return d(y) < d(x) ? y : x;
  });
  ({ r: run } = near);
  return [one, grow(near.i)];
}
// Cut a path to the start, length and gaps asked for.
function pieces(path, w, second) {
  const total = lengthOf(path), from = w.partial ? w.start : 0, to = w.partial ? Math.min(total, w.start + w.length) : total;
  need(from < total, "The start point lies beyond the end of the weld.");
  const spans = [];
  if (!w.intermittent) spans.push([from, to]);
  else {
    const pitch = w.pitched ? w.pitch : w.weld + w.gap;
    need(pitch > w.weld, "Make the pitch longer than each weld.");
    for (let s = from + (second && w.staggered ? pitch / 2 : 0); s < to - 1e-6; s += pitch) spans.push([s, Math.min(to, s + w.weld)]);
  }
  return spans.map(([lo, hi]) => {
    const out = [];
    let s = 0;
    for (const x of path) {
      const d = x.p.distanceTo(x.q), a = Math.max(lo, s), b = Math.min(hi, s + d);
      if (b - a > 1e-6) out.push({ ...x, p: x.p.clone().lerp(x.q, (a - s) / d), q: x.p.clone().lerp(x.q, (b - s) / d) });
      s += d;
    }
    return out;
  });
}
export function weldBead(w, a, b) {
  const paths = weldPaths(w, a, b), v = [];
  let length = 0;
  paths.forEach((path, k) => {
    for (const piece of pieces(path, w, k === 1)) {
      length += lengthOf(piece);
      const loop = piece.length === path.length && path.length > 2 && piece[0].p.distanceTo(piece.at(-1).q) < 0.01;
      piece.forEach((s, i) => {
        // Neighbouring beads share one section, so corners are filled.
        const section = (at, other) => {
          const size = w.size, u = s.u.clone(), n = s.w.clone();
          const near = other && !s.butt && !other.butt && other.w.dot(s.w) > 0.99;
          if (near) {
            u.add(other.u);
            u.multiplyScalar(2 / u.lengthSq());
            if (u.length() > 3) u.copy(s.u);
          }
          const out = [at];
          for (let j = 0; j <= 6; j++) {
            const t = j / 6;
            if (s.butt) {
              const h = Math.PI * t;
              out.push(at.clone().addScaledVector(s.w, (size / 2) * Math.cos(h)).addScaledVector(s.side, (size / 4) * Math.sin(h)));
            } else {
              const bulge = 1 + 0.35 * t * (1 - t);
              out.push(at.clone().addScaledVector(u, size * (1 - t) * bulge).addScaledVector(n, size * t * bulge));
            }
          }
          return out;
        };
        const before = piece[i - 1] || (loop && piece.at(-1)), after = piece[i + 1] || (loop && piece[0]);
        const A = section(s.p, before), B = section(s.q, after), n = A.length;
        for (let j = 0; j < n; j++) {
          const m = (j + 1) % n;
          v.push(A[j], B[j], B[m], A[j], B[m], A[m]);
        }
        if (!before) for (let j = 2; j < n; j++) v.push(A[0], A[j - 1], A[j]);
        if (!after) for (let j = 2; j < n; j++) v.push(B[0], B[j], B[j - 1]);
      });
    }
  });
  const g = new T.BufferGeometry().setFromPoints(v);
  g.computeVertexNormals();
  return { geometry: g, length, sides: paths.length, butt: paths[0].some((s) => s.butt) };
}

const ids = (app, w) => [w.a, w.b].map((id) => app.model.children.find((o) => o.isMesh && app.doc.items[o.userData.id]?.cadId === id));
const clear = (group) => {
  for (const o of group.children.splice(0)) {
    o.geometry?.dispose();
    o.material?.dispose();
  }
};
const beadMesh = (g, color) => new T.Mesh(g, new T.MeshPhongMaterial({ color, shininess: 60, side: T.DoubleSide, flatShading: false }));
export const weldName = (w) => (w.butt ? "Butt" : "Fillet") + " Weld";
// Draw every bead again, and note the length or the reason it is missing.
export function drawWelds(app, group, visible) {
  clear(group);
  const state = [];
  for (const w of app.doc.welds || []) {
    const [a, b] = ids(app, w);
    const gone = [w.a, w.b].some((id) => !app.doc.items.some((f) => f.cadId === id));
    if (gone || !a || !b) {
      state.push(gone ? { error: "A body this weld joins was deleted." } : { hidden: true });
      continue;
    }
    try {
      const made = weldBead(w, a, b);
      state.push(made);
      if (visible && a.visible && b.visible && !w.hidden) group.add(beadMesh(made.geometry, 0x6b6762));
      else made.geometry.dispose();
    } catch (error) {
      state.push({ error: error.message });
    }
  }
  return state;
}

export function weldCommand(app, group, index = -1) {
  const { doc } = app, { factor, len } = app.unit(), old = doc.welds?.[index];
  const solids = app.model.children.filter((o) => o.isMesh && o.visible && !o.geometry.userData.surface && doc.items[o.userData.id]);
  need(solids.length > 1, "A weld bead joins two bodies. Create or show two solid bodies that touch.");
  const items = solids.map((o) => doc.items[o.userData.id]);
  const show = (n) => Number((n * factor).toPrecision(8));
  const size = (label, value, min = 0.01) => ({ label: label + " (" + len + ")", value: show(value), min: show(min), max: 1e5 });
  const names = ["Pick a body", ...items.map((f) => f.name)];
  const pick = (id) => 1 + items.findIndex((f) => f.cadId && f.cadId === id);
  let at = old?.at, normal = old?.normal;
  const form = app.form;
  const read = (v) => {
    need(v.from && v.to, "Pick a face on the first body, then the body it is welded to.");
    need(v.from !== v.to, "Pick two different bodies.");
    const mm = (k) => v[k] / factor;
    return {
      size: mm("size"), mode: v.mode, at, normal,
      partial: !!v.partial, start: mm("start"), length: mm("length"),
      intermittent: !!v.intermittent, pitched: v.style === 1, weld: mm("weld"), gap: mm("gap"), pitch: mm("pitch"),
      staggered: !!v.staggered && v.mode === 1,
    };
  };
  const status = (text, bad) => {
    const el = form.querySelector(".work-status");
    el.textContent = text;
    el.classList.toggle("invalid", !!bad);
    form.querySelector(".pm-ok").disabled = !!bad;
  };
  const preview = new T.Group();
  group.add(preview);
  app.openPropertyManager((old ? "Edit " : "") + "Weld Bead", [
    { title: "Weld Path", fields: {
      from: { label: "Weld from", options: names, value: old ? pick(old.a) : 0 },
      to: { label: "Weld to", options: names, value: old ? pick(old.b) : 0 },
    } },
    { title: "Settings", fields: {
      size: size("Bead size", old?.size ?? 5),
      mode: { label: "Weld", options: weldModes, value: old?.mode ?? 0 },
    } },
    { title: "From/To Length", fields: {
      partial: { label: "Set the length", type: "checkbox", value: !!old?.partial },
      start: size("Start point", old?.start ?? 0, 0),
      length: size("Weld length", old?.length ?? 50),
    } },
    { title: "Intermittent Weld", fields: {
      intermittent: { label: "Intermittent weld", type: "checkbox", value: !!old?.intermittent },
      style: { label: "Defined by", options: ["Gap and weld length", "Pitch and weld length"], value: old?.pitched ? 1 : 0 },
      weld: size("Length of each weld", old?.weld ?? 10),
      gap: size("Gap", old?.gap ?? 10),
      pitch: size("Pitch", old?.pitch ?? 20),
      staggered: { label: "Staggered", type: "checkbox", value: !!old?.staggered },
    } },
    ...(old ? [{ title: "Options", fields: {
      hidden: { label: "Hide this bead", type: "checkbox", value: !!old.hidden },
      remove: { label: "Delete this bead", type: "checkbox", value: false },
    } }] : []),
  ], (v) => {
    if (v.remove) return app.change(() => doc.welds.splice(index, 1));
    const w = read(v);
    app.change(() => {
      w.a = featureId(doc, items[v.from - 1]);
      w.b = featureId(doc, items[v.to - 1]);
      doc.welds ||= [];
      w.name = old?.name || "Weld Bead" + (1 + Math.max(0, ...doc.welds.map((x) => +x.name.match(/\d+$/)?.[0] || 0)));
      if (v.hidden) w.hidden = true;
      doc.welds[old ? index : doc.welds.length] = w;
    });
    app.expand("welds");
  }, {
    icon: "Weld Bead", status: true,
    info: "Pick the face beside the joint, then the other body. Beads are cosmetic and add no mass to the bodies, as on the desktop.",
    onPreview(v) {
      clear(preview);
      const on = (k, yes) => {
        const e = form.elements.namedItem(k);
        if (e) { e.closest(".pm-row").hidden = !yes; e.disabled = !yes; }
      };
      for (const k of ["start", "length"]) on(k, v.partial);
      for (const k of ["style", "weld"]) on(k, v.intermittent);
      on("gap", v.intermittent && !v.style);
      on("pitch", v.intermittent && !!v.style);
      on("staggered", v.intermittent && v.mode === 1);
      try {
        const w = read(v);
        need(form.checkValidity(), "Enter a valid value in each highlighted field.");
        const made = weldBead(w, solids[v.from - 1], solids[v.to - 1]);
        preview.add(beadMesh(made.geometry, 0xff8a1e));
        status((made.butt ? "Butt" : "Fillet") + " weld · Length " + Number(show(made.length).toFixed(3)) + " " + len);
      } catch (error) {
        status(error.message, true);
      }
      app.render();
    },
    onCleanup() {
      app.setReferencePicker(null);
      clear(preview);
      group.remove(preview);
      app.render();
    },
  });
  app.setReferencePicker(({ item, hit, support }) => {
    const i = 1 + items.indexOf(item);
    need(i, "Pick a visible solid body.");
    const { from, to } = form.elements;
    if (!+from.value || (+to.value && +from.value !== i) || +from.value === i) {
      from.value = i;
      if (+to.value === i) to.value = 0;
      at = hit ? spotIn(solids[i - 1], hit.point) : undefined;
      normal = support ? new V(...support.matrix.slice(8, 11)).normalize().toArray() : undefined;
    } else to.value = i;
    form.dispatchEvent(new Event("input"));
  }, true);
}
