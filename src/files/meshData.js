// Collects visible bodies as welded meshes for the file writers.
import * as T from "three";
import { r6 } from "./cadNumbers";
import { UNIT_SCALES } from "./saveFormats";

export function collectMeshData(meshes, unitKey = "mm") {
  const scale = (UNIT_SCALES[unitKey] || UNIT_SCALES.mm).factor;
  const allVertices = [];
  const allTriangles = [];
  const allVertMap = new Map();
  const bodies = [];
  const group = new T.Group();
  let mainColor = [0.75, 0.78, 0.82];

  const getGlobalVertIdx = (x, y, z) => {
    const sx = r6(x * scale);
    const sy = r6(y * scale);
    const sz = r6(z * scale);
    const key = `${Math.round(sx * 1e4)}|${Math.round(sy * 1e4)}|${Math.round(sz * 1e4)}`;
    let idx = allVertMap.get(key);
    if (idx === undefined) {
      idx = allVertices.length;
      allVertices.push([sx, sy, sz]);
      allVertMap.set(key, idx);
    }
    return idx;
  };

  let bodySeq = 0;
  for (const m of meshes) {
    if (!m.isMesh || !m.geometry?.attributes?.position) continue;
    m.updateMatrixWorld(true);
    const g = m.geometry.clone();
    g.applyMatrix4(m.matrixWorld);
    if (scale !== 1) g.scale(scale, scale, scale);
    const matColor = m.userData.appearanceColor != null
      ? new T.Color(m.userData.appearanceColor)
      : m.material?.color;
    const bodyColor = matColor
      ? [matColor.r, matColor.g, matColor.b]
      : [0.75, 0.78, 0.82];
    if (bodySeq === 0) mainColor = bodyColor;

    group.add(
      new T.Mesh(
        g,
        new T.MeshStandardMaterial({
          color: matColor ? matColor.clone() : new T.Color(0xbfc7d0),
          opacity: m.material?.transparent ? m.material.opacity : 1,
          transparent: !!m.material?.transparent,
          metalness: 0.35,
          roughness: 0.45,
        }),
      ),
    );

    const bVerts = [];
    const bTris = [];
    const bVertMap = new Map();
    const getBodyVert = (x, y, z) => {
      const sx = r6(x * scale);
      const sy = r6(y * scale);
      const sz = r6(z * scale);
      const key = `${Math.round(sx * 1e4)}|${Math.round(sy * 1e4)}|${Math.round(sz * 1e4)}`;
      let idx = bVertMap.get(key);
      if (idx === undefined) {
        idx = bVerts.length;
        bVerts.push([sx, sy, sz]);
        bVertMap.set(key, idx);
      }
      return idx;
    };

    const pos = m.geometry.attributes.position;
    const idxAttr = m.geometry.index;
    const count = idxAttr ? idxAttr.count : pos.count;
    const vA = new T.Vector3();
    const vB = new T.Vector3();
    const vC = new T.Vector3();
    const ab = new T.Vector3();
    const ac = new T.Vector3();
    const cross = new T.Vector3();

    const dirEdgeCount = new Map();
    const undirEdgeCount = new Map();

    for (let i = 0; i < count; i += 3) {
      const a = idxAttr ? idxAttr.getX(i) : i;
      const b = idxAttr ? idxAttr.getX(i + 1) : i + 1;
      const c = idxAttr ? idxAttr.getX(i + 2) : i + 2;
      vA.fromBufferAttribute(pos, a).applyMatrix4(m.matrixWorld);
      vB.fromBufferAttribute(pos, b).applyMatrix4(m.matrixWorld);
      vC.fromBufferAttribute(pos, c).applyMatrix4(m.matrixWorld);

      ab.subVectors(vB, vA);
      ac.subVectors(vC, vA);
      cross.crossVectors(ab, ac);
      if (cross.lengthSq() < 1e-12) continue; // skip zero-area degenerate triangle

      const ia = getGlobalVertIdx(vA.x, vA.y, vA.z);
      const ib = getGlobalVertIdx(vB.x, vB.y, vB.z);
      const ic = getGlobalVertIdx(vC.x, vC.y, vC.z);
      if (ia !== ib && ib !== ic && ic !== ia) {
        allTriangles.push([ia, ib, ic]);
      }

      const ba = getBodyVert(vA.x, vA.y, vA.z);
      const bb = getBodyVert(vB.x, vB.y, vB.z);
      const bc = getBodyVert(vC.x, vC.y, vC.z);
      if (ba !== bb && bb !== bc && bc !== ba) {
        bTris.push([ba, bb, bc]);
        for (const [u, v] of [
          [ba, bb],
          [bb, bc],
          [bc, ba],
        ]) {
          const dk = `${u}>${v}`;
          dirEdgeCount.set(dk, (dirEdgeCount.get(dk) || 0) + 1);
          const uk = u < v ? `${u}|${v}` : `${v}|${u}`;
          undirEdgeCount.set(uk, (undirEdgeCount.get(uk) || 0) + 1);
        }
      }
    }

    // Body is a valid closed manifold solid iff every undirected edge has exactly 2 opposite half-edges
    let isClosed = bTris.length >= 4;
    if (isClosed) {
      for (const [uk, cnt] of undirEdgeCount) {
        if (cnt !== 2) {
          isClosed = false;
          break;
        }
        const [u, v] = uk.split("|");
        if (dirEdgeCount.get(`${u}>${v}`) !== 1 || dirEdgeCount.get(`${v}>${u}`) !== 1) {
          isClosed = false;
          break;
        }
      }
    }

    if (bTris.length) {
      bodySeq++;
      bodies.push({
        name: m.name || `SolidBody${bodySeq}`,
        featureIndex: m.userData.id ?? bodySeq - 1,
        vertices: bVerts,
        triangles: bTris,
        color: bodyColor,
        isClosed,
      });
    }
  }

  return {
    bodies,
    vertices: allVertices,
    triangles: allTriangles,
    group,
    mainColor,
    scale,
  };
}

export function disposeGroup(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
    else o.material?.dispose();
  });
}
