import { formCommands, formPanel } from "./solidFeatures";
import * as T from "three";
import { profileFrame } from "./extrusion";
import { sketchAxis } from "../surfaces/surfaces";
import { faceRef } from "../geometry/solidOps";
import {
  edges,
  sheetFrame,
  sheetLayout,
  nearestEdge,
  straightEdges,
  edgeName,
  openProfile,
  blank,
} from "../sheetMetal/sheetMetal";
import { miterPanel, foldPanel, loftedBendPanel, foldName } from "../sheetMetal/sheetCommands";
import { cornerPanel, crossBreakPanel } from "../sheetMetal/sheetFeaturePanels";
import { replacePanel, freeformPanel, untrimPanel } from "../surfaces/surfaceEditPanels";
import { endCapPanel, gussetPanel } from "../weldments/weldPanels";
import { convertBlock, rectBlank, rederive } from "../sheetMetal/sheetLinks";
import {
  boxFrame,
  endpoints,
  memberFrame,
  profiles,
  roundSection,
  sketchMembers,
  standardSizes,
  sizeLabel,
  joinCorners,
  trimTo,
} from "../weldments/members";

const V = T.Vector3;
export const specialtyTabs = {
  "Sheet Metal":
    "Base Flange/Tab,Convert to Sheet Metal,Lofted Bend,|,Edge Flange,Miter Flange,Hem,Jog,Sketched Bend,Cross-Break,|,Closed Corner,Forming Tool,|,Extruded Cut,Hole Wizard,Vent,|,Unfold,Fold,Flatten,|,Rip,Export Flat DXF,|,Edit Feature",
  Surfaces:
    "Extruded Surface,Revolved Surface,Swept Surface,Lofted Surface,Boundary Surface,Filled Surface,|,Planar Surface,Offset Surface,Ruled Surface,|,Delete Face,Freeform,|,Extend Surface,Trim Surface,Knit Surface,|,Thicken,Thickened Cut,Cut With Surface,|,Reference Plane,Edit Feature",
  "Mold Tools":
    "Draft Analysis,Undercut Analysis,Parting Lines,Clear Analysis,|,Planar Surface,Offset Surface,Ruled Surface,Filled Surface,Knit Surface,|,Draft,Split,Scale,|,Shut-off Surfaces,Parting Surfaces,|,Tooling Split,Core,Cavity,|,Edit Feature",
  "Structure System":
    "Primary Member,Secondary Member,Frame,|,Corner Management,Trim/Extend,|,Gusset,End Cap,Cut List,|,Edit Feature",
  Weldments:
    "Structural Member,Trim/Extend,Extruded Boss/Base,|,End Cap,Gusset,Weld Bead,|,Extruded Cut,Hole Wizard,Chamfer,Reference Plane,|,Frame,Cut List,|,Edit Feature",
};
export const inspections = ["Thickness Analysis", "Symmetry Check"];
export const specialtyCommands = new Set(
  [...formCommands, ...inspections, "Replace Face", "Untrim Surface", ...Object.values(specialtyTabs)]
    .join(",")
    .split(",")
    .filter((n) => !["|", "Rip", "Vent", "Forming Tool", "Edit Feature", "Weld Bead", "Reference Plane", "Extruded Cut", "Extruded Boss/Base", "Hole Wizard", "Chamfer", "Fillet"].includes(n)),
);
export const isSurface = (f) =>
  f?.type === "Surface" || f?.command === "Parting Surfaces";
const sketch = (f) => f?.type === "Sketch" && !f.depth && !f.revolve;
const number = (label, value, min = -100000, max = 100000) => ({
  label,
  value,
  min,
  max,
});
const len = (label, value, min = 0.01) => ({
  ...number(label, value, min),
  dimension: true,
});
const coord = (label, value) => len(label, value, -100000);
const select = (label, options, value = 0) => ({ label, options, value });
const flag = (label, value = false) => ({ label, type: "checkbox", value });
const axis = ["X", "Y", "Z"],
  planes = ["Top", "Front", "Right"];
const group = (title, fields) => ({ title, fields });
const fixed = (a, n = 2) => Number(a.toFixed(n));
function requirePart(ok, msg) {
  if (!ok) throw Error(msg);
}
function placedMember(f) {
  const { frame, length } = memberFrame(f);
  frame.premultiply(profileFrame(f));
  const start = new V().setFromMatrixPosition(frame);
  const end = new V(0, 0, length).applyMatrix4(frame);
  return { start, end, frame };
}

const hemTypes = ["closed", "open", "teardrop", "rolled"],
  measures = ["outer", "inner", "straight"],
  positions = ["inside", "outside", "bend"];
