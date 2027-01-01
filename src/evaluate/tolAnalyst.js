import * as T from "three";
import { bodyFeatures, liveFeature, sameFace, scheme } from "./dimxpert";
import { components } from "../assembly/assembly";

// TolAnalyst: how far a distance between two parts of an assembly can move
// within the DimXpert tolerances, in the worst case and statistically (RSS).
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const flat = (x) => x.kind === "plane";
// Parts in the order given, each with its toleranced features.
export function toleranceParts(app) {
  const s = scheme(app.doc);
  return components(app.doc).map((c) => ({
    name: c.name, items: c.items,
    features: s.features.filter((f) => !f.ref.lost && c.items.some((i) => i.cadId === f.ref.body)).map((f) => ({ ...f, ...liveFeature(f) })),
  }));
}
// The ways in which one part can sit against the parts placed before it.
export function constraintsFor(part, earlier, u) {
  const out = [];
  for (const other of earlier)
    for (const a of part.features) for (const b of other.features) {
      const along = Math.abs(a.d.dot(u)), gap = a.o.clone().sub(b.o);
      if (flat(a) && flat(b)) {
        if (along < 0.9999 || Math.abs(a.d.dot(b.d)) < 0.9999 || Math.abs(gap.dot(u)) > 1e-3) continue;
        out.push({ a, b, other, rank: a.d.dot(b.d) < 0 ? 0 : 2, text: `${a.name} ${a.d.dot(b.d) < 0 ? "on" : "flush with"} ${b.name} (${other.name})` });
      } else if (!flat(a) && !flat(b)) {
        if (along > 1e-3 || Math.abs(a.d.dot(b.d)) < 0.9999 || gap.addScaledVector(b.d, -gap.dot(b.d)).length() > 1e-3) continue;
        const fit = a.hole !== b.hole;
        out.push({ a, b, other, fit, rank: fit ? 1 : 3, text: `${a.name} ${fit ? (a.hole ? "around" : "in") : "in line with"} ${b.name} (${other.name})` });
      }
    }
  return out.sort((x, y) => x.rank - y.rank);
}
// Tolerances from one feature to another inside a part, along u. `sign` says
// whether the distance grows when the second feature moves along u.
function within(s, part, from, to, u, sign) {
  if (from.id === to.id) return [];
  const byId = new Map(part.features.map((f) => [f.id, f])), labels = new Map(s.dims.filter((d) => d.type === "datum").map((d) => [d.label, d.a]));
  const links = [];
  const at = (f) => f.o.dot(u);
  const usable = (f) => (flat(f) ? Math.abs(f.d.dot(u)) > 0.9999 : Math.abs(f.d.dot(u)) < 1e-3);
  for (const d of s.dims) {
    const a = byId.get(d.a);
    if (!a || !usable(a)) continue;
    if (d.type === "location") {
      const b = byId.get(d.b);
      if (!b || !usable(b)) continue;
      // Between two axes the dimension must lie along the measurement.
      const g = a.o.clone().sub(b.o);
      if (!flat(a) && !flat(b) && g.addScaledVector(a.d, -g.dot(a.d)).cross(u).length() > 1e-3) continue;
      links.push({ a, b, plus: d.plus, minus: d.minus, text: `${part.name}: ${a.name} to ${b.name}` });
    } else if (d.type === "gtol" && (d.symbol === 0 || d.symbol === 5))
      for (const label of d.datums) {
        const b = byId.get(labels.get(label));
        if (b && b.id !== a.id && flat(b) && usable(b)) links.push({ a, b, plus: d.zone / 2, minus: d.zone / 2, text: `${part.name}: ${a.name} ${d.symbol ? "profile" : "position"}` });
      }
  }
  const back = new Map([[from.id, null]]), queue = [from];
  while (queue.length && !back.has(to.id)) {
    const f = queue.shift();
    for (const l of links) {
      const g = l.a.id === f.id ? l.b : l.b.id === f.id ? l.a : null;
      if (g && !back.has(g.id)) { back.set(g.id, { f, l, g }); queue.push(g); }
    }
  }
  need(back.has(to.id), `${part.name} has no DimXpert location between ${from.name} and ${to.name}.`);
  const out = [];
  for (let step = back.get(to.id); step; step = back.get(step.f.id)) {
    const grows = Math.sign(at(step.g) - at(step.f) || 1) * sign > 0;
    out.push({ text: step.l.text, up: grows ? step.l.plus : step.l.minus, down: grows ? step.l.minus : step.l.plus });
  }
  return out;
}
const sizeOf = (s, f) => s.dims.find((d) => d.type === "size" && d.a === f.id);
// How a part sits on another one. In a hole with play it can move both ways.
function seat(s, c, float) {
  if (!c.fit || !float) return [];
  const [hole, pin] = c.a.hole ? [c.a, c.b] : [c.b, c.a], play = Math.max(0, hole.r - pin.r), out = [];
  const a = sizeOf(s, hole), b = sizeOf(s, pin), both = (text, t) => t > 0 && out.push({ text, up: t, down: t });
  both(`Play of ${pin.name} in ${hole.name}`, play);
  if (a) both(`Size of ${hole.name}`, a.plus / 2);
  if (b) both(`Size of ${pin.name}`, b.minus / 2);
  return out;
}
// `study`: parts in order of assembly (the first is the base), the measured
// features { part, f }, and for each later part its constraint.
export function stackUp(app, { order, from, to, seats, float }) {
  const s = scheme(app.doc), u = to.f.o.clone().sub(from.f.o), n = [from.f, to.f].find(flat)?.d;
  measurable(from.f, to.f);
  if (n) u.copy(n).multiplyScalar(Math.sign(u.dot(n)) || 1);
  else u.addScaledVector(from.f.d, -u.dot(from.f.d)).normalize();
  const nominal = Math.abs(to.f.o.clone().sub(from.f.o).dot(u));
  // From each measured feature down to the base.
  const path = (part, f) => {
    const steps = [{ part, arrive: f }];
    while (part !== order[0]) {
      const c = seats.get(part);
      need(c, `${part.name} has no constraint along the measurement.`);
      steps.at(-1).leave = c;
      part = c.other;
      steps.push({ part, arrive: part.features.find((x) => x.id === c.b.id) });
    }
    return steps;
  };
  const A = path(from.part, from.f), B = path(to.part, to.f);
  let meet = null;
  while (A.length && B.length && A.at(-1).part === B.at(-1).part) { meet = [A.pop(), B.pop()]; }
  const list = [...within(s, meet[0].part, meet[0].arrive, meet[1].arrive, u, 1)];
  for (const [steps, sign] of [[A, -1], [B, 1]])
    for (const { part, arrive, leave } of steps)
      list.push(...seat(s, leave, float), ...within(s, part, leave.a, arrive, u, sign));
  const up = list.reduce((t, c) => t + c.up, 0), down = list.reduce((t, c) => t + c.down, 0);
  const mean = nominal + list.reduce((t, c) => t + (c.up - c.down) / 2, 0), spread = Math.hypot(...list.map((c) => (c.up + c.down) / 2));
  const total = up + down || 1;
  return {
    nominal, min: nominal - down, max: nominal + up, rssMin: mean - spread, rssMax: mean + spread,
    contributors: list.map((c) => ({ ...c, share: ((c.up + c.down) / total) * 100 })).sort((a, b) => b.share - a.share),
  };
}
function measurable(a, b) {
  const along = Math.abs(a.d.dot(b.d));
  need(a.kind === b.kind ? along > 0.9999 : along < 1e-3, "Measure between parallel faces, parallel axes, or a face and an axis beside it.");
}

