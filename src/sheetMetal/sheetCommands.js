import * as T from "three";
import { profileFrame } from "../features/extrusion";
import { sheetFrame, straightEdges, edgeName, sheetLayout, sheetGeometry, blank } from "./sheetMetal";
import { foldPositions } from "./sheetFolds";

// Miter Flange, Sketched Bend, Jog and Lofted Bend.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const number = (label, value, min = -100000, max = 100000) => ({ label, value, min, max });
const len = (label, value, min = 0.01) => ({ ...number(label, value, min), dimension: true });
const select = (label, options, value = 0) => ({ label, options, value });
const flag = (label, value = false) => ({ label, type: "checkbox", value });
const group = (title, fields) => ({ title, fields });
const sketch = (f) => f?.type === "Sketch" && !f.depth && !f.revolve;
const drawn = (sk) => sk.entities.filter((e) => !e.construction && e.kind !== "centerline");
const world = (sk, x, y) => new V(x, y, 0).applyMatrix4(profileFrame(sk));
// Body coordinates of the sheet. A sketch that drives a bend is read with the
// pose the body had then, so that moving the body does not move the bend.
const sheetSpace = (item) => (item.pose ? new T.Matrix4().fromArray(item.pose) : profileFrame(item)).multiply(sheetFrame(item)).invert();
const poseOf = (item) => profileFrame(item).toArray();
const positions = ["inside", "outside", "bend"];

export function theSheet(item, items) {
  if (item?.type === "SheetMetal") return item;
  const list = items.filter((f) => f.type === "SheetMetal" && !f.hidden);
  need(list.length, "Select a sheet metal body first.");
  need(list.length === 1, "Several sheet metal bodies are shown. Select one first.");
  return list[0];
}
export const plain = (f) => {
  need(!f.sections, "A Lofted Bend can be flattened, but other bends cannot be added to it.");
  need(!(f.shell || f.flip != null), "Form bends before applying a shell or mirror.");
  need(!f.flat, "Fold the sheet before changing a bend.");
};

// An open chain of lines drawn on a plane square to an edge, as the lengths
// and turns of a flange that starts on that edge.
export function miterProfile(item, sk) {
  const list = drawn(sk), local = sheetSpace(item);
  if (!list.length || list.some((e) => e.kind !== "line")) return null;
  const segs = list.map((e) => [world(sk, e.x1, e.y1), world(sk, e.x2, e.y2)].map((p) => p.applyMatrix4(local)));
  const normal = new V().setFromMatrixColumn(local.clone().multiply(profileFrame(sk)), 2).normalize();
  const { loop } = blank(item);
  let best = null;
  for (const i of straightEdges(item)) {
    const a = loop[i], b = loop[(i + 1) % loop.length], u = b.clone().sub(a).normalize();
    if (Math.abs(u.dot(normal)) < 0.9999) continue;
    const out = u.clone().cross(new V(0, 0, 1));
    const flat = (p) => new T.Vector2(p.clone().sub(a).dot(out), p.z);
    const ends = segs.flat().map((p) => ({ p, d: flat(p).length() }));
    const near = ends.reduce((x, q) => (q.d < x.d ? q : x));
    if (!best || near.d < best.d) best = { i, d: near.d, start: near.p, flat };
  }
  if (!best || best.d > item.thickness * 2 + 0.01) return null;
  const rest = segs.slice(), path = [best.start];
  while (rest.length) {
    const end = path.at(-1);
    const k = rest.findIndex(([p, q]) => p.distanceTo(end) < 1e-4 || q.distanceTo(end) < 1e-4);
    if (k < 0) return null;
    const [[p, q]] = rest.splice(k, 1);
    path.push(p.distanceTo(end) < 1e-4 ? q : p);
  }
  const points = path.map(best.flat), parts = [];
  let heading = 0;
  for (let i = 1; i < points.length; i++) {
    const d = points[i].clone().sub(points[i - 1]), now = Math.atan2(d.y, d.x);
    const turn = T.MathUtils.euclideanModulo(now - heading + Math.PI, 2 * Math.PI) - Math.PI;
    heading = now;
    parts.push({ length: d.length(), turn: T.MathUtils.radToDeg(turn) });
  }
  return { edge: best.i, parts };
}
export function miterValues({ parts }) {
  need(parts.every((p) => Math.abs(p.turn) >= 1 && Math.abs(p.turn) < 179), "Each line of the profile must turn by 1° to 179°, starting square to or away from the sheet.");
  const [first, ...more] = parts, reverse = first.turn < 0;
  return {
    length: first.length, angle: Math.abs(first.turn), reverse,
    chain: more.map((p) => ({ length: p.length, angle: Math.abs(p.turn), reverse: p.turn < 0 !== reverse })),
  };
}