function sheetPanel(cmd, ctx) {
  const { item, face, edit, orientation } = ctx;
  if (cmd === "Miter Flange") return miterPanel(ctx);
  if (cmd === "Jog" || cmd === "Sketched Bend") return foldPanel(cmd, ctx);
  if (cmd === "Lofted Bend") return loftedBendPanel(ctx);
  if (cmd === "Closed Corner") return cornerPanel(ctx);
  if (cmd === "Cross-Break") return crossBreakPanel(ctx);
  const existing = item?.type === "SheetMetal";
  if (
    existing &&
    (item.shell || item.flip != null) &&
    cmd !== "Base Flange/Tab"
  )
    throw Error("Form bends before applying a shell or mirror.");
  if (cmd === "Unfold" || cmd === "Fold") {
    requirePart(existing, "Select the sheet metal body first.");
    requirePart(!item.ops?.length && !item.edgeBlends?.length, "This sheet has later cuts. Use Flatten to unfold every bend with them.");
    const unfold = cmd === "Unfold";
    const choices = item.bends
      .map((b, i) => (b && !!(item.flat || b.unfolded) !== unfold ? i : -1))
      .filter((i) => i >= 0);
    const folds = item.folds || [];
    const more = folds.map((_, i) => i).filter((i) => !!(item.flat || folds[i].unfolded) !== unfold);
    requirePart(
      choices.length + more.length,
      unfold
        ? "Select a sheet with a folded bend."
        : "Select a sheet with an unfolded bend.",
    );
    return {
      info: "Keep the base fixed and change selected bends. Flatten toggles the entire pattern.",
      groups: [
        group("Bends", {
          bend: select("Selection", [
            "All bends",
            ...choices.map((i) => edgeName(item, i)),
            ...more.map((i) => foldName(folds, i)),
          ]),
        }),
      ],
      plan: (v) => ({
        replace: true,
        items: [
          {
            ...item,
            flat: false,
            ...(folds.length
              ? { folds: folds.map((b, i) => ({ ...b, unfolded: v.bend === 0 || i === more[v.bend - 1 - choices.length] ? unfold : !!(item.flat || b.unfolded) })) }
              : {}),
            bends: item.bends.map(
              (b, i) =>
                b && {
                  ...b,
                  unfolded:
                    v.bend === 0 || i === choices[v.bend - 1]
                      ? unfold
                      : !!(item.flat || b.unfolded),
                },
            ),
          },
        ],
      }),
    };
  }
  if (cmd === "Edge Flange" || cmd === "Hem") {
    const hem = cmd === "Hem";
    requirePart(existing, "Select a sheet metal body first.");
    requirePart(!item.flat, "Fold the sheet before changing a flange.");
    requirePart(!item.sections, "A Lofted Bend can be flattened, but other bends cannot be added to it.");
    const choices = straightEdges(item);
    requirePart(choices.length, "This sheet has no straight edge.");
    let edge = choices.find((i) => !item.bends[i]) ?? choices[0];
    if (face) {
      const point = face.point
        .clone()
        .applyMatrix4(profileFrame(item).multiply(sheetFrame(item)).invert());
      edge = nearestEdge(item, point);
    }
    const isHem = (b) => !!b && (!!b.hem || b.angle === 180);
    const defaults = (at) => {
      const now = item.bends[choices[at]];
      const b = now && isHem(now) === hem ? now : null;
      // Bends from older parts keep how they were measured.
      return {
        length: b?.length ?? (hem ? 12 : 25),
        ...(hem
          ? {
              hemType: b?.hem ? hemTypes.indexOf(b.hem) : b ? 1 : 0,
              gap: b?.gap ?? (b ? 2 * item.radius : 1),
              hemRadius: b?.hemRadius ?? item.radius,
              hemAngle: b?.hem === "rolled" || b?.hem === "teardrop" ? b.angle : 270,
              position: b ? (b.position === "inside" ? 0 : 1) : 0,
            }
          : {
              angle: b?.angle ?? 90,
              ownRadius: b?.radius != null,
              bendRadius: b?.radius ?? item.radius,
              measure: b ? Math.max(0, measures.indexOf(b.measure ?? "straight")) : 0,
              position: b ? Math.max(0, positions.indexOf(b.position ?? "bend")) : 0,
            }),
        startOffset: b?.startOffset ?? 0,
        endOffset: b?.endOffset ?? 0,
        reliefType: b?.reliefType ?? 0,
        relief: b?.relief ?? 0.5,
        reverse: b?.reverse ?? false,
      };
    };
    const at = Math.max(0, choices.indexOf(edge));
    const d = defaults(at);
    const limited = {
      startOffset: len("Start offset", d.startOffset, 0),
      endOffset: len("End offset", d.endOffset, 0),
      reliefType: select("Relief type", ["Rectangular", "Obround", "Tear"], d.reliefType === 2 ? 2 : 0),
      relief: number("Relief ratio", d.relief, 0.05, 2),
    };
    limited.reliefType.options = ["Rectangular", "Tear"];
    limited.reliefType.value = d.reliefType === 2 ? 1 : 0;
    return {
      edges: choices,
      info: hem
        ? "Click an edge of the sheet, then choose the hem type. Length is measured from the outside of the bend."
        : "Click an edge of the sheet. Length, position and angle follow the desktop options.",
      groups: [
        group(hem ? "Edges" : "Flange Parameters", {
          edge: select("Edge", choices.map((i) => edgeName(item, i) + (item.bends[i] ? " · formed" : "")), at),
          ...(!hem
            ? {
                ownRadius: flag("Custom bend radius", d.ownRadius),
                bendRadius: len("Bend radius", d.bendRadius),
                angle: number("Flange angle (°)", d.angle, 1, 179),
              }
            : { position: select("Hem position", ["Material Inside", "Bend Outside"], d.position) }),
          reverse: flag("Reverse direction", d.reverse),
          remove: flag("Remove " + (hem ? "hem" : "flange")),
        }),
        hem
          ? group("Type and Size", {
              hemType: select("Type", ["Closed", "Open", "Tear Drop", "Rolled"], d.hemType),
              length: len("Length", d.length),
              gap: len("Gap distance", d.gap),
              hemRadius: len("Radius", d.hemRadius),
              hemAngle: number("Angle (°)", d.hemAngle, 181, 359),
            })
          : group("Flange Length", {
              length: len("Length", d.length),
              measure: select("Measured from", ["Outer Virtual Sharp", "Inner Virtual Sharp", "End of bend"], d.measure),
            }),
        ...(!hem ? [group("Flange Position", { position: select("Position", ["Material Inside", "Material Outside", "Bend Outside"], d.position) })] : []),
        group("Width and Relief", limited),
      ],
      onSelect: { edge: (i) => ({ ...defaults(i), remove: false }) },
      visible: (v) => ({
        bendRadius: !!v.ownRadius,
        length: !hem || v.hemType < 2,
        gap: v.hemType === 1,
        hemRadius: v.hemType > 1,
        hemAngle: v.hemType > 1,
        reliefType: v.startOffset > 0 || v.endOffset > 0,
        relief: (v.startOffset > 0 || v.endOffset > 0) && v.reliefType === 0,
      }),
      plan: (v) => {
        const i = choices[v.edge];
        const bends = Array.from({ length: Math.max(item.bends.length, i + 1) }, (_, k) => item.bends[k] ?? null);
        if (v.remove && !bends[i])
          throw Error("Choose an existing flange to remove.");
        const width = {
          ...(v.startOffset ? { startOffset: v.startOffset } : {}),
          ...(v.endOffset ? { endOffset: v.endOffset } : {}),
          ...(v.startOffset || v.endOffset ? { relief: v.relief, reliefType: v.reliefType ? 2 : 0 } : {}),
          reverse: v.reverse,
        };
        const type = hemTypes[v.hemType];
        if (hem && type === "teardrop") requirePart(v.hemAngle <= 270, "Use an angle up to 270° for a tear drop hem.");
        bends[i] = v.remove
          ? null
          : hem
            ? {
                hem: type,
                length: v.length,
                angle: v.hemType > 1 ? v.hemAngle : 180,
                ...(v.hemType === 1 ? { gap: v.gap } : {}),
                ...(v.hemType > 1 ? { hemRadius: v.hemRadius } : {}),
                position: v.position ? "bend" : "inside",
                ...width,
              }
            : {
                length: v.length,
                angle: v.angle,
                measure: measures[v.measure],
                position: positions[v.position],
                ...(v.ownRadius ? { radius: v.bendRadius } : {}),
                ...width,
              };
        return { replace: true, items: [{ ...item, bends }] };
      },
    };
  }
  const convert = cmd === "Convert to Sheet Metal";
  const base = edit ? item : {};
  const sk = !edit && sketch(item) ? item : null;
  let width = base.width ?? 100,
    depth = base.depth ?? 70,
    profile = base.profile,
    frame = base.frame,
    driven = base.drive,
    thickness = base.thickness ?? 1.5;
  if (convert) {
    requirePart(
      item?.type === "Block" &&
        !item.fillet &&
        !item.edgeBlends?.length &&
        !item.chamfer &&
        !item.ops?.length &&
        !item.shell,
      "Select a plain rectangular block to convert.",
    );
    const faces = ["Right (+X)", "Left (−X)", "Top (+Y)", "Bottom (−Y)", "Front (+Z)", "Back (−Z)"];
    let start = 3;
    if (face?.support) {
      const n = new V().setFromMatrixColumn(new T.Matrix4().fromArray(face.support.matrix), 2)
        .transformDirection(profileFrame(item).invert());
      const k = [0, 1, 2].findIndex((i) => Math.abs(n.getComponent(i)) > 0.9);
      if (k >= 0) start = 2 * k + (n.getComponent(k) < 0 ? 1 : 0);
    }
    const dims = [item.width, item.height, item.depth];
    return {
      info: "The fixed face stays where it is. Each checked edge becomes a bend, the other corners are ripped and the sides not bent are left open.",
      groups: [
        group("Sheet Metal Parameters", {
          fixedFace: select("Fixed face", faces, start),
          thickness: len("Sheet thickness", 1.5),
          radius: len("Default bend radius", 2),
          kFactor: number("K-factor", 0.5, 0, 1),
        }),
        group("Bend Edges", Object.fromEntries([0, 1, 2, 3].map((i) => ["edge" + i, flag("Edge " + (i + 1), true)]))),
      ],
      plan: (v) => {
        const how = { fixedFace: v.fixedFace, edges: [0, 1, 2, 3].map((i) => !!v["edge" + i]) };
        const drive = { kind: "convert", sketch: structuredClone(item), ...how };
        return {
          items: [{
            type: "SheetMetal", command: "Base Flange/Tab", ...convertBlock(item, how),
            side: 1, flat: false, thickness: v.thickness, radius: v.radius, kFactor: v.kFactor, drive,
          }],
          hide: [item],
          links: [{ target: drive, key: "sketch", sketch: item }],
        };
      },
    };
  } else if (sk) {
    const made = rectBlank(sk);
    if (made) {
      ({ width, depth, frame } = made);
      driven = { kind: "rect", sketch: structuredClone(sk) };
    } else profile = sk;
  }
  // An open chain of lines makes a bent profile with a depth, as on the desktop.
  const open = sk && profile && openProfile(sk, 50, false);
  if (open) {
    return {
      info: "Extrudes the open profile. Corners get the bend radius.",
      groups: [
        group("Direction 1", { depth: len("Depth", 50), flip: flag("Reverse direction") }),
        group("Sheet Metal Parameters", {
          thickness: len("Thickness", 1.5),
          side: flag("Thickness on the other side"),
          radius: len("Bend radius", 2),
        }),
        bendAllowance(base),
      ],
      visible: allowanceFields,
      plan: (v) => {
        const made = openProfile(sk, v.flip ? -v.depth : v.depth, v.side);
        const drive = { kind: "open", sketch: structuredClone(sk), flip: !!v.flip, side: !!v.side };
        return {
          items: [{ type: "SheetMetal", command: "Base Flange/Tab", ...made, depth: v.depth, side: 1, flat: false,
            thickness: v.thickness, radius: v.radius, ...allowanceValues(v), drive }],
          hide: [sk],
          links: [{ target: drive, key: "sketch", sketch: sk }],
        };
      },
    };
  }
  return {
    info: profile
      ? "Uses the closed sketch as a flat blank. Any straight edge can take a flange."
      : "Or preselect a sketch. A closed profile makes a flat tab, and an open one makes a bent profile.",
    groups: [
      ...(!profile
        ? [
            group("Base flange", {
              ...(!frame
                ? {
                    orientation: select(
                      "Plane",
                      planes,
                      base.orientation ?? orientation,
                    ),
                  }
                : {}),
              // A sketch or block sets these sizes.
              ...(driven ? {} : { width: len("Width", width) }),
              ...(driven && driven.kind !== "open" ? {} : { depth: len("Depth", depth) }),
            }),
          ].filter((g) => Object.keys(g.fields).length)
        : []),
      group("Sheet Metal Parameters", {
        thickness: len("Thickness", thickness),
        side: select("Direction", ["One side", "Reverse", ...(edit && !base.side ? ["Centered"] : [])], edit && !base.side ? 2 : base.side === -1 ? 1 : 0),
        radius: len("Bend radius", base.radius ?? 2),
      }),
      bendAllowance(base),
    ],
    visible: allowanceFields,
    plan: ({ allowanceType, allowanceValue, kFactor, side, ...v }) => ({
      links: sk && driven ? [{ target: driven, key: "sketch", sketch: sk }] : [],
      items: [
        resized({
          ...base,
          width,
          depth,
          ...(driven ? { drive: driven } : {}),
          type: "SheetMetal",
          command: "Base Flange/Tab",
          profile,
          frame,
          bends: base.bends ?? [null, null, null, null],
          flat: base.flat ?? false,
          ...v,
          side: [1, -1, 0][side],
          ...allowanceValues({ allowanceType, allowanceValue, kFactor }),
        }),
      ],
      hide: sk ? [item] : [],
    }),
  };
}
// The depth of a bent profile is measured from its sketch plane.
const resized = (f) => (f.drive?.kind === "open" ? rederive(f) : f);
const bendAllowance = (base) =>
  group("Bend Allowance", {
    allowanceType: select("Type", ["K-Factor", "Bend Allowance", "Bend Deduction"], base.allowanceType ?? 0),
    kFactor: number("K-factor", base.kFactor ?? 0.5, 0, 1),
    allowanceValue: len("Value", base.allowanceValue ?? 3),
  });
