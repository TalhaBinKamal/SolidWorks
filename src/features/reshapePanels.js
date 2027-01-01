import { profileFrame } from "./extrusion";
import { extractSketchShapes } from "../sketch/sketcher";
import { circleOf, curveCommands, curveLength, helixSize } from "../geometry/curves3d";
import { geometry } from "./model";
import { deformTypes, flexTypes } from "./reshape";

// PropertyManagers of the curve features and of the features in reshape.js.
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
const select = (label, options, value = 0) => ({ label, options, value });
const loose = (f) => f.type === "Sketch" && !f.depth && !f.revolve;
const labels = (list) => list.map((s) => s.name);
const faceOf = (ref) => ({ tri: ref.hit.faceIndex, normal: ref.patch.normal.toArray() });

function fieldsOf(base) {
  const num = (k, label, d, min = -360, max = 360) => ({ label, value: base[k] ?? d, min, max });
  return {
    num,
    dim: (k, label, d, min = 0.01) => ({ ...num(k, label, d, min, 1e5), dimension: true }),
    flag: (k, label, d = false) => ({ label, type: "checkbox", value: base[k] ?? d }),
  };
}
// A list of picked faces. A second click on a face removes it.
function facePicks(saved, title) {
  const faces = (saved || []).slice(), patches = new Map();
  return {
    faces,
    toggle(ref) {
      const picked = faceOf(ref);
      const i = faces.findIndex((x) => x.tri === picked.tri || patches.get(x) === ref.patch);
      if (i >= 0) faces.splice(i, 1);
      else {
        faces.push(picked);
        patches.set(picked, ref.patch);
      }
    },
    list: {
      label: "Click to remove this face",
      entries: () => faces.map((_, i) => ({ label: title + " " + (i + 1) })),
      click: (i) => faces.splice(i, 1),
    },
  };
}