export function miterPanel({ item, face, items }) {
  const sheet = theSheet(item, items);
  plain(sheet);
  const choices = straightEdges(sheet);
  need(choices.length, "This sheet has no straight edge.");
  const old = sheet.bends.find((b) => b?.miter);
  const found = items.filter((f) => sketch(f) && !f.hidden).map((sk) => ({ sk, made: miterProfile(sheet, sk) })).filter((x) => x.made);
  const at = found.findIndex((x) => x.sk === item);
  const picked = at >= 0 ? at : item === sheet && !old && found.length ? 0 : -1;
  const shapes = ["Length and angle", ...(old ? ["Current profile"] : []), ...found.map((x) => x.sk.name)];
  const offset = old ? 2 : 1;
  const on = (i) => (old ? !!sheet.bends[i]?.miter : picked >= 0 ? i === found[picked].made.edge : false);
  const names = Object.fromEntries(choices.slice(0, 40).map((i) => ["miter" + i, flag(edgeName(sheet, i), on(i))]));
  if (!Object.values(names).some((f) => f.value)) {
    let first = choices.find((i) => !sheet.bends[i]) ?? choices[0];
    if (face?.point) {
      const p = face.point.clone().applyMatrix4(sheetSpace(sheet)), { loop } = blank(sheet);
      const d = (i) => new T.Line3(loop[i], loop[(i + 1) % loop.length]).closestPointToPoint(p, true, new V()).distanceTo(p);
      first = choices.reduce((a, b) => (d(b) < d(a) ? b : a));
    }
    if (names["miter" + first]) names["miter" + first].value = true;
  }
  return {
    sheet,
    toggleEdge: (i) => "miter" + i,
    info: "Click the edges that take the flange. Draw an open profile on a plane square to an edge for more than one bend.",
    groups: [
      group("Profile", {
        shape: select("Profile", shapes, picked >= 0 ? picked + offset : old ? 1 : 0),
        length: len("Length", old?.length ?? 15),
        angle: number("Flange angle (°)", old?.angle ?? 90, 1, 179),
        reverse: flag("Reverse direction", old?.reverse),
      }),
      group("Along Edges", names),
      group("Miter Parameters", {
        ownRadius: flag("Custom bend radius", old?.radius != null),
        bendRadius: len("Bend radius", old?.radius ?? sheet.radius),
        position: select("Flange position", ["Material Inside", "Material Outside", "Bend Outside"], Math.max(0, positions.indexOf(old?.position))),
        gap: len("Gap distance", old?.gap ?? 0.25),
      }),
      group("Start/End Offset", {
        startOffset: len("Start offset", old ? Math.max(0, ...sheet.bends.map((b) => (b?.miter && b.startOffset) || 0)) : 0, 0),
        endOffset: len("End offset", old ? Math.max(0, ...sheet.bends.map((b) => (b?.miter && b.endOffset) || 0)) : 0, 0),
      }),
    ],
    visible: (v) => ({ length: v.shape === 0, angle: v.shape === 0, reverse: v.shape === 0, bendRadius: !!v.ownRadius }),
    plan: (v) => {
      const use = choices.filter((i) => v["miter" + i]), n = blank(sheet).loop.length;
      need(use.length || old, "Click at least one edge.");
      const source = found[v.shape - offset];
      const shape = v.shape === 0
        ? { length: v.length, angle: v.angle, reverse: !!v.reverse, chain: [] }
        : source ? miterValues(source.made) : { length: old.length, angle: old.angle, reverse: old.reverse, chain: old.chain };
      const bends = Array.from({ length: Math.max(n, sheet.bends.length) }, (_, i) => (sheet.bends[i]?.miter ? null : sheet.bends[i] ?? null));
      for (const i of use) {
        need(!bends[i], edgeName(sheet, i) + " already has a flange. Remove it first.");
        // The offsets belong to the two ends of a run of edges.
        const starts = !use.includes((i + n - 1) % n), ends = !use.includes((i + 1) % n);
        bends[i] = {
          miter: true, ...structuredClone(shape), measure: "outer", position: positions[v.position], gap: v.gap,
          ...(v.ownRadius ? { radius: v.bendRadius } : {}),
          ...(starts && v.startOffset ? { startOffset: v.startOffset } : {}),
          ...(ends && v.endOffset ? { endOffset: v.endOffset } : {}),
        };
      }
      const next = { ...sheet, bends };
      if (v.shape === 0 || !use.length) delete next.miterDrive;
      if (!source) return finish(sheet, next);
      next.miterDrive = { sketch: structuredClone(source.sk), pose: poseOf(sheet) };
      return finish(sheet, next, [source.sk], [{ target: next.miterDrive, key: "sketch", sketch: source.sk }]);
    },
  };
}
// Replace the sheet wherever the command was started from, and put away the
// sketch it used.
export const finish = (sheet, next, absorb = [], links = []) => ({ replaceBody: sheet, hide: [sheet, ...absorb], absorb, items: [next], links });