const allowanceFields = (v) => ({ kFactor: v.allowanceType === 0, allowanceValue: v.allowanceType > 0 });
const allowanceValues = (v) => ({
  kFactor: v.kFactor,
  allowanceType: v.allowanceType || undefined,
  allowanceValue: v.allowanceType ? v.allowanceValue : undefined,
});

// Commands that change or join existing bodies, chosen by picking them.
function surfaceEdit(cmd, { item, edit, items, face, planes: refs = [] }) {
  const base = edit ? item : {};
  const solid = (f) => f && !sketch(f) && !isSurface(f);
  const shown = items.filter((f) => !f.hidden && f !== (edit ? item : null));
  const sheets = shown.filter(isSurface);
  const source = edit ? item.source : item;
  const cutting = cmd === "Cut With Surface" || cmd === "Thickened Cut";
  const list = [], title = { title: "", fields: {} };
  const need = requirePart;

  if (cutting || cmd === "Trim Surface") {
    const bodies = edit ? [item.source] : cutting ? shown.filter(solid) : sheets;
    need(bodies.length, cutting ? "Create a solid body to cut first." : "Select a surface body first.");
    const planar = cmd !== "Thickened Cut";
    const tools = [
      ...(planar ? [["X", "Y", "Z"].map((a, i) => ({ name: a + " plane at a coordinate", axis: i })),
        refs.map((p) => ({ name: p.name, frame: p.matrix }))].flat() : []),
      ...(edit ? (base.tool ? [base.tool] : []) : sheets).map((f) => ({ name: f.name, f })),
    ];
    need(tools.length, "Create the surface to cut with first.");
    const start = edit
      ? base.tool ? tools.findIndex((t) => t.f) : base.toolFrame ? Math.max(0, tools.findIndex((t) => t.name === base.toolName)) : base.axis
      : cutting && tools.some((t) => t.f) ? tools.findIndex((t) => t.f) : 0;
    return {
      info: cutting
        ? "Pick the surface or choose a plane. The arrow side is removed, and Flip cut keeps the other part."
        : "Trim with a plane or another surface. A curved surface must reach past the edges. Tick Keep negative side for the other part.",
      groups: [
        group("Selections", {
          body: select(cutting ? "Solid to cut" : "Surface to trim", bodies.map((f) => f.name), Math.max(0, bodies.indexOf(item))),
          tool: select("Trim tool", tools.map((t) => t.name), Math.max(0, start)),
          offset: coord("Coordinate", base.offset ?? 0),
        }),
        group("Options", cmd === "Thickened Cut"
          ? { distance: len("Thickness", base.distance ?? 2), both: flag("Thicken both sides", base.both), reverse: flag("Reverse direction", base.reverse) }
          : { reverse: flag(cutting ? "Flip cut" : "Keep negative side", base.reverse) }),
      ],
      visible: (v) => ({ offset: tools[v.tool]?.axis != null }),
      pickReference({ item: f }) {
        const t = tools.findIndex((x) => x.f && x.f === f);
        if (cutting && t >= 0) return { tool: t };
        const b = bodies.indexOf(f);
        if (b >= 0) return { body: b };
        need(t >= 0, "Pick a solid or a surface body.");
        return { tool: t };
      },
      plan(v) {
        const body = bodies[v.body], t = tools[v.tool];
        need(t.f !== body, "Choose a different surface as the tool.");
        const { tool, toolFrame, toolName, ...rest } = base;
        const made = {
          ...rest, type: cutting ? "Thicken" : "Surface", command: cmd, source: body, reverse: v.reverse,
          ...(t.f ? { tool: t.f } : t.frame ? { toolFrame: t.frame, toolName: t.name } : { axis: t.axis, offset: v.offset }),
          ...(cmd === "Thickened Cut" ? { distance: v.distance, both: v.both } : {}),
        };
        return { items: [made], hide: edit ? [] : [body] };
      },
    };
  }

  if (cmd === "Knit Surface") {
    const all = edit ? [base.source, base.other, ...(base.others || [])] : sheets;
    need(edit || isSurface(item), "Select a surface body first.");
    need(all.length > 1, "Create a second adjoining surface first.");
    list.push(...(edit ? all : [item, ...sheets.filter((f) => f !== item).slice(0, all.length === 2 ? 1 : 0)]));
    title.title = "Selections";
    title.list = {
      label: "Click to remove this surface",
      entries: () => list.map((f) => ({ label: f.name })),
      click: (i) => list.splice(i, 1),
    };
    if (!edit) title.fields.add = select("Add surface", ["Choose…", ...all.map((f) => f.name), "All surfaces"]);
    return {
      info: "Pick every surface to join. Their edges must meet.",
      groups: [title, group("Options", {
        solid: flag("Create solid", base.solid),
        gap: len("Knitting tolerance", base.gap ?? 0, 0),
      })],
      onSelect: {
        add(i) {
          const more = i === all.length + 1 ? all : [all[i - 1]];
          for (const f of more) if (f && !list.includes(f)) list.push(f);
          return { add: 0 };
        },
      },
      ...(edit ? {} : {
        pickReference({ item: f }) {
          need(isSurface(f), "Pick a surface body.");
          if (!list.includes(f)) list.push(f);
          return {};
        },
      }),
      plan(v) {
        need(list.length > 1, "Pick at least two surfaces.");
        const [first, other, ...others] = list;
        return {
          items: [{ ...base, type: v.solid ? "Thicken" : "Surface", command: cmd, source: first, other, others, solid: v.solid, gap: v.gap }],
          hide: edit ? [] : list,
        };
      },
    };
  }

  // Delete Face works on solids and surfaces. The rest grow from open edges.
  const faces = cmd === "Delete Face";
  if (!edit && cmd === "Filled Surface" && sketch(item))
    return { info: "Fills the closed sketch.", groups: [], plan: () => ({ items: [{ type: "Surface", command: cmd, profile: item }], hide: [item] }) };
  if (edit && base.profile) return { info: "Edit the sketch to change this surface.", groups: [], plan: () => ({ items: [base] }) };
  need(faces ? source && !sketch(source) : isSurface(source),
    faces ? "Select a body first, then the faces to delete." : "Select a surface body first.");
  list.push(...structuredClone((faces ? base.faces : base.edges) || []));
  const text = faces ? "Face" : "Edge";
  title.title = faces ? "Faces to delete" : "Edges";
  title.list = {
    label: "Click to remove this " + text.toLowerCase(),
    entries: () => list.map((_, i) => ({ label: text + " " + (i + 1) })),
    click: (i) => list.splice(i, 1),
  };
  if (faces && !edit && face?.faceIndex != null && face.object) list.push(faceRef(face.object.geometry, face.faceIndex));
  const options = {
    "Delete Face": { mode: select("Options", ["Delete", "Delete and Fill"], base.fill ? 1 : 0) },
    "Filled Surface": { merge: flag("Merge result", base.merge) },
    "Extend Surface": { distance: len("Distance", base.distance ?? 10) },
    "Ruled Surface": {
      ruled: select("Type", ["Tangent to surface", "Normal to surface", "Along an axis"], base.ruled ?? 1),
      axis: select("Axis", axis, base.axis ?? 1),
      distance: len("Distance", base.distance ?? 10),
      reverse: flag("Reverse direction", base.reverse),
    },
  }[cmd];
  return {
    info: {
      "Delete Face": "Pick the faces to remove. Delete leaves an open surface body, and Delete and Fill closes the gap.",
      "Filled Surface": "Pick an open edge to patch its opening, or leave the list empty to patch every opening.",
      "Extend Surface": "Pick open edges, or leave the list empty to extend every edge. The extension is straight and tangent.",
      "Ruled Surface": "Pick open edges, or leave the list empty to use every edge.",
    }[cmd],
    groups: [title, group("Options", options)],
    visible: (v) => (cmd === "Ruled Surface" ? { axis: v.ruled === 2 } : {}),
    pickReference({ item: f, edge, hit }) {
      need(f === source, "Pick on the selected body.");
      if (faces) {
        const ref = faceRef(hit.object.geometry, hit.faceIndex);
        list.push(ref);
        return {};
      }
      need(edge, "Pick an open edge of the surface.");
      const parts = edge.segments || [edge];
      for (const s of parts) list.push([s.a.toArray(), s.b.toArray()]);
      return {};
    },
    plan(v) {
      need(!faces || list.length, "Pick a face to delete.");
      const { mode, ...rest } = v;
      const keepsSolid = faces && mode === 1 && !isSurface(source);
      return {
        items: [{
          ...base, ...rest, type: keepsSolid ? "Thicken" : "Surface", command: cmd, source,
          ...(faces ? { faces: list.slice(), fill: mode === 1 } : { edges: list.slice() }),
        }],
        hide: edit || cmd === "Ruled Surface" || (cmd === "Filled Surface" && !v.merge) ? [] : [source],
      };
    },
  };
}

