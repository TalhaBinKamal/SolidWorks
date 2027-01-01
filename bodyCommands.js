import * as T from "three";
import { rotate, translate } from "./modifiers";
import { isSurface } from "./workshop";

const dimensions = {
  Block: { width: 60, height: 40, depth: 30 },
  Cylinder: { radius: 20, height: 45 },
  Sphere: { radius: 25 },
};
const moving = ["Move/Copy", "Move Component", "Rotate Component"];
export const bodyCommands = new Set([
  ...Object.keys(dimensions),
  ...moving,
  "Mate",
  "Combine",
  "Subtract",
]);
const len = (label, value, min = -1e5) => ({
  label,
  value,
  dimension: true,
  min,
  max: 1e5,
});
const list = (label, options, value = 0) => ({ label, options, value });
const requirePick = (condition, message) => {
  if (!condition) throw Error(message);
};
const V = T.Vector3;

function primitivePanel(cmd, items, edit) {
  const fields = {};
  for (const [key, value] of Object.entries(dimensions[cmd]))
    fields[key] = len(
      key[0].toUpperCase() + key.slice(1),
      edit?.[key] ?? value,
      0.001,
    );
  if (edit) {
    const extra = {};
    for (const k of ["fillet", "chamfer", "radiusTop", "radiusBottom"])
      if (edit[k] != null) extra[k] = len(k, edit[k], 0);
    return {
      groups: [
        {
          title: "Parameters",
          fields: {
            name: { label: "Name", value: edit.name },
            ...fields,
            ...extra,
          },
        },
      ],
      info: edit.instance
        ? "Editing this pattern instance makes it independent of its seed."
        : "Preview the body including its later cuts and edge features.",
      plan(values) {
        requirePick(values.name.trim(), "Enter a feature name.");
        const part = { ...edit, ...values };
        if (edit.placement) {
          const d = part.depth / 2 || part.height / 2 || part.radius;
          const prev = edit.depth / 2 || edit.height / 2 || edit.radius;
          const frame = new T.Matrix4().fromArray(edit.support.matrix);
          frame.multiply(
            new T.Matrix4().makeTranslation(
              0,
              cmd === "Cylinder" ? d - prev : 0,
              cmd === "Cylinder" ? 0 : d - prev,
            ),
          );
          part.support = { matrix: frame.toArray() };
        }
        return { replace: true, items: [part] };
      },
    };
  }
  let location;
  let i = items.length + 1;
  while (items.some((x) => x.name === cmd + i)) i++;
  return {
    groups: [
      { title: "Parameters", fields },
      {
        title: "Placement",
        fields: {
          onFace: { type: "checkbox", label: "Place on face", value: false },
        },
      },
    ],
    info: "Click a flat face to place the shape there. Clear Place on face to use the origin.",
    pickReference({ hit, support }) {
      requirePick(support && hit, "Choose a planar face.");
      location = new T.Matrix4()
        .fromArray(support.matrix)
        .setPosition(hit.point);
      return { onFace: true };
    },
    plan({ onFace, ...v }) {
      const part = { type: cmd, name: cmd + i, ...v };
      if (onFace) {
        requirePick(location, "Click a flat face for the placement.");
        const d = v.depth / 2 || v.height / 2 || v.radius;
        const frame = location
          .clone()
          .multiply(new T.Matrix4().makeTranslation(0, 0, d));
        if (cmd === "Cylinder")
          frame.multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
        part.support = { matrix: frame.toArray() };
        part.placement = true;
      }
      return { items: [part], copies: true, summary: part.name };
    },
  };
}