export function bendLines(sheet, items) {
  const local = sheetSpace(sheet), out = [];
  for (const sk of items.filter((f) => sketch(f) && !f.hidden)) {
    const lines = drawn(sk).filter((e) => e.kind === "line");
    lines.forEach((e, i) => {
      const [p, q] = [world(sk, e.x1, e.y1), world(sk, e.x2, e.y2)].map((v) => v.applyMatrix4(local));
      if (Math.abs(p.z - q.z) > 1e-4 || Math.abs(p.z) > sheet.thickness / 2 + 0.01 || p.distanceTo(q) < 1e-3) return;
      out.push({ sk, id: e.id, at: i, name: sk.name + (lines.length > 1 ? " · line " + (i + 1) : ""), line: [p.x, p.y, q.x, q.y] });
    });
  }
  return out;
}
export const foldName = (folds, i) =>
  (folds[i].kind === "jog" ? "Jog" : "Sketched Bend") + (folds.slice(0, i + 1).filter((f) => f.kind === folds[i].kind).length);

export function foldPanel(cmd, { item, face, items }) {
  const jog = cmd === "Jog", kind = jog ? "jog" : "bend";
  const sheet = theSheet(item, items);
  plain(sheet);
  const folds = sheet.folds || [];
  const mine = folds.map((f, i) => i).filter((i) => folds[i].kind === kind);
  const lines = bendLines(sheet, items), choices = straightEdges(sheet), { loop } = blank(sheet);
  need(lines.length || choices.length, "Sketch a straight line on the sheet first.");
  const start = lines.findIndex((l) => l.sk === item);
  const sources = (i) => [...lines.map((l) => l.name), "Parallel to an edge", ...(i > 0 ? ["Current line"] : [])];
  let edge = choices[0] ?? 0;
  const values = (i) => {
    const f = i ? folds[mine[i - 1]] : null;
    return {
      line: f ? lines.length + 1 : start >= 0 ? start : 0,
      angle: f?.angle ?? 90, flipSide: !!f?.flipSide, reverse: !!f?.reverse,
      ownRadius: f?.radius != null, bendRadius: f?.radius ?? sheet.radius,
      position: f?.position ?? 0,
      ...(jog ? { offset: f?.offset ?? 10, measure: f?.measure ?? 0, stretch: f ? !!f.stretch : true } : {}),
      remove: false,
    };
  };
  const d = values(0);
  const along = (i) => loop[(i + 1) % loop.length].clone().sub(loop[i]).normalize();
  const reach = (i) => {
    const out = along(i).cross(new V(0, 0, 1));
    return Math.max(...loop.map((p) => loop[i].clone().sub(p).dot(out)));
  };
  return {
    sheet,
    edges: choices,
    info: "The material on one side of a straight line stays fixed and the rest is " + (jog ? "offset by two bends." : "bent."),
    groups: [
      group(jog ? "Selections" : "Bend Parameters", {
        ...(mine.length ? { which: select("Feature", ["New", ...mine.map((i) => foldName(folds, i))]) } : {}),
        line: select("Bend line", sources(mine.length), d.line),
        edge: select("Edge", choices.map((i) => edgeName(sheet, i)), Math.max(0, choices.indexOf(edge))),
        distance: len("Distance from edge", fixed(reach(edge) / 3)),
        flipSide: flag("Flip fixed side", d.flipSide),
        reverse: flag("Reverse direction", d.reverse),
        ownRadius: flag("Custom bend radius", d.ownRadius),
        bendRadius: len("Bend radius", d.bendRadius),
        ...(mine.length ? { remove: flag("Remove this " + (jog ? "jog" : "bend")) } : {}),
      }),
      ...(jog ? [group("Jog Offset", {
        offset: len("Offset distance", d.offset),
        measure: select("Dimension position", ["Outside Offset", "Inside Offset", "Overall Dimension"], d.measure),
        stretch: flag("Fix projected length", d.stretch),
      })] : []),
      group(jog ? "Jog Position" : "Bend Position", { position: select("Position", foldPositions, d.position) }),
      group(jog ? "Jog Angle" : "Bend Angle", { angle: number("Angle (°)", d.angle, 1, jog ? 150 : 179) }),
    ],
    onSelect: {
      which: values,
      edge: (i) => ({ distance: fixed(reach(choices[i]) / 3) }),
    },
    visible: (v) => ({
      edge: v.line === lines.length, distance: v.line === lines.length, bendRadius: !!v.ownRadius, remove: !!v.which,
    }),
    plan: (v) => {
      const at = v.which ? mine[v.which - 1] : folds.length, next = folds.slice();
      const source = lines[v.line];
      if (v.remove && v.which) next.splice(at, 1);
      else {
        let line = source?.line;
        if (v.line === lines.length) {
          edge = choices[v.edge];
          need(v.distance < reach(edge), "Keep the line inside the sheet.");
          const u = along(edge), out = u.clone().cross(new V(0, 0, 1)), p = loop[edge].clone().addScaledVector(out, -v.distance), q = p.clone().add(u);
          // The side with the chosen edge moves.
          line = [p.x, p.y, q.x, q.y];
        } else if (!source) {
          need(v.which, "Choose a bend line.");
          line = folds[at].line;
        }
        next[at] = {
          kind, line, angle: v.angle, flipSide: !!v.flipSide, reverse: !!v.reverse, position: v.position,
          ...(v.ownRadius ? { radius: v.bendRadius } : {}),
          ...(jog ? { offset: v.offset, measure: v.measure, stretch: !!v.stretch } : {}),
          ...(source ? { drive: { sketch: structuredClone(source.sk), id: source.id, at: source.at, pose: poseOf(sheet) } }
            : v.which && v.line !== lines.length && folds[at].drive ? { drive: folds[at].drive } : {}),
        };
      }
      const made = { ...sheet, folds: next };
      if (next.length) sheetLayout(made);
      const used = source && !(v.remove && v.which);
      return finish(sheet, made, used ? [source.sk] : [], used ? [{ target: next[at].drive, key: "sketch", sketch: source.sk }] : []);
    },
  };
}
const fixed = (n) => Number(n.toFixed(2));