function surfacePanel(cmd, ctx) {
  const { item, face, edit, items, orientation } = ctx;
  if (cmd === "Replace Face") return replacePanel(ctx, isSurface);
  if (cmd === "Freeform") return freeformPanel(ctx);
  if (cmd === "Untrim Surface") return untrimPanel(ctx, isSurface);
  if (cmd === "Shut-off Surfaces" && (edit ? item.source : !face && item && !sketch(item) && !isSurface(item))) {
    const body = edit ? item.source : item;
    return {
      info: "Closes every hole that goes through the part along the pull direction.",
      groups: [group("Direction of pull", { axis: select("Axis", axis, edit ? item.axis : body.analysis?.axis ?? 1) })],
      plan: (v) => ({ items: [{ ...(edit ? item : {}), type: "Surface", command: cmd, source: body, axis: v.axis }], hide: [] }),
    };
  }
  if (["Cut With Surface", "Thickened Cut", "Trim Surface", "Knit Surface", "Delete Face", "Filled Surface", "Extend Surface", "Ruled Surface"].includes(cmd))
    return surfaceEdit(cmd, ctx);
  const base = edit
    ? item
    : { type: cmd === "Thicken" ? "Thicken" : "Surface", command: cmd };
  const from = edit ? base.profile : sketch(item) ? item : null;
  const groups = [];
  const add = (title, fields) => groups.push(group(title, fields));
  let info = "",
    hide = [],
    parameters = () => ({});
  const fixedInput = {};
  if (
    ["Planar Surface", "Extruded Surface", "Shut-off Surfaces"].includes(cmd)
  ) {
    const shut = cmd === "Shut-off Surfaces";
    if (!edit && face) {
      requirePart(face.support, "Select a planar face.");
      const loops = face.support.loops
        .slice()
        .sort(
          (a, b) =>
            Math.abs(T.ShapeUtils.area(b.map((p) => new T.Vector2(...p)))) -
            Math.abs(T.ShapeUtils.area(a.map((p) => new T.Vector2(...p)))),
        );
      fixedInput.loops = shut ? loops.slice(1) : loops;
      fixedInput.frame = face.support.matrix;
    } else if (from) {
      fixedInput.profile = from;
      hide = [from];
    }
    if (shut)
      requirePart(
        (base.loops || fixedInput.loops)?.length,
        "Select a planar face containing through holes or pockets.",
      );
    if (!from && !fixedInput.loops && !base.loops) {
      add("Profile", {
        orientation: select("Plane", planes, base.orientation ?? orientation),
        outline: select("Outline", ["Rectangle", "Circle"], base.outline),
        width: len("Width", base.width ?? 80),
        depth: len("Depth", base.depth ?? 55),
        radius: len("Radius", base.radius ?? 25),
      });
      info = "Or preselect a sketch or flat face to use its outline.";
    } else
      info = shut
        ? "Creates individual surface patches across the inner loops."
        : "Uses the selected profile in its original plane.";
    if (cmd === "Extruded Surface")
      add("Direction 1", {
        height: len("Depth", base.height ?? 40),
        reverse: flag("Reverse direction", base.reverse),
        mid: flag("Mid plane", base.mid),
        both: flag("Direction 2", base.both),
        height2: len("Depth 2", base.height2 ?? 40),
      });
  } else if (cmd === "Revolved Surface" || cmd === "Swept Surface") {
    if (from) {
      requirePart(from.entities.length, "Draw the profile in the sketch first.");
      hide = [from];
      fixedInput.profile = from;
    }
    if (cmd === "Revolved Surface") {
      info = from
        ? sketchAxis(from) ? "Revolves the profile about the centerline of the sketch." : "Revolves about a vertical axis. Draw a centerline in the sketch to set another axis."
        : "Use a tapered profile, or preselect a line sketch.";
      add("Axis of revolution", {
        ...(from && sketchAxis(from) ? {} : { axisX: coord("Axis X", base.axisX ?? 0) }),
        angle: number("Angle (°)", base.angle ?? 360, 1, 360),
        reverse: flag("Reverse direction", base.reverse),
      });
      if (!from)
        add("Profile", {
          radius: len("Base radius", base.radius ?? 30),
          endRadius: len("Top radius", base.endRadius ?? 15),
          height: len("Height", base.height ?? 50),
        });
    } else {
      const others = edit ? (base.section ? [base.section] : []) : items.filter((f) => sketch(f) && !f.hidden && f !== from);
      info = from
        ? "The selected sketch is the path. Choose a profile sketch that starts on it, or a circular profile."
        : "Draw a path sketch, and a profile sketch on a plane across it, for a custom sweep.";
      add("Profile and Path", {
        ...(from ? { profileSketch: select("Profile", ["Circular profile", ...others.map((f) => f.name)], others.length ? 1 : 0) } : {}),
        radius: len("Radius", base.radius ?? 6),
      });
      if (from) parameters = (v) => {
        const section = others[v.profileSketch - 1];
        hide = edit ? [] : [from, ...(section ? [section] : [])];
        return { section };
      };
      if (!from)
        add("Path", {
          span: len("Span X", base.span ?? 90),
          height: len("Rise Y", base.height ?? 55),
          run: coord("Travel Z", base.run ?? 30),
        });
    }
  } else if (cmd === "Lofted Surface" || cmd === "Boundary Surface") {
    const sketches = items.filter((f) => sketch(f) && !f.hidden);
    const profiles = base.sections || sketches;
    if ((edit && base.sections) || (!edit && sketches.length >= 2)) {
      const names = profiles.map((f) => f.name);
      add("Profiles", {
        first: select("Start", names, Math.max(0, profiles.indexOf(item))),
        second: select("End", names, profiles.indexOf(item) === 1 ? 0 : 1),
      });
      const more = profiles.length > 2;
      if (more) groups.at(-1).fields.through = flag("Use every sketch, in tree order", !edit || base.sections.length > 2);
      parameters = (v) => {
        requirePart(v.through || v.first !== v.second, "Select different sketches.");
        const sections = v.through ? profiles.slice() : [profiles[v.first], profiles[v.second]];
        hide = edit ? [] : sections;
        return { sections };
      };
      info = "Joins open or closed sketches on different planes. Three or more profiles join smoothly.";
    } else {
      add("Circular profiles", {
        radius: len("Start radius", base.radius ?? 30),
        endRadius: len("End radius", base.endRadius ?? 15),
        height: len("Separation", base.height ?? 55),
        shift: coord("End offset X", base.shift ?? 20),
      });
      info = "Create two closed sketches first for custom sections.";
    }
    add("Connectors", {
      twist: number("Twist (°)", base.twist ?? 0, -180, 180),
    });
  } else {
    const source = edit ? item.source : item;
    if (!edit && cmd === "Offset Surface" && face) {
      fixedInput.patch = face.patch.vertices.map((p) =>
        p.clone().applyMatrix4(face.object.matrixWorld).toArray(),
      );
    } else if (!base.patch) {
      requirePart(isSurface(source), "Select a face or a surface body first.");
      fixedInput.source = source;
    }
    {
      const thick = cmd === "Thicken";
      add("Parameters", {
        distance: len(
          thick ? "Thickness" : "Offset",
          base.distance ?? (thick ? 2 : 5),
          thick ? 0.01 : 0,
        ),
        reverse: flag("Reverse direction", base.reverse),
        ...(thick ? { both: flag("Thicken both sides", base.both) } : {}),
      });
      if (!edit && thick) hide = [item];
      info = thick
        ? "Close the sheet boundary with side walls. Use a thickness smaller than the tightest curvature."
        : "Offset along the surface normals. Enter zero to copy a selected face.";
    }
  }
  return {
    groups,
    info,
    visible: (v) => ({
      ...(v.both != null && v.height2 != null ? { height2: v.both && !v.mid, both: !v.mid } : {}),
      ...(v.profileSketch != null ? { radius: !v.profileSketch } : {}),
    }),
    plan: (v) => {
      const result = { ...base, ...fixedInput, ...v, ...parameters(v) };
      return { items: [result], hide };
    },
  };
}

