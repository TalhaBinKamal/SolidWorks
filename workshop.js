import { formCommands, formPanel } from "./solidFeatures";
import * as T from "three";
import { profileFrame } from "./extrusion";
import {
  edges,
  sheetFrame,
  sheetLayout,
  nearestEdge,
  blank,
} from "./sheetMetal";
import {
  boxFrame,
  endpoints,
  memberFrame,
  profiles,
  roundSection,
  sketchMembers,
} from "./members";

const V = T.Vector3;
export const specialtyTabs = {
  "Sheet Metal":
    "Base Flange/Tab,Edge Flange,Hem,Convert to Sheet Metal,|,Unfold,Fold,Flatten,|,Export Flat DXF,|,Edit Feature",
  Surfaces:
    "Extruded Surface,Revolved Surface,Swept Surface,Lofted Surface,Planar Surface,|,Offset Surface,Trim Surface,Knit Surface,Thicken,|,Edit Feature",
  "Mold Tools":
    "Draft Analysis,Parting Lines,Clear Analysis,|,Scale,Shut-off Surfaces,Parting Surfaces,|,Tooling Split,Cavity,|,Edit Feature",
  "Structure System":
    "Primary Member,Secondary Member,Frame,|,Corner Management,Trim/Extend,|,Gusset,End Cap,Cut List,|,Edit Feature",
  Weldments:
    "Structural Member,Trim/Extend,Gusset,End Cap,|,Frame,Cut List,|,Edit Feature",
};
export const specialtyCommands = new Set(
  [...formCommands, ...Object.values(specialtyTabs)]
    .join(",")
    .split(",")
    .filter((n) => n !== "|" && n !== "Edit Feature"),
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

function sheetPanel(cmd, { item, face, edit, orientation }) {
  const existing = item?.type === "SheetMetal";
  if (
    existing &&
    (item.ops?.length || item.shell || item.flip != null) &&
    cmd !== "Base Flange/Tab"
  )
    throw Error(
      "Form bends before applying additional cuts, mirrors or other solid operations.",
    );
  if (cmd === "Unfold" || cmd === "Fold") {
    requirePart(existing, "Select the sheet metal body first.");
    const unfold = cmd === "Unfold";
    const choices = item.bends
      .map((b, i) => (b && !!(item.flat || b.unfolded) !== unfold ? i : -1))
      .filter((i) => i >= 0);
    requirePart(
      choices.length,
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
            ...choices.map((i) => edges[i]),
          ]),
        }),
      ],
      plan: (v) => ({
        replace: true,
        items: [
          {
            ...item,
            flat: false,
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
    requirePart(
      existing && blank(item).rect,
      "Select a rectangular base flange first.",
    );
    requirePart(!item.flat, "Fold the sheet before changing a flange.");
    const edgeNames = edges.map(
      (e, i) => e + (item.bends[i] ? " · formed" : ""),
    );
    let edge = Math.max(
      0,
      item.bends.findIndex((b) => !b),
    );
    if (face) {
      const point = face.point
        .clone()
        .applyMatrix4(profileFrame(item).multiply(sheetFrame(item)).invert());
      edge = nearestEdge(item, point);
    }
    const defaults = (i) => {
      const current = item.bends[i];
      return {
        length: current?.length ?? (hem ? 12 : 25),
        angle: hem ? 180 : current?.angle <= 90 ? current.angle : 90,
        reverse: current?.reverse ?? false,
      };
    };
    const b = defaults(edge);
    return {
      info: hem
        ? "Open hem with a 180° return and the sheet inside radius. Click near a base edge or choose it below."
        : "Click near a base edge or choose it below. Length starts at the end of the bend. Formed edges can be edited or removed.",
      groups: [
        group("Flange parameters", {
          edge: select("Base edge", edgeNames, edge),
          length: len("Straight length", b.length),
          ...(!hem ? { angle: number("Bend angle (°)", b.angle, 1, 90) } : {}),
          reverse: flag("Reverse direction", b.reverse),
          remove: flag("Remove flange"),
        }),
      ],
      onSelect: { edge: (i) => ({ ...defaults(i), remove: false }) },
      plan: (v) => {
        const bends = item.bends.slice();
        if (v.remove && !bends[v.edge])
          throw Error("Choose an existing flange to remove.");
        bends[v.edge] = v.remove
          ? null
          : {
              length: v.length,
              angle: hem ? 180 : v.angle,
              reverse: v.reverse,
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
    const dims = [item.width, item.height, item.depth];
    const short = dims.indexOf(Math.min(...dims));
    thickness = dims[short];
    width = short === 0 ? item.depth : item.width;
    depth = short === 1 ? item.depth : item.height;
    frame = profileFrame(item)
      .multiply(profileFrame({ plane: ["Right", "Top", "Front"][short] }))
      .toArray();
  } else if (sk) {
    const [r] = sk.entities.filter((e) => e.kind !== "centerline");
    if (
      sk.entities.filter((e) => e.kind !== "centerline").length === 1 &&
      r.kind === "rect" &&
      !r.fillets?.some(Boolean)
    ) {
      width = Math.abs(r.x2 - r.x1);
      depth = Math.abs(r.y2 - r.y1);
      frame = profileFrame(sk)
        .multiply(
          new T.Matrix4().makeTranslation(
            (r.x1 + r.x2) / 2,
            (r.y1 + r.y2) / 2,
            0,
          ),
        )
        .toArray();
    } else profile = sk;
  }
  return {
    info: profile
      ? "Uses the closed sketch as a flat blank. Edge flanges require a rectangular blank."
      : "The base spans the straight web between bend tangencies. Its midplane stays fixed.",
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
              width: len("Width", width),
              depth: len("Depth", depth),
            }),
          ]
        : []),
      group("Sheet metal parameters", {
        thickness: len("Thickness", thickness),
        radius: len("Inside radius", base.radius ?? 2),
        kFactor: number("K-factor", base.kFactor ?? 0.42, 0, 1),
      }),
    ],
    plan: (v) => ({
      items: [
        {
          ...base,
          type: "SheetMetal",
          command: "Base Flange/Tab",
          profile,
          frame,
          bends: base.bends ?? [null, null, null, null],
          flat: base.flat ?? false,
          ...v,
        },
      ],
      hide: sk || convert ? [item] : [],
    }),
  };
}

