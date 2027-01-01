import * as T from "three";
import { profileFrame } from "../features/extrusion";
import { blank, bendSpec, cornerProblem, cornerTypes, edgeName, sheetGeometry, straightEdges } from "./sheetMetal";
import { finish, plain, theSheet } from "./sheetCommands";
import { formFields, formTypes, ripDirections, sheetFeatureTypes, ventParts } from "./sheetFeatures";

// Closed Corner, Cross-Break, Rip, Vent and Forming Tool.
const V = T.Vector3, M = T.Matrix4;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
const len = (label, value, min = 0.01) => ({ label, value, min, max: 1e5, dimension: true });
const number = (label, value, min, max) => ({ label, value, min, max });
const select = (label, options, value = 0) => ({ label, options, value });
const flag = (label, value = false) => ({ label, type: "checkbox", value });
const group = (title, fields, more) => ({ title, fields, ...more });
const tidy = (n) => Number(n.toFixed(2));

export const cornerName = (f, i) => edgeName(f, i) + " / " + edgeName(f, (i + 1) % blank(f).loop.length);
export function cornerPanel({ item, items }) {
  const sheet = theSheet(item, items);
  plain(sheet);
  const n = blank(sheet).loop.length, all = Array.from({ length: n }, (_, i) => i);
  const open = all.filter((i) => !cornerProblem(sheet, i)).slice(0, 40);
  need(open.length, "Add 90° edge flanges on two edges that meet at a square corner first.");
  const old = Object.values(sheet.corners || {})[0], any = open.some((i) => sheet.corners?.[i]);
  return {
    sheet,
    info: "Extends the flanges at each ticked corner until they meet. Overlap puts the first flange over the second.",
    groups: [
      group("Faces to Extend", Object.fromEntries(open.map((i) => ["corner" + i, flag(cornerName(sheet, i), any ? !!sheet.corners[i] : true)]))),
      group("Corner Type", {
        type: select("Type", cornerTypes, old?.type ?? 0),
        gap: len("Gap distance", old?.gap ?? 0.1, 0.001),
        ratio: number("Overlap/underlap ratio", old?.ratio ?? 1, 0, 1),
      }),
    ],
    visible: (v) => ({ ratio: v.type > 0 }),
    plan: (v) => {
      const corners = {};
      for (const i of open)
        if (v["corner" + i]) {
          const small = Math.min(...[i, (i + 1) % n].map((k) => bendSpec(sheet, sheet.bends[k]).r));
          need(v.gap < small + (v.type ? 0 : 0.4 * small), "The gap is wider than the open corner. Reduce it.");
          corners[i] = { type: v.type, gap: v.gap, ...(v.type ? { ratio: v.ratio } : {}) };
        }
      need(any || Object.keys(corners).length, "Tick at least one corner.");
      const next = { ...sheet, corners };
      if (!Object.keys(corners).length) delete next.corners;
      return finish(sheet, next);
    },
  };
}

export const breakName = (f, c) => (c.face == null ? "Base" : edgeName(f, c.face) + " flange");
export function crossBreakPanel({ item, items }) {
  const sheet = theSheet(item, items);
  plain(sheet);
  const { loop, rect } = blank(sheet);
  const faces = [
    ...(rect && loop.length === 4 && !sheet.folds?.length ? [null] : []),
    ...straightEdges(sheet).filter((i) => sheet.bends[i] && !sheet.bends[i].hem && !sheet.bends[i].miter),
  ];
  need(faces.length, "Cross breaks need a rectangular face without jogs.");
  const old = sheet.breaks || [], names = faces.map((face) => breakName(sheet, { face }));
  const values = (i) => {
    const b = i ? old[i - 1] : null;
    return { face: b ? Math.max(0, faces.indexOf(b.face ?? null)) : 0, reverse: !!b?.reverse, radius: b?.radius ?? 0.5, angle: b?.angle ?? 1, remove: false };
  };
  const d = values(0);
  return {
    sheet,
    info: "Marks a shallow X break from corner to corner that stiffens the panel. The sheet stays flat in the model.",
    groups: [group("Cross Break Parameters", {
      ...(old.length ? { which: select("Feature", ["New", ...old.map((b, i) => "Cross Break" + (i + 1))]) } : {}),
      face: select("Face", names, d.face),
      reverse: flag("Reverse direction", d.reverse),
      radius: len("Break radius", d.radius),
      angle: number("Break angle (°)", d.angle, 0.1, 30),
      ...(old.length ? { remove: flag("Remove this cross break") } : {}),
    })],
    onSelect: { which: values },
    visible: (v) => ({ remove: !!v.which }),
    plan: (v) => {
      const breaks = old.slice(), at = v.which ? v.which - 1 : old.length, face = faces[v.face];
      if (v.which && v.remove) breaks.splice(at, 1);
      else {
        need(!old.some((b, i) => i !== at && (b.face ?? null) === face), "This face already has a cross break.");
        breaks[at] = { face, reverse: !!v.reverse, radius: v.radius, angle: v.angle };
      }
      const next = { ...sheet, breaks };
      if (!breaks.length) delete next.breaks;
      return finish(sheet, next);
    },
  };
}