const sizesOf = (section) => standardSizes[section] || [];
const isRolled = (section) => section === 3 || section === 4;
const sizeNames = (section) => ["Custom", ...sizesOf(section).map((x) => sizeLabel(x, section))];
// Choosing a type lists its ISO sizes, and a size fills in the dimensions.
const sizeFields = (groups, current) => {
  const field = groups[0].fields.size;
  let section = current;
  const pick = (i) => {
    const s = sizesOf(section)[i - 1];
    return s ? { width: s[0], height: s[1], wall: s[2], flange: s[3] ?? s[2] } : {};
  };
  return {
    section(i) {
      section = i;
      field.options = sizeNames(i);
      return { sizeOptions: field.options, size: sizesOf(i).length ? 1 : 0, ...pick(1) };
    },
    size: (i) => pick(i),
  };
};
// Only channels and I beams have flanges of their own thickness.
const rolled = ({ flange, ...v }) => (isRolled(v.section) ? { ...v, flange } : v);
function structurePanel(cmd, { item, edit, items }) {
  const member = item?.type === "Member";
  const base = edit ? item : {};
  if (cmd === "Corner Management") {
    requirePart(member, "Select a structural member first.");
    return {
      info: "Miter the start and end relative to a square cut. Rotate the cutting plane around the member to orient each joint.",
      groups: ["start", "end"].map((side) =>
        group(side === "start" ? "Start corner" : "End corner", {
          [side + "Miter"]: number(
            "Miter (°)",
            item[side + "Miter"] ?? 0,
            -75,
            75,
          ),
          [side + "Turn"]: number(
            "Plane rotation (°)",
            item[side + "Turn"] ?? 0,
            -360,
            360,
          ),
        }),
      ),
      plan: (v) => ({ replace: true, items: [{ ...item, ...v }] }),
    };
  }
  if (cmd === "Trim/Extend") {
    requirePart(member, "Select a structural member first.");
    const others = items.filter((f) => f.type === "Member" && f !== item && !f.hidden);
    return {
      info: "Pick the member to trim against, and the selected member is cut or extended to its side. Or enter lengths: positive trims, negative extends.",
      groups: [
        group("Trimming Boundary", {
          boundary: select("Trim to", ["Entered lengths", ...others.map((f) => f.name)]),
          side: select("End to trim", ["End", "Start"]),
        }),
        group("End treatment", {
          trimStart: coord("Start trim", item.trimStart),
          trimEnd: coord("End trim", item.trimEnd),
        }),
      ],
      visible: (v) => ({ side: v.boundary > 0, trimStart: !v.boundary, trimEnd: !v.boundary }),
      pickReference({ item: f }) {
        const i = others.indexOf(f);
        requirePart(i >= 0, "Pick another structural member.");
        // Trim the end that lies nearer the picked member.
        const { start, end } = placedMember(item), m = placedMember(f);
        const seg = new T.Line3(m.start, m.end);
        const far = (p) => seg.closestPointToPoint(p, true, new V()).distanceTo(p);
        return { boundary: i + 1, side: far(end) <= far(start) ? 0 : 1 };
      },
      plan: ({ boundary, side, ...v }) => ({
        replace: true,
        items: [boundary ? trimTo(item, side ? "start" : "end", others[boundary - 1]) : { ...item, ...v }],
      }),
    };
  }
  if (cmd === "End Cap" || cmd === "Gusset") {
    if (!edit) requirePart(member, "Select a member to locate this feature.");
    const ctx = { cmd, base, edit, item, items, placed: placedMember };
    return cmd === "End Cap" ? endCapPanel(ctx) : gussetPanel(ctx);
  }
  const template = member ? item : {};
  const groups = [
    group("Profile", {
      section: select("Type", profiles, template.section),
      size: select("Size", sizeNames(template.section ?? 0), 1 + sizesOf(template.section ?? 0).findIndex(([w, h, t]) =>
        w === (template.width ?? 20) && h === (template.height ?? 20) && t === (template.wall ?? 2))),
      width: len("Width / Ø", template.width ?? 20),
      height: len("Height", template.height ?? 20),
      wall: len("Wall", template.wall ?? 2),
      flange: len("Flange thickness", template.flange ?? template.wall ?? 2),
    }),
  ];
  let info =
    "Use coordinates or preselect a sketch to create one member per straight segment.";
  if (cmd === "Frame") {
    groups.push(
      group("Outside dimensions", {
        span: len("Width X", 300),
        rise: len("Height Y", 180),
        run: len("Depth Z", 200),
        lower: flag("Bottom rails", true),
      }),
    );
    return {
      groups,
      visible: (v) => ({ flange: !v.size && isRolled(v.section) }),
      onSelect: sizeFields(groups, template.section ?? 0),
      info: "Creates individual posts and butt-trimmed rails. Edit each member in the tree.",
      plan: ({ size, ...v }) => ({ items: boxFrame(rolled(v)) }),
    };
  }
  const along = !edit && sketch(item) && cmd !== "Secondary Member";
  const others = items.filter((f) => f.type === "Member" && !f.hidden);
  const bridge = cmd === "Secondary Member" && !edit;
  if (bridge) {
    requirePart(
      others.length >= 2,
      "Create two primary members or a frame first.",
    );
    const names = others.map((m) => m.name),
      i = Math.max(0, others.indexOf(item));
    const ref = placedMember(others[i]);
    const vec = ref.end.clone().sub(ref.start);
    const parallel = others.findIndex((o, j) => {
      const m = placedMember(o);
      return (
        j !== i &&
        m.end.clone().sub(m.start).distanceTo(vec) < 1e-4 &&
        Math.abs(m.start.clone().sub(ref.start).dot(vec)) < 1e-4
      );
    });
    groups.push(
      group("Between members", {
        first: select("Member 1", names, i),
        second: select(
          "Member 2",
          names,
          parallel < 0 ? (i + 1) % names.length : parallel,
        ),
        ratio: number("Position (%)", 50, 0, 100),
      }),
    );
    info =
      "Connects the same relative position on two parallel members. Ends are trimmed to their outside profiles.";
  } else if (!along) {
    for (const i of [1, 2])
      groups.push(
        group(
          i === 1 ? "Start point" : "End point",
          Object.fromEntries(
            axis.map((a) => {
              const key = a.toLowerCase() + i;
              return [
                key,
                coord(a, base[key] ?? (a === "X" && i === 2 ? 150 : 0)),
              ];
            }),
          ),
        ),
      );
  }
  if (along)
    groups.push(group("Settings", {
      corner: select("Corner treatment", ["None", "End Miter", "End Butt 1", "End Butt 2"], 1),
    }));
  groups.push(
    group("Orientation and trim", {
      roll: number("Rotation (°)", base.roll ?? 0, -360, 360),
      trimStart: coord("Start trim", base.trimStart ?? 0),
      trimEnd: coord("End trim", base.trimEnd ?? 0),
    }),
  );
  return {
    groups,
    info,
    visible: (v) => ({ flange: !v.size && isRolled(v.section) }),
    onSelect: sizeFields(groups, template.section ?? 0),
    plan: ({ size, corner = 0, ...raw }) => {
      const v = rolled(raw);
      let paths = [{}];
      if (along) paths = sketchMembers(item).map((path, segment) => ({ ...path, profile: item, segment }));
      if (bridge) {
        const targets = [others[v.first], others[v.second]];
        const pair = targets.map(placedMember);
        const [a, b] = pair.map((m) =>
          m.start.clone().lerp(m.end, v.ratio / 100),
        );
        const d = b.clone().sub(a).normalize();
        const cuts = pair.map(({ frame }, i) => {
          const f = targets[i];
          const local = d.clone().transformDirection(frame.clone().invert());
          requirePart(
            Math.abs(local.z) < 1e-5 &&
              Math.abs(
                new V()
                  .setFromMatrixColumn(pair[0].frame, 2)
                  .dot(new V().setFromMatrixColumn(pair[1].frame, 2)),
              ) > 0.99999,
            "Select two aligned, parallel supporting members.",
          );
          return roundSection(f.section)
            ? f.width / 2
            : Math.min(
                f.width / Math.abs(local.x),
                f.height / Math.abs(local.y),
              ) / 2;
        });
        requirePart(
          a.distanceTo(b) > cuts[0] + cuts[1],
          "Choose supports with a clear gap.",
        );
        paths = [
          endpoints(
            a.addScaledVector(d, cuts[0]),
            b.addScaledVector(d, -cuts[1]),
          ),
        ];
      }
      const made = paths.map((path) => ({
        ...base,
        type: "Member",
        command: cmd,
        ...v,
        ...path,
      }));
      return {
        items: corner ? joinCorners(made, corner) : made,
        hide: along ? [item] : [],
      };
    },
  };
}

