import { clearance } from "../molds/molds";
import * as T from "three";
import { Brush, Evaluator, INTERSECTION } from "three-bvh-csg";

// ============================================================================
// SOLIDWORKS EVALUATE TAB ANALYSIS ENGINE
// - Interference Detection (real CSG volume intersection)
// - Draft Analysis (pull-direction face angle classification)
// - Curvature Analysis (discrete mean/Gaussian curvature vertex coloring)
// - Geometry Check (watertightness, open/non-manifold edges, degenerate faces)
// - Section Properties (2D Area, Perimeter, Centroid, Ix, Iy, Ixy, Polar J)
// - Full 3x3 Inertia Tensor & Principal Moments (Jacobi eigensolver)
// ============================================================================

// Compute signed volume (mm^3) of a BufferGeometry
function signedVolume(geom) {
  const pos = geom?.attributes?.position;
  if (!pos || pos.count < 3) return 0;
  const idx = geom.index;
  const count = idx ? idx.count : pos.count;
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    cross = new T.Vector3();
  let vol = 0;
  for (let i = 0; i < count; i += 3) {
    const i0 = idx ? idx.getX(i) : i;
    const i1 = idx ? idx.getX(i + 1) : i + 1;
    const i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    cross.crossVectors(b, c);
    vol += a.dot(cross) / 6;
  }
  return Math.abs(vol);
}

// Compute full 3x3 inertia tensor (at origin & center of mass) + principal moments
// via exact analytical tetrahedron integration (Tonon 2004 / Blow & Binstock 2004)
export function computeInertiaTensor(meshes, densityGPerCm3 = 7.8) {
  // density in g/mm^3
  const rho = densityGPerCm3 / 1000;
  let totalVol = 0;
  const com = new T.Vector3();
  // Covariances about origin: C_ij = integral(x_i * x_j dV)
  let cxx = 0,
    cyy = 0,
    czz = 0,
    cxy = 0,
    cxz = 0,
    cyz = 0;

  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3(),
    cross = new T.Vector3();

  for (const mesh of meshes) {
    const geom = mesh.geometry;
    if (!geom?.attributes?.position) continue;
    const pos = geom.attributes.position;
    const idx = geom.index;
    const count = idx ? idx.count : pos.count;

    let meshVol = 0;
    const mCom = new T.Vector3();
    let mcxx = 0,
      mcyy = 0,
      mczz = 0,
      mcxy = 0,
      mcxz = 0,
      mcyz = 0;

    for (let i = 0; i < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      cross.crossVectors(b, c);
      const det = a.dot(cross); // 6 * signed tet volume
      meshVol += det / 6;
      mCom.x += (det / 24) * (a.x + b.x + c.x);
      mCom.y += (det / 24) * (a.y + b.y + c.y);
      mCom.z += (det / 24) * (a.z + b.z + c.z);

      const f120 = det / 120;
      mcxx +=
        f120 *
        (2 * (a.x * a.x + b.x * b.x + c.x * c.x) +
          2 * (a.x * b.x + b.x * c.x + c.x * a.x));
      mcyy +=
        f120 *
        (2 * (a.y * a.y + b.y * b.y + c.y * c.y) +
          2 * (a.y * b.y + b.y * c.y + c.y * a.y));
      mczz +=
        f120 *
        (2 * (a.z * a.z + b.z * b.z + c.z * c.z) +
          2 * (a.z * b.z + b.z * c.z + c.z * a.z));
      mcxy +=
        f120 *
        (2 * (a.x * a.y + b.x * b.y + c.x * c.y) +
          a.x * b.y +
          a.y * b.x +
          b.x * c.y +
          b.y * c.x +
          c.x * a.y +
          c.y * a.x);
      mcxz +=
        f120 *
        (2 * (a.x * a.z + b.x * b.z + c.x * c.z) +
          a.x * b.z +
          a.z * b.x +
          b.x * c.z +
          b.z * c.x +
          c.x * a.z +
          c.z * a.x);
      mcyz +=
        f120 *
        (2 * (a.y * a.z + b.y * b.z + c.y * c.z) +
          a.y * b.z +
          a.z * b.y +
          b.y * c.z +
          b.z * c.y +
          c.y * a.z +
          c.z * a.y);
    }
    const sign = meshVol < 0 ? -1 : 1;
    totalVol += Math.abs(meshVol);
    com.addScaledVector(mCom, sign);
    cxx += mcxx * sign;
    cyy += mcyy * sign;
    czz += mczz * sign;
    cxy += mcxy * sign;
    cxz += mcxz * sign;
    cyz += mcyz * sign;
  }

  if (totalVol > 1e-6) com.divideScalar(totalVol);

  // Inertia about Origin (g·mm²)
  const IxxO = rho * (cyy + czz);
  const IyyO = rho * (cxx + czz);
  const IzzO = rho * (cxx + cyy);
  const IxyO = -rho * cxy;
  const IxzO = -rho * cxz;
  const IyzO = -rho * cyz;

  // Parallel Axis Theorem -> Inertia about Center of Mass (g·mm²)
  const mass = rho * totalVol;
  const Ixx = Math.max(0, IxxO - mass * (com.y * com.y + com.z * com.z));
  const Iyy = Math.max(0, IyyO - mass * (com.x * com.x + com.z * com.z));
  const Izz = Math.max(0, IzzO - mass * (com.x * com.x + com.y * com.y));
  const Ixy = IxyO + mass * com.x * com.y;
  const Ixz = IxzO + mass * com.x * com.z;
  const Iyz = IyzO + mass * com.y * com.z;

  // Principal Moments via 3x3 symmetric Jacobi eigensolver
  const A = [
    [Ixx, Ixy, Ixz],
    [Ixy, Iyy, Iyz],
    [Ixz, Iyz, Izz],
  ];
  for (let iter = 0; iter < 24; iter++) {
    let p = 0,
      q = 1;
    let maxVal = Math.abs(A[0][1]);
    if (Math.abs(A[0][2]) > maxVal) {
      maxVal = Math.abs(A[0][2]);
      p = 0;
      q = 2;
    }
    if (Math.abs(A[1][2]) > maxVal) {
      maxVal = Math.abs(A[1][2]);
      p = 1;
      q = 2;
    }
    if (maxVal < 1e-10) break;
    const theta = 0.5 * Math.atan2(2 * A[p][q], A[q][q] - A[p][p]);
    const cT = Math.cos(theta),
      sT = Math.sin(theta);
    const app = A[p][p],
      aqq = A[q][q],
      apq = A[p][q];
    A[p][p] = cT * cT * app - 2 * sT * cT * apq + sT * sT * aqq;
    A[q][q] = sT * sT * app + 2 * sT * cT * apq + cT * cT * aqq;
    A[p][q] = A[q][p] = 0;
    const r = 3 - p - q;
    const arp = A[r][p],
      arq = A[r][q];
    A[r][p] = A[p][r] = cT * arp - sT * arq;
    A[r][q] = A[q][r] = sT * arp + cT * arq;
  }
  const principal = [A[0][0], A[1][1], A[2][2]]
    .map((v) => Math.max(0, v))
    .sort((x, y) => x - y);

  return {
    atOrigin: { Ixx: IxxO, Iyy: IyyO, Izz: IzzO, Ixy: IxyO, Ixz: IxzO, Iyz: IyzO },
    atCom: { Ixx, Iyy, Izz, Ixy, Ixz, Iyz },
    principal: { Px: principal[0], Py: principal[1], Pz: principal[2] },
  };
}

