import * as T from "three";
import { patternPanel, placementPanel, modifierPanel } from "./modifiers";
import { patternInstances, isBodyFeature } from "./bodyFeatures";
import { cylinderAxis, axisFrame } from "../geometry/faces";
import { profileFrame } from "./extrusion";
import { extractSketchShapes } from "../sketch/sketcher";
import { geometry } from "./model";

// Panels for patterns and shells that act on features inside one body.
const V = T.Vector3,
  M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const select = (label, options, value = 0) => ({ label, options, value });
const flag = (label, value = false) => ({ label, type: "checkbox", value });
const len = (label, value, min = 0.001) => ({ label, value, min, max: 1e5, dimension: true });
const poseKeys = ["x", "y", "z", "rx", "ry", "rz"];

// Operations grouped the way the tree shows them.
function seedGroups(ops) {
  const list = [];
  for (let i = 0; i < ops.length; ) {
    const count = ops[i].holeSpec?.count || 1;
    if (!isBodyFeature(ops[i].item))
      list.push({ name: ops[i].item.name || "Feature " + (i + 1), ids: ops.slice(i, i + count).map((op) => op.item.fid) });
    i += count;
  }
  return list;
}
// Values stored in the frame of a body that has moved since.
function bake(op) {
  if (!op || !poseKeys.some((k) => op[k])) return structuredClone(op);
  const frame = profileFrame({ ...op, support: null, plane: "Front", planeOffset: 0 });
  const out = structuredClone(op);
  for (const k of poseKeys) delete out[k];
  const turn = new M().extractRotation(frame);
  for (const k of ["dir1", "dir2", "axis"])
    if (out[k]) out[k] = new V(...out[k]).applyMatrix4(turn).toArray();
  for (const k of ["center", "from"])
    if (out[k]) out[k] = new V(...out[k]).applyMatrix4(frame).toArray();
  if (out.plane) out.plane = frame.clone().multiply(new M().fromArray(out.plane)).toArray();
  for (const k of ["ref1", "ref2", "axisRef", "planeRef"])
    if (out[k]) out[k].matrix = frame.clone().multiply(new M().fromArray(out[k].matrix)).toArray();
  return out;
}
const principal = [
  new M().makeRotationY(Math.PI / 2),
  new M().makeRotationX(-Math.PI / 2),
  new M(),
].map((m) => m.toArray());
const unitAxis = (i) => new V().setComponent(i, 1);