function rotateBy(part, q, pivot) {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const axis = new V(q.x, q.y, q.z);
  if (axis.lengthSq() > 1e-14)
    rotate(
      part,
      axis.normalize(),
      2 * Math.acos(T.MathUtils.clamp(q.w, -1, 1)),
      pivot,
    );
}
function offset(part, v) {
  v.toArray().forEach((d, k) => {
    if (d) translate(part, k, d);
  });
}
function movePanel(cmd, bodies, base, names) {
  const xyz = ["x", "y", "z"],
    angles = ["rx", "ry", "rz"];
  const pose = (f) =>
    Object.fromEntries([...xyz, ...angles].map((k) => [k, f[k] || 0]));
  const orientation = (f) =>
    new T.Quaternion().setFromEuler(
      new T.Euler(...angles.map((k) => T.MathUtils.degToRad(f[k] || 0)), "ZYX"),
    );
  const initial = pose(bodies[base]);
  return {
    info: "Pick a body and set its position and rotation. The preview includes its cuts and bosses.",
    groups: [
      {
        title: "Bodies",
        fields: {
          body: list("Body", names, base),
          ...(cmd === "Move/Copy"
            ? {
                mode: list("Operation", ["Move", "Copy"]),
                copies: { label: "Copies", value: 1, min: 1, max: 100, step: 1 },
              }
            : {}),
        },
      },
      {
        title: "Position",
        fields: Object.fromEntries(
          xyz.map((k) => [k, len(k.toUpperCase(), initial[k])]),
        ),
      },
      {
        title: "Rotation",
        fields: Object.fromEntries(
          angles.map((k) => [
            k,
            { label: k.toUpperCase() + " (°)", value: initial[k] },
          ]),
        ),
      },
    ],
    pickReference({ item }) {
      const body = bodies.indexOf(item);
      requirePick(body >= 0, "Select a body in the model.");
      return { body, ...pose(item) };
    },
    onSelect: { body: (i) => pose(bodies[i]) },
    visible: (v) => (v.mode == null ? {} : { copies: v.mode === 1 }),
    plan(v) {
      const source = bodies[v.body];
      const count = v.mode ? v.copies || 1 : 1;
      requirePick(Number.isInteger(count), "Enter a whole number of copies.");
      // Every copy repeats the same step from the one before it.
      const turn = orientation(v).multiply(orientation(source).invert());
      const step = new V(v.x, v.y, v.z).sub(new V(...xyz.map((k) => source[k] || 0)));
      const parts = [];
      let last = source;
      for (let i = 1; i <= count; i++) {
        const part = structuredClone(last);
        rotateBy(part, turn.clone(), new V(...xyz.map((k) => part[k] || 0)));
        offset(part, step);
        if (v.mode) part.name = source.name + "-Copy" + (count > 1 ? i : "");
        parts.push((last = part));
      }
      const part = parts[0];
      return {
        items: parts,
        copies: !!v.mode,
        replaceBody: v.mode ? null : source,
        hide: v.mode ? [] : [source],
        summary: part.name,
      };
    },
  };
}
const booleans = ["Add", "Subtract", "Common"];

function alignMate(part, target, v, pair, bounds) {
  if (v.align === 3) {
    const [a, b] = pair;
    requirePick(
      a && b && pair[0].item === part && pair[1].item === target,
      "Pick a planar face on each body.",
    );
    const moved = structuredClone(part);
    const n = new V().fromArray(b.support.matrix, 8);
    const origin = new V().fromArray(a.support.matrix, 12);
    const delta = new V().fromArray(b.support.matrix, 12).sub(origin);
    rotateBy(
      moved,
      new T.Quaternion().setFromUnitVectors(
        new V().fromArray(a.support.matrix, 8),
        n.clone().negate(),
      ),
      origin,
    );
    offset(moved, n.clone().multiplyScalar(delta.dot(n) + v.offset));
    return moved;
  }
  const a = bounds(part),
    b = bounds(target),
    k = "xyz"[v.axis];
  const moved = structuredClone(part);
  translate(
    moved,
    v.axis,
    v.offset +
      [
        b.max[k] - a.min[k],
        b.min[k] - a.max[k],
        (b.min[k] + b.max[k] - a.min[k] - a.max[k]) / 2,
      ][v.align],
  );
  return moved;
}