// ============================================================================
// INTERFERENCE DETECTION (Real CSG Intersection across all solid body pairs)
// ============================================================================
const nameOf = (f) => (f?.part ? f.part.name + "<" + f.part.n + ">" : f?.name);
export function evaluateInterference(meshes, items, { contact } = {}) {
  const results = [];
  if (meshes.length < 2) return results;
  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;

  const boxes = meshes.map((m) => new T.Box3().setFromObject(m));

  for (let i = 0; i < meshes.length; i++) {
    for (let j = i + 1; j < meshes.length; j++) {
      // Fast AABB rejection
      const bA = boxes[i],
        bB = boxes[j];
      if (!bA.clone().expandByScalar(0.001).intersectsBox(bB)) continue;
      // Bodies of one component do not interfere with each other.
      const [fA, fB] = [items[meshes[i].userData.id], items[meshes[j].userData.id]];
      if (fA?.part && fA.part.id === fB?.part?.id) continue;
      const touch = () => contact && clearance(meshes[i].geometry, meshes[j].geometry) < 1e-3 &&
        results.push({ idA: meshes[i].userData.id, idB: meshes[j].userData.id, nameA: nameOf(fA), nameB: nameOf(fB), volumeMm3: 0 });
      const overlapX = Math.min(bA.max.x, bB.max.x) - Math.max(bA.min.x, bB.min.x);
      const overlapY = Math.min(bA.max.y, bB.max.y) - Math.max(bA.min.y, bB.min.y);
      const overlapZ = Math.min(bA.max.z, bB.max.z) - Math.max(bA.min.z, bB.min.z);
      if (overlapX < 0.01 || overlapY < 0.01 || overlapZ < 0.01) {
        touch();
        continue;
      }

      try {
        const gA = meshes[i].geometry.clone();
        const gB = meshes[j].geometry.clone();
        if (!gA.attributes.uv)
          gA.setAttribute("uv", new T.BufferAttribute(new Float32Array(gA.attributes.position.count * 2), 2));
        if (!gB.attributes.uv)
          gB.setAttribute("uv", new T.BufferAttribute(new Float32Array(gB.attributes.position.count * 2), 2));
        const res = ev.evaluate(new Brush(gA), new Brush(gB), INTERSECTION);
        gA.dispose();
        gB.dispose();
        const geom = res.geometry;
        const vol = signedVolume(geom);
        if (vol > 0.05) {
          const idA = meshes[i].userData.id;
          const idB = meshes[j].userData.id;
          results.push({
            idA,
            idB,
            nameA: nameOf(items[idA]) || `Body ${i + 1}`,
            nameB: nameOf(items[idB]) || `Body ${j + 1}`,
            volumeMm3: vol,
            geometry: geom,
          });
        } else {
          geom.dispose();
          touch();
        }
      } catch {
        // Skip non-manifold pair gracefully
      }
    }
  }
  return results;
}

