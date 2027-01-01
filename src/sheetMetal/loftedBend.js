import * as T from "three";
import { wirePoints } from "../sketch/sketcher";
import { profileFrame } from "../features/extrusion";

// A Lofted Bend runs between two open profiles in parallel planes. The sheet
// is ruled from one profile to the other, so it can be rolled out flat.
const V = T.Vector3;
const need = (ok, text) => {
  if (!ok) throw Error(text);
};
function chain(sk) {
  const list = sk.entities.filter((e) => !e.construction && ["line", "arc", "spline"].includes(e.kind)).map((e) => wirePoints(e).map(([x, y]) => new T.Vector2(x, y)));
  need(list.length, "Use open sketches made of lines and arcs.");
  const path = [list.shift()];
  while (list.length) {
    const near = (p) => list.findIndex((l) => l[0].distanceTo(p) < 1e-4 || l.at(-1).distanceTo(p) < 1e-4);
    let k = near(path.at(-1).at(-1));
    if (k < 0) {
      path.reverse().forEach((l) => l.reverse());
      k = near(path.at(-1).at(-1));
    }
    need(k >= 0, "Each profile must be a single open chain.");
    const [l] = list.splice(k, 1);
    path.push(l[0].distanceTo(path.at(-1).at(-1)) < 1e-4 ? l : l.reverse());
  }
  need(path[0][0].distanceTo(path.at(-1).at(-1)) > 1e-3, "A Lofted Bend needs open profiles.");
  // A sharp corner cannot be formed by rolling.
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1].at(-1).clone().sub(path[i - 1].at(-2)), b = path[i][1].clone().sub(path[i][0]);
    need(Math.abs(a.angleTo(b)) < 0.15, "Round the sharp corners of the profiles with sketch fillets.");
  }
  return path;
}
const points = (path, sizes) => {
  const out = [path[0][0]];
  path.forEach((l, i) => {
    const at = [0];
    for (let j = 1; j < l.length; j++) at.push(at.at(-1) + l[j].distanceTo(l[j - 1]));
    for (let k = 1; k <= sizes[i]; k++) {
      const s = (at.at(-1) * k) / sizes[i], j = Math.max(1, at.findIndex((v) => v >= s - 1e-9));
      out.push(l[j - 1].clone().lerp(l[j], (s - at[j - 1]) / (at[j] - at[j - 1] || 1)));
    }
  });
  return out;
};
function rails(f) {
  const [a, b] = f.sections.map(chain), frames = f.sections.map(profileFrame);
  const n = frames.map((m) => new V().setFromMatrixColumn(m, 2).normalize());
  need(Math.abs(n[0].dot(n[1])) > 0.9999, "Draw both profiles on parallel planes.");
  // Matching pieces get matching rulings; otherwise divide by length.
  const same = a.length === b.length;
  const one = (path) => (same ? path : [path.flatMap((l, i) => (i ? l.slice(1) : l))]);
  const [p, q] = [one(a), one(b)];
  const sizes = p.map((l, i) => (same && l.length === 2 && q[i].length === 2 ? 1 : 32));
  const A = points(p, sizes).map((v) => new V(v.x, v.y, 0).applyMatrix4(frames[0]));
  let B = points(q, sizes).map((v) => new V(v.x, v.y, 0).applyMatrix4(frames[1]));
  if (A[0].distanceTo(B[0]) + A.at(-1).distanceTo(B.at(-1)) > A[0].distanceTo(B.at(-1)) + A.at(-1).distanceTo(B[0])) {
    need(!same || sizes.every((v, i) => v === sizes.at(-1 - i)), "Draw both profiles in the same direction.");
    B = B.reverse();
  }
  need(A[0].distanceTo(B[0]) > 0.01, "Draw the profiles on two separate planes.");
  return { A, B, axis: n[0] };
}
// Lay the ruled strips side by side in one plane, keeping every edge length.
function developed({ A, B }) {
  const P = [new V()], Q = [new V(0, A[0].distanceTo(B[0]), 0)];
  const place = (p, q, a, b) => {
    const d = q.distanceTo(p), x = (a * a - b * b + d * d) / (2 * d), y = Math.sqrt(Math.max(0, a * a - x * x));
    const u = q.clone().sub(p).divideScalar(d);
    return p.clone().addScaledVector(u, x).add(new V(u.y, -u.x, 0).multiplyScalar(y));
  };
  for (let i = 1; i < A.length; i++) {
    const p = P.at(-1), q = Q.at(-1);
    const next = place(p, q, A[i].distanceTo(A[i - 1]), A[i].distanceTo(B[i - 1]));
    P.push(next);
    Q.push(place(next, q, B[i].distanceTo(A[i]), B[i].distanceTo(B[i - 1])));
  }
  return { A: P, B: Q };
}
function skins(f) {
  const r = rails(f), t = f.thickness, side = f.side === -1 ? -1 : 1;
  const middle = (list, axis) => {
    // Normals of each profile within its plane, smoothed between its pieces.
    const dir = (i) => list[i + 1].clone().sub(list[i]).normalize();
    return list.map((_, i) => {
      const d = i === 0 ? dir(0) : i === list.length - 1 ? dir(i - 1) : dir(i - 1).add(dir(i)).normalize();
      return axis.clone().cross(d).normalize();
    });
  };
  const shift = (list, normals, k) => list.map((p, i) => p.clone().addScaledVector(normals[i], k));
  const na = middle(r.A, r.axis), nb = middle(r.B, r.axis);
  const mid = { A: shift(r.A, na, (side * t) / 2), B: shift(r.B, nb, (side * t) / 2) };
  if (f.flat) {
    const d = developed(mid), z = new V(0, 0, t / 2);
    // Keep the pattern in the plane of the sheet at its first ruling.
    const y = mid.B[0].clone().sub(mid.A[0]).normalize(), x = mid.A[1].clone().sub(mid.A[0]);
    x.addScaledVector(y, -x.dot(y)).normalize();
    const frame = new T.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(mid.A[0]);
    const make = (list, s) => list.map((p) => p.clone().addScaledVector(z, s).applyMatrix4(frame));
    return [make(d.A, 1), make(d.B, 1), make(d.A, -1), make(d.B, -1)];
  }
  return [shift(mid.A, na, t / 2), shift(mid.B, nb, t / 2), shift(mid.A, na, -t / 2), shift(mid.B, nb, -t / 2)];
}
export function loftedSheet(f) {
  const [a, b, c, d] = skins(f), v = [], ends = [], n = a.length - 1;
  const quad = (p, q, r, s) => v.push(p, q, r, p, r, s);
  const end = () => ends.push(v.length / 3);
  for (let i = 0; i < n; i++) quad(a[i], a[i + 1], b[i + 1], b[i]);
  end();
  for (let i = 0; i < n; i++) quad(c[i + 1], c[i], d[i], d[i + 1]);
  end();
  for (let i = 0; i < n; i++) quad(a[i + 1], a[i], c[i], c[i + 1]);
  end();
  for (let i = 0; i < n; i++) quad(b[i], b[i + 1], d[i + 1], d[i]);
  end();
  quad(a[0], b[0], d[0], c[0]);
  end();
  quad(b[n], a[n], c[n], d[n]);
  end();
  // Turn the skin outward whichever way the profiles were drawn.
  let volume = 0;
  for (let i = 0; i < v.length; i += 3) volume += v[i].dot(new V().crossVectors(v[i + 1], v[i + 2]));
  if (volume < 0) for (let i = 0; i < v.length; i += 3) [v[i + 1], v[i + 2]] = [v[i + 2], v[i + 1]];
  const g = new T.BufferGeometry().setFromPoints(v);
  g.computeVertexNormals();
  g.setAttribute("uv", new T.BufferAttribute(new Float32Array(v.length * 2), 2));
  if (!f.flat) g.userData.faceEnds = ends;
  return g;
}
export function loftedLayout(f) {
  const [a, b, c, d] = skins({ ...f, flat: false });
  const half = (p, q) => p.map((v, i) => v.clone().add(q[i]).multiplyScalar(0.5));
  const flat = developed({ A: half(a, c), B: half(b, d) });
  const perimeter = [...flat.A, ...flat.B.slice().reverse()];
  return { perimeter, holes: [], bends: [], size: new T.Box3().setFromPoints(perimeter).getSize(new V()) };
}
