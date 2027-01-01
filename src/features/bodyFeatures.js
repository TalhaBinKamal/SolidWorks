import * as T from "three";
import { ADDITION, SUBTRACTION } from "three-bvh-csg";
import { profileFrame } from "./extrusion";
import { applyTools, boundsOf, shellSolid } from "../geometry/solidOps";
import { pathPoints } from "./solidFeatures";
import { extractSketchShapes } from "../sketch/sketcher";
import { applySheetFeature } from "../sheetMetal/sheetFeatures";

// Features that act on the body as it stands at their place in its history.
// They are stored in `ops` beside bosses and cuts, in `op.item`.
const V = T.Vector3,
  M = T.Matrix4;
const need = (ok, message) => {
  if (!ok) throw Error(message);
};
export const isBodyFeature = (f) =>
  ["PatternFeature", "ShellFeature", "RipFeature", "VentFeature", "FormingFeature"].includes(f?.type);

const pose = (f) =>
  new M()
    .makeRotationFromEuler(
      new T.Euler(
        ...["rx", "ry", "rz"].map((k) => T.MathUtils.degToRad(f[k] || 0)),
        "ZYX",
      ),
    )
    .setPosition(f.x || 0, f.y || 0, f.z || 0);
const shift = (v) => new M().makeTranslation(v.x, v.y, v.z);
const about = (q, c) =>
  new M()
    .makeTranslation(c.x, c.y, c.z)
    .multiply(new M().makeRotationFromQuaternion(q))
    .multiply(new M().makeTranslation(-c.x, -c.y, -c.z));
const vec = (a) => new V(...a);

// One matrix per instance after the seed, with the key used to skip it.
export function patternInstances(p) {
  const list = [];
  const skip = new Set(p.skip || []);
  const add = (key, matrix, label = key) =>
    list.push({ key, label, matrix, skipped: skip.has(key) });
  if (p.command === "Linear Pattern") {
    const a = vec(p.dir1).multiplyScalar(p.spacing * (p.flip1 ? -1 : 1));
    const b = vec(p.dir2 || [0, 1, 0]).multiplyScalar(
      (p.pitch || 0) * (p.flip2 ? -1 : 1),
    );
    for (let j = 0; j < (p.rows || 1); j++)
      for (let i = 0; i < p.count; i++) {
        if ((!i && !j) || (p.seedOnly && i && j)) continue;
        add(
          i + "," + j,
          shift(a.clone().multiplyScalar(i).addScaledVector(b, j)),
          "(" + (i + 1) + ", " + (j + 1) + ")",
        );
      }
  } else if (p.command === "Circular Pattern") {
    const axis = vec(p.axis).normalize(),
      c = vec(p.center);
    const total = T.MathUtils.degToRad(p.angle) * (p.reverse ? -1 : 1);
    const step =
      p.equal === false ? total : total / (p.angle === 360 ? p.count : p.count - 1);
    for (let i = 1; i < p.count; i++)
      add(
        String(i),
        about(new T.Quaternion().setFromAxisAngle(axis, step * i), c),
        String(i + 1),
      );
  } else if (p.command === "Mirror") {
    const m = new M().fromArray(p.plane);
    const n = new V().setFromMatrixColumn(m, 2),
      o = new V().setFromMatrixPosition(m);
    const r = new M().set(
      1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 0,
      -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 0,
      -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, 0,
      0, 0, 0, 1,
    );
    add("1", r.setPosition(n.multiplyScalar(2 * o.dot(n))), "Mirror");
  } else if (p.command === "Curve Driven Pattern") {
    const path = pathPoints(p.path);
    const sum = [0];
    for (let i = 1; i < path.length; i++)
      sum.push(sum[i - 1] + path[i].distanceTo(path[i - 1]));
    const closed = path[0].distanceTo(path.at(-1)) < 1e-5;
    const gap = p.equal === false ? p.spacing : sum.at(-1) / (closed ? p.count : p.count - 1);
    need(
      gap * (p.count - 1) <= sum.at(-1) + 1e-6,
      "The instances extend past the curve. Reduce the spacing or count.",
    );
    const at = (d) => {
      let i = sum.findIndex((s) => s > d + 1e-9);
      if (i < 0) i = sum.length - 1;
      const dir = path[i].clone().sub(path[i - 1]).normalize();
      return { dir, point: path[i - 1].clone().addScaledVector(dir, d - sum[i - 1]) };
    };
    const first = at(0);
    for (let i = 1; i < p.count; i++) {
      const s = at(gap * i);
      const q = new T.Quaternion();
      if (p.align) q.setFromUnitVectors(first.dir, s.dir);
      // Keep the seed offset from the start of the curve.
      add(
        String(i),
        shift(s.point)
          .multiply(new M().makeRotationFromQuaternion(q))
          .multiply(shift(first.point.clone().negate())),
        String(i + 1),
      );
    }
  } else {
    const fill = p.command === "Fill Pattern";
    const points = fill ? fillPoints(p) : sketchPoints(p.path);
    const from = p.from ? vec(p.from) : points.shift();
    if (fill) {
      // The seed may sit anywhere in the region, so the grid is laid out from it.
      points.sort((a, b) => a.distanceTo(from) - b.distanceTo(from));
    }
    points.forEach((q, i) => {
      if (q.distanceTo(from) > 1e-4)
        add(String(i), shift(q.clone().sub(from)), String(i + 1));
    });
    need(list.length, "No instance fits. Check the sketch and spacing.");
  }
  need(list.length <= 400, "Use up to 400 instances.");
  return list;
}
export function sketchPoints(sk) {
  const m = profileFrame(sk);
  return sk.entities
    .filter((e) => !e.construction && ["point", "circle"].includes(e.kind))
    .map((e) => new V(e.cx, e.cy, 0).applyMatrix4(m));
}
function fillPoints(p) {
  const frame = profileFrame(p.path),
    from = vec(p.from).applyMatrix4(frame.clone().invert());
  const shapes = extractSketchShapes(p.path).map((s) => s.extractPoints(48));
  need(shapes.length, "Choose a closed boundary sketch.");
  const inside = (ring, q) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i],
        b = ring[j];
      if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x)
        hit = !hit;
    }
    return hit;
  };
  const margin = (ring, q) => {
    let d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const u = b.clone().sub(a),
        t = T.MathUtils.clamp(q.clone().sub(a).dot(u) / (u.lengthSq() || 1), 0, 1);
      d = Math.min(d, a.clone().addScaledVector(u, t).distanceTo(q));
    }
    return d;
  };
  const box = new T.Box2().setFromPoints(shapes.flatMap((s) => s.shape));
  const turn = T.MathUtils.degToRad(p.angle || 0);
  const u = new T.Vector2(Math.cos(turn), Math.sin(turn)).multiplyScalar(p.spacing);
  const v = new T.Vector2(-u.y, u.x);
  if (!p.layout) v.multiplyScalar(Math.sqrt(3) / 2).addScaledVector(u, 0.5);
  const o = new T.Vector2(from.x, from.y);
  const reach = Math.ceil(
    (2 * (box.getSize(new T.Vector2()).length() + box.distanceToPoint(o))) / p.spacing,
  );
  need(reach < 400, "Increase the spacing.");
  const out = [];
  for (let j = -reach; j <= reach; j++)
    for (let i = -reach; i <= reach; i++) {
      if (!i && !j) continue;
      const q = o.clone().addScaledVector(u, i).addScaledVector(v, j);
      const s = shapes.find((s) => inside(s.shape, q) && !s.holes.some((h) => inside(h, q)));
      if (s && [s.shape, ...s.holes].every((r) => margin(r, q) >= p.margin - 1e-6))
        out.push(new V(q.x, q.y, from.z).applyMatrix4(frame));
      need(out.length <= 400, "Increase the spacing to stay below 400 instances.");
    }
  return out;
}