export function tolAnalystCommand(app) {
  const parts = toleranceParts(app);
  need(parts.length > 1, "TolAnalyst needs an assembly of two or more components.");
  need(parts.some((p) => p.features.length), "Add DimXpert dimensions to the parts first, for example with Auto Dimension Scheme.");
  const f = app.unit().factor, len = app.unit().len, picks = [];
  const saved = app.doc.dimxpert.study;
  if (saved) for (const id of saved.picks) {
    const part = parts.find((p) => p.features.some((x) => x.id === id));
    if (part) picks.push({ part, f: part.features.find((x) => x.id === id) });
  }
  const orderOf = (base) => [parts[base], ...parts.filter((_, i) => i !== base)];
  const key = (i) => "seat" + i;
  const fields = Object.fromEntries(parts.map((p, i) => [key(i), { label: p.name, options: ["-"], value: 0 }]));
  let listed = "", result = null, choices = new Map();
  // Place each part against parts that are already placed, whatever the list order.
  function solve(v) {
    need(picks.length === 2, "Pick the two features to measure between.");
    need(picks[0].part !== picks[1].part, "Pick features on two different components.");
    measurable(picks[0].f, picks[1].f);
    const u = [picks[0].f, picks[1].f].find(flat)?.d.clone() || picks[1].f.o.clone().sub(picks[0].f.o);
    if (!flat(picks[0].f) && !flat(picks[1].f)) u.addScaledVector(picks[0].f.d, -u.dot(picks[0].f.d));
    need(u.length() > 1e-6, "The two features lie in line. Pick features with a distance between them.");
    u.normalize();
    const order = orderOf(v.base), placed = [order[0]], left = order.slice(1), seats = new Map();
    choices = new Map();
    for (let again = true; again; ) {
      again = false;
      for (const part of [...left]) {
        const list = constraintsFor(part, placed, u);
        if (!list.length) continue;
        choices.set(part, list);
        placed.push(part);
        left.splice(left.indexOf(part), 1);
        again = true;
      }
    }
    for (const [part, list] of choices) {
      const i = parts.indexOf(part), old = saved?.seats?.[i], want = [v.base, picks.map((p) => p.f.id).join(), list.map((c) => c.text).join("|")].join("/");
      const el = app.form.elements[key(i)];
      if (el.dataset.list !== want) {
        el.dataset.list = want;
        el.replaceChildren(...list.map((c, k) => new Option(c.text, k)));
        el.value = Math.max(0, list.findIndex((c) => c.text === old));
      }
      seats.set(part, list[+el.value]);
    }
    return { order, from: picks[0], to: picks[1], seats, float: v.float };
  }
  app.openPropertyManager("TolAnalyst", [
    { title: "Measurement", fields: {} },
    { title: "Assembly Sequence", fields: { base: { label: "Base part", options: parts.map((p) => p.name), value: saved?.base ?? Math.max(0, parts.findIndex((p) => p.items.some((i) => i.fixed))) } } },
    { title: "Assembly Constraints", fields },
    { title: "Analysis Parameters", fields: { float: { type: "checkbox", label: "Float fasteners and pins", value: !!saved?.float } } },
    { title: "Analysis Results", fields: {} },
  ], (v) => app.change(() => {
    app.doc.dimxpert.study = { picks: picks.map((p) => p.f.id), base: v.base, float: v.float, seats: parts.map((p) => result?.seats.get(p)?.text || null) };
  }), {
    icon: "TolAnalyst", status: true,
    info: "Pick two features on different components. Each component is located on the ones before it, and the DimXpert tolerances between them add up.",
    onPreview(v) {
      const boxes = app.form.querySelectorAll(".pm-group-content"), out = boxes[4], status = app.form.querySelector(".work-status");
      boxes[0].className = "pm-group-content blend-list";
      boxes[0].replaceChildren(...picks.map((p, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = `${p.f.name} (${p.part.name})`;
        b.title = "Remove this selection";
        b.onclick = () => { picks.splice(i, 1); app.form.oninput(); };
        return b;
      }));
      let error = "";
      result = null;
      out.replaceChildren();
      try {
        const study = solve(v), r = stackUp(app, study);
        result = { ...r, seats: study.seats };
        const show = (n) => (n * f).toFixed(3) + " " + len;
        const table = document.createElement("table");
        table.className = "mp-table tol-table";
        for (const [a, b] of [["Nominal", show(r.nominal)], ["Worst case minimum", show(r.min)], ["Worst case maximum", show(r.max)], ["RSS minimum", show(r.rssMin)], ["RSS maximum", show(r.rssMax)],
          ...r.contributors.map((c) => [c.text, c.share.toFixed(1) + "%"])]) {
          const row = table.insertRow();
          row.insertCell().textContent = a;
          row.insertCell().textContent = b;
        }
        out.append(table);
      } catch (e) {
        error = e.message;
      }
      parts.forEach((p, i) => { const on = choices.has(p) && picks.length === 2; app.form.elements[key(i)].closest(".pm-row").hidden = !on; });
      status.textContent = error || `${show2(result.min * f)} to ${show2(result.max * f)} ${len} in the worst case`;
      status.classList.toggle("invalid", !!error);
      app.form.querySelector(".pm-ok").disabled = !!error;
    },
    onCleanup() { app.setReferencePicker(null); },
  });
  const show2 = (n) => n.toFixed(3);
  app.setReferencePicker(({ hit, patch, item }) => {
    const x = bodyFeatures(hit.object).find((q) => q.patch === patch);
    need(x, "Pick a flat or cylindrical face.");
    const part = parts.find((p) => p.items.includes(item));
    const found = part?.features.find((q) => q.ref.body === item.cadId && sameFace(q, x) && (flat(q) || Math.abs(q.r - x.r) < 1e-3));
    need(found, "This face has no DimXpert dimension yet. Add one first.");
    if (picks.length === 2) picks.length = 0;
    picks.push({ part, f: found });
    app.form.oninput();
  });
}