function moldPanel(cmd, { item, edit, items }) {
  if (cmd === "Core") return corePanel({ item, edit, items });
  const base = edit ? item : {},
    source = edit ? item.source : item;
  requirePart(
    source && !sketch(source) && !isSurface(source),
    "Select a solid part to use as the mold pattern.",
  );
  // Features made before silhouettes existed stay on their planar section.
  const lined = ["Parting Lines", "Parting Surfaces", "Tooling Split"].includes(cmd);
  const undercut = cmd === "Undercut Analysis";
  const inspect = cmd === "Draft Analysis" || cmd === "Parting Lines" || undercut || inspections.includes(cmd);
  const draft = cmd === "Draft Analysis" || undercut,
    split = cmd === "Tooling Split",
    parting = cmd === "Parting Surfaces";
  const previous = source.analysis || {};
  const groups = [];
  if (cmd === "Thickness Analysis")
    groups.push(group("Analysis Parameters", { limit: len("Target thickness", previous.limit ?? 2) }));
  else if (cmd === "Symmetry Check")
    groups.push(group("Analysis Parameters", {
      axis: select("Normal of the plane", axis, previous.axis ?? 0),
      about: select("Plane through", ["Middle of the body", "Origin"], previous.about ?? 0),
    }));
  else if (cmd !== "Scale" && cmd !== "Cavity")
    groups.push(
      group("Direction of pull", {
        axis: select("Axis", axis, base.axis ?? previous.axis ?? 1),
        ...(lined ? { line: select("Parting line", ["Silhouette edges", "Planar section"], edit ? base.line ?? 1 : previous.line ?? (previous.command === "Parting Lines" ? 1 : 0)) } : {}),
        ...(draft
          ? {
              ...(undercut ? {} : { angle: number("Draft (°)", previous.angle ?? 3, 0, 89) }),
              reverse: flag("Reverse pull", previous.reverse),
            }
          : {
              offset: coord("From center", base.offset ?? previous.offset ?? 0),
            }),
      }),
    );
  const stock = edit
    ? base.stock
      ? [base.stock]
      : []
    : items.filter(
        (f) => !sketch(f) && !isSurface(f) && f !== item && !f.hidden,
      );
  if (!inspect) {
    if (cmd === "Scale") {
      const old = base.factors || Array(3).fill(1 + (base.shrink || 0) / 100);
      groups.push(group("Scale Parameters", {
        about: select("Scale about", ["Centroid", "Origin"], base.about ?? 0),
        uniform: flag("Uniform scaling", new Set(old).size === 1),
        kx: number("X scale factor", old[0], 0.001, 1000),
        ky: number("Y scale factor", old[1], 0.001, 1000),
        kz: number("Z scale factor", old[2], 0.001, 1000),
      }));
    } else if (!parting)
      groups.push(
        group("Scale", {
          shrink: number("Scaling factor in %", base.shrink ?? 0, -90, 500),
        }),
      );
    if (cmd !== "Scale")
      groups.push(
        group("Tooling stock", {
          ...(cmd === "Cavity"
            ? {
                block: select(
                  "Block",
                  ["New block", ...stock.map((f) => f.name)],
                  base.stock ? 1 : 0,
                ),
              }
            : {}),
          margin: len("Margin", base.margin ?? 12),
          ...(split ? {
            up: len("Depth in direction 1, 0 for margin", base.up ?? 0, 0),
            down: len("Depth in direction 2, 0 for margin", base.down ?? 0, 0),
            gap: len("Show open by", base.gap ?? 0, 0),
          } : {}),
        }),
      );
  }
  const info = {
    "Draft Analysis":
      "Green is positive draft, red is negative and yellow needs draft. Percentages are by surface area.",
    "Thickness Analysis": "Red areas are thinner than the target. Thickness is measured straight into the part from each face.",
    "Symmetry Check": "Red areas have no mirror image across the plane.",
    "Undercut Analysis":
      "Red faces are blocked by the part itself when the mold opens along the pull direction.",
    "Parting Lines":
      "Finds the line where the part turns away from the pull direction, and the holes to shut off. Or choose a planar section.",
    "Parting Surfaces":
      "Creates a sheet from the parting line out past the part.",
    Scale:
      "Scales the body about its centroid or the origin. Sketches and dimensions stay as they are.",
    "Tooling Split":
      "Makes a core and a cavity block that meet at the parting line, with the holes shut off. The depths are measured from that line.",
    Cavity:
      "Subtract the selected pattern from a new block or another solid. A fully enclosed void may require STEP surface export.",
  }[cmd];
  return {
    groups,
    info,
    visible: (v) => (cmd === "Scale" ? { ky: !v.uniform, kz: !v.uniform } : lined ? { offset: v.line === 1 } : {}),
    plan: ({ uniform, kx, ky, kz, ...v }) => {
      if (kx != null) {
        v.factors = uniform ? [kx, kx, kx] : [kx, ky, kz];
        v.shrink = undefined;
      }
      if (inspect) return { inspect: { command: cmd, ...v }, items: [] };
      const block = stock[v.block - 1];
      const make = (upper) => ({
        ...base,
        type: "Mold",
        source,
        command: cmd,
        ...v,
        stock: block,
        upper,
      });
      return {
        items: split && !edit ? [make(false), make(true)] : [make(base.upper)],
        hide: edit || parting ? [] : [source, ...(block ? [block] : [])],
      };
    },
  };
}