function curvePanel(command, { items, item, edit, face, unit }) {
  const base = edit ? item : {}, { num, dim, flag } = fieldsOf(base);
  const sketches = items.filter((f) => loose(f) && !f.space && f !== base);
  const say = (n) => Number((n * (unit?.factor || 1)).toPrecision(6)) + " " + (unit?.len || "mm");
  const withSaved = (list, saved) => (saved && !list.some((s) => s.cadId === saved.cadId) ? [saved, ...list] : list);
  const at = (list, saved) => Math.max(0, saved ? list.findIndex((s) => s.cadId === saved.cadId) : list.indexOf(item));
  const make = (v) => ({
    ...base, type: "Sketch", command, curve: true, space: { nodes: [], curves: [], corners: {}, dims: [] },
    entities: [], plane: "Front", ...v,
  });
  const plan = (f, hide, links = []) => ({
    items: [f], hide, links,
    summary: "Curve length " + say(curveLength(f, geometry)),
  });
  if (command === "Helix and Spiral") {
    const circles = withSaved(sketches.filter(circleOf), base.path);
    need(circles.length, "Draw a sketch with one circle for the diameter of the helix first.");
    return {
      info: "The circle sets the diameter and the starting plane. Sweep a profile along the curve for a spring or a thread.",
      groups: [
        { title: "Defined By", fields: {
          pathIndex: select("Circle sketch", labels(circles), at(circles, base.path)),
          definedBy: select("Type", ["Pitch and Revolution", "Height and Revolution", "Height and Pitch", "Spiral"], base.definedBy ?? 0),
        } },
        { title: "Parameters", fields: {
          variable: flag("variable", "Variable pitch"),
          height: dim("height", "Height", 40),
          pitch: dim("pitch", "Pitch", 10),
          endPitch: dim("endPitch", "End pitch", 10),
          endDiameter: dim("endDiameter", "End diameter", 2 * circleOf(circles[at(circles, base.path)]).r),
          turns: num("turns", "Revolutions", 4, 0.01, 500),
          start: num("start", "Start angle (°)", 0),
          reverse: flag("reverse", "Reverse direction"),
          clockwise: select("Direction", ["Counterclockwise", "Clockwise"], base.clockwise ? 1 : 0),
        } },
        { title: "Taper Helix", fields: {
          tapered: { label: "Taper Helix", type: "checkbox", value: !!base.taper },
          taper: num("taper", "Taper angle (°)", 5, 0, 89),
          taperOut: flag("taperOut", "Taper outward"),
        } },
      ],
      visible: (v) => {
        const spiral = v.definedBy === 3, varied = v.definedBy === 0 && v.variable;
        return {
          variable: v.definedBy === 0, height: v.definedBy === 1 || v.definedBy === 2, pitch: v.definedBy !== 1,
          endPitch: varied, endDiameter: varied, turns: v.definedBy !== 2,
          tapered: !spiral && !varied, taper: !spiral && !varied && v.tapered, taperOut: !spiral && !varied && v.tapered,
        };
      },
      pickReference({ item }) {
        need(circles.includes(item), "Pick a sketch with a single circle.");
        return { pathIndex: circles.indexOf(item) };
      },
      plan({ pathIndex, tapered, ...v }) {
        const spiral = v.definedBy === 3, varied = v.definedBy === 0 && v.variable;
        const f = make({ ...base, ...v, clockwise: !!v.clockwise, variable: varied, taper: tapered && !spiral && !varied ? v.taper : 0, path: circles[pathIndex] });
        const size = helixSize(f);
        Object.assign(f, { height: size.height || v.height, turns: size.turns });
        return plan(f, edit ? [] : [circles[pathIndex]]);
      },
    };
  }
  const solids = items.filter((f) => !loose(f) && !f.hidden);
  const drawn = withSaved(withSaved(sketches.filter((s) => s.entities.some((e) => !e.construction && e.kind !== "point")), base.profile), base.path);
  need(drawn.length, "Draw a sketch to project first.");
  need(solids.length || drawn.length > 1, "Create a body, or a second sketch on another plane, first.");
  const picks = facePicks(base.faces, "Face");
  let source = base.source || null;
  if (!edit && face?.patch && solids.includes(item)) {
    source = item;
    picks.faces.push({ tri: face.faceIndex, normal: face.patch.normal.toArray() });
  }
  const first = at(drawn, base.path);
  return {
    info: "Sketch on faces wraps a flat sketch over the picked faces. Sketch on sketch builds the curve whose two views are the sketches.",
    groups: [
      { title: "Selections", fields: {
        onSketch: select("Projection type", ["Sketch on faces", "Sketch on sketch"], base.onSketch || (!edit && !solids.length) ? 1 : 0),
        pathIndex: select("Sketch to project", labels(drawn), first),
        otherIndex: select("Second sketch", labels(drawn), base.profile ? at(drawn, base.profile) : drawn.length > 1 ? (first ? 0 : 1) : 0),
        reverse: flag("reverse", "Reverse projection"),
      }, list: picks.list },
    ],
    visible: (v) => ({ otherIndex: v.onSketch === 1, reverse: !v.onSketch }),
    pickReference(ref, v) {
      if (drawn.includes(ref.item)) {
        const i = drawn.indexOf(ref.item);
        return v?.onSketch && i !== v.pathIndex ? { otherIndex: i } : { pathIndex: i };
      }
      need(ref.patch && solids.includes(ref.item), "Pick a sketch or the faces to project onto.");
      if (source && source !== ref.item) picks.faces.splice(0);
      source = ref.item;
      picks.toggle(ref);
      return { onSketch: 0 };
    },
    plan({ pathIndex, otherIndex, onSketch, reverse }) {
      const path = drawn[pathIndex], profile = onSketch ? drawn[otherIndex] : undefined;
      need(!onSketch || path !== profile, "Choose two different sketches.");
      need(onSketch || picks.faces.length, "Pick the faces to project onto.");
      const f = make({ onSketch: !!onSketch, reverse, path, profile, source: onSketch ? undefined : source, faces: onSketch ? undefined : picks.faces.slice() });
      return plan(f, edit ? [] : [path, profile].filter(Boolean));
    },
  };
}