// --- Features kept in the history of a body -----------------------------
export const sheetFeatureCommands = Object.keys(sheetFeatureTypes);
// The body a vent is cut from when its sketch is selected.
export function featureBody(command, item, items) {
  const solid = (f) => f && !f.hidden && !(f.type === "Sketch" && !f.depth && !f.revolve) && f.type !== "Surface" && !f.curve;
  if (solid(item)) return item;
  const list = items.filter(solid), sheets = list.filter((f) => f.type === "SheetMetal");
  const pick = list.length === 1 ? list[0] : sheets.length === 1 ? sheets[0] : null;
  need(pick, list.length ? "Several bodies are shown. Select the one to change first." : "Select a solid body first.");
  return pick;
}
export function sheetFeaturePanel(command, f, { opIndex = -1, name, items, selected, face, thickness }) {
  const saved = opIndex >= 0 ? f.ops[opIndex].item : null;
  need(f.type !== "SheetMetal" || !f.flat || saved, "Fold the sheet first.");
  const store = (values, links = []) => {
    const op = { ...saved, type: sheetFeatureTypes[command], command, name: saved?.name || name, ...values };
    const ops = [...(f.ops || [])];
    if (saved) ops[opIndex] = { ...ops[opIndex], item: op };
    else ops.push({ item: op });
    for (const l of links) l.target = op;
    return { replace: true, items: [{ ...f, ops }], links };
  };
  if (command === "Rip") {
    const edges = (saved?.edges || []).slice(), labels = new Map();
    return {
      info: "Click the edges between two walls of a thin body. The corner opens by the gap.",
      groups: [group("Rip Parameters", {
        direction: select("Direction", ripDirections, saved?.direction ?? 0),
        gap: len("Rip gap", saved?.gap ?? 0.1, 0.001),
      }, { list: {
        label: "Edges to rip",
        entries: () => edges.map((id, i) => ({ label: labels.get(id) || "Edge " + (i + 1) })),
        click: (i) => edges.splice(i, 1),
      } })],
      pickReference(ref) {
        need(ref.item === f && ref.edge, "Pick an edge of the active body.");
        need(ref.edge.straight, "Rip straight edges between two flat walls.");
        const i = edges.indexOf(ref.edge.id);
        labels.set(ref.edge.id, ref.edge.label);
        if (i >= 0) edges.splice(i, 1);
        else edges.push(ref.edge.id);
        return {};
      },
      plan(v) {
        need(edges.length, "Pick at least one edge.");
        return store({ edges: edges.slice(), direction: v.direction, gap: v.gap });
      },
    };
  }
  if (command === "Vent") {
    const sketches = items.filter((s) => s.type === "Sketch" && !s.depth && !s.revolve && !s.curve && !s.hidden && ventParts(s).boundary);
    if (saved) sketches.unshift(saved.profile);
    need(sketches.length, "Draw a closed boundary on the face first, with lines or circles inside it for ribs and spars.");
    const at = Math.max(0, sketches.indexOf(selected));
    return {
      info: "The largest closed shape is the boundary. Open lines inside it become ribs and closed shapes become spars.",
      groups: [
        group("Boundary", { profile: select("Sketch", sketches.map((s) => s.name), saved ? 0 : at) }),
        group("Ribs", { ribWidth: len("Rib width", saved?.ribWidth ?? 2) }),
        group("Spars", { sparWidth: len("Spar width", saved?.sparWidth ?? 2), fill: flag("Fill-in boundary", !!saved?.fill) }),
      ],
      pickReference(ref) {
        const i = sketches.indexOf(ref.item);
        need(i >= 0, "Choose the sketch of the vent.");
        return { profile: i };
      },
      plan(v) {
        const sk = sketches[v.profile], same = saved && v.profile === 0;
        const result = store(
          { profile: same ? sk : structuredClone(sk), ribWidth: v.ribWidth, sparWidth: v.sparWidth, fill: !!v.fill, depth: saved?.depth ?? thickness },
          same ? [] : [{ key: "profile", sketch: sk }],
        );
        return { ...result, hide: same ? [] : [sk], absorb: same ? [] : [sk] };
      },
    };
  }
  // Forming Tool. The pick gives the face, and the position stays editable.
  let base = saved ? new M().fromArray(saved.face) : null;
  const local = (point) => point.clone().applyMatrix4(base.clone().invert());
  const take = (support, point) => {
    base = new M().fromArray(support.matrix);
    const p = local(point);
    return { x: tidy(p.x), y: tidy(p.y) };
  };
  const start = saved ? { x: saved.px, y: saved.py } : face?.support ? take(face.support, face.point) : { x: 0, y: 0 };
  return {
    info: "Click the face where the tool presses the sheet.",
    groups: [
      group("Forming Tool", {
        kind: select("Tool", formTypes, saved?.kind ?? 0),
        diameter: len("Diameter", saved?.diameter ?? 10),
        length: len("Length", saved?.length ?? 25),
        width: len("Width", saved?.width ?? 8),
        height: len("Height", saved?.height ?? 3),
      }),
      group("Position", {
        x: len("X", start.x, -1e5),
        y: len("Y", start.y, -1e5),
        angle: number("Rotation angle (°)", saved?.angle ?? 0, -360, 360),
        flip: flag("Flip tool", !!saved?.flip),
      }),
    ],
    visible: (v) => Object.fromEntries(["diameter", "length", "width"].map((k) => [k, formFields[v.kind].includes(k)])),
    pickReference(ref) {
      need(ref.item === f && ref.support, "Click a flat face of the sheet.");
      return take(ref.support, ref.hit.point);
    },
    plan(v) {
      need(base, "Click a flat face of the sheet.");
      const t = saved?.thickness ?? thickness;
      need(t > 0, "Forming tools need a sheet metal body.");
      const at = base.clone().multiply(new M().makeTranslation(v.x, v.y, 0));
      if (v.flip) at.multiply(new M().makeTranslation(0, 0, -t)).multiply(new M().makeRotationX(Math.PI));
      return store({
        kind: v.kind, diameter: v.diameter, length: v.length, width: v.width, height: v.height, thickness: t,
        face: base.toArray(), px: v.x, py: v.y, flip: !!v.flip, at: at.toArray(), angle: v.angle,
      });
    },
  };
}
