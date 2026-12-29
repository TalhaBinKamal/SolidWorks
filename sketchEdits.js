import * as T from "three";
import glyphs from "./sketchGlyphs.json";
import {
  nextEntId,
  solveSketch,
  mirrorSketchEntities,
  offsetSketchEntity,
} from "./sketcher";
import { cornerPieces, transformEntity, trace, distance } from "./sketchCurves";

export const edits = [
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

export function editPanel(cmd, sk, ids, unit, corner) {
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
  const hasAxis = sk.entities.some((e) => e.kind === "centerline");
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
      options: [...(hasAxis ? ["First centerline"] : []), "Y axis", "X axis"],
      value: 0,
    };
  } else if (cmd === "Offset Entities") {
    dim("distance", "Distance", 8, 0.001);
    fields.reverse = flag("Reverse direction");
    fields.bi = flag("Bi-directional");
  } else if (corner) {
    const round = cmd === "Sketch Fillet";
    dim("size", round ? "Radius" : "Distance", round ? 6 : 3, 0.001);
    info =
      "Corner edits replace trimmed edges and remove their attached dimensions and relations.";
    if (corner.rect) fields.all = flag("All corners");
  } else if (rotate || scale || circular) {
    dim("cx", "Center X", 0);
    dim("cy", "Center Y", 0);
    if (!scale)
      fields.angle = number(
        circular ? "Total angle (°)" : "Angle (°)",
        circular ? 360 : 45,
      );
    if (scale) fields.factor = number("Scale factor", 2, 0.001, 1000);
    if (circular) fields.count = count("Instances", 6, 2);
    else fields.copy = flag("Copy");
  } else if (linear) {
    fields.count = count("Instances D1", 3);
    dim("spacing", "Spacing D1", 30);
    fields.angle = number("Direction (°)", 0);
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
      if (
        !mirrorSketchEntities(
          copy,
          ids,
          (hasAxis ? [null, "Y", "X"] : ["Y", "X"])[v.axis],
        )
      )
        throw Error("Select geometry to mirror.");
    } else if (cmd === "Offset Entities") {
      for (const e of targets) {
        const before = copy.entities.length;
        offsetSketchEntity(
          copy,
          e.id,
          v.reverse ? -v.distance : v.distance,
          v.bi,
        );
        if (copy.entities.length - before !== (v.bi ? 2 : 1))
          throw Error(
            "Select lines, rectangles, slots, circles or arcs and check the offset.",
          );
      }
    } else if (corner) {
      const round = cmd === "Sketch Fillet";
      if (corner.rect) {
        const e = corner.rect;
        if (
          v.size * 2 >=
          Math.min(Math.abs(e.x2 - e.x1), Math.abs(e.y2 - e.y1))
        )
          throw Error("Reduce the corner size.");
        if (round && v.all) {
          copy.entities.find((x) => x.id === e.id).fillets = Array(4).fill(
            v.size,
          );
        } else {
          const pts = trace(e).slice(0, 4);
          const path = pts.flatMap((p, i) => {
            if (!v.all && i !== corner.index) return [p];
            const a = new T.Vector2(...p);
            const step = (q) => new T.Vector2(...q).sub(a).setLength(v.size);
            const u = step(pts[(i + 3) % 4]),
              w = step(pts[(i + 1) % 4]);
            const start = a.clone().add(u),
              end = a.clone().add(w);
            if (!round) return [start.toArray(), end.toArray()];
            const center = start.clone().add(w);
            return Array.from({ length: 25 }, (_, k) =>
              start
                .clone()
                .rotateAround(
                  center,
                  (Math.sign(w.cross(u)) * k * Math.PI) / 48,
                )
                .toArray(),
            );
          });
          replaceEdges(copy, [e.id], [{ kind: "polygon", points: path }]);
        }
      } else replaceEdges(copy, ids, cornerPieces(targets, v.size, round));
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
            ? (theta * i) / (Math.abs(v.angle) === 360 ? nx : nx - 1)
            : theta;
          const shift = linear
            ? new T.Vector2(i * v.spacing, j * v.pitch).rotateAround(c, theta)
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