export function patternCommand(cmd, f, { size, box, datums = [], sketches, opIndex = -1, name }) {
  const edit = opIndex >= 0;
  const saved = edit ? bake(f.ops[opIndex].item) : null;
  const seeds = seedGroups((f.ops || []).slice(0, edit ? opIndex : undefined));
  const linear = cmd === "Linear Pattern",
    mirror = cmd === "Mirror",
    circular = cmd === "Circular Pattern",
    fill = cmd === "Fill Pattern",
    curve = cmd === "Curve Driven Pattern";
  const driven = fill || curve || cmd === "Sketch Driven Pattern";
  need(seeds.length || !fill, "Add a cut, hole or boss to this body first. Fill Pattern repeats features.");
  // Body patterns keep their own plan. Features share its fields.
  let bodies = null;
  if (!edit && !fill) {
    try {
      bodies = driven ? placementPanel(cmd, f, sketches, box) : patternPanel(cmd, { ...f, ops: [] }, size, datums);
    } catch (error) {
      if (!seeds.length) throw error;
    }
  } else if (!driven) bodies = patternPanel(cmd, { ...f, ops: [] }, size, datums);
  const groups = driven ? [] : bodies.groups;
  const field = (key) => groups.map((g) => g.fields[key]).find(Boolean);
  const set = (key, value) => {
    const spec = field(key);
    if (spec && value != null) spec.value = value;
  };
  const skip = new Set(saved?.skip || []);
  let keys = [];
  const picks = {};
  const choices = driven
    ? sketches.filter((s) =>
        fill
          ? extractSketchShapes(s).length
          : (curve && s.space) || s.entities.some((e) => !e.construction &&
              (curve ? ["line", "arc", "spline"] : ["point", "circle"]).includes(e.kind)))
    : [];
  if (driven) {
    if (saved?.path && !choices.some((s) => s.cadId === saved.path.cadId)) choices.unshift(saved.path);
    need(
      choices.length,
      fill ? "Draw a closed boundary in a separate sketch first."
        : curve ? "Draw an open line, arc or spline path in a separate sketch."
          : "Add a separate sketch with points or circles at the copy locations.",
    );
    const at = Math.max(0, choices.findIndex((s) => s.cadId && s.cadId === saved?.path?.cadId));
    groups.push({
      title: fill ? "Fill boundary" : "Driving sketch",
      fields: {
        sketchIndex: select("Sketch", choices.map((s) => s.name), at),
        ...(curve
          ? {
              count: { label: "Instances", value: saved?.count ?? 5, min: 2, max: 200, step: 1 },
              equal: flag("Equal spacing", saved?.equal !== false),
              spacing: len("Spacing", saved?.spacing ?? 20),
              align: flag("Tangent to curve", !!saved?.align),
            }
          : fill
            ? {
                layout: select("Layout", ["Perforation (hexagonal)", "Square"], saved?.layout ?? 0),
                spacing: len("Instance spacing", saved?.spacing ?? 15),
                margin: len("Margin", saved?.margin ?? 5, 0),
                angle: { label: "Angle (°)", value: saved?.angle ?? 0, min: -360, max: 360 },
              }
            : {}),
      },
    });
  }
  if (linear) {
    groups[1].fields.seedOnly = flag("Pattern seed only", !!saved?.seedOnly);
    if (saved) {
      const axisOf = (d) => {
        const i = [0, 1, 2].find((k) => Math.abs(d[k]) > 0.999999);
        return i == null ? 3 : d[i] < 0 ? 3 : i;
      };
      for (const [k, dir] of [["axis", "dir1"], ["axis2", "dir2"]])
        if (saved[dir]) {
          const ref = saved[dir === "dir1" ? "ref1" : "ref2"];
          set(k, ref ? 3 : axisOf(saved[dir]));
          picks[k] = { dir: new V(...saved[dir]), kept: ref };
        }
      for (const k of ["flip1", "flip2", "spacing", "count", "pitch", "rows"]) set(k, saved[k]);
    }
  }
  if (circular) {
    groups.at(-1).fields.equal = flag("Equal spacing", saved?.equal !== false);
    if (saved) {
      const d = saved.axis;
      const i = [1, 2, 0].findIndex((k) => d[k] > 0.999999);
      set("axis", saved.axisRef || i < 0 ? 3 : i);
      picks.axis = { dir: new V(...d), center: saved.center, kept: saved.axisRef };
      saved.center.forEach((x, k) => set(["cx", "cy", "cz"][k], x));
      for (const k of ["count", "angle", "reverse"]) set(k, saved[k]);
    }
  }
  if (mirror && saved) {
    const i = principal.findIndex((m) => m.every((x, k) => Math.abs(x - saved.plane[k]) < 1e-6));
    set("plane", i < 0 || saved.planeRef ? 3 : i);
    picks.plane = { matrix: saved.plane, kept: saved.planeRef };
  }
  if (seeds.length)
    groups.unshift({
      title: "Features and Bodies",
      fields: {
        ...(bodies && !edit ? { seed: select("Pattern", ["Entire body", "Selected features"], 1) } : {}),
        ...Object.fromEntries(
          seeds.map((s, i) => [
            "seed" + i,
            flag(s.name, saved ? s.ids.some((id) => saved.seeds.includes(id)) : i === seeds.length - 1),
          ]),
        ),
      },
    });
  const features = (v) => seeds.length && (edit || !bodies || v.seed === 1);
  if (!mirror)
    groups.push({
      title: "Instances to Skip",
      fields: {},
      list: {
        label: "Click an instance to skip or restore it",
        entries: () => keys.map(({ key, label }) => ({ label, off: skip.has(key) })),
        click(i) {
          const { key } = keys[i];
          if (!skip.delete(key)) skip.add(key);
        },
      },
    });

  function definition(v) {
    const p = { ...saved, type: "PatternFeature", command: cmd, name: saved?.name || name, skip: [...skip] };
    if (!skip.size) delete p.skip;
    const links = [];
    const link = (key, pick) => {
      delete p[key];
      if (pick?.kept) p[key] = pick.kept;
      else if (pick?.item || pick?.planeName) links.push({ target: p, key, pick });
    };
    if (linear) {
      const dir = (key, index) => {
        if (index < 3) return unitAxis(index);
        need(picks[key], "Pick a direction on the model.");
        return picks[key].dir;
      };
      need(Number.isInteger(v.count) && Number.isInteger(v.rows) && v.count * v.rows <= 200, "Use up to 200 instances.");
      Object.assign(p, {
        dir1: dir("axis", v.axis).toArray(), spacing: v.spacing, count: v.count, flip1: v.flip1,
        pitch: v.pitch, rows: v.rows, flip2: v.flip2, seedOnly: v.seedOnly,
      });
      need(v.spacing, "Enter a spacing.");
      if (v.rows > 1) {
        p.dir2 = dir("axis2", v.axis2).toArray();
        need(v.pitch && Math.abs(new V(...p.dir1).dot(new V(...p.dir2))) < 0.9999999, "Use different axes and nonzero spacing.");
      } else delete p.dir2;
      link("ref1", v.axis === 3 && picks.axis);
      link("ref2", v.rows > 1 && v.axis2 === 3 && picks.axis2);
    } else if (circular) {
      const ref = datums[v.datum - 1];
      need(ref?.direction || v.axis !== 3 || picks.axis, "Pick a pattern axis on the model.");
      const axis = ref?.direction ? new V(...ref.direction) : v.axis === 3 ? picks.axis.dir : unitAxis([1, 2, 0][v.axis]);
      Object.assign(p, {
        axis: axis.clone().normalize().toArray(), center: ref ? ref.center : [v.cx, v.cy, v.cz],
        count: v.count, angle: v.angle, reverse: v.reverse, equal: v.equal,
      });
      need(v.equal || v.angle * (v.count - 1) < 360, "The instances pass a full turn. Reduce the angle or count.");
      const same = picks.axis?.center?.every((x, k) => Math.abs(x - p.center[k]) < 1e-4);
      link("axisRef", v.axis === 3 && !ref && same && picks.axis);
    } else if (mirror) {
      need(v.plane < 3 || picks.plane, "Pick a flat mirror face.");
      p.plane = v.plane < 3 ? principal[v.plane] : picks.plane.matrix;
      link("planeRef", v.plane === 3 && picks.plane);
    } else {
      const sk = choices[v.sketchIndex];
      p.path = structuredClone(sk);
      if (sk !== saved?.path) links.push({ target: p, key: "path", sketch: sk });
      for (const k of ["count", "equal", "spacing", "align", "layout", "margin", "angle"]) if (v[k] != null) p[k] = v[k];
    }
    return { p, links };
  }
  return {
    info: (driven
      ? "Pick the driving sketch in the view or the flyout tree."
      : bodies.info) + (seeds.length ? " Tick the features to repeat." : ""),
    groups,
    visible(raw) {
      const on = !!features(raw);
      return {
        ...Object.fromEntries(seeds.map((_, i) => ["seed" + i, on])),
        ...(curve ? { equal: on, align: on, spacing: on && !raw.equal } : {}),
        ...(linear ? { flip2: raw.rows > 1, pitch: raw.rows > 1, axis2: raw.rows > 1 || !!raw.picking, seedOnly: raw.rows > 1 } : {}),
      };
    },
    pickReference(ref, v) {
      if (driven) {
        const index = choices.indexOf(ref.item);
        need(index >= 0, "Choose a compatible driving sketch.");
        return { sketchIndex: index };
      }
      // A cylinder gives its axis.
      const round = !mirror && cylinderAxis(ref.patch);
      const shown = round && !ref.edge ? { ...ref, edge: { ring: { normal: round.axis, center: round.center } } } : ref;
      const out = bodies.pickReference(
        { item: ref.item, hit: ref.hit, support: shown.support ?? ref.support, edge: shown.edge ?? ref.edge }, v);
      const { edge } = shown, { support } = ref;
      if (mirror) picks.plane = { matrix: support.matrix, where: { matrix: support.matrix }, item: ref.item, planeName: support.planeName, kind: "plane" };
      else {
        const dir = edge?.straight ? edge.b.clone().sub(edge.a).normalize() : edge?.ring?.normal.clone() || new V().fromArray(support.matrix, 8);
        const center = edge?.ring?.center || (edge?.straight ? edge.a : new V().fromArray(support.matrix, 12));
        const pick = { dir, center: center.toArray(), where: { matrix: axisFrame(dir, center).toArray() }, item: ref.item, kind: edge ? "axis" : "plane" };
        picks[linear && v.picking ? "axis2" : "axis"] = pick;
      }
      return out;
    },
    plan(v) {
      const { p, links } = definition(v);
      if (!features(v)) {
        need(bodies, "Tick at least one feature.");
        if (!mirror && !driven) keys = patternInstances(p);
        const angle = circular && !v.equal ? v.angle * (v.count - 1) : v.angle;
        const result = bodies.plan({ ...v, seed: 0, ...(circular ? { angle } : {}) });
        if (driven) keys = result.items.map((_, i) => ({ key: String(i), label: String(i + 2) }));
        if (!mirror) {
          // The body plan lists every position, including skipped ones.
          const all = linear
            ? Array.from({ length: v.count * v.rows - 1 }, (_, k) => ((k + 1) % v.count) + "," + Math.floor((k + 1) / v.count))
            : keys.map((k) => k.key);
          const used = new Set(keys.map((k) => k.key));
          result.items = result.items.filter((_, i) => used.has(all[i]) && !skip.has(all[i]));
        }
        need(result.items.length, "Every instance is skipped.");
        return result;
      }
      p.seeds = seeds.flatMap((s, i) => (v["seed" + i] ? s.ids : []));
      need(p.seeds.length, "Tick at least one feature to repeat.");
      const ops = [...(f.ops || [])];
      const at = edit ? opIndex : ops.length;
      if (driven) p.from = undefined;
      ops[at] = { ...(edit ? f.ops[opIndex] : {}), item: p };
      keys = driven && !curve ? previewKeys(p, f) : patternInstances(p);
      need(mirror || keys.some((k) => !skip.has(k.key)), "Every instance is skipped.");
      const count = keys.filter((k) => !skip.has(k.key)).length + 1;
      return {
        replace: true, items: [{ ...f, ops }], links,
        summary: p.name + " · " + count + " instances including seed",
      };
    },
  };
}
// Fill and sketch patterns are laid out from the seed's own position.
function previewKeys(p, f) {
  const seed = f.ops.find((op) => p.seeds.includes(op.item.fid));
  return patternInstances({ ...p, from: seedCenter(seed.item, p.path) });
}
export function seedCenter(item, path) {
  const g = geometry({ ...item, ops: [], edgeBlends: [] });
  const c = new T.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new V());
  g.dispose();
  return ontoSketch(c, path).toArray();
}
const ontoSketch = (c, path) => {
  const frame = profileFrame(path);
  return c.applyMatrix4(frame.clone().invert()).setZ(0).applyMatrix4(frame);
};

