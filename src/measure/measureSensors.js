import * as T from "three";
import { facePatch } from "../geometry/faces";
import { measureBody, measureFace, pointEntity } from "./measureGeometry";
import { displayRows, formatValue, measure } from "./measureMath";

const V = T.Vector3;
function vertex(object, index) {
  const positions = object.geometry.attributes.position;
  return new V()
    .fromBufferAttribute(positions, index)
    .applyMatrix4(object.matrixWorld);
}
function triangle(object, index) {
  const g = object.geometry;
  const vs = [0, 1, 2].map((i) =>
    vertex(object, g.index ? g.index.getX(index * 3 + i) : index * 3 + i),
  );
  return new T.Triangle(...vs);
}
function vertexIndex(object, p) {
  const pos = p.clone().applyMatrix4(object.matrixWorld.clone().invert());
  const v = new V(),
    attr = object.geometry.attributes.position;
  for (let i = 0; i < attr.count; i++) {
    if (v.fromBufferAttribute(attr, i).distanceToSquared(pos) < 1e-10) return i;
  }
  return -1;
}
const pointOnEdge = (e) =>
  e.kind === "arc" ? e.path[Math.floor(e.path.length / 2)] : e.path[0];

// Store topology references instead of the old distance. A changed triangle
// layout must invalidate a reference rather than reusing an unrelated face.
function reference(e) {
  const object = e.object;
  if (!object?.isMesh) return null;
  const g = object.geometry,
    ref = { index: object.userData.id, kind: e.kind };
  if (e.kind === "body") return ref;
  ref.count = g.attributes.position.count;
  ref.indices = g.index?.count || 0;
  if (e.kind === "point" && !e.free) {
    ref.vertex = vertexIndex(object, e.pos);
    return ref.vertex < 0 ? null : ref;
  }
  ref.face = e.faceIndex;
  if (ref.face == null) return null;
  if (e.path) {
    ref.vertices = [pointOnEdge(e), e.path.at(-1)].map((p) =>
      vertexIndex(object, p),
    );
    return ref.vertices.includes(-1) ? null : ref;
  }
  const tri = triangle(object, ref.face);
  const weights = tri.getBarycoord(e.pos, new V());
  if (!weights) return null;
  ref.weights = weights.toArray();
  return ref;
}

function restore(ref, model) {
  const o = model.children.find((o) => o.isMesh && o.userData.id === ref.index);
  if (!o) return null;
  if (ref.kind === "body") return measureBody(o);
  const g = o.geometry;
  if (
    ref.count !== g.attributes.position.count ||
    ref.indices !== (g.index?.count || 0)
  )
    return null;
  if (ref.vertex != null) return pointEntity(vertex(o, ref.vertex));
  if (
    ref.face == null ||
    ref.face < 0 ||
    ref.face * 3 >= (ref.indices || ref.count)
  )
    return null;
  const t = triangle(o, ref.face);
  const pos = ref.weights
    ? t.a
        .clone()
        .multiplyScalar(ref.weights[0])
        .addScaledVector(t.b, ref.weights[1])
        .addScaledVector(t.c, ref.weights[2])
    : t.a;
  if (ref.kind === "point") return pointEntity(pos);
  const patch = facePatch({ object: o, faceIndex: ref.face });
  const f = measureFace(o, patch, pos);
  if (ref.kind === "face") return f;
  const pts = ref.vertices.map((k) => vertex(o, k));
  return f.edges.find(
    (e) =>
      e.kind === ref.kind &&
      pts.every((p) => e.path.some((q) => q.distanceToSquared(p) < 1e-10)),
  );
}

export function sensorTemplate(items, modes) {
  if (!items.length) return null;
  const refs = items.map(reference);
  if (!refs.every(Boolean)) return null;
  return { refs, modes };
}
export function sensorRows(sensor, model) {
  const items = sensor.refs.map((r) => restore(r, model));
  if (items.some((e) => !e)) return [];
  return displayRows(measure(items, sensor));
}

export function sensorStatus(sensor, model, unit) {
  const row = sensorRows(sensor, model).find((r) => r.label === sensor.metric);
  if (!row) return { text: "Reference unavailable", warning: true };
  const warning =
    sensor.alert === "above"
      ? row.value > sensor.limit
      : sensor.alert === "below"
        ? row.value < sensor.limit
        : false;
  return { text: formatValue(row, { unit, precision: 2 }), warning };
}

export function sensorDialog({
  sensor,
  model,
  unit,
  save,
  remove,
  escape,
  openModal,
}) {
  const rows = sensorRows(sensor, model);
  const value = (r) => formatValue(r, { unit, precision: 4 });
  const factor = (r) =>
    r.kind === "angle" ? 1 : r.kind === "area" ? unit.factor ** 2 : unit.factor;
  if (!rows.length) {
    openModal(
      "Measurement Sensor",
      "<p>Reference unavailable. Show the source body or recreate the sensor after a geometry change.</p>",
      remove,
      { okText: "Delete Sensor" },
    );
    return;
  }
  const options = rows.map(
    (r, i) =>
      `<option value="${i}" ${sensor.metric === r.label ? "selected" : ""}>${r.label}</option>`,
  );
  openModal(
    remove ? "Measurement Sensor" : "Create Measurement Sensor",
    `<div id="sensor-editor">
   <label>Name<input required name="sensorName" maxlength="52" value="${escape(sensor.name)}"></label>
   <label>Measurement<select name="metric">${options}</select></label>
   <label>Current value<output id="sensor-value"></output></label>
   <label>Alert<select name="alert"><option value="off">Off</option><option value="above">Greater than</option><option value="below">Less than</option></select></label>
   <label id="sensor-limit">Limit<input type="number" name="limit" required step="any"></label>
   ${remove ? '<button type="button" id="sensor-delete">Delete Sensor</button>' : ""}
 </div>`,
    (form) => {
      const { sensorName, metric, alert, limit } = form.elements;
      const row = rows[+metric.value];
      save({
        ...sensor,
        name: sensorName.value.trim() || sensor.name,
        metric: row.label,
        alert: alert.value,
        limit: +limit.value / factor(row),
      });
    },
    { okText: remove ? "OK" : "Create" },
  );
  const editor = document.getElementById("sensor-editor");
  const { metric, limit, alert } = editor.closest("form").elements;
  alert.value = sensor.alert || "off";
  function show() {
    const row = rows[+metric.value];
    editor.querySelector("output").textContent = value(row);
    const threshold = row.label === sensor.metric ? sensor.limit : row.value;
    limit.value = +(threshold * factor(row)).toFixed(6);
  }
  alert.onchange = () => {
    limit.disabled = alert.value === "off";
    editor.querySelector("#sensor-limit").hidden = limit.disabled;
  };
  metric.onchange = show;
  show();
  alert.onchange();
  if (remove)
    editor.querySelector("#sensor-delete").onclick = () => {
      editor.closest("dialog").close();
      remove();
    };
}
