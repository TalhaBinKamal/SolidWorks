// Checks that run over the bodies shown on screen: interference, curvature colors
// and open or broken faces. evaluationReports.js holds the windows with reports.
import { clearance } from "../molds/molds";
import * as T from "three";
import { Brush, Evaluator, INTERSECTION } from "three-bvh-csg";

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