function surfacePanel(cmd, { item, face, edit, items, orientation }) {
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
      });
  } else if (cmd === "Revolved Surface" || cmd === "Swept Surface") {
    if (from) {
      requirePart(
        from.entities.some((e) => e.kind === "line"),
        "Choose a sketch containing a chain of straight lines.",
      );
      hide = [from];
      fixedInput.profile = from;
    }
    if (cmd === "Revolved Surface") {
      info = from
        ? "Revolve the line chain about a vertical axis in the sketch."
        : "Use a tapered profile, or preselect a line sketch.";
      add("Axis of revolution", {
        axisX: coord("Axis X", base.axisX ?? 0),
        angle: number("Angle (°)", base.angle ?? 360, 1, 360),
      });
      if (!from)
        add("Profile", {
          radius: len("Base radius", base.radius ?? 30),
          endRadius: len("Top radius", base.endRadius ?? 15),
          height: len("Height", base.height ?? 50),
        });
    } else {
      info =
        "A circular section follows a smooth path through the sketch endpoints or the guide points below.";
      add("Circular profile", { radius: len("Radius", base.radius ?? 6) });
      if (!from)
        add("Path", {
          span: len("Span X", base.span ?? 90),
          height: len("Rise Y", base.height ?? 55),
          run: coord("Travel Z", base.run ?? 30),
        });
    }
  } else if (cmd === "Lofted Surface") {
    const sketches = items.filter(sketch);
    const profiles = base.sections || sketches;
    if ((edit && base.sections) || (!edit && sketches.length >= 2)) {
      const names = profiles.map((f) => f.name);
      add("Profiles", {
        first: select("Start", names, Math.max(0, profiles.indexOf(item))),
        second: select("End", names, profiles.indexOf(item) === 1 ? 0 : 1),
      });
      parameters = (v) => {
        requirePart(v.first !== v.second, "Select different sketches.");
        const sections = [profiles[v.first], profiles[v.second]];
        hide = edit ? [] : sections;
        return { sections };
      };
      info = "Joins two closed sketches. Place them on different planes.";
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
      requirePart(isSurface(source), "Select a surface body first.");
      fixedInput.source = source;
    }
    if (cmd === "Knit Surface") {
      const others = edit
        ? [base.other]
        : items.filter((f) => isSurface(f) && f !== item && !f.hidden);
      requirePart(others.length, "Create a second adjoining surface first.");
      add("Surfaces to knit", {
        second: select(
          "Join with",
          others.map((f) => f.name),
        ),
      });
      parameters = (v) => {
        hide = edit ? [] : [item, others[v.second]];
        return { other: others[v.second] };
      };
      info = "Shared boundary vertices must coincide.";
    } else if (cmd === "Trim Surface") {
      add("Cutting plane", {
        axis: select("Normal", axis, base.axis),
        offset: coord("Coordinate", base.offset ?? 0),
        reverse: flag("Keep negative side", base.reverse),
      });
      if (!edit) hide = [item];
      info = "Keep the portion on one side of the cutting plane.";
    } else {
      const thick = cmd === "Thicken";
      add("Parameters", {
        distance: len(
          thick ? "Thickness" : "Offset",
          base.distance ?? (thick ? 2 : 5),
          thick ? 0.01 : 0,
        ),
        reverse: flag("Reverse direction", base.reverse),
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
    plan: (v) => {
      const result = { ...base, ...fixedInput, ...v, ...parameters(v) };
      return { items: [result], hide };
    },
  };
}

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
    return {
      info: "Positive values trim the end. Negative values extend the member along its axis.",
      groups: [
        group("End treatment", {
          trimStart: coord("Start trim", item.trimStart),
          trimEnd: coord("End trim", item.trimEnd),
        }),
      ],
      plan: (v) => ({ replace: true, items: [{ ...item, ...v }] }),
    };
  }
  if (cmd === "End Cap" || cmd === "Gusset") {
    const cap = cmd === "End Cap";
    if (!edit) requirePart(member, "Select a member to locate this feature.");
    const target = edit ? item.target : item;
    const { frame, end } = placedMember(target);
    return {
      info: cap
        ? "A solid plate closes the selected member end."
        : "A triangular stiffener extends along the member axis and out from its side.",
      groups: [
        group("Position", {
          start: flag("At start", base.start),
          ...(!cap ? { reverse: flag("Opposite side", base.reverse) } : {}),
        }),
        group("Dimensions", {
          thickness: len("Thickness", base.thickness ?? 3),
          ...(cap
            ? { inset: coord("Inset", base.inset ?? 0) }
            : {
                width: len("Leg along axis", base.width ?? 30),
                height: len("Leg outward", base.height ?? 30),
              }),
        }),
      ],
      plan: (v) => {
        const m = frame.clone();
        if (!v.start) m.setPosition(end);
        const part = {
          ...base,
          type: cap ? "EndCap" : "Gusset",
          command: cmd,
          target,
          ...v,
        };
        if (cap) {
          part.round = roundSection(target.section);
          part.width = target.width - 2 * v.inset;
          part.height =
            (part.round ? target.width : target.height) - 2 * v.inset;
          requirePart(
            Math.min(part.width, part.height) > 0,
            "Reduce the inset to leave a positive cap size.",
          );
        } else {
          const sign = v.reverse ? -1 : 1;
          m.multiply(
            new T.Matrix4().makeTranslation((sign * target.width) / 2, 0, 0),
          ).multiply(
            new T.Matrix4().makeBasis(
              new V(0, 0, v.start ? 1 : -1),
              new V(sign, 0, 0),
              new V(0, (v.start ? 1 : -1) * sign, 0),
            ),
          );
        }
        return { items: [{ ...part, frame: m.toArray() }] };
      },
    };
  }
  const template = member ? item : {};
  const groups = [
    group("Profile", {
      section: select("Type", profiles, template.section),
      width: len("Width / Ø", template.width ?? 20),
      height: len("Height", template.height ?? 20),
      wall: len("Wall", template.wall ?? 2),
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
      info: "Creates individual posts and butt-trimmed rails. Edit each member in the tree.",
      plan: (v) => ({ items: boxFrame(v) }),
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
    plan: (v) => {
      let paths = [{}];
      if (along) paths = sketchMembers(item);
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
      return {
        items: paths.map((path) => ({
          ...base,
          type: "Member",
          command: cmd,
          ...v,
          ...path,
        })),
        hide: along ? [item] : [],
      };
    },
  };
}

function moldPanel(cmd, { item, edit, items }) {
  const base = edit ? item : {},
    source = edit ? item.source : item;
  requirePart(
    source && !sketch(source) && !isSurface(source),
    "Select a solid part to use as the mold pattern.",
  );
  const inspect = cmd === "Draft Analysis" || cmd === "Parting Lines";
  const draft = cmd === "Draft Analysis",
    split = cmd === "Tooling Split",
    parting = cmd === "Parting Surfaces";
  const previous = source.analysis || {};
  const groups = [];
  if (cmd !== "Scale" && cmd !== "Cavity")
    groups.push(
      group("Direction of pull", {
        axis: select("Axis", axis, base.axis ?? previous.axis ?? 1),
        ...(draft
          ? {
              angle: number("Draft (°)", previous.angle ?? 3, 0, 89),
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
    if (!parting)
      groups.push(
        group("Shrinkage allowance", {
          shrink: number(
            "Scale change (%)",
            base.shrink ?? (cmd === "Scale" ? 1 : 0),
            -90,
            500,
          ),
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
          ...(split ? { gap: len("Opening gap", base.gap ?? 15, 0) } : {}),
        }),
      );
  }
  const info = {
    "Draft Analysis":
      "Green is positive draft, red is negative and yellow needs draft. Percentages are by surface area.",
    "Parting Lines":
      "Shows the closed intersection contours at a planar split. Adjust the plane before generating tooling.",
    "Parting Surfaces":
      "Creates a planar parting sheet around the outside of the section.",
    Scale:
      "Scale uniformly about the center of the bounding box. A positive percentage expands the pattern.",
    "Tooling Split":
      "Subtracts the pattern from two stock halves. Set opening gap to zero for the closed position.",
    Cavity:
      "Subtract the selected pattern from a new block or another solid. A fully enclosed void may require STEP surface export.",
  }[cmd];
  return {
    groups,
    info,
    plan: (v) => {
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
    ].includes(cmd)
  )
    return sheetPanel(cmd, ctx);
  if (
    cmd === "Shut-off Surfaces" ||
    specialtyTabs.Surfaces.split(",").includes(cmd)
  )
    return surfacePanel(cmd, ctx);
  if (specialtyTabs["Mold Tools"].split(",").includes(cmd))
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