// ============================================================================
// DRAFT ANALYSIS (Face angle classification along Pull Direction)
// ============================================================================
export const PULL_AXES = [
  { label: "+Y (Top)", vec: new T.Vector3(0, 1, 0) },
  { label: "-Y (Bottom)", vec: new T.Vector3(0, -1, 0) },
  { label: "+X (Right)", vec: new T.Vector3(1, 0, 0) },
  { label: "-X (Left)", vec: new T.Vector3(-1, 0, 0) },
  { label: "+Z (Front)", vec: new T.Vector3(0, 0, 1) },
  { label: "-Z (Back)", vec: new T.Vector3(0, 0, -1) },
];

export function buildDraftAnalysisOverlay(meshes, pullIndex = 0, thresholdDeg = 3) {
  const pull = (PULL_AXES[pullIndex] || PULL_AXES[0]).vec.clone().normalize();
  const sinThresh = Math.sin((Math.max(0.05, thresholdDeg) * Math.PI) / 180);
  const group = new T.Group();
  let posArea = 0,
    reqArea = 0,
    negArea = 0;

  const colPos = new T.Color(0x28b45c); // SolidWorks Positive Draft Green
  const colReq = new T.Color(0xf2c94c); // SolidWorks Requires Draft Yellow
  const colNeg = new T.Color(0xd93838); // SolidWorks Negative Draft Red

  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const ab = new T.Vector3(),
    ac = new T.Vector3(),
    n = new T.Vector3();

  for (const mesh of meshes) {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) continue;
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const pos = src.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      n.crossVectors(ab, ac);
      const area = n.length() * 0.5;
      if (area < 1e-9) continue;
      n.normalize();
      const dot = n.dot(pull);
      let col;
      if (dot > sinThresh) {
        col = colPos;
        posArea += area;
      } else if (dot < -sinThresh) {
        col = colNeg;
        negArea += area;
      } else {
        col = colReq;
        reqArea += area;
      }
      for (let k = 0; k < 3; k++) {
        colors[(i + k) * 3] = col.r;
        colors[(i + k) * 3 + 1] = col.g;
        colors[(i + k) * 3 + 2] = col.b;
      }
    }
    src.setAttribute("color", new T.BufferAttribute(colors, 3));
    const mat = new T.MeshPhongMaterial({
      vertexColors: true,
      shininess: 32,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    group.add(new T.Mesh(src, mat));
  }

  const total = Math.max(posArea + reqArea + negArea, 1e-6);
  return {
    group,
    stats: {
      posArea,
      reqArea,
      negArea,
      posPct: (posArea / total) * 100,
      reqPct: (reqArea / total) * 100,
      negPct: (negArea / total) * 100,
    },
  };
}

