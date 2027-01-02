import * as T from "three";
import glyphs from "./sketchGlyphs.json";
import {
  nextEntId,
  solveSketch,
  mirrorSketchEntities,
  offsetSketchEntity,
} from "./sketcher";
import { resolveReference } from "./dimensions";
import {
  transformEntity,
  distance,
  offsetChain,
  offsetPath,
} from "./sketchCurves";
import { offsetShape } from "./sketchOffsets";

export { offsetChain };
import { isGenerated, offsetMeasure, relationIds } from "./sketchSolver";
import {
  carryConstraints,
  joinPieces,
  relationChoices,
  sameRelation,
} from "./sketchRelations";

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

// Copies shapes with the relations they have among themselves. Returns the
// ids of the copies.
export function copyInto(sk, source, [dx, dy]) {
  const ids = new Map();
  for (const e of source.entities) {
    const copy = { ...transformEntity(structuredClone(e), ([x, y]) => [x + dx, y + dy]), id: nextEntId(sk) };
    delete copy._defined;
    ids.set(e.id, copy.id);
    sk.entities.push(copy);
  }
  const kept = ["Horizontal", "Vertical", "Coincident", "Tangent", "Parallel", "Perpendicular",
    "Equal", "Midpoint", "Concentric", "Collinear", "Coradial", "Symmetric"];
  for (const r of source.relations) {
    const refs = [r.ra, r.rb].filter(Boolean);
    if (!kept.includes(r.type) || r.toOrigin || refs.some((x) => !ids.has(x.id)) ||
        [r.a, r.b, r.c].some((id) => id && !ids.has(id))) continue;
    const copy = structuredClone(r);
    for (const k of ["a", "b", "c"]) if (copy[k]) copy[k] = ids.get(copy[k]);
    for (const k of ["ra", "rb"]) if (copy[k]) copy[k].id = ids.get(copy[k].id);
    sk.relations.push(copy);
  }
  return [...ids.values()];
}
const rad = T.MathUtils.degToRad;

// Swap entities for their pieces. Relations and dimensions that still make
// sense move to the pieces. Returns the new entities.
export function replaceEdges(sk, ids, parts, { join = false } = {}) {
  const before = {
    entities: structuredClone(sk.entities),
    relations: sk.relations,
    dimensions: sk.dimensions,
  };
  const uses = (x, keys) => keys.some((k) => ids.includes(x[k]));
  const related = (r) => relationIds(r).some((id) => ids.includes(id));
  sk.entities = sk.entities.filter((e) => !ids.includes(e.id));
  sk.relations = sk.relations.filter((r) => !related(r));
  sk.dimensions = sk.dimensions.filter((d) => !uses(d, ["entityId", "entityB"]));
  const pieces = parts.map((e) => ({ ...e, id: nextEntId(sk) }));
  sk.entities.push(...pieces);
  if (join) joinPieces(sk, pieces);
  carryConstraints(before, sk, ids, pieces);
  return pieces;
}

