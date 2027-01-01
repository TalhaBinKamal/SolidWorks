// ACIS SAT 7.0 writer: full B-rep solids.
import { satReal } from "./cadNumbers";

export function exportACISSAT(data, docName, unitKey = "mm") {
  const now = new Date().toUTCString();
  const unitMm =
    unitKey === "in" ? 25.4 : unitKey === "m" ? 1000 : unitKey === "cm" ? 10 : 1;
  const prodId = "SOLIDWORKS 2014";
  const acisVer = "ACIS 7.0.0 Web";

  const records = [];
  const alloc = (placeholder = "") => {
    const idx = records.length;
    records.push(placeholder);
    return idx;
  };

  let bodyCount = 0;

  for (const body of data.bodies) {
    const verts = body.vertices;
    const tris = body.triangles;
    if (!tris.length) continue;
    bodyCount++;

    const bodyIdx = alloc();
    const lumpIdx = alloc();
    const shellIdx = alloc();

    // Allocate point and vertex records
    const ptIdx = new Array(verts.length);
    const vertIdx = new Array(verts.length);
    const vertFirstEdge = new Array(verts.length).fill(-1);
    for (let i = 0; i < verts.length; i++) {
      const [x, y, z] = verts[i];
      ptIdx[i] = alloc(`point $-1 -1 $-1 ${satReal(x)} ${satReal(y)} ${satReal(z)} #`);
      vertIdx[i] = alloc();
    }

    // Deduplicate undirected edges u < v
    const edgeMap = new Map();
    const edges = [];
    const getEdge = (u, v) => {
      const forward = u < v;
      const a = forward ? u : v;
      const b = forward ? v : u;
      const key = `${a}|${b}`;
      let e = edgeMap.get(key);
      if (!e) {
        const pa = verts[a],
          pb = verts[b];
        const dx = pb[0] - pa[0],
          dy = pb[1] - pa[1],
          dz = pb[2] - pa[2];
        const len = Math.hypot(dx, dy, dz) || 1;
        const curveIdx = alloc(
          `straight-curve $-1 -1 $-1 ${satReal(pa[0])} ${satReal(pa[1])} ${satReal(pa[2])} ${satReal(dx / len)} ${satReal(dy / len)} ${satReal(dz / len)} I I #`,
        );
        const edgeIdx = alloc();
        e = { a, b, len, curveIdx, edgeIdx, coedges: [] };
        edgeMap.set(key, e);
        edges.push(e);
        if (vertFirstEdge[a] < 0) vertFirstEdge[a] = edgeIdx;
        if (vertFirstEdge[b] < 0) vertFirstEdge[b] = edgeIdx;
      }
      return { e, forward };
    };

    // Build face, plane-surface, loop, and coedge records
    const faces = [];
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      const pa = verts[a],
        pb = verts[b],
        pc = verts[c];
      const abx = pb[0] - pa[0],
        aby = pb[1] - pa[1],
        abz = pb[2] - pa[2];
      const acx = pc[0] - pa[0],
        acy = pc[1] - pa[1],
        acz = pc[2] - pa[2];
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const nLen = Math.hypot(nx, ny, nz);
      const abLen = Math.hypot(abx, aby, abz);
      if (nLen < 1e-10 || abLen < 1e-10) continue;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const ux = abx / abLen,
        uy = aby / abLen,
        uz = abz / abLen;

      const planeIdx = alloc(
        `plane-surface $-1 -1 $-1 ${satReal(pa[0])} ${satReal(pa[1])} ${satReal(pa[2])} ${satReal(nx)} ${satReal(ny)} ${satReal(nz)} ${satReal(ux)} ${satReal(uy)} ${satReal(uz)} forward_v I I I I #`,
      );
      const faceIdx = alloc();
      const loopIdx = alloc();
      const ceIds = [alloc(), alloc(), alloc()];
      const eInfos = [getEdge(a, b), getEdge(b, c), getEdge(c, a)];
      for (let k = 0; k < 3; k++) {
        eInfos[k].e.coedges.push({
          ceIdx: ceIds[k],
          next: ceIds[(k + 1) % 3],
          prev: ceIds[(k + 2) % 3],
          edgeIdx: eInfos[k].e.edgeIdx,
          sense: eInfos[k].forward ? "forward" : "reversed",
          loopIdx,
        });
      }
      records[loopIdx] = `loop $-1 -1 $-1 $-1 $${ceIds[0]} $${faceIdx} #`;
      faces.push({ faceIdx, loopIdx, planeIdx });
    }

    // Link faces inside shell
    for (let i = 0; i < faces.length; i++) {
      const nextF = i + 1 < faces.length ? `$${faces[i + 1].faceIdx}` : "$-1";
      records[faces[i].faceIdx] =
        `face $-1 -1 $-1 ${nextF} $${faces[i].loopIdx} $${shellIdx} $-1 $${faces[i].planeIdx} forward single #`;
    }

    // Link circular partner rings on every edge & finalize edge + coedge records
    for (const e of edges) {
      const nCe = e.coedges.length;
      for (let k = 0; k < nCe; k++) {
        const cur = e.coedges[k];
        const partner =
          nCe > 1 ? `$${e.coedges[(k + 1) % nCe].ceIdx}` : "$-1";
        records[cur.ceIdx] =
          `coedge $-1 -1 $-1 $${cur.next} $${cur.prev} ${partner} $${cur.edgeIdx} ${cur.sense} $${cur.loopIdx} $-1 #`;
      }
      const firstCe = nCe ? `$${e.coedges[0].ceIdx}` : "$-1";
      records[e.edgeIdx] =
        `edge $-1 -1 $-1 $${vertIdx[e.a]} 0 $${vertIdx[e.b]} ${satReal(e.len)} ${firstCe} $${e.curveIdx} forward @7 unknown #`;
    }

    // Finalize vertices
    for (let i = 0; i < verts.length; i++) {
      const ePtr = vertFirstEdge[i] >= 0 ? `$${vertFirstEdge[i]}` : "$-1";
      records[vertIdx[i]] = `vertex $-1 -1 $-1 ${ePtr} $${ptIdx[i]} #`;
    }

    const firstFacePtr = faces.length ? `$${faces[0].faceIdx}` : "$-1";
    records[shellIdx] = `shell $-1 -1 $-1 $-1 $-1 ${firstFacePtr} $-1 $${lumpIdx} #`;
    records[lumpIdx] = `lump $-1 -1 $-1 $-1 $${shellIdx} $${bodyIdx} #`;
    records[bodyIdx] = `body $-1 -1 $-1 $${lumpIdx} $-1 $-1 #`;
  }

  const header = [
    `700 0 ${bodyCount} 0`,
    `${prodId.length} ${prodId} ${acisVer.length} ${acisVer} ${now.length} ${now}`,
    `${unitMm} 9.9999999999999995e-007 1e-010`,
  ];
  return `${header.join("\r\n")}\r\n${records.join("\r\n")}\r\nEnd-of-ACIS-data\r\n`;
}
