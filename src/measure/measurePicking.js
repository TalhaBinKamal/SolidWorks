import * as T from "three";
import { faceOverlay, facePatch, sketchFrame } from "../geometry/faces";
import {
  measureFace,
  measureBody,
  sketchEdges,
  pointEntity,
  sameEntity,
} from "./measureGeometry";
import { sheetSketch } from "../drawing/sheetDimensions";

const V = T.Vector3;
export function measurePicker({
  viewport,
  mode,
  camera,
  model,
  scene,
  pick,
  sectionLayer,
  zonal,
  doc,
  sketch,
  frame,
  sheet,
}) {
  const isSheet = mode === "sheet",
    isModel = mode === "model";
  // The last feature may be tinted blue after creation. Keep that tint
  // separate from the highlights for the current measurement.
  const originalColors = new Map();
  if (isModel)
    for (const obj of model.children) {
      for (const [o, color] of [
        [obj, obj.userData.baseColor],
        [obj.children[0], 0x1d252e],
      ]) {
        if (o?.material.color) {
          originalColors.set(o, o.material.color.clone());
          o.material.color.set(color);
        }
      }
    }
  const marks = new T.Group();
  scene.add(marks);
  const bodies = new WeakMap(),
    wires = new WeakMap();
  const edges = isModel
    ? []
    : sketchEdges(isSheet ? sheetSketch(doc.drawing.entities) : sketch, frame);
  const body = (object) => {
    if (!bodies.has(object)) bodies.set(object, measureBody(object));
    return bodies.get(object);
  };
  function project(p) {
    if (isSheet) {
      const q = new DOMPoint(p.x, -p.y).matrixTransform(sheet.getScreenCTM());
      const r = viewport.getBoundingClientRect();
      return new T.Vector2(q.x - r.left, q.y - r.top);
    }
    const v = p.clone().project(camera);
    return new T.Vector2(
      ((v.x + 1) * viewport.clientWidth) / 2,
      ((1 - v.y) * viewport.clientHeight) / 2,
    );
  }
  function onPlane(e, cursor) {
    if (isSheet) {
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
        sheet.getScreenCTM().inverse(),
      );
      return new V(p.x, -p.y, 0);
    }
    const p = new V(
      (2 * cursor.x) / viewport.clientWidth - 1,
      1 - (2 * cursor.y) / viewport.clientHeight,
      0,
    ).unproject(camera);
    const normal = new V(0, 0, 1).transformDirection(frame);
    return p.addScaledVector(
      normal,
      new V().setFromMatrixPosition(frame).sub(p).dot(normal),
    );
  }

  function nearEdge(paths, cursor, filter, object, hit) {
    let best,
      score = Infinity;
    const vertex = filter !== "edge";
    const consider = (p, item, bias = 0) => {
      if (object && !sectionLayer.visibleAt({ object, point: p })) return;
      const d = cursor.distanceTo(project(p));
      if (d > 8) return;
      // Prefer the near rim when two circular outlines overlap on screen.
      const depth = hit
        ? Math.abs(p.clone().sub(hit.point).dot(hit.rayDirection))
        : 0;
      const cost = d + bias + Math.min(8, depth * camera.zoom * 0.05);
      if (cost >= score) return;
      score = cost;
      best = { ...item, object, pos: p };
    };
    for (const path of paths) {
      const pts = path.path;
      if (vertex && !path.closed) {
        consider(pts[0], pointEntity(pts[0]));
        consider(pts.at(-1), pointEntity(pts.at(-1)));
      }
      if (vertex && path.center && !object)
        consider(path.center, pointEntity(path.center));
      if (filter === "vertex") continue;
      let a = project(pts[0]);
      for (let i = 1; i < pts.length; i++) {
        const b = project(pts[i]),
          v = b.clone().sub(a);
        const t = T.MathUtils.clamp(
          cursor.clone().sub(a).dot(v) / (v.lengthSq() || 1),
          0,
          1,
        );
        if (cursor.distanceToSquared(a.addScaledVector(v, t)) <= 64) {
          const pos = pts[i - 1].clone().lerp(pts[i], t);
          if (path.radius)
            pos.sub(path.center).setLength(path.radius).add(path.center);
          consider(pos, path, 6);
        }
        a = b;
      }
    }
    return best;
  }

  function find(e, filter) {
    const r = viewport.getBoundingClientRect();
    const cursor = new T.Vector2(e.clientX - r.left, e.clientY - r.top);
    if (!isModel) {
      if (filter === "point")
        return { ...pointEntity(onPlane(e, cursor)), free: true };
      return nearEdge(edges, cursor, filter);
    }
    let { hit } = pick(e);
    if (!hit && ["auto", "edge", "vertex"].includes(filter)) {
      for (const [dx, dy] of [
        [-5, 0],
        [5, 0],
        [0, -5],
        [0, 5],
        [-4, -4],
        [-4, 4],
        [4, -4],
        [4, 4],
      ]) {
        hit = pick({ clientX: e.clientX + dx, clientY: e.clientY + dy }).hit;
        if (hit) break;
      }
    }
    if (!hit) return;
    const object = hit.object;
    if (filter === "point")
      return {
        ...pointEntity(hit.point),
        object,
        free: true,
        faceIndex: hit.faceIndex,
      };
    if (object.isLine) {
      if (!wires.has(object)) {
        const sk = doc.items[object.userData.id];
        const transform = object.matrixWorld
          .clone()
          .multiply(
            new T.Matrix4().makeTranslation(sk.x || 0, sk.y || 0, sk.z || 0),
          )
          .multiply(
            new T.Matrix4().makeRotationFromEuler(
              new T.Euler(
                ...[sk.rx, sk.ry, sk.rz].map((a) =>
                  T.MathUtils.degToRad(a || 0),
                ),
                "ZYX",
              ),
            ),
          )
          .multiply(sketchFrame(sk));
        wires.set(object, sketchEdges(sk, transform));
      }
      if (!["body", "face"].includes(filter))
        return nearEdge(wires.get(object), cursor, filter, object, hit);
      return;
    }
    if (filter === "body") return body(object);
    const face = measureFace(object, facePatch(hit), hit.point);
    face.faceIndex = hit.faceIndex;
    if (filter === "face") return face;
    const edge = nearEdge(face.edges, cursor, filter, object, hit);
    if (edge) edge.faceIndex = hit.faceIndex;
    return edge || (filter === "auto" ? face : null);
  }

  function highlight(items, hover) {
    for (const group of [...marks.children]) {
      if (
        group.userData.selected
          ? items.includes(group.userData.entity)
          : group.userData.entity === hover &&
            !items.some((e) => sameEntity(e, hover))
      )
        continue;
      group.traverse((o) => {
        if (o.geometry && !o.userData.shared) o.geometry.dispose();
        o.material?.dispose();
      });
      marks.remove(group);
    }
    const mark = (e, selected) => {
      if (
        !e?.vertices ||
        marks.children.some(
          (g) => g.userData.entity === e && g.userData.selected === selected,
        )
      )
        return;
      const clips = sectionLayer.planesFor(e.object);
      let group;
      if (e.patch)
        group = faceOverlay({ object: e.object }, e.patch, selected, clips);
      else {
        group = new T.Mesh(
          e.object.geometry,
          new T.MeshBasicMaterial({
            color: selected ? 0x2983ff : 0xff8c16,
            side: T.DoubleSide,
            transparent: true,
            opacity: selected ? 0.45 : 0.22,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
            clippingPlanes: clips,
          }),
        );
        group.userData.shared = true;
        group.applyMatrix4(e.object.matrixWorld);
      }
      group.traverse((o) => {
        if (o.material) o.material.clipIntersection = zonal;
      });
      group.userData.entity = e;
      group.userData.selected = selected;
      marks.add(group);
    };
    items.forEach((e) => mark(e, true));
    if (hover && !items.some((e) => sameEntity(e, hover))) mark(hover, false);
  }
  return {
    find,
    project,
    highlight,
    treeItem(index) {
      const o = model.children.find((o) => o.userData.id === index);
      return o?.isMesh ? body(o) : null;
    },
    dispose() {
      highlight([], null);
      scene.remove(marks);
      originalColors.forEach((color, o) => o.material.color.copy(color));
    },
  };
}