// Order connected lines and arcs head to tail, reversing where needed.
function linkedChains(entities) {
  const flip = (e) => ({ ...e, x1: e.x2, y1: e.y2, x2: e.x1, y2: e.y1 });
  const head = (e) => [e.x1, e.y1],
    tail = (e) => [e.x2, e.y2];
  const list = [...entities];
  const result = [];
  while (list.length) {
    let path = [list.shift()];
    const grow = () => {
      while (true) {
        const end = tail(path.at(-1));
        if (path.length > 1 && distance(end, head(path[0])) < 1e-6) return;
        const index = list.findIndex(
          (e) =>
            distance(head(e), end) < 1e-6 || distance(tail(e), end) < 1e-6,
        );
        if (index < 0) return;
        const [e] = list.splice(index, 1);
        path.push(distance(head(e), end) < 1e-6 ? e : flip(e));
      }
    };
    const turn = () => (path = path.reverse().map(flip));
    grow();
    turn();
    grow();
    turn();
    const closed =
      path.length > 1 && distance(head(path[0]), tail(path.at(-1))) < 1e-6;
    const chain = path.map(head);
    if (!closed) chain.push(tail(path.at(-1)));
    result.push({ path, chain, closed });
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

const conflictText = (sk) =>
  sk._conflicts
    ? "This would over define the sketch. Remove a relation or dimension first."
    : "";

function relationPanel(sk, ids) {
  const choices = relationChoices(sk, ids);
  for (const [name, list] of choices) {
    const fresh = list.filter(
      (r) => !sk.relations.some((t) => sameRelation(t, r)),
    );
    if (fresh.length) choices.set(name, fresh);
    else choices.delete(name);
  }
  const options = [...choices.keys()];
  return {
    fields: { rel: { label: "Relation type", options, value: 0 } },
    info: "Select lines, curves, endpoints, centers or the origin. Available relations change with the selection.",
    plan(v) {
      const name = options[v.rel];
      if (!name)
        throw Error("Select compatible entities or points for a new relation.");
      const copy = structuredClone(sk);
      const added = structuredClone(choices.get(name));
      copy.relations.push(...added);
      // Relations between points and curves move the least constrained entity
      // and leave everything else in place when that is possible.
      const load = (id) =>
        sk.relations.filter((r) => [r.a, r.b, r.c].includes(id)).length +
        sk.dimensions.filter((d) => [d.entityId, d.entityB].includes(id)).length;
      if (added.some((r) => r.ra || r.rb || r.c)) {
        const movers = new Set(
          added.map((r) => (!r.b || load(r.a) < load(r.b) ? r.a : r.b)),
        );
        solveSketch(copy, {
          drag: {
            ids: sk.entities.map((e) => e.id).filter((id) => !movers.has(id)),
            hold: true,
          },
        });
      }
      solveSketch(copy);
      if (copy._conflicts) throw Error(conflictText(copy));
      return copy;
    },
  };
}

const freeName = (sk) => {
  let n = sk.dimensions.length + 1;
  while (sk.dimensions.some((d) => d.name === "D" + n + "@" + sk.name)) n++;
  return "D" + n + "@" + sk.name;
};

// Keep offsets at one shared distance from their sources.
function linkOffsets(sk, pairs) {
  let lead;
  // Shapes that are rebuilt from their source take the distance from a
  // constrained pair when there is one.
  const list = pairs.map((p) => ({ ...p, m: offsetMeasure(p.from, p.to) }));
  list.sort((p, q) => !p.m - !q.m);
  for (const { from, to, ends, d, m } of list) {
    if (!m && !(d && offsetShape(from, d))) continue;
    sk.relations.push({
      type: "Offset",
      a: from.id,
      b: to.id,
      ...(ends.length && { ends }),
      ...(!m && { side: Math.sign(d), gap: Math.abs(d) }),
      ...(lead && { c: lead.from.id, d: lead.to.id }),
    });
    if (lead) continue;
    lead = { from, to };
    sk.dimensions.push({
      entityId: from.id,
      entityB: to.id,
      kind: "offset",
      orient: "A",
      value: m ? m.gap : Math.abs(d),
      name: freeName(sk),
    });
  }
}

// Dimension the step from the first entity to its first copy.
function linkStep(sk, from, to) {
  const ref = (e) =>
    e.kind === "circle" || e.kind === "arc"
      ? { type: "center", id: e.id }
      : { type: "vertex", id: e.id, i: 0 };
  const refs = [ref(from), ref(to)];
  const spot = (r) => resolveReference(sk, r).a;
  const [dx, dy] = [0, 1].map((k) => spot(refs[1])[k] - spot(refs[0])[k]);
  const flat = (v) => Math.abs(v) < 1e-7;
  if (flat(dx) || flat(dy))
    sk.relations.push({
      type: flat(dy) ? "Horizontal" : "Vertical",
      a: from.id,
      b: to.id,
      ra: refs[0],
      rb: refs[1],
    });
  for (const [orient, v] of [
    ["H", dx],
    ["V", dy],
  ])
    if (!flat(v))
      sk.dimensions.push({
        entityId: from.id,
        entityB: to.id,
        kind: "spacing",
        orient,
        value: Math.abs(v),
        refs,
        name: freeName(sk),
      });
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
    fields.join = flag("Join corners", true);
    fields.build = flag("For construction");
    fields.link = flag("Link to original", true);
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
      fields.link = flag("Link to original", true);
    } else fields.copy = flag("Copy");
  } else if (linear) {
    fields.count = count("Instances D1", 3);
    dim("spacing", "Spacing D1", 30);
    fields.angle = number("Direction (°)", 0);
    fields.flipX = flag("Reverse D1");
    fields.flipY = flag("Reverse D2");
    fields.rows = count("Instances D2", 1);
    dim("pitch", "Spacing D2", 20);
    fields.link = flag("Link to original", true);
  } else {
    dim("dx", "Delta X", 20);
    dim("dy", "Delta Y", 0);
  }
  const plan = (raw) => {
    const v = { ...raw };
    for (const k of lengths) v[k] /= factor;
    const copy = structuredClone(sk);
    let moved = false;
    const append = (e) => {
      const made = { ...e, id: nextEntId(copy) };
      copy.entities.push(made);
      return made;
    };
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
      const pairs = [];
      const pair = (from, to, ends = [], d = 0) =>
        pairs.push({ from, to, ends, d });
      const ofPath = (path, made, closed) =>
        made.forEach((to, i) => {
          const from = targets.find((e) => e.id === path[i].id);
          // path items may run against the stored direction of their source.
          const flip = from.x1 !== path[i].x1 || from.y1 !== path[i].y1 ? 1 : 0;
          const ends = [];
          if (!closed && !i) ends.push([flip, 0]);
          if (!closed && i === made.length - 1) ends.push([1 - flip, 1]);
          pair(from, to, ends);
        });
      const offsets = [(v.reverse ? -1 : 1) * v.distance];
      if (v.bi) offsets.push(-offsets[0]);
      const lines = v.join
        ? targets.filter((e) => e.kind === "line" || e.kind === "arc")
        : [];
      for (const { path, chain, closed } of linkedChains(lines)) {
        if (path.length === 1 && path[0].kind === "arc") {
          lines.splice(lines.findIndex((e) => e.id === path[0].id), 1);
          continue;
        }
        const from = copy.entities.length;
        for (const d of offsets) {
          if (path.some((e) => e.kind === "arc")) {
            ofPath(path, offsetPath(path, d, closed).map(append), closed);
            continue;
          }
          const pts = offsetChain(chain, d, closed);
          const made = [];
          for (let i = 0; i < pts.length - (closed ? 0 : 1); i++) {
            const [x1, y1] = pts[i],
              [x2, y2] = pts[(i + 1) % pts.length];
            made.push(append({ kind: "line", x1, y1, x2, y2 }));
          }
          ofPath(path, made, closed);
        }
        joinPieces(copy, copy.entities.slice(from));
      }
      for (const e of targets) {
        if (lines.includes(e)) continue;
        if (e.kind === "polygon") {
          for (const d of offsets)
            pair(
              e,
              append({
                kind: "polygon",
                points: offsetChain(e.points, d),
                ...(e.form && { form: e.form }),
              }),
              [],
              d,
            );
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
        for (const [i, to] of copy.entities.slice(before).entries())
          pair(
            e,
            to,
            ["line", "centerline", "arc"].includes(e.kind)
              ? [
                  [0, 0],
                  [1, 1],
                ]
              : [],
            offsets[i],
          );
      }
      if (v.link !== false) linkOffsets(copy, pairs);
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
      moved = replace;
      if (replace) {
        const selected = new Set(targets.map((e) => e.id));
        if (
          copy.relations.some(
            (r) =>
              (selected.has(r.a) || selected.has(r.b)) &&
              (r.toOrigin ||
                r.type === "Fix" ||
                (isGenerated(r) && selected.has(r.b) && !selected.has(r.a)) ||
                r.rb?.type === "origin" ||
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
      const link = (linear || circular) && v.link !== false;
      if (link && targets.length * nx * ny > 150)
        throw Error("Clear Link to original for more than 150 pattern entities.");
      const copies = new Map();
      // A rebuilt or fitted curve changes its points, so copies are redrawn.
      const rebuilt = new Set([
        ...sk.relations.filter(isGenerated).map((r) => r.b),
        ...targets.filter((e) => e.fitted && !e.law).map((e) => e.id),
      ]);
      const steady = targets.filter((e) => !rebuilt.has(e.id));
      const linkable = [...steady, ...targets.filter((e) => rebuilt.has(e.id))];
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
            else {
              const made = append(out);
              copies.set(e.id + ":" + i + ":" + j, made.id);
              if (link && circular)
                copy.relations.push({
                  type: "Pattern",
                  ...(rebuilt.has(e.id) && { generated: true }),
                  a: e.id,
                  b: made.id,
                  turn,
                  rc: { type: "fixed", a: [v.cx, v.cy] },
                });
            }
          }
        }
      if (link && linear && linkable.length) {
        const lead = linkable[0].id;
        const at = (e, i, j) => copies.get(e.id + ":" + i + ":" + j);
        const first = nx > 1 ? at(linkable[0], 1, 0) : null,
          second = ny > 1 ? at(linkable[0], 0, 1) : null;
        const entity = (id) => copy.entities.find((e) => e.id === id);
        for (const e of linkable)
          for (let i = 0; i < nx; i++)
            for (let j = 0; j < ny; j++) {
              const b = at(e, i, j);
              if (!b) continue;
              const redrawn = rebuilt.has(e.id);
              const step = !redrawn && (b === first || b === second);
              if (redrawn && !steady.length) {
                const at = (x) => (x.controls || x.points || [[x.x1, x.y1]])[0];
                const [p, q] = [at(e), at(entity(b))];
                copy.relations.push({ type: "Pattern", generated: true, a: e.id, b, shift: [q[0] - p[0], q[1] - p[1]] });
                continue;
              }
              copy.relations.push({
                type: "Pattern",
                ...(redrawn && { generated: true }),
                a: e.id,
                b,
                ...(!step && {
                  c: lead,
                  ...(first && { d: first }),
                  ...(second && { e: second }),
                  i,
                  j,
                }),
              });
              if (step) linkStep(copy, entity(lead), entity(b));
            }
      }
    }
    // Moved entities stay exactly where they were put. Connected geometry
    // adjusts to them.
    if (moved && !sk._conflicts) {
      solveSketch(copy, {
        drag: { ids: targets.map((e) => e.id), hold: true },
      });
      if (copy._conflicts)
        throw Error(
          "Remove conflicting relations or dimensions, or make a copy.",
        );
    }
    solveSketch(copy);
    if (copy._conflicts && !sk._conflicts) throw Error(conflictText(copy));
    return copy;
  };
  return { fields, info, plan };
}
