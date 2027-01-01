import * as T from "three";
import { profileFrame } from "../features/extrusion";
import { openProfile, sheetLayout } from "./sheetMetal";
import { bendLines, miterProfile, miterValues } from "./sheetCommands";

// Sketches and blocks that drive a sheet. Their snapshots are kept current by
// updateFeatures, and the sheet is worked out again when one of them changes.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
export const sheetDrives = (f) => [f.drive, f.miterDrive, ...(f.folds || []).map((b) => b.drive)].filter((d) => d?.sketch);

// The single plain rectangle of a sketch, as a width, depth and frame.
export function rectBlank(sk) {
  const list = sk.entities.filter((e) => !e.construction && e.kind !== "centerline"), [r] = list;
  if (list.length !== 1 || r.kind !== "rect" || r.fillets?.some(Boolean)) return null;
  return {
    width: Math.abs(r.x2 - r.x1), depth: Math.abs(r.y2 - r.y1),
    frame: profileFrame(sk).multiply(new T.Matrix4().makeTranslation((r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2, 0)).toArray(),
  };
}
// A rectangular block opened out around one of its faces.
export function convertBlock(block, { fixedFace, edges }) {
  const dims = [block.width, block.height, block.depth];
  const k = fixedFace >> 1, sign = fixedFace % 2 ? -1 : 1;
  const z = new V().setComponent(k, -sign), x = new V().setComponent((k + 1) % 3, 1), y = z.clone().cross(x);
  const origin = new V().setComponent(k, (sign * dims[k]) / 2);
  const along = (d) => dims[[0, 1, 2].find((i) => Math.abs(d.getComponent(i)) > 0.5)];
  return {
    width: along(x), depth: along(y),
    frame: profileFrame(block).multiply(new T.Matrix4().makeBasis(x, y, z).setPosition(origin)).toArray(),
    bends: edges.map((on) => (on ? { length: dims[k], angle: 90, reverse: false, measure: "outer", position: "inside" } : null)),
  };
}
function base(f) {
  const d = f.drive, { sketch: sk } = d;
  if (d.kind === "rect") {
    const made = rectBlank(sk);
    need(made, "The sheet was made from one rectangle. Edit its sketch back to a rectangle, or make a new Base Flange.");
    return Object.assign(f, made);
  }
  if (d.kind === "convert")
    need(sk.type === "Block" && !sk.shell && !sk.ops?.length && !sk.edgeBlends?.length && !sk.fillet && !sk.chamfer,
      "The converted block is no longer a plain block.");
  const made = d.kind === "open" ? openProfile(sk, d.flip ? -f.depth : f.depth, d.side) : convertBlock(sk, d);
  need(made, "The sheet was made from an open chain of up to three lines. Edit its sketch back to one.");
  const { bends, ...size } = made;
  Object.assign(f, size);
  // Flanges added by hand on the other edges stay.
  const own = d.kind === "open" ? [1, 3] : [0, 1, 2, 3].filter((i) => d.edges[i]);
  f.bends = f.bends.map((b, i) => (own.includes(i) ? bends[i] && { ...b, ...bends[i] } : b));
}
export function rederive(f) {
  try {
    if (f.drive?.sketch) base(f);
    for (const fold of f.folds || []) {
      const d = fold.drive;
      if (!d?.sketch) continue;
      const lines = bendLines({ ...f, pose: d.pose }, [{ ...d.sketch, hidden: false }]);
      const line = lines.find((l) => d.id != null && l.id === d.id) || (d.id == null && lines.find((l) => l.at === d.at));
      need(line, "The line of a bend is no longer on the sheet.");
      fold.line = line.line;
    }
    if (f.miterDrive?.sketch) {
      const made = miterProfile({ ...f, pose: f.miterDrive.pose }, f.miterDrive.sketch);
      need(made, "The profile of a miter flange no longer starts on an edge of the sheet.");
      const shape = miterValues(made);
      f.bends = f.bends.map((b) => (b?.miter ? { ...b, ...structuredClone(shape) } : b));
    }
    sheetLayout(f);
    delete f.driveError;
  } catch (error) {
    f.driveError = error.message;
  }
  return f;
}
