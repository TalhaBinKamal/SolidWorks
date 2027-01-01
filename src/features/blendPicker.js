import * as T from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { blendTargets, tangentChain } from "./edgeBlends";
import { facePatch } from "../geometry/faces";
import { geometry } from "./model";
import { modelEdges } from "../geometry/modelEdges";
import { modifierPanel } from "./modifiers";

function reset(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  group.clear();
}

function highlight(group, targets, color) {
  reset(group);
  const pts = [];
  for (const edge of targets)
    for (const { a, b } of edge.segments)
      pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
  if (!pts.length) return;
  const line = new LineSegments2(
    new LineSegmentsGeometry().setPositions(pts),
    new LineMaterial({
      color,
      linewidth: 3,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  line.renderOrder = 20;
  group.add(line);
}

// Pick on the source body, including while a radius preview obscures an edge.
// Restrict the search to the visible face so back edges cannot win the pick.
function locate(hit, ray, tolerance, bodies) {
  const obj = hit?.object;
  if (obj && !bodies.includes(obj)) return;
  const patch = hit?.patch || facePatch(hit);
  let best,
    depth = Infinity;
  const perimeter = new Set();
  for (const body of obj ? [obj] : bodies) {
    const { bySegment } = blendTargets(body.geometry);
    for (const segment of patch?.boundary || bySegment.keys()) {
      const target = bySegment.get(segment);
      if (!target) continue;
      perimeter.add(target);
      const closest = new T.Vector3();
      const d = Math.sqrt(
        ray.distanceSqToSegment(segment.a, segment.b, closest),
      );
      if (d > tolerance + 1e-7) continue;
      const z = ray.origin.distanceTo(closest);
      if (Math.abs(d - tolerance) < 1e-7 && z >= depth) continue;
      tolerance = d;
      depth = z;
      best = { body, targets: [target] };
    }
  }
  if (best) return best;
  if (patch && perimeter.size) return { body: obj, targets: [...perimeter] };
}

export function solidPicker({
  name,
  model,
  doc,
  selectedFace,
  sel,
  camera,
  pick,
  render,
  previewGroup,
  form,
  commit,
  editBlend,
}) {
  let bodies = model.children.filter(
    (o) => o.visible && o.isMesh && !o.geometry.userData.surface,
  );
  if (!bodies.length) throw Error("Create or show a solid first.");
  let body = bodies.find((o) => o.userData.id === sel) || bodies[0];
  const selected = new Set(),
    marks = new T.Group(),
    hover = new T.Group(),
    preview = new T.Group();
  // Radii of single edges, and the edges the radius box edits now.
  const sizes = new Map();
  let active = new Set(),
    many = false;
  const originalBody = body;
  const source = () => doc.items[body.userData.id];
  const round = name === "Fillet";
  const previous = source().edgeBlends?.[editBlend];
  let pickObjects;
  if (previous) {
    // Roll back only the pick geometry. The preview still validates the
    // whole part, including later edge features and boolean operations.
    const f = source();
    const base = geometry({
      ...f,
      edgeBlends: f.edgeBlends.slice(0, editBlend),
      ops: f.ops?.slice(0, previous.after),
      shell: previous.after || previous.shelled ? f.shell : 0,
    });
    const proxy = new T.Mesh(base, originalBody.material.clone());
    proxy.userData.id = originalBody.userData.id;
    proxy.add(
      new T.LineSegments(
        modelEdges(base),
        new T.LineBasicMaterial({ color: 0x1d252e }),
      ),
    );
    for (const target of blendTargets(base).targets)
      if (previous.edges.includes(target.id)) {
        selected.add(target);
        if (previous.sizes) sizes.set(target, previous.sizes[target.id]);
      }
    pickObjects = model.children.map((o) => (o === originalBody ? proxy : o));
    bodies = [proxy];
    body = proxy;
    originalBody.visible = false;
    previewGroup.add(proxy);
  }
  const legacy =
    source().type === "Block" &&
    !source().edgeBlends?.length &&
    !source().ops?.length &&
    !source().shell
      ? modifierPanel(name, source())
      : null;
  const presets = legacy?.groups[0].fields.edgeIndex;
  let preset =
    presets && source().blend && !selectedFace ? source().edgeIndex : null;
  if (presets) {
    presets.options.push("Pick in view");
    presets.label = "Block preset";
    presets.value = preset ?? presets.options.length - 1;
  }
  const unset = () => {
    preset = null;
    const select = form.elements.edgeIndex;
    if (select) select.value = presets.options.length - 1;
  };
  let result,
    hovered = [];
  const locateEvent = (e, tol) => {
    const { hit, ray } = pick(e, pickObjects);
    return locate(hit, ray.ray, tol / camera.zoom, bodies);
  };
  function toggle(hit) {
    if (!hit) return "Pick a sharp edge or a face with sharp edges.";
    if (hit.body !== body && selected.size)
      return "Clear selections to switch bodies.";
    unset();
    body = hit.body;
    let targets = hit.targets;
    if (form.elements.tangent?.checked ?? true) {
      const all = blendTargets(body.geometry).targets;
      targets = [...new Set(targets.flatMap((t) => tangentChain(all, t)))];
    }
    const remove = targets.every((t) => selected.has(t));
    active = new Set(remove ? [] : targets);
    for (const t of targets)
      if (remove) {
        selected.delete(t);
        sizes.delete(t);
      } else selected.add(t);
  }
  if (selectedFace && bodies.includes(selectedFace.object)) {
    const dir = camera.getWorldDirection(new T.Vector3());
    toggle(
      locate(
        selectedFace,
        new T.Ray(selectedFace.point.clone().addScaledVector(dir, -1200), dir),
        8 / camera.zoom,
        bodies,
      ),
    );
  }
  previewGroup.add(preview, marks, hover);
  const clear = () => {
    selected.clear();
    sizes.clear();
    active.clear();
    unset();
  };
  function update(size, enabled, options = {}) {
    reset(preview);
    reset(hover);
    hovered = [];
    for (const obj of bodies) obj.visible = true;
    highlight(marks, selected, 0x0076ff);
    result = null;
    try {
      if (!size) return;
      many = !!options.many;
      if (many)
        for (const t of selected)
          if (active.has(t) || !sizes.has(t)) sizes.set(t, size);
      if (preset != null)
        result = legacy.plan({ radius: size, edgeIndex: preset }).items[0];
      else {
        if (!selected.size) return;
        const item = source();
        const op = {
          edges: [...selected].map((t) => t.id),
          round,
          size,
          after: item.ops?.length || 0,
        };
        if (options.fields) Object.assign(op, options.fields);
        if (many) op.sizes = Object.fromEntries([...selected].map((t) => [t.id, sizes.get(t)]));
        if (!op.after && item.shell > 0 && item.opening != null)
          op.shelled = true;
        const edgeBlends = [...(item.edgeBlends || [])];
        if (previous)
          edgeBlends[editBlend] = {
            ...op, after: previous.after,
            ...(previous.shelled ? { shelled: true } : {}), ...(previous.name ? { name: previous.name } : {}),
          };
        else edgeBlends.push(op);
        result = { ...item, ...(item.edgeBlends?.length ? {} : { mesh: 1 }), edgeBlends };
      }
      const g = geometry(result);
      if (!enabled) {
        g.dispose();
        return;
      }
      const mesh = new T.Mesh(
        g,
        new T.MeshPhongMaterial({
          side: T.DoubleSide,
          color: 0xffd472,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
      );
      mesh.add(
        new T.LineSegments(
          modelEdges(g),
          new T.LineBasicMaterial({ color: 0x674b22 }),
        ),
      );
      body.visible = false;
      preview.add(mesh);
    } finally {
      render();
    }
  }
  return {
    size: previous?.size,
    previous,
    title: "Items to " + name,
    info: "Select edges or click inside a face for its perimeter. Pick again to remove. Drag to rotate.",
    allLabel: "All edges",
    presets: presets ? { edgeIndex: presets } : null,
    preset(value) {
      clear();
      if (value < presets.options.length - 1) {
        preset = value;
        body = originalBody;
        form.elements.edgeIndex.value = value;
      }
    },
    pick(e, tol) {
      return toggle(locateEvent(e, tol));
    },
    move(e, tol) {
      const hit = e && locateEvent(e, tol);
      const targets = hit?.targets || [];
      if (
        hovered.length === targets.length &&
        targets.every((t, i) => hovered[i] === t)
      )
        return;
      hovered = targets;
      highlight(hover, targets, 0xff8000);
      render();
    },
    entries() {
      return preset != null
        ? [{ label: presets.options[preset] }]
        : [...selected].map((t) => (many ? { target: t, label: t.label + " · " + (form.radiusText?.(sizes.get(t)) ?? sizes.get(t)) } : t));
    },
    clear,
    remove(edge) {
      unset();
      selected.delete(edge.target || edge);
      sizes.delete(edge.target || edge);
    },
    all() {
      clear();
      for (const t of blendTargets(body.geometry).targets) selected.add(t);
      if (!selected.size) return "This body has no sharp edges.";
    },
    preview: update,
    hint() {
      return selected.size || preset != null
        ? ""
        : "Select edges or a face in the graphics area.";
    },
    commit() {
      commit(body.userData.id, result);
    },
    dispose() {
      if (previous) {
        originalBody.visible = true;
        reset(body);
        previewGroup.remove(body);
      } else for (const obj of bodies) obj.visible = true;
      for (const group of [preview, marks, hover]) {
        reset(group);
        previewGroup.remove(group);
      }
      render();
    },
  };
}