// ============================================================================
// CURVATURE ANALYSIS (Discrete Mean Surface Curvature Color Map)
// ============================================================================
export function buildCurvatureAnalysisOverlay(meshes) {
  const group = new T.Group();
  let maxCurv = 0;
  let minRadius = Infinity;

  const colFlat = new T.Color(0x16243b); // Flat (R = inf) dark navy/black
  const colLow = new T.Color(0x1e6bd6); // Low curvature blue
  const colMid = new T.Color(0x28b85a); // Medium curvature green
  const colHigh = new T.Color(0xf5c82e); // High curvature yellow
  const colMax = new T.Color(0xe0322b); // Tightest radius red

  const tmpCol = new T.Color();
  const sampleColor = (t) => {
    const u = Math.max(0, Math.min(1, t));
    if (u < 0.15) return tmpCol.lerpColors(colFlat, colLow, u / 0.15);
    if (u < 0.45) return tmpCol.lerpColors(colLow, colMid, (u - 0.15) / 0.3);
    if (u < 0.75) return tmpCol.lerpColors(colMid, colHigh, (u - 0.45) / 0.3);
    return tmpCol.lerpColors(colHigh, colMax, (u - 0.75) / 0.25);
  };

  for (const mesh of meshes) {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) continue;
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const pos = src.attributes.position;
    const count = pos.count;

    // Weld vertices by spatial key & accumulate dihedral angle / edge length -> discrete curvature
    const vKey = (x, y, z) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
    const triNormals = [];
    const vertFaces = new Map();
    const a = new T.Vector3(),
      b = new T.Vector3(),
      c = new T.Vector3();
    const ab = new T.Vector3(),
      ac = new T.Vector3();

    for (let i = 0; i < count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1);
      c.fromBufferAttribute(pos, i + 2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const n = new T.Vector3().crossVectors(ab, ac);
      const len = n.length();
      if (len > 1e-9) n.divideScalar(len);
      const edgeLen = (a.distanceTo(b) + b.distanceTo(c) + c.distanceTo(a)) / 3;
      const fi = triNormals.length;
      triNormals.push({ n, edgeLen: Math.max(edgeLen, 0.2) });
      for (const p of [a, b, c]) {
        const k = vKey(p.x, p.y, p.z);
        let arr = vertFaces.get(k);
        if (!arr) {
          arr = [];
          vertFaces.set(k, arr);
        }
        arr.push(fi);
      }
    }

    // Compute per-vertex curvature k = avg angle deviation / avg edge length
    const curvMap = new Map();
    for (const [k, fList] of vertFaces) {
      if (fList.length < 2) {
        curvMap.set(k, 0);
        continue;
      }
      const avgN = new T.Vector3();
      let avgL = 0;
      for (const fi of fList) {
        avgN.add(triNormals[fi].n);
        avgL += triNormals[fi].edgeLen;
      }
      avgL /= fList.length;
      const nLen = avgN.length();
      if (nLen < 1e-6) {
        curvMap.set(k, 0);
        continue;
      }
      avgN.divideScalar(nLen);
      let angSum = 0;
      for (const fi of fList) {
        const d = Math.max(-1, Math.min(1, avgN.dot(triNormals[fi].n)));
        angSum += Math.acos(d);
      }
      const avgAng = angSum / fList.length;
      // Ignore sharp 90-degree flat box edges vs true curved surfaces? Show continuous curvature k
      const kVal = avgAng > 0.005 ? avgAng / Math.max(avgL, 0.5) : 0;
      curvMap.set(k, kVal);
      if (kVal > maxCurv) maxCurv = kVal;
      if (kVal > 1e-4 && 1 / kVal < minRadius) minRadius = 1 / kVal;
    }

    const scaleK = Math.max(maxCurv, 0.15);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const k = vKey(pos.getX(i), pos.getY(i), pos.getZ(i));
      const cv = curvMap.get(k) || 0;
      const col = sampleColor(Math.pow(cv / scaleK, 0.55));
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    src.setAttribute("color", new T.BufferAttribute(colors, 3));
    const mat = new T.MeshPhongMaterial({
      vertexColors: true,
      shininess: 48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    group.add(new T.Mesh(src, mat));
  }

  return {
    group,
    stats: {
      maxCurvature: maxCurv,
      minRadius: Number.isFinite(minRadius) ? minRadius : null,
    },
  };
}

// ============================================================================
// GEOMETRY CHECK (Check Entity — watertightness, edges, degenerate faces)
// ============================================================================
export function checkGeometry(meshes, items) {
  const reports = [];
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const ab = new T.Vector3(),
    ac = new T.Vector3(),
    cross = new T.Vector3();

  for (const mesh of meshes) {
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) continue;
    const geom = mesh.geometry;
    const pos = geom.attributes.position;
    const idx = geom.index;
    const count = idx ? idx.count : pos.count;
    const tris = Math.floor(count / 3);

    const vKey = (v) => `${Math.round(v.x * 1000)},${Math.round(v.y * 1000)},${Math.round(v.z * 1000)}`;
    const edgeCounts = new Map();
    const uniqueVerts = new Set();
    let degenerateFaces = 0;
    let minEdge = Infinity;

    for (let i = 0; i < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      const ka = vKey(a),
        kb = vKey(b),
        kc = vKey(c);
      uniqueVerts.add(ka);
      uniqueVerts.add(kb);
      uniqueVerts.add(kc);

      ab.subVectors(b, a);
      ac.subVectors(c, a);
      const area = cross.crossVectors(ab, ac).length() * 0.5;
      if (area < 1e-7) degenerateFaces++;

      const eLens = [a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)];
      for (const el of eLens) if (el > 1e-7 && el < minEdge) minEdge = el;

      for (const [u, v] of [
        [ka, kb],
        [kb, kc],
        [kc, ka],
      ]) {
        if (u === v) continue;
        const ek = u < v ? `${u}|${v}` : `${v}|${u}`;
        edgeCounts.set(ek, (edgeCounts.get(ek) || 0) + 1);
      }
    }

    let openEdges = 0,
      nonManifoldEdges = 0;
    for (const cnt of edgeCounts.values()) {
      if (cnt === 1) openEdges++;
      else if (cnt > 2) nonManifoldEdges++;
    }

    const id = mesh.userData.id;
    const valid = openEdges === 0 && nonManifoldEdges === 0 && degenerateFaces === 0;
    reports.push({
      id,
      name: items[id]?.name || `Body ${reports.length + 1}`,
      valid,
      triangles: tris,
      vertices: uniqueVerts.size,
      edges: edgeCounts.size,
      openEdges,
      nonManifoldEdges,
      degenerateFaces,
      minEdge: Number.isFinite(minEdge) ? minEdge : 0,
    });
  }
  return reports;
}

