import * as T from "three";
import glyphs from "./sketchGlyphs.json";
import {
  nextEntId,
  solveSketch,
  mirrorSketchEntities,
  offsetSketchEntity,
} from "./sketcher";
import { transformEntity, distance } from "./sketchCurves";

export const edits = [
  "Add Relation",
  "Move Entities",
  "Copy Entities",
  "Rotate Entities",
  "Scale Entities",
  "Linear Sketch Pattern",
  "Circular Sketch Pattern",
  "Sketch Text",
  "Display/Delete Relations",
  "Mirror Entities",
  "Offset Entities",
];
const rad = T.MathUtils.degToRad;

export function replaceEdges(sk, ids, parts) {
  sk.entities = sk.entities.filter((e) => !ids.includes(e.id));
  sk.relations = sk.relations.filter(
    (r) => !ids.includes(r.a) && !ids.includes(r.b),
  );
  sk.dimensions = sk.dimensions.filter(
    (d) => !ids.includes(d.entityId) && !ids.includes(d.entityB),
  );
  for (const e of parts) sk.entities.push({ ...e, id: nextEntId(sk) });
}

// Offset straight contours using the intersections of adjacent parallel
// edges. Reject collapsed mitres instead of generating inverted segments.
export function offsetChain(points, d, closed = true) {
  const pts = points.map((p) => new T.Vector2(...p));
  const side = closed && T.ShapeUtils.area(pts) > 0 ? -1 : 1;
  const dirs = pts
    .slice(closed ? 0 : 1)
    .map((_, i) => pts[(i + 1) % pts.length].clone().sub(pts[i]).normalize());
  const normals = dirs.map((dir) =>
    new T.Vector2(-dir.y, dir.x).multiplyScalar(side),
  );
  const out = pts.map((p, i) => {
    const a = normals[i - 1] || (closed ? normals.at(-1) : normals[0]);
    const b = normals[i] || normals.at(-1);
    if (1 + a.dot(b) < 1e-6) throw Error("Cannot offset a reversing corner.");
    return p.clone().addScaledVector(a.clone().add(b), d / (1 + a.dot(b)));
  });
  if (
    dirs.some(
      (u, i) => out[(i + 1) % out.length].clone().sub(out[i]).dot(u) < 1e-6,
    )
  )
    throw Error("Reduce the offset to keep each edge.");
  return out.map((p) => p.toArray());
}

function linkedChains(lines) {
  const list = lines.map((e) => [
    [e.x1, e.y1],
    [e.x2, e.y2],
  ]);
  const result = [];
  while (list.length) {
    const chain = list.shift();
    const grow = () => {
      while (true) {
        const index = list.findIndex((line) =>
          line.some((p) => distance(p, chain.at(-1)) < 1e-6),
        );
        if (index < 0) return;
        const [a, b] = list.splice(index, 1)[0];
        chain.push(distance(chain.at(-1), a) < 1e-6 ? b : a);
      }
    };
    grow();
    chain.reverse();
    grow();
    chain.reverse();
    const closed = distance(chain[0], chain.at(-1)) < 1e-6;
    if (closed) chain.pop();
    result.push({ chain, closed });
  }
  return result;
}

function outlines(v) {
  if (!v.text.trim() || v.text.length > 80)
    throw Error("Enter 1 to 80 characters.");
  // DejaVu Sans outline subset. H reaches 1493 font units above the baseline.
  const scale = v.height / 1493,
    shapes = [];
  let cursor = 0;
  for (const ch of v.text) {
    if (!Object.hasOwn(glyphs, ch))
      throw Error("Use Latin letters, numbers or basic symbols.");
    const [advance, loops] = glyphs[ch];
    for (const [first, ...path] of loops) {
      const p = new T.Path();
      p.moveTo(...first);
      for (const row of path)
        row.length === 2 ? p.lineTo(...row) : p.quadraticCurveTo(...row);
      const points = p
        .getPoints(7)
        .map((q) =>
          q
            .multiplyScalar(scale)
            .add(new T.Vector2(cursor, 0))
            .rotateAround(new T.Vector2(), rad(v.angle))
            .add(new T.Vector2(v.dx, v.dy))
            .toArray(),
        );
      if (distance(points[0], points.at(-1)) < 1e-6) points.pop();
      shapes.push({ kind: "polygon", points });
    }
    cursor += advance * scale + v.spacing;
  }
  return shapes;
}

