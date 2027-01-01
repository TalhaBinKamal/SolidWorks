import * as T from "three";
import { roundSection } from "./members";

// End Cap and Gusset.
const V = T.Vector3, M = T.Matrix4, P = T.Vector2;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const len = (label, value, min = 0.01) => ({ label, value, min, max: 1e5, dimension: true });
const number = (label, value, min, max) => ({ label, value, min, max });
const select = (label, options, value = 0) => ({ label, options, value });
const flag = (label, value = false) => ({ label, type: "checkbox", value: !!value });
const group = (title, fields) => ({ title, fields });

// Outline with the inner corner at the origin. Legs run along x and y.
export function gussetOutline(f) {
  const { width: w, height: h } = f, c = f.chamfer || 0;
  const out = [new P(0, 0), new P(w, 0)];
  if (f.shape === 1) {
    const top = f.angle ? w - (h - f.d3) / Math.tan(T.MathUtils.degToRad(f.angle)) : f.d4;
    need(f.d3 < h && top > -1e-9 && top < w + 1e-9, f.angle ? "This angle does not meet the top of the gusset. Change the angle or the lengths." : "Keep the outer edges shorter than the legs.");
    out.push(new P(w, f.d3));
    if (top > 1e-6) out.push(new P(top, h));
  }
  out.push(new P(0, h));
  if (c) {
    need(c < Math.min(w, h), "Reduce the chamfer at the weld corner.");
    out.splice(0, 1, new P(0, c), new P(c, 0));
  }
  return out;
}
const sides = ["Both sides", "Inner side", "Outer side"];
export function gussetPanel({ cmd, base, edit, item, placed }) {
  const target = edit ? item.target : item, { frame, end } = placed(target);
  return {
    info: "A stiffener along the member axis and out from its side. Polygonal gives the plate five sides.",
    groups: [
      group("Supporting Faces", { start: flag("At start", base.start), reverse: flag("Opposite side", base.reverse) }),
      group("Profile", {
        shape: select("Profile", ["Triangular", "Polygonal"], base.shape ?? 0),
        width: len("Leg along axis d1", base.width ?? 30),
        height: len("Leg outward d2", base.height ?? 30),
        d3: len("Outer edge d3", base.d3 ?? 10),
        by: select("Slope set by", ["Top edge d4", "Angle a1"], base.angle ? 1 : 0),
        d4: len("Top edge d4", base.d4 ?? 10),
        angle: number("Angle a1 (°)", base.angle || 45, 1, 89),
        chamfer: len("Chamfer for the weld, 0 for none", base.chamfer ?? 0, 0),
        thickness: len("Thickness", base.thickness ?? 3),
        side: select("Thickness side", sides, base.side ?? 0),
      }),
      group("Parameters", { offset: { ...len("Offset", base.offset ?? 0, -1e5) } }),
    ],
    visible: (v) => ({ d3: v.shape === 1, by: v.shape === 1, d4: v.shape === 1 && !v.by, angle: v.shape === 1 && v.by === 1 }),
    plan: ({ by, angle, ...v }) => {
      const m = frame.clone(), sign = v.reverse ? -1 : 1, way = v.start ? 1 : -1;
      if (!v.start) m.setPosition(end);
      m.multiply(new M().makeTranslation((sign * target.width) / 2, 0, 0))
        .multiply(new M().makeBasis(new V(0, 0, way), new V(sign, 0, 0), new V(0, way * sign, 0)));
      const made = { ...base, type: "Gusset", command: cmd, target, ...v, angle: v.shape === 1 && by ? angle : undefined, frame: m.toArray() };
      gussetOutline(made);
      return { items: [made] };
    },
  };
}

export const capDirections = ["Outward", "Inward", "Internal"];
export function endCapPanel({ cmd, base, edit, item, items, placed }) {
  const body = edit ? items.find((f) => f.type === "Member" && f.cadId != null && f.cadId === item.target.cadId) : item;
  const target = edit ? item.target : item, round = roundSection(target.section);
  const tube = target.section < 2;
  const key = (start) => (start ? "trimStart" : "trimEnd");
  const old = edit && base.direction === 1 ? { start: !!base.start, by: base.thickness } : null;
  // The member as it was before this cap shortened it.
  const whole = old ? { ...(body || target), [key(old.start)]: (body || target)[key(old.start)] - old.by } : body || target;
  return {
    info: "Outward adds the plate to the end, Inward keeps the length by shortening the member, and Internal sets the plate inside a tube.",
    groups: [
      group("Parameters", {
        start: flag("At start", base.start),
        direction: select("Thickness direction", tube ? capDirections : capDirections.slice(0, 2), base.direction ?? 0),
        thickness: len("Thickness", base.thickness ?? 3),
        depth: len("Distance inside the end", base.depth ?? 0, 0),
      }),
      group("Offset", { inset: len("Inset", base.inset ?? 0, -1e5) }),
    ],
    visible: (v) => ({ depth: v.direction === 2 }),
    plan: (v) => {
      need(v.direction !== 1 || body, "The member of this cap is gone.");
      const short = v.direction === 1 ? { [key(v.start)]: whole[key(v.start)] + v.thickness } : {};
      const made = { ...whole, ...short }, { frame, start, end } = placed(made);
      const inner = v.direction === 2, edge = v.inset + (inner ? target.wall : 0);
      const m = frame.clone().setPosition(v.start ? start : end), sign = v.start ? 1 : -1;
      if (inner) m.multiply(new M().makeTranslation(0, 0, sign * (v.depth + v.thickness)));
      const part = { ...base, type: "EndCap", command: cmd, target: made, ...v, round, frame: m.toArray() };
      part.width = target.width - 2 * edge;
      part.height = (round ? target.width : target.height) - 2 * edge;
      need(Math.min(part.width, part.height) > 0, "Reduce the inset to leave a positive cap size.");
      const back = old ? { [key(old.start)]: whole[key(old.start)] } : {};
      return { items: [part], links: body ? [{ target: part, key: "target", sketch: body }] : [], changes: body && (old || v.direction === 1) ? [{ item: body, set: { ...back, ...short } }] : [] };
    },
  };
}