export function reshapePanel(command, ctx) {
  if (curveCommands.includes(command)) return curvePanel(command, ctx);
  const { items, item, edit, face } = ctx;
  const base = edit ? item : {}, { num, dim, flag } = fieldsOf(base);
  const source = edit ? base.source : item;
  const solids = items.filter((f) => !loose(f) && !f.hidden && f.type !== "Surface" && f.command !== "Parting Surfaces");
  need(edit || solids.includes(source), "Select a solid body first.");
  const sketches = items.filter((f) => loose(f) && !f.space);
  const make = (v) => ({ ...base, type: "Form", command, source, ...v });
  const result = (f, used = []) => ({ items: [f], hide: edit ? [] : [source, ...used] });
  const mine = (ref) => need(ref.item === item && ref.patch, "Pick a face of the active solid.");
  const others = edit ? (base.other ? [base.other] : []) : solids.filter((s) => s !== source);
  const withSaved = (list, saved) => (saved && !list.some((s) => s.cadId === saved.cadId) ? [saved, ...list] : list);

  if (command === "Flex")
    return {
      info: "The trim planes mark the part of the body that flexes. Material past them moves without changing shape.",
      groups: [
        { title: "Flex Input", fields: {
          kind: select("Type", flexTypes, base.kind ?? 0),
          angle: num("angle", "Angle (°)", 45, -3600, 3600),
          factor: num("factor", "Taper factor", 0.5, -0.99, 10),
          distance: dim("distance", "Stretch distance", 10, -1e5),
          reverse: flag("reverse", "Reverse"),
        } },
        { title: "Trim Planes", fields: {
          axis: select("Length direction", ["X", "Y", "Z"], base.axis ?? 0),
          trim1: dim("trim1", "From start", 0, 0),
          trim2: dim("trim2", "From end", 0, 0),
        } },
        { title: "Triad", fields: {
          turned: flag("turned", "Bend about the other axis"),
          shift: dim("shift", "Neutral plane offset", 0, -1e5),
        } },
      ],
      visible: (v) => ({
        angle: v.kind < 2, factor: v.kind === 2, distance: v.kind === 3, reverse: v.kind < 2,
        turned: v.kind === 0, shift: v.kind === 0,
      }),
      plan: (v) => result(make(v)),
    };

  if (command === "Deform") {
    let point = base.point || null;
    const curves = sketches.filter((s) => s.entities.some((e) => !e.construction && ["line", "arc", "spline"].includes(e.kind)));
    const from = withSaved(curves, base.path), to = withSaved(curves, base.profile);
    const at = (list, saved, d) => (saved ? list.findIndex((s) => s.cadId === saved.cadId) : Math.min(d, list.length - 1));
    if (!edit && face?.patch && face.point) point = { at: face.point.toArray(), normal: face.patch.normal.toArray() };
    return {
      info: "Point pulls or pushes the surface at a picked point. Curve to curve moves one sketched curve onto another. Surface push presses a tool body into the part.",
      groups: [
        { title: "Deform Type", fields: { kind: select("Type", deformTypes, base.kind ?? 0) } },
        { title: "Deform", fields: {
          depth: dim("depth", "Deform distance", 5),
          ...(from.length ? { fromIndex: select("Initial curve", labels(from), at(from, base.path, 0)), toIndex: select("Target curve", labels(to), at(to, base.profile, 1)) } : {}),
          ...(others.length ? { toolIndex: select("Tool body", labels(others)) } : {}),
          axis: select("Push direction", ["X", "Y", "Z"], base.axis ?? 1),
          reverse: flag("reverse", "Reverse direction"),
        } },
        { title: "Deform Region", fields: {
          radius: dim("radius", "Deform radius", 15),
          stiffness: select("Stiffness", ["Minimum", "Medium", "Maximum"], [0, 2, 6].indexOf(base.stiffness ?? 0)),
        } },
      ],
      visible: (v) => ({
        depth: v.kind === 0, fromIndex: v.kind === 1, toIndex: v.kind === 1, toolIndex: v.kind === 2, axis: v.kind === 2,
        reverse: v.kind !== 1, radius: v.kind < 2, stiffness: v.kind < 2,
      }),
      pickReference(ref, v) {
        if (from.includes(ref.item)) return v?.kind === 1 && from.indexOf(ref.item) !== v.fromIndex ? { toIndex: to.indexOf(ref.item) } : { kind: 1, fromIndex: from.indexOf(ref.item) };
        if (others.includes(ref.item)) return { kind: 2, toolIndex: others.indexOf(ref.item) };
        mine(ref);
        point = { at: ref.hit.point.toArray(), normal: (ref.hit.face?.normal || ref.patch.normal).toArray() };
        return { kind: 0 };
      },
      plan({ fromIndex, toIndex, toolIndex, stiffness, ...v }) {
        const f = make({ ...v, stiffness: [0, 2, 6][stiffness || 0], point: undefined, path: undefined, profile: undefined, other: undefined });
        if (v.kind === 0) {
          need(point, "Pick the point to deform on a face.");
          f.point = point;
          return result(f);
        }
        if (v.kind === 1) {
          need(from.length > 1 && from[fromIndex] !== to[toIndex], "Draw the initial and the target curve in two sketches.");
          Object.assign(f, { path: from[fromIndex], profile: to[toIndex] });
          return result(f, [f.path, f.profile]);
        }
        need(others.length, "Create a second solid to push with.");
        f.other = others[toolIndex || 0];
        return result(f, [f.other]);
      },
    };
  }

  if (command === "Indent") {
    need(others.length, "Create a tool body that reaches into the target body first.");
    return {
      info: "Pick the tool body. The target forms a wall around it, or is cut to clear it.",
      groups: [
        { title: "Selections", fields: {
          toolIndex: select("Tool body", labels(others)),
          cut: flag("cut", "Cut"),
          otherSide: flag("otherSide", "Form the wall on the other side", base.flip === true),
        } },
        { title: "Parameters", fields: { thickness: dim("thickness", "Thickness", 2), clearance: dim("clearance", "Clearance", 0, 0) } },
        ...(edit ? [] : [{ title: "Options", fields: { keep: flag("keep", "Keep the tool body visible", true) } }]),
      ],
      visible: (v) => ({ thickness: !v.cut, otherSide: !v.cut }),
      pickReference(ref) {
        need(others.includes(ref.item), "Pick the tool body.");
        return { toolIndex: others.indexOf(ref.item) };
      },
      plan({ toolIndex, keep, ...v }) {
        const f = make({ ...v, other: others[toolIndex] });
        return result(f, keep ? [] : [f.other]);
      },
    };
  }

  if (command === "Face Fillet") {
    const sets = [base.first || null, base.second || null];
    if (!edit && face?.patch) sets[0] = { tri: face.faceIndex, normal: face.patch.normal.toArray() };
    return {
      info: "Pick a face for each set. The faces can touch, or have a bevel, a step or a gap between them.",
      groups: [
        { title: "Items To Fillet", fields: { picking: select("Pick", ["Face set 1", "Face set 2"], sets[0] ? 1 : 0) },
          list: { label: "Click to pick this face again", entries: () => sets.flatMap((s, i) => (s ? [{ label: "Face set " + (i + 1) }] : [])), click: (i) => (sets[sets[0] ? i : 1] = null) } },
        { title: "Fillet Parameters", fields: { radius: dim("radius", "Radius", 5) } },
      ],
      pickReference(ref, v) {
        mine(ref);
        const i = v ? v.picking : sets[0] ? 1 : 0;
        sets[i] = faceOf(ref);
        return { picking: i ? 0 : 1 };
      },
      plan({ radius }) {
        need(sets[0] && sets[1], "Pick a face for each set.");
        return result(make({ radius, first: sets[0], second: sets[1] }));
      },
    };
  }

  const picks = facePicks(base.faces, "Face");
  if (!edit && face?.patch) picks.faces.push({ tri: face.faceIndex, normal: face.patch.normal.toArray() });
  const lines = withSaved(sketches.filter((s) => extractSketchShapes(s).length || s.entities.some((e) => !e.construction && ["line", "arc", "spline"].includes(e.kind))), base.path);
  const planes = [...(ctx.planes || []), ...["Front", "Top", "Right"].map((plane) => ({ name: plane + " Plane", matrix: profileFrame({ plane }).toArray() }))];
  const savedPlane = base.trimPlane && planes.findIndex((p) => p.matrix.every((x, i) => Math.abs(x - base.trimPlane.matrix[i]) < 1e-9));
  return {
    info: "A split line divides faces without changing the solid, so each part can be drafted, sketched on or dimensioned on its own.",
    groups: [
      { title: "Type of Split", fields: { kind: select("Type", ["Projection", "Silhouette", "Intersection"], base.kind ?? (lines.length ? 0 : 1)) } },
      { title: "Selections", fields: {
        ...(lines.length ? { pathIndex: select("Sketch to project", labels(lines), base.path ? lines.findIndex((s) => s.cadId === base.path.cadId) : lines.length - 1) } : {}),
        axis: select("Direction of pull", ["X", "Y", "Z"], base.axis ?? 1),
        planeIndex: select("Splitting plane", planes.map((p) => p.name), savedPlane > 0 ? savedPlane : 0),
        allFaces: flag("allFaces", "All faces", edit ? !base.faces?.length : !picks.faces.length),
        oneWay: flag("oneWay", "Single direction"),
        reverse: flag("reverse", "Reverse direction"),
      }, list: picks.list },
    ],
    visible: (v) => ({ pathIndex: v.kind === 0, oneWay: v.kind === 0, reverse: v.kind === 0 && v.oneWay, axis: v.kind === 1, planeIndex: v.kind === 2 }),
    pickReference(ref) {
      if (lines.includes(ref.item)) return { kind: 0, pathIndex: lines.indexOf(ref.item) };
      mine(ref);
      picks.toggle(ref);
      return { allFaces: !picks.faces.length };
    },
    plan({ pathIndex, planeIndex, allFaces, ...v }) {
      need(v.kind !== 0 || lines.length, "Draw the sketch to project first.");
      need(allFaces || picks.faces.length, "Pick the faces to split.");
      const f = make({
        ...v, path: v.kind === 0 ? lines[pathIndex] : undefined, faces: allFaces ? undefined : picks.faces.slice(),
        trimPlane: v.kind === 2 ? { matrix: planes[planeIndex].matrix } : undefined,
      });
      return result(f, f.path ? [f.path] : []);
    },
  };
}