function corePanel({ item, edit, items }) {
  const halves = edit ? [item.source] : items.filter((f) => f.type === "Mold" && !f.hidden && !isSurface(f) && f.command !== "Scale");
  requirePart(halves.length, "Make a Tooling Split first.");
  const sketches = edit ? [item.profile] : items.filter((f) => sketch(f) && !f.curve && !f.hidden);
  requirePart(sketches.length, "Draw the outline of the core in a closed sketch first.");
  const base = edit ? item : {};
  return {
    info: "Splits a core out of a mold half along a sketch, for a side action or a shape that the two halves cannot release.",
    groups: [
      group("Selections", {
        profile: select("Core sketch", sketches.map((f) => f.name), Math.max(0, sketches.indexOf(item))),
        body: select("Core/Cavity body", halves.map((f) => f.name), Math.max(0, halves.indexOf(item))),
      }),
      group("Parameters", {
        reverse: flag("Reverse extraction direction", base.reverse),
        draft: number("Draft (°)", base.draft ?? 0, 0, 45),
        draftOut: flag("Draft outward", base.draftOut),
        through: flag("Through all", base.through ?? false),
        depth: len("Depth along extraction direction", base.depth ?? 20),
        away: len("Depth away from extraction direction", base.away ?? 0, 0),
      }),
    ],
    visible: (v) => ({ depth: !v.through }),
    pickReference({ item: f }) {
      const a = sketches.indexOf(f), b = halves.indexOf(f);
      requirePart(a >= 0 || b >= 0, "Pick the core sketch or a mold half.");
      return a >= 0 ? { profile: a } : { body: b };
    },
    plan: ({ profile, body, ...v }) => {
      const make = (piece) => ({ ...base, type: "Mold", command: cmdCore, source: halves[body], profile: sketches[profile], ...v, piece });
      return { items: edit ? [make(base.piece)] : [make("core"), make("rest")], hide: edit ? [] : [halves[body], sketches[profile]] };
    },
  };
}
const cmdCore = "Core";