export function loftedBendPanel({ item, items, edit }) {
  const base = edit ? item : {};
  const all = edit ? base.sections : items.filter((f) => sketch(f) && !f.hidden);
  need(all.length >= 2, "Draw two open profiles on parallel planes first, without sharp corners.");
  const names = all.map((f) => f.name);
  const first = Math.max(0, edit ? 0 : all.length - 2);
  return {
    info: "Joins two open profiles on parallel planes. Round sharp corners with sketch fillets.",
    groups: [
      ...(edit ? [] : [group("Profiles", { first: select("Start", names, first), second: select("End", names, first + 1) })]),
      group("Thickness", {
        thickness: len("Thickness", base.thickness ?? 1.5),
        flipThickness: flag("Reverse direction", base.side === -1),
      }),
    ],
    plan: (v) => {
      need(edit || v.first !== v.second, "Select two different profiles.");
      const sections = edit ? base.sections : [all[v.first], all[v.second]];
      const made = {
        ...base, type: "SheetMetal", command: "Lofted Bend", sections, bends: [], flat: base.flat ?? false,
        thickness: v.thickness, radius: base.radius ?? 2, kFactor: 0.5, side: v.flipThickness ? -1 : 1,
      };
      sheetGeometry(made);
      return { items: [made], hide: edit ? [] : sections };
    },
  };
}
