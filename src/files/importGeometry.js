// Packs geometry read from a file into bodies of the document.
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { r4 } from "./cadNumbers";

export function extractPositionsFromObject(obj) {
  const geometries = [];
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position) {
      let g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (g.index) g = g.toNonIndexed();
      // Keep only position attribute so mergeGeometries never fails on mismatched uv/normal attrs
      const clean = new T.BufferGeometry();
      clean.setAttribute("position", g.attributes.position.clone());
      g.dispose();
      geometries.push(clean);
    }
  });
  if (!geometries.length) return null;
  const merged =
    geometries.length === 1
      ? geometries[0]
      : mergeGeometries(geometries, false);
  if (geometries.length > 1) geometries.forEach((g) => g.dispose());
  const pos = merged.attributes.position;
  const out = new Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = r4(pos.getX(i));
    out[i * 3 + 1] = r4(pos.getY(i));
    out[i * 3 + 2] = r4(pos.getZ(i));
  }
  merged.dispose();
  return out;
}

export function geometryToPositions(geom) {
  let g = geom.index ? geom.toNonIndexed() : geom;
  const pos = g.attributes.position;
  const out = new Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    out[i * 3] = r4(pos.getX(i));
    out[i * 3 + 1] = r4(pos.getY(i));
    out[i * 3 + 2] = r4(pos.getZ(i));
  }
  if (g !== geom) g.dispose();
  return out;
}

// Project a 3D polygon (plus optional holes) onto its best-fit Newell plane and triangulate
export function triangulate3DPolygon(outerPts, holeLoops = [], outPositions) {
  if (!outerPts || outerPts.length < 3) return;
  if (outerPts.length === 3 && !holeLoops.length) {
    for (const p of outerPts) outPositions.push(r4(p[0]), r4(p[1]), r4(p[2]));
    return;
  }
  // Compute Newell normal
  let nx = 0,
    ny = 0,
    nz = 0;
  for (let i = 0; i < outerPts.length; i++) {
    const a = outerPts[i];
    const b = outerPts[(i + 1) % outerPts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const nLen = Math.hypot(nx, ny, nz);
  if (nLen < 1e-9) {
    // Fallback fan triangulation
    for (let i = 1; i < outerPts.length - 1; i++) {
      outPositions.push(
        r4(outerPts[0][0]),
        r4(outerPts[0][1]),
        r4(outerPts[0][2]),
        r4(outerPts[i][0]),
        r4(outerPts[i][1]),
        r4(outerPts[i][2]),
        r4(outerPts[i + 1][0]),
        r4(outerPts[i + 1][1]),
        r4(outerPts[i + 1][2]),
      );
    }
    return;
  }
  const normal = new T.Vector3(nx / nLen, ny / nLen, nz / nLen);
  const up =
    Math.abs(normal.z) < 0.9 ? new T.Vector3(0, 0, 1) : new T.Vector3(1, 0, 0);
  const uAxis = new T.Vector3().crossVectors(up, normal).normalize();
  const vAxis = new T.Vector3().crossVectors(normal, uAxis).normalize();
  const origin = new T.Vector3(...outerPts[0]);

  const project2D = (pt) => {
    const dx = pt[0] - origin.x,
      dy = pt[1] - origin.y,
      dz = pt[2] - origin.z;
    return new T.Vector2(
      dx * uAxis.x + dy * uAxis.y + dz * uAxis.z,
      dx * vAxis.x + dy * vAxis.y + dz * vAxis.z,
    );
  };

  const all3D = [...outerPts];
  const contour2D = outerPts.map(project2D);
  const holes2D = holeLoops.map((loop) => {
    all3D.push(...loop);
    return loop.map(project2D);
  });

  const tris = T.ShapeUtils.triangulateShape(contour2D, holes2D);
  for (const [ia, ib, ic] of tris) {
    const a = all3D[ia],
      b = all3D[ib],
      c = all3D[ic];
    if (!a || !b || !c) continue;
    outPositions.push(
      r4(a[0]),
      r4(a[1]),
      r4(a[2]),
      r4(b[0]),
      r4(b[1]),
      r4(b[2]),
      r4(c[0]),
      r4(c[1]),
      r4(c[2]),
    );
  }
}