export function featurePanel(cmd, ctx) {
  if (formCommands.includes(cmd)) return formPanel(cmd, ctx);
  if (
    [
      "Base Flange/Tab",
      "Edge Flange",
      "Hem",
      "Fold",
      "Unfold",
      "Convert to Sheet Metal",
      "Miter Flange",
      "Jog",
      "Sketched Bend",
      "Lofted Bend",
      "Closed Corner",
      "Cross-Break",
    ].includes(cmd)
  )
    return sheetPanel(cmd, ctx);
  if (
    cmd === "Shut-off Surfaces" ||
    (specialtyTabs.Surfaces.split(",").includes(cmd) && specialtyCommands.has(cmd)) ||
    cmd === "Replace Face" || cmd === "Untrim Surface"
  )
    return surfacePanel(cmd, ctx);
  if (inspections.includes(cmd) || (specialtyTabs["Mold Tools"].split(",").includes(cmd) && !specialtyTabs.Surfaces.split(",").includes(cmd)))
    return moldPanel(cmd, ctx);
  return structurePanel(cmd, ctx);
}

export function featureSummary(features) {
  const f = features[0];
  if (f.type === "SheetMetal") {
    const { size, bends } = sheetLayout(f);
    return (
      "Blank " +
      fixed(size.x) +
      " × " +
      fixed(size.y) +
      " mm · " +
      bends.length +
      " bend(s) · Total allowance " +
      fixed(
        bends.reduce((n, b) => n + b.ba, 0),
        3,
      ) +
      " mm"
    );
  }
  if (f.type === "Member")
    return (
      features.length +
      " member(s) · Total cut length " +
      fixed(features.reduce((s, m) => s + memberFrame(m).length, 0)) +
      " mm"
    );
  if (f.command === "Tooling Split" && features.length === 2)
    return "Two bodies · Core and cavity";
  return isSurface(f) ? "Surface body · zero thickness" : "Solid body";
}