function relationPanel(sk, ids) {
  const chosen = ids
    .map((id) => sk.entities.find((e) => e.id === id))
    .filter(Boolean);
  if (
    chosen.length === 2 &&
    chosen[1].kind === "line" &&
    chosen[0].kind !== "line"
  )
    chosen.reverse();
  const [a, b] = chosen;
  let options = [];
  if (chosen.length === 1) {
    options = ["Fix"];
    if (["line", "centerline"].includes(a.kind))
      options.unshift("Horizontal", "Vertical", "Coincident to Origin");
    if (["circle", "point", "rect"].includes(a.kind))
      options.unshift("Coincident to Origin");
  }
  if (chosen.length === 2) {
    if (a.kind === "line" && b.kind === "line")
      options = ["Equal", "Parallel", "Perpendicular", "Coincident"];
    if (a.kind === "circle" && b.kind === "circle")
      options = ["Equal", "Concentric", "Tangent"];
    if (a.kind === "line" && b.kind === "circle")
      options = ["Tangent", "Midpoint"];
    if (a.kind === "line" && b.kind === "point") options = ["Midpoint"];
  }
  const make = (type) =>
    type === "Coincident to Origin"
      ? { type: "Coincident", a: a.id, toOrigin: true }
      : { type, a: a.id, b: b?.id || null };
  const exists = (r) =>
    sk.relations.some(
      (t) =>
        t.type === r.type &&
        t.a === r.a &&
        (t.b || null) === (r.b || null) &&
        !!t.toOrigin === !!r.toOrigin,
    );
  options = options.filter((name) => !exists(make(name)));
  return {
    fields: { rel: { label: "Relation type", options, value: 0 } },
    info: "Select one or two sketch entities. Available relations change with the selection.",
    plan(v) {
      const name = options[v.rel];
      if (!name)
        throw Error(
          "Select one or two compatible entities for a new relation.",
        );
      const relation = make(name);
      const conflict = {
        Horizontal: "Vertical",
        Vertical: "Horizontal",
        Parallel: "Perpendicular",
        Perpendicular: "Parallel",
      };
      if (
        conflict[relation.type] &&
        exists({ ...relation, type: conflict[relation.type] })
      )
        throw Error("Remove the conflicting relation first.");
      const copy = structuredClone(sk);
      copy.relations.push(relation);
      solveSketch(copy);
      if (
        copy.entities.some(
          (e) =>
            ["line", "centerline"].includes(e.kind) &&
            Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < 1e-6,
        )
      )
        throw Error("This relation collapses a line.");
      return copy;
    },
  };
}

export function toggleConstruction(entities, ids) {
  for (const e of entities)
    if (ids.includes(e.id)) {
      if (e.kind === "centerline") e.kind = "line";
      else if (e.kind === "line") e.kind = "centerline";
      else e.construction = !e.construction;
    }
}