// ============================================================================
// SECTION PROPERTIES (2D Area, Perimeter, Centroid, Ix, Iy, Ixy, Polar J)
// ============================================================================
export function computeSectionProperties(loops2D) {
  if (!loops2D?.length) return null;
  // Compute signed area per loop; largest loop is outer (+), enclosed loops are holes (-)
  const parsed = loops2D
    .map((pts) => {
      if (!pts || pts.length < 3) return null;
      let sArea = 0,
        perim = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[(i + 1) % pts.length];
        sArea += x0 * y1 - x1 * y0;
        perim += Math.hypot(x1 - x0, y1 - y0);
      }
      sArea *= 0.5;
      // Normalize CCW
      const ccw = sArea < 0 ? [...pts].reverse() : pts;
      return { pts: ccw, absArea: Math.abs(sArea), perim };
    })
    .filter((l) => l && l.absArea > 1e-6);

  if (!parsed.length) return null;
  parsed.sort((a, b) => b.absArea - a.absArea);

  const ptInPoly = (pt, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i],
        [xj, yj] = poly[j];
      if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi) {
        inside = !inside;
      }
    }
    return inside;
  };

  let totalArea = 0,
    totalPerim = 0;
  let cxSum = 0,
    cySum = 0;
  let Ix0 = 0,
    Iy0 = 0,
    Ixy0 = 0;

  for (let i = 0; i < parsed.length; i++) {
    let depth = 0;
    for (let j = 0; j < i; j++) {
      if (ptInPoly(parsed[i].pts[0], parsed[j].pts)) depth++;
    }
    const sign = depth % 2 === 1 ? -1 : 1;
    const pts = parsed[i].pts;
    let a2 = 0,
      cx = 0,
      cy = 0,
      ix = 0,
      iy = 0,
      ixy = 0;
    for (let k = 0; k < pts.length; k++) {
      const [x0, y0] = pts[k];
      const [x1, y1] = pts[(k + 1) % pts.length];
      const cross = x0 * y1 - x1 * y0;
      a2 += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
      ix += (y0 * y0 + y0 * y1 + y1 * y1) * cross;
      iy += (x0 * x0 + x0 * x1 + x1 * x1) * cross;
      ixy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * cross;
    }
    const area = a2 * 0.5;
    totalArea += sign * area;
    totalPerim += parsed[i].perim;
    cxSum += sign * (cx / 6);
    cySum += sign * (cy / 6);
    Ix0 += sign * (ix / 12);
    Iy0 += sign * (iy / 12);
    Ixy0 += sign * (ixy / 24);
  }

  if (Math.abs(totalArea) < 1e-6) return null;
  const cx = cxSum / totalArea;
  const cy = cySum / totalArea;
  const Ix = Math.max(0, Ix0 - totalArea * cy * cy);
  const Iy = Math.max(0, Iy0 - totalArea * cx * cx);
  const Ixy = Ixy0 - totalArea * cx * cy;
  return {
    areaMm2: totalArea,
    perimeterMm: totalPerim,
    centroid: { x: cx, y: cy },
    Ix,
    Iy,
    Ixy,
    polarJ: Ix + Iy,
    loopCount: parsed.length,
  };
}