export function bodyPanel(cmd, items, seed, bounds, edit = false) {
  if (Object.hasOwn(dimensions, cmd))
    return primitivePanel(cmd, items, edit ? seed : null);
  const bodies = items.filter(
    (f) =>
      !f.hidden &&
      !(f.type === "Sketch" && !f.depth && !f.revolve) &&
      !isSurface(f),
  );
  const mate = cmd === "Mate",
    move = moving.includes(cmd);
  requirePick(
    bodies.length >= (move ? 1 : 2),
    move ? "Show a solid to move." : "Show at least two solid bodies.",
  );
  const names = bodies.map((f) => f.name);
  const base = Math.max(0, bodies.indexOf(seed));
  if (move) return movePanel(cmd, bodies, base, names);
  const pair = [],
    extra = [];
  return {
    onSelect: mate
      ? undefined
      : {
          addTool(i) {
            const b = bodies[i - 1];
            if (b && !extra.includes(b)) extra.push(b);
            return { addTool: 0 };
          },
        },
    info: mate
      ? "Pick a planar face on the moving part, then a planar face on the target. The one-time alignment preserves the offset."
      : "Choose the main body, then pick a second body in the graphics area. Switch the active selection to change the main body.",
    groups: [
      {
        title: mate ? "Mate Selections" : "Bodies to " + cmd,
        fields: {
          choosing: list(
            "Pick",
            mate ? ["Moving face", "Target face"] : ["Main body", "Tool body"],
            mate || !bodies.includes(seed) ? 0 : 1,
          ),
          body: list(mate ? "Moving body" : "Main body", names, base),
          tool: list(mate ? "Target" : "Tool body", names, base === 0 ? 1 : 0),
        },
      },
      mate
        ? {
            title: "Alignment",
            fields: {
              align: list("Mate type", [
                "Coincident (+Face)",
                "Coincident (-Face)",
                "Center",
                "Selected faces",
              ]),
              axis: list("Alignment axis", ["X", "Y", "Z"]),
              offset: len("Offset", 0),
            },
          }
        : {
            title: "Options",
            list: {
              label: "Click to remove this tool body",
              entries: () => extra.map((b) => ({ label: b.name })),
              click: (i) => extra.splice(i, 1),
            },
            fields: {
              operation: list("Operation", booleans, cmd === "Subtract" ? 1 : 0),
              ...(bodies.length > 2
                ? { addTool: list("Add tool body", ["Choose…", ...names]) }
                : {}),
              keep: { type: "checkbox", label: "Keep tool body", value: false },
            },
          },
    ],
    pickReference({ item, support }, v) {
      const id = bodies.indexOf(item);
      requirePick(id >= 0, "Choose a visible solid body.");
      if (mate) {
        requirePick(support, "Pick a flat face.");
        pair[v.choosing] = { item, support };
      }
      return {
        ...(mate ? { align: 3 } : {}),
        [v.choosing ? "tool" : "body"]: id,
        choosing: v.choosing ? 0 : 1,
      };
    },
    plan(v) {
      const source = bodies[v.body],
        target = bodies[v.tool];
      requirePick(source !== target, "Select a different second body.");
      if (mate)
        return {
          items: [alignMate(source, target, v, pair, bounds)],
          replaceBody: source,
          hide: [source],
          summary: source.name + " → " + target.name,
        };
      const kind = v.operation ?? (cmd === "Subtract" ? 1 : 0);
      const tools = [target, ...extra.filter((b) => b !== target && b !== source)];
      const result = {
        ...source,
        ops: [
          ...(source.ops || []),
          ...tools.map((tool) => ({
            item: structuredClone(tool),
            cut: kind === 1,
            ...(kind === 2 ? { common: true } : {}),
          })),
        ],
      };
      return {
        items: [result],
        replaceBody: source,
        consume: v.keep ? null : target,
        consumeMore: v.keep ? [] : tools.slice(1),
        hide: [source, ...tools],
        summary:
          source.name + [" + ", " − ", " ∩ "][kind] + tools.map((b) => b.name).join(", "),
      };
    },
  };
}