export function editPanel(cmd, sk, ids, unit) {
  if (cmd === "Add Relation") return relationPanel(sk, ids);
  if (cmd === "Construction Geometry")
    return {
      fields: {},
      info: "Pick the entities to toggle construction geometry.",
      plan() {
        const copy = structuredClone(sk);
        toggleConstruction(copy.entities, ids);
        solveSketch(copy);
        return copy;
      },
    };
  const factor = unit.factor;
  const fields = {},
    lengths = [];
  const dim = (key, label, value, min = -100000) => {
    fields[key] = {
      label: label + " (" + unit.len + ")",
      value: +(value * factor).toPrecision(8),
      min: min * factor,
    };
    lengths.push(key);
  };
  const number = (label, value, min = -360, max = 360) => ({
    label,
    value,
    min,
    max,
  });
  const count = (label, value, min = 1) => ({
    ...number(label, value, min, 200),
    step: 1,
  });
  const flag = (label, value = false) => ({ type: "checkbox", label, value });
  const targets = sk.entities.filter((e) => !ids.length || ids.includes(e.id));
  let info = ids.length
    ? targets.length + " selected."
    : "All sketch entities. Preselect with Ctrl or Shift to limit the operation.";
  if (!targets.length && cmd !== "Sketch Text")
    throw Error("Draw or select sketch geometry first.");
  const rotate = cmd === "Rotate Entities",
    scale = cmd === "Scale Entities",
    linear = cmd === "Linear Sketch Pattern",
    circular = cmd === "Circular Sketch Pattern";
  const relations = sk.relations.filter(
    (r) => !ids.length || ids.includes(r.a) || ids.includes(r.b),
  );
  const axes = sk.entities.filter(
    (e) => e.kind === "centerline" || e.kind === "line",
  );
  if (cmd === "Sketch Text") {
    info =
      "Place outline lettering at the baseline. Each contour becomes an editable polygon.";
    fields.text = { label: "Text", value: "ABC" };
    dim("height", "Letter height", 12, 0.01);
    dim("spacing", "Extra spacing", 0);
    dim("dx", "X", 0);
    dim("dy", "Y", 0);
    fields.angle = number("Angle (°)", 0);
  } else if (cmd === "Display/Delete Relations") {
    if (!relations.length) throw Error("No relations on this selection.");
    fields.index = {
      label: "Relation",
      options: relations.map(
        (r) => r.type + " · " + [r.a, r.b].filter(Boolean).join(" / "),
      ),
      value: 0,
    };
    fields.remove = flag("Delete selected");
    fields.all = flag("Delete all listed");
  } else if (cmd === "Mirror Entities") {
    fields.axis = {
      label: "Mirror about",
      options: ["Y axis", "X axis", ...axes.map((e) => e.kind + " " + e.id)],
      value: axes.some((e) => e.kind === "centerline")
        ? axes.findIndex((e) => e.kind === "centerline") + 2
        : 0,
    };
  } else if (cmd === "Offset Entities") {
    dim("distance", "Distance", 8, 0.001);
    fields.reverse = flag("Reverse direction");
    fields.bi = flag("Bi-directional");
    fields.join = flag("Join line corners", true);
    fields.build = flag("For construction");
  } else if (rotate || scale || circular) {
    dim("cx", "Center X", 0);
    dim("cy", "Center Y", 0);
    if (!scale)
      fields.angle = number(
        circular ? "Total angle (°)" : "Angle (°)",
        circular ? 360 : 45,
      );
    if (scale) fields.factor = number("Scale factor", 2, 0.001, 1000);
    if (circular) {
      fields.count = count("Instances", 6, 2);
      fields.reverse = flag("Reverse direction");
      fields.equal = flag("Equal spacing", true);
    } else fields.copy = flag("Copy");
  } else if (linear) {
    fields.count = count("Instances D1", 3);
    dim("spacing", "Spacing D1", 30);
    fields.angle = number("Direction (°)", 0);
    fields.flipX = flag("Reverse D1");
    fields.flipY = flag("Reverse D2");
    fields.rows = count("Instances D2", 1);
    dim("pitch", "Spacing D2", 20);
  } else {
    dim("dx", "Delta X", 20);
    dim("dy", "Delta Y", 0);
  }
  const plan = (raw) => {
    const v = { ...raw };
    for (const k of lengths) v[k] /= factor;
    const copy = structuredClone(sk);
    const append = (e) => copy.entities.push({ ...e, id: nextEntId(copy) });
    if (cmd === "Sketch Text") outlines(v).forEach(append);
    else if (cmd === "Display/Delete Relations") {
      copy.relations = copy.relations.filter(
        (_, i) =>
          !(
            (v.all && relations.includes(sk.relations[i])) ||
            (v.remove && sk.relations[i] === relations[v.index])
          ),
      );
    } else if (cmd === "Mirror Entities") {
      if (!mirrorSketchEntities(copy, ids, ["Y", "X", ...axes][v.axis]))
        throw Error("Select geometry to mirror.");
    } else if (cmd === "Offset Entities") {
      const start = copy.entities.length;
      const offsets = [(v.reverse ? -1 : 1) * v.distance];
      if (v.bi) offsets.push(-offsets[0]);
      const lines = v.join ? targets.filter((e) => e.kind === "line") : [];
      for (const { chain, closed } of linkedChains(lines)) {
        for (const d of offsets) {
          const pts = offsetChain(chain, d, closed);
          for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
            const [x1, y1] = pts[i],
              [x2, y2] = pts[(i + 1) % pts.length];
            append({ kind: "line", x1, y1, x2, y2 });
          }
        }
      }
      for (const e of targets) {
        if (lines.includes(e)) continue;
        if (e.kind === "polygon") {
          for (const d of offsets)
            append({ kind: "polygon", points: offsetChain(e.points, d) });
          continue;
        }
        const before = copy.entities.length;
        offsetSketchEntity(
          copy,
          e.id,
          v.reverse ? -v.distance : v.distance,
          v.bi,
        );
        if (copy.entities.length - before !== (v.bi ? 2 : 1))
          throw Error(
            "Select lines, rectangles, polygons, slots, circles, ellipses, arcs or splines and check the offset.",
          );
      }
      if (v.build)
        for (const e of copy.entities.slice(start)) e.construction = true;
    } else {
      const nx = v.count || 1,
        ny = v.rows || 1;
      if (nx * ny > 400 || targets.length * nx * ny > 5000)
        throw Error("Reduce the number of instances.");
      if (
        linear &&
        (nx * ny === 1 || (nx > 1 && !v.spacing) || (ny > 1 && !v.pitch))
      )
        throw Error("Set nonzero spacing for each repeated direction.");
      if (circular && !v.angle) throw Error("Set a nonzero pattern angle.");
      const replace =
        !v.copy && !linear && !circular && cmd !== "Copy Entities";
      if (replace) {
        const selected = new Set(targets.map((e) => e.id));
        if (
          copy.relations.some(
            (r) =>
              (selected.has(r.a) || selected.has(r.b)) &&
              (r.toOrigin ||
                r.type === "Fix" ||
                (rotate && ["Horizontal", "Vertical"].includes(r.type))),
          ) ||
          copy.dimensions.some(
            (d) =>
              !d.driven &&
              (selected.has(d.entityId) || selected.has(d.entityB)) &&
              (rotate ||
                scale ||
                ["originX", "originY", "spacing"].includes(d.kind)),
          )
        )
          throw Error(
            "Remove conflicting relations or dimensions, or make a copy.",
          );
      }
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          if ((linear || circular) && !i && !j) continue;
          const theta = rad(v.angle || 0),
            c = new T.Vector2(v.cx || 0, v.cy || 0);
          const turn = circular
            ? (theta * i * (v.reverse ? -1 : 1)) /
              (v.equal === false ? 1 : Math.abs(v.angle) === 360 ? nx : nx - 1)
            : theta;
          const shift = linear
            ? new T.Vector2(
                i * v.spacing * (v.flipX ? -1 : 1),
                j * v.pitch * (v.flipY ? -1 : 1),
              ).rotateAround(c, theta)
            : new T.Vector2(v.dx || 0, v.dy || 0);
          const fn = (p) =>
            new T.Vector2(...p)
              .sub(c)
              .multiplyScalar(v.factor || 1)
              .add(c)
              .rotateAround(c, linear ? 0 : turn)
              .add(shift)
              .toArray();
          for (const e of targets) {
            const out = transformEntity(e, fn, v.factor);
            if (replace) copy.entities[sk.entities.indexOf(e)] = out;
            else append(out);
          }
        }
    }
    solveSketch(copy);
    return copy;
  };
  return { fields, info, plan };
}