// One or more faces to remove, with walls of their own thickness.
export function shellCommand(f, face, { opIndex = -1, name, unit }) {
  const saved = opIndex >= 0 ? f.ops[opIndex].item : null;
  const plain = !saved && !f.ops?.length && !f.edgeBlends?.length;
  let simple = null;
  if (plain)
    try {
      simple = modifierPanel("Shell", f, face);
    } catch {
      /* Other shapes use the general shell. */
    }
  const removed = (saved?.faces || []).slice(),
    walls = (saved?.walls || []).map((w) => ({ ...w }));
  const first = simple?.groups[0].fields.opening;
  const options = [...(first?.options || ["Closed"]), "Selected faces"];
  const custom = options.length - 1;
  if (!saved && face && !simple)
    removed.push({ tri: face.faceIndex, normal: face.patch.normal.toArray() });
  const same = (a, b) => a.patch === b;
  const patches = new Map();
  const toggle = (list, ref, entry) => {
    const i = list.findIndex((x) => same(patches.get(x) || {}, ref.patch));
    if (i >= 0) list.splice(i, 1);
    else {
      list.push(entry);
      patches.set(entry, { patch: ref.patch });
    }
  };
  let last = null;
  return {
    info: "Click the faces to remove. Switch to Wall thickness to give a face its own wall.",
    groups: [
      {
        title: "Parameters",
        fields: {
          thickness: { ...len("Wall thickness", saved?.thickness || f.shell || 3, 0) },
          opening: select("Remove face", options, removed.length ? custom : (first?.value ?? 0)),
          outward: flag("Shell outward", !!saved?.outward),
          picking: select("Pick", ["Faces to remove", "Wall thickness"]),
        },
        list: {
          label: "Faces to remove",
          entries: () => removed.map((_, i) => ({ label: "Face " + (i + 1) })),
          click: (i) => removed.splice(i, 1),
        },
      },
      {
        title: "Multi-thickness",
        fields: { special: len("Thickness", walls[0]?.thickness || 6) },
        list: {
          label: "Faces with their own wall",
          entries: () => walls.map((w, i) => ({ label: "Face " + (i + 1) + " · " + +(w.thickness * (unit?.factor || 1)).toFixed(4) + " " + (unit?.len || "mm") })),
          click: (i) => walls.splice(i, 1),
        },
      },
    ],
    pickReference(ref, v) {
      need(ref.item === f && ref.patch, "Pick a face of the active solid.");
      const entry = { tri: ref.hit.faceIndex, normal: ref.patch.normal.toArray() };
      if (v.picking) {
        const wall = { ref: entry, thickness: v.special };
        toggle(walls, ref, wall);
        return {};
      }
      if (simple?.pickFace && !removed.length && !v.outward && !last) {
        try {
          const quick = simple.pickFace(ref.support);
          last = { entry, patch: ref.patch };
          return quick;
        } catch {
          /* The face is not one of the quick choices. */
        }
      }
      // A second face turns the quick choice into a list.
      if (last && v.opening !== custom && v.opening) {
        removed.push(last.entry);
        patches.set(last.entry, { patch: last.patch });
      }
      toggle(removed, ref, entry);
      last ||= { entry, patch: ref.patch };
      return { opening: removed.length ? custom : 0 };
    },
    plan(v) {
      const quick = simple && v.opening !== custom && !v.outward && !walls.length;
      if (quick) return simple.plan({ thickness: v.thickness, opening: v.opening });
      if (!v.thickness && saved)
        throw Error("Enter a wall thickness, or delete the shell from the tree.");
      need(v.thickness > 0, "Enter a wall thickness.");
      need(v.opening === custom ? removed.length : !v.opening, "Pick the faces to remove in the view for this shell.");
      const op = {
        item: {
          ...saved, type: "ShellFeature", command: "Shell", name: saved?.name || name, thickness: v.thickness,
          faces: v.opening === custom ? structuredClone(removed) : [], walls: structuredClone(walls), outward: v.outward || undefined,
        },
      };
      const ops = [...(f.ops || [])];
      if (saved) ops[opIndex] = { ...f.ops[opIndex], ...op };
      else ops.push(op);
      return { replace: true, items: [{ ...f, shell: simple ? 0 : f.shell, ops }] };
    },
  };
}
