import * as T from "three";
import { sketchFrame } from "../geometry/faces";

const V = T.Vector3;

export function profileFrame(sk) {
  const frame = sketchFrame(sk);
  const rotation = new T.Matrix4().makeRotationFromEuler(
    new T.Euler(
      ...["rx", "ry", "rz"].map((k) => T.MathUtils.degToRad(sk[k] || 0)),
      "ZYX",
    ),
  );
  return frame
    .premultiply(rotation)
    .premultiply(
      new T.Matrix4().makeTranslation(sk.x || 0, sk.y || 0, sk.z || 0),
    );
}

// Project every target vertex onto the actual extrusion axis. Works for
// angled supports, offsets and parts larger than the viewport.
export function throughDepth(mesh, frame, reverse, offset) {
  if (!mesh) return 0;
  const p = mesh.geometry.attributes.position;
  const local = frame.clone().invert().multiply(mesh.matrixWorld);
  const v = new V();
  let far = 0;
  for (let i = 0; i < p.count; i++) {
    const z = v.fromBufferAttribute(p, i).applyMatrix4(local).z;
    far = Math.max(far, (z - offset) * (reverse ? -1 : 1));
  }
  return far > 0 ? far + Math.max(0.01, far * 0.0001) : 0;
}

export function createHandle(svg, camera, field, reverseBox, unit={factor:1,len:"mm"}) {
  let base, axis, length, locked, drag;
  const project = (p) => {
    const v = p.clone().project(camera);
    return new T.Vector2(
      ((v.x + 1) * svg.clientWidth) / 2,
      ((1 - v.y) * svg.clientHeight) / 2,
    );
  };
  function render() {
    if (!base) return;
    const start = project(base),
      step = project(base.clone().add(axis)).sub(start);
    if (step.length() < 0.02) {
      svg.innerHTML = "";
      return;
    }
    const dir = step.clone().normalize();
    const len = Math.max(36, step.length() * length);
    const tip = start.clone().addScaledVector(dir, len);
    const angle = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
    const label = locked
      ? typeof locked === "string"
        ? locked
        : "Through All"
      : Number(field.value).toFixed(unit.factor<1?4:2) + " "+unit.len;
    const lx = T.MathUtils.clamp(tip.x + dir.x * 55, 46, svg.clientWidth - 48);
    const ly = T.MathUtils.clamp(tip.y + dir.y * 32, 18, svg.clientHeight - 16);
    svg.innerHTML = `<g transform="translate(${start.x} ${start.y}) rotate(${angle})"><title>Drag for depth or click to reverse</title>
    <path fill="none" stroke="#fff" stroke-width="4" d="M0 0 H${len}"/><path fill="none" stroke="#194062" stroke-width="2" d="M0 0 H${len}"/>
    <circle r="4" fill="#ffe046" stroke="#1f3448"/>
    <path fill="#397eb9" stroke="#112942" d="M${len + 6} 0 l-20 -7 3 7 -3 7Z"/>
    <path fill="transparent" stroke="transparent" stroke-width="16" d="M0 0 H${len}"/></g>
    <g transform="translate(${lx} ${ly})"><rect x="-44" y="-10" width="88" height="20" rx="2" fill="#fffbd8" stroke="#667882"/><text text-anchor="middle" y="4" fill="#19355e" font-size="12">${label}</text></g>`;
  }
  svg.removeAttribute("hidden");
  svg.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = project(base),
      step = project(base.clone().add(axis)).sub(start);
    drag = {
      start: new T.Vector2(e.clientX, e.clientY),
      depth: +field.value/unit.factor,
      step,
      moved: false,
    };
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = (e) => {
    if (!drag || locked) return;
    const delta = new T.Vector2(e.clientX, e.clientY).sub(drag.start);
    if (!drag.moved && delta.length() < 3) return;
    drag.moved = true;
    const d = drag.depth + delta.dot(drag.step) / drag.step.lengthSq();
    field.value = unit.factor * Math.min(
      100000,
      Math.max(
        0.1,
        Math.round(d * (e.shiftKey ? 10 : 1)) / (e.shiftKey ? 10 : 1),
      ),
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  svg.onpointerup = () => {
    if (drag && !drag.moved) reverseBox.click();
    drag = null;
  };
  svg.onpointercancel = () => (drag = null);
  return {
    update(start, dir, depth, through) {
      base = start;
      axis = dir;
      length = depth;
      locked = through;
    },
    render,
    dispose() {
      svg.setAttribute("hidden", "");
      svg.innerHTML = "";
      svg.onpointerdown =
        svg.onpointermove =
        svg.onpointerup =
        svg.onpointercancel =
          null;
    },
  };
}

// Store indices into the same ordered shape list used by the model builder.
// Holes belong to their containing contour and never become separate bosses.
export function contourControls(sk, shapes, frame) {
  if (shapes.length < 2) return;
  const fields = {
    pickContours: { type: "checkbox", label: "Pick in view", value: true },
  };
  const keys = shapes.map((shape, i) => {
    const key = "region" + i;
    fields[key] = {
      type: "checkbox",
      label: "Contour " + (i + 1),
      value: !sk.contours || sk.contours.includes(i),
    };
    return key;
  });
  const regions = shapes.map((shape) => shape.extractPoints(48));
  const inside = (loop, p) => {
    let result = false;
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const a = loop[i],
        b = loop[j];
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        result = !result;
    }
    return result;
  };
  return {
    group: { title: "Selected Contours", fields },
    indices(v) {
      if (v.thin) return;
      const selected = keys.flatMap((k, i) => (v[k] ? [i] : []));
      return selected.length === keys.length ? undefined : selected;
    },
    pick(ray, form) {
      const controls = form.elements;
      if (!controls.pickContours.checked || controls.thin?.checked)
        return false;
      const local = ray.clone().applyMatrix4(frame.clone().invert());
      const p = local.intersectPlane(
        new T.Plane(new T.Vector3(0, 0, 1), -(+controls.offset?.value || 0)),
        new T.Vector3(),
      );
      if (!p) return false;
      const index = regions.findIndex(
        (r) => inside(r.shape, p) && !r.holes.some((loop) => inside(loop, p)),
      );
      if (index < 0) return false;
      if (keys.every((k) => controls[k].checked))
        keys.forEach((k) => {
          controls[k].checked = false;
        });
      const field = controls[keys[index]];
      field.checked = !field.checked;
      form.oninput();
      return true;
    },
  };
}