const reflects = (m) => m.determinant() < 0;
// Apply a matrix to a mesh and keep outward winding after a reflection.
export function transformed(g, m) {
  let out = reflects(m) && !g.index ? g : g.clone();
  if (reflects(m)) {
    out = out.index ? out.toNonIndexed() : out.clone();
    for (const a of Object.values(out.attributes))
      for (let i = 0; i + 2 < a.count; i += 3)
        for (let k = 0; k < a.itemSize; k++) {
          const j = i * a.itemSize + k,
            t = a.array[j];
          a.array[j] = a.array[j + a.itemSize];
          a.array[j + a.itemSize] = t;
        }
  }
  return out.applyMatrix4(m);
}

// `seedTool` builds the mesh of an earlier operation against a given body.
export function applyBodyFeature(g, f, earlier, seedTool) {
  const frame = pose(f),
    back = frame.clone().invert();
  if (f.type !== "ShellFeature" && f.type !== "PatternFeature") return applySheetFeature(g, f);
  if (f.type === "ShellFeature") {
    // Picked normals turn with the body.
    const turn = (ref) => ({
      ...ref,
      normal: vec(ref.normal).transformDirection(frame).toArray(),
    });
    return shellSolid(g, {
      ...f,
      faces: f.faces?.map(turn),
      walls: f.walls?.map((w) => ({ ...w, ref: turn(w.ref) })),
    });
  }
  const seeds = earlier.filter(
    (op) => f.seeds.includes(op.item.fid) && !op.suppressed,
  );
  need(
    seeds.length &&
      f.seeds.every((id) => earlier.some((op) => op.item.fid === id)),
    "A patterned feature was deleted. Edit the pattern and pick its features again.",
  );
  if (["Fill Pattern", "Sketch Driven Pattern"].includes(f.command) && !f.from) {
    // Instances are placed by the center of the seed, seen on the sketch.
    const box = boundsOf(seedTool(g, seeds[0]));
    const sketch = profileFrame(f.path);
    const from = box
      .getCenter(new V())
      .applyMatrix4(back)
      .applyMatrix4(sketch.clone().invert())
      .setZ(0)
      .applyMatrix4(sketch);
    f = { ...f, from: from.toArray() };
  }
  const matrices = patternInstances(f)
    .filter((i) => !i.skipped)
    .map((i) => frame.clone().multiply(i.matrix).multiply(back));
  for (const cut of [false, true]) {
    const tools = [];
    for (const op of seeds) {
      if (!!op.cut !== cut) continue;
      for (const m of matrices) {
        // Measure through cuts on the body as the seed would see it.
        const seen = transformed(g, m.clone().invert());
        tools.push(transformed(seedTool(seen, op), m));
      }
    }
    if (tools.length) g = applyTools(g, tools, cut ? SUBTRACTION : ADDITION);
  }
  return g;
}
