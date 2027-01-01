// Fallback readers of STEP, IGES, Parasolid text, ACIS SAT, VDAFS, OFF and VRML.
import * as T from "three";
import { r4 } from "./cadNumbers";
import { triangulate3DPolygon } from "./importGeometry";

function splitStepArgs(argStr) {
  const args = [];
  let cur = "";
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (ch === "'" && argStr[i - 1] !== "\\") {
      inStr = !inStr;
      cur += ch;
    } else if (!inStr && ch === "(") {
      depth++;
      cur += ch;
    } else if (!inStr && ch === ")") {
      depth--;
      cur += ch;
    } else if (!inStr && depth === 0 && ch === ",") {
      args.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

function parseStepRefs(str) {
  return (str.match(/#\d+/g) || []).map((s) => Number(s.slice(1)));
}

function parseStepNums(str) {
  return (str.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(
    Number,
  );
}

export function importSTEP(text) {
  // Strip /* ... */ comments and normalize newlines
  const cleaned = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const dataIdx = cleaned.search(/\bDATA\s*;/i);
  const body = dataIdx >= 0 ? cleaned.slice(dataIdx) : cleaned;

  const entities = new Map();
  const stmtRe = /#(\d+)\s*=\s*([^;]+);/g;
  let m;
  let unitScale = 1;
  if (/CONVERSION_BASED_UNIT\s*\(\s*'INCH'/i.test(body)) unitScale = 25.4;
  else if (/SI_UNIT\s*\(\s*\$\s*,\s*\.METRE\./i.test(body) && !/\.MILLI\./i.test(body))
    unitScale = 1000;
  else if (/SI_UNIT\s*\(\s*\.CENTI\.\s*,\s*\.METRE\./i.test(body))
    unitScale = 10;

  while ((m = stmtRe.exec(body))) {
    const id = Number(m[1]);
    const raw = m[2].trim();
    const parenIdx = raw.indexOf("(");
    if (parenIdx < 0) continue;
    const type = raw.slice(0, parenIdx).trim().toUpperCase();
    const argsStr = raw.slice(parenIdx + 1, raw.lastIndexOf(")"));
    entities.set(id, { type, argsStr, args: null });
  }

  const getEnt = (id) => {
    const e = entities.get(id);
    if (e && !e.args) e.args = splitStepArgs(e.argsStr);
    return e;
  };

  const getPoint = (id) => {
    const e = getEnt(id);
    if (!e) return null;
    if (e.type === "CARTESIAN_POINT") {
      const nums = parseStepNums(e.args[1] || e.argsStr);
      if (nums.length >= 3)
        return [nums[0] * unitScale, nums[1] * unitScale, nums[2] * unitScale];
    }
    if (e.type === "VERTEX_POINT") {
      const refs = parseStepRefs(e.args[1] || e.argsStr);
      if (refs.length) return getPoint(refs[0]);
    }
    return null;
  };

  const getDir = (id) => {
    const e = getEnt(id);
    if (!e || e.type !== "DIRECTION") return [0, 0, 1];
    const nums = parseStepNums(e.args[1] || e.argsStr);
    const len = Math.hypot(nums[0] || 0, nums[1] || 0, nums[2] || 0) || 1;
    return [(nums[0] || 0) / len, (nums[1] || 0) / len, (nums[2] || 0) / len];
  };

  const getPlacement = (id) => {
    const e = getEnt(id);
    if (!e || e.type !== "AXIS2_PLACEMENT_3D")
      return { o: [0, 0, 0], z: [0, 0, 1], x: [1, 0, 0] };
    const refs = parseStepRefs(e.argsStr);
    const o = refs[0] ? getPoint(refs[0]) || [0, 0, 0] : [0, 0, 0];
    const z = refs[1] ? getDir(refs[1]) : [0, 0, 1];
    const x = refs[2] ? getDir(refs[2]) : [1, 0, 0];
    return { o, z, x };
  };

  const sampleOrientedEdge = (oeId) => {
    const oe = getEnt(oeId);
    if (!oe) return [];
    const orient = !/\.F\./i.test(oe.args[oe.args.length - 1] || "");
    const ecRef = parseStepRefs(oe.args[3] || oe.argsStr)[0];
    const ec = getEnt(ecRef);
    if (!ec || ec.type !== "EDGE_CURVE") return [];
    const vStart = getPoint(parseStepRefs(ec.args[1] || "")[0]);
    const vEnd = getPoint(parseStepRefs(ec.args[2] || "")[0]);
    const curveRef = parseStepRefs(ec.args[3] || "")[0];
    const sameSense = !/\.F\./i.test(ec.args[4] || "");
    const curve = getEnt(curveRef);

    let pts = [];
    if (curve && curve.type === "CIRCLE" && vStart && vEnd) {
      const pl = getPlacement(parseStepRefs(curve.args[1] || "")[0]);
      const radius = (parseStepNums(curve.args[2] || "")[0] || 1) * unitScale;
      const zV = new T.Vector3(...pl.z).normalize();
      const xV = new T.Vector3(...pl.x).normalize();
      const yV = new T.Vector3().crossVectors(zV, xV).normalize();
      const oV = new T.Vector3(...pl.o);
      const angOf = (p) => {
        const d = new T.Vector3(p[0] - oV.x, p[1] - oV.y, p[2] - oV.z);
        return Math.atan2(d.dot(yV), d.dot(xV));
      };
      const a1 = angOf(vStart);
      const a2 = angOf(vEnd);
      const samePt =
        Math.hypot(vStart[0] - vEnd[0], vStart[1] - vEnd[1], vStart[2] - vEnd[2]) <
        1e-3;
      let sweep = samePt
        ? Math.PI * 2
        : sameSense
          ? ((a2 - a1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)
          : -(((a1 - a2) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
      if (Math.abs(sweep) < 1e-4) sweep = sameSense ? Math.PI * 2 : -Math.PI * 2;
      const segs = Math.max(8, Math.round((Math.abs(sweep) / (Math.PI * 2)) * 28));
      for (let i = 0; i < segs; i++) {
        const a = a1 + (sweep * i) / segs;
        pts.push([
          oV.x + (Math.cos(a) * xV.x + Math.sin(a) * yV.x) * radius,
          oV.y + (Math.cos(a) * xV.y + Math.sin(a) * yV.y) * radius,
          oV.z + (Math.cos(a) * xV.z + Math.sin(a) * yV.z) * radius,
        ]);
      }
    } else if (curve && curve.type.includes("B_SPLINE_CURVE")) {
      const cpRefs = parseStepRefs(curve.args[2] || curve.argsStr);
      pts = cpRefs.map(getPoint).filter(Boolean);
      if (pts.length > 1) pts.pop();
    } else if (vStart && vEnd) {
      pts = [vStart];
    }

    if (!orient && pts.length) {
      if (vEnd && pts.length === 1) pts = [vEnd];
      else pts.reverse();
    }
    return pts;
  };

  const extractLoop = (boundId) => {
    const bnd = getEnt(boundId);
    if (!bnd) return null;
    const loopRef = parseStepRefs(bnd.args[1] || bnd.argsStr)[0];
    const loop = getEnt(loopRef);
    if (!loop) return null;
    if (loop.type === "POLY_LOOP") {
      const ptRefs = parseStepRefs(loop.args[1] || loop.argsStr);
      return ptRefs.map(getPoint).filter(Boolean);
    }
    if (loop.type === "EDGE_LOOP") {
      const oeRefs = parseStepRefs(loop.args[1] || loop.argsStr);
      const pts = [];
      for (const oeId of oeRefs) {
        const seg = sampleOrientedEdge(oeId);
        for (const pt of seg) {
          const prev = pts[pts.length - 1];
          if (
            !prev ||
            Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-4
          ) {
            pts.push(pt);
          }
        }
      }
      return pts;
    }
    return null;
  };

  const positions = [];

  // Process FACE & ADVANCED_FACE records
  for (const [, ent] of entities) {
    if (ent.type === "FACE" || ent.type === "ADVANCED_FACE") {
      if (!ent.args) ent.args = splitStepArgs(ent.argsStr);
      const boundRefs = parseStepRefs(ent.args[1] || "");
      let outer = null;
      const holes = [];
      for (const bId of boundRefs) {
        const b = getEnt(bId);
        if (!b) continue;
        const pts = extractLoop(bId);
        if (!pts || pts.length < 3) continue;
        if (b.type === "FACE_OUTER_BOUND" && !outer) outer = pts;
        else if (!outer) outer = pts;
        else holes.push(pts);
      }
      if (outer) triangulate3DPolygon(outer, holes, positions);
    }
  }

  // Fallback: standalone POLY_LOOP records if no FACE records found
  if (!positions.length) {
    for (const [, ent] of entities) {
      if (ent.type === "POLY_LOOP") {
        const ptRefs = parseStepRefs(ent.argsStr);
        const pts = ptRefs.map(getPoint).filter(Boolean);
        if (pts.length >= 3) triangulate3DPolygon(pts, [], positions);
      }
    }
  }

  if (!positions.length) {
    throw new Error("No triangulatable 3D faces found in STEP file");
  }
  return positions;
}

export function importIGES(text) {
  const lines = text.split(/\r?\n/);
  const dirEntries = new Map();
  const paramMap = new Map();
  let unitScale = 1;
  let globalBuf = "";

  for (const raw of lines) {
    if (raw.length < 73) continue;
    const sec = raw[72];
    const seq = Number(raw.slice(73, 80).trim());
    if (sec === "G") {
      globalBuf += raw.slice(0, 72);
    } else if (sec === "D") {
      if (seq % 2 === 1) {
        const type = Number(raw.slice(0, 8).trim());
        const pPtr = Number(raw.slice(8, 16).trim());
        dirEntries.set(seq, { type, pPtr });
      }
    } else if (sec === "P") {
      const dPtr = Number(raw.slice(64, 72).trim());
      const chunk = raw.slice(0, 64).trim();
      paramMap.set(dPtr, (paramMap.get(dPtr) || "") + chunk);
    }
  }

  // Detect inch unit flag (14th field in Global section: 1=IN, 2=MM, 6=M, 10=CM)
  const gFields = globalBuf.split(",");
  if (gFields.length > 13) {
    const flag = Number(gFields[13].trim());
    if (flag === 1) unitScale = 25.4;
    else if (flag === 6) unitScale = 1000;
    else if (flag === 10) unitScale = 10;
  }

  const positions = [];
  const lines2d = [];

  for (const [dSeq, entry] of dirEntries) {
    const pStr = (paramMap.get(dSeq) || "").replace(/;.*$/, "");
    const vals = pStr.split(",").map((s) => Number(s.trim()));
    if (entry.type === 128 && vals.length >= 20) {
      // Type 128: Rational B-Spline Surface
      const k1 = vals[1],
        k2 = vals[2],
        m1 = vals[3],
        m2 = vals[4];
      const n1 = k1 + 1,
        n2 = k2 + 1;
      const knot1Count = k1 + m1 + 2;
      const knot2Count = k2 + m2 + 2;
      const weightCount = n1 * n2;
      const cpOffset = 10 + knot1Count + knot2Count + weightCount;
      const grid = [];
      for (let j = 0; j < n2; j++) {
        const row = [];
        for (let i = 0; i < n1; i++) {
          const idx = cpOffset + (j * n1 + i) * 3;
          if (idx + 2 < vals.length) {
            row.push([
              vals[idx] * unitScale,
              vals[idx + 1] * unitScale,
              vals[idx + 2] * unitScale,
            ]);
          }
        }
        if (row.length === n1) grid.push(row);
      }
      for (let j = 0; j < grid.length - 1; j++) {
        for (let i = 0; i < n1 - 1; i++) {
          const a = grid[j][i],
            b = grid[j][i + 1],
            c = grid[j + 1][i],
            d = grid[j + 1][i + 1];
          const addTri = (p, q, r) => {
            if (
              Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 1e-5 &&
              Math.hypot(q[0] - r[0], q[1] - r[1], q[2] - r[2]) > 1e-5 &&
              Math.hypot(r[0] - p[0], r[1] - p[1], r[2] - p[2]) > 1e-5
            ) {
              positions.push(
                r4(p[0]),
                r4(p[1]),
                r4(p[2]),
                r4(q[0]),
                r4(q[1]),
                r4(q[2]),
                r4(r[0]),
                r4(r[1]),
                r4(r[2]),
              );
            }
          };
          addTri(a, b, c);
          addTri(b, d, c);
        }
      }
    } else if (entry.type === 106 && vals.length >= 9) {
      // Type 106 Copious Data (Closed planar curve / polygon)
      const ip = vals[1];
      const n = vals[2];
      const pts = [];
      if (ip === 1) {
        const zt = vals[3] * unitScale;
        for (let i = 0; i < n; i++) {
          pts.push([vals[4 + i * 2] * unitScale, vals[5 + i * 2] * unitScale, zt]);
        }
      } else if (ip === 2) {
        for (let i = 0; i < n; i++) {
          pts.push([
            vals[3 + i * 3] * unitScale,
            vals[4 + i * 3] * unitScale,
            vals[5 + i * 3] * unitScale,
          ]);
        }
      }
      if (pts.length >= 3) triangulate3DPolygon(pts, [], positions);
    } else if (entry.type === 110 && vals.length >= 7) {
      lines2d.push({
        kind: "line",
        x1: r4(vals[1] * unitScale),
        y1: r4(vals[2] * unitScale),
        x2: r4(vals[4] * unitScale),
        y2: r4(vals[5] * unitScale),
      });
    }
  }

  if (positions.length) return { kind: "mesh", positions };
  if (lines2d.length) return { kind: "sketch", entities: lines2d };
  throw new Error("No supported IGES geometry entities (128/106/110) found");
}

export function legacyFacets(text) {
  let unitScale = 1;
  if (/UNITS=IN\b/i.test(text)) unitScale = 25.4;
  else if (/UNITS=M\b/i.test(text)) unitScale = 1000;
  else if (/UNITS=CM\b/i.test(text)) unitScale = 10;

  const pts = new Map();
  const positions = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    const pm = t.match(
      /^POINT\s+(\d+)\s+([-+.\deE]+)\s+([-+.\deE]+)\s+([-+.\deE]+)/,
    );
    if (pm) {
      pts.set(Number(pm[1]), [
        Number(pm[2]) * unitScale,
        Number(pm[3]) * unitScale,
        Number(pm[4]) * unitScale,
      ]);
      continue;
    }
    const fm = t.match(/^FACET\s+\d+\s+(\d+)\s+(\d+)\s+(\d+)/);
    if (fm) {
      const a = pts.get(Number(fm[1]));
      const b = pts.get(Number(fm[2]));
      const c = pts.get(Number(fm[3]));
      if (a && b && c) {
        positions.push(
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
  }
  if (positions.length) return positions;
  throw new Error(
    "Invalid POINT/FACET data.",
  );
}

export function importACISSAT(text) {
  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let unitScale = 1;
  if (rawLines.length >= 3) {
    const mm = parseFloat(rawLines[2].split(/\s+/)[0]);
    if (Number.isFinite(mm) && mm > 0) unitScale = mm;
  }

  // Entity records start at line index 3; handle optional leading "-N " explicit index
  const records = new Map();
  let seq = 0;
  for (let i = 3; i < rawLines.length; i++) {
    let line = rawLines[i];
    if (line.startsWith("//") || line === "End-of-ACIS-data") continue;
    let id = seq;
    const idxMatch = line.match(/^-(\d+)\s+(.*)$/);
    if (idxMatch) {
      id = Number(idxMatch[1]);
      line = idxMatch[2].trim();
    }
    const type = line.split(/\s+/)[0] || "";
    const refs = (line.match(/\$(\d+)/g) || []).map((s) => Number(s.slice(1)));
    records.set(id, { id, type, line, refs });
    seq++;
  }

  // Extract 3D coordinates for every `point` record
  const pts = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "point") {
      const nums = parseStepNums(rec.line.replace(/\$-?\d+/g, ""));
      if (nums.length >= 3) {
        const last3 = nums.slice(-3);
        pts.set(id, [
          last3[0] * unitScale,
          last3[1] * unitScale,
          last3[2] * unitScale,
        ]);
      }
    }
  }

  // Map vertex -> point coordinates
  const vertPt = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "vertex") {
      for (let k = rec.refs.length - 1; k >= 0; k--) {
        if (pts.has(rec.refs[k])) {
          vertPt.set(id, pts.get(rec.refs[k]));
          break;
        }
      }
    }
  }

  // Map edge -> [startPoint, endPoint]
  const edgeVerts = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "edge") {
      const vRefs = rec.refs.filter((r) => vertPt.has(r));
      if (vRefs.length >= 2) {
        edgeVerts.set(id, [vertPt.get(vRefs[0]), vertPt.get(vRefs[1])]);
      }
    }
  }

  // Parse coedge -> { next, edge, reversed }
  const coedges = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "coedge") {
      const next = rec.refs.find((r) => records.get(r)?.type === "coedge");
      const edge = rec.refs.find((r) => edgeVerts.has(r));
      const reversed = /\breversed\b/.test(rec.line);
      coedges.set(id, { next, edge, reversed });
    }
  }

  // Parse loop -> { nextLoop, firstCoedge }
  const loops = new Map();
  for (const [id, rec] of records) {
    if (rec.type === "loop") {
      const nextLoop = rec.refs.find((r) => records.get(r)?.type === "loop");
      const firstCoedge = rec.refs.find((r) => coedges.has(r));
      loops.set(id, { nextLoop, firstCoedge });
    }
  }

  const walkLoop = (loopId) => {
    const lp = loops.get(loopId);
    if (!lp || lp.firstCoedge == null) return [];
    const poly = [];
    const seen = new Set();
    let cur = lp.firstCoedge;
    while (cur != null && !seen.has(cur)) {
      seen.add(cur);
      const ce = coedges.get(cur);
      if (!ce) break;
      const ev = edgeVerts.get(ce.edge);
      if (ev) {
        const pt = ce.reversed ? ev[1] : ev[0];
        const prev = poly[poly.length - 1];
        if (
          !prev ||
          Math.hypot(pt[0] - prev[0], pt[1] - prev[1], pt[2] - prev[2]) > 1e-6
        ) {
          poly.push(pt);
        }
      }
      cur = ce.next;
    }
    return poly;
  };

  const positions = [];
  for (const [, rec] of records) {
    if (rec.type !== "face") continue;
    const firstLoopId = rec.refs.find((r) => loops.has(r));
    if (firstLoopId != null) {
      const faceLoops = [];
      const seenLoops = new Set();
      let lid = firstLoopId;
      while (lid != null && !seenLoops.has(lid)) {
        seenLoops.add(lid);
        const poly = walkLoop(lid);
        if (poly.length >= 3) faceLoops.push(poly);
        lid = loops.get(lid)?.nextLoop;
      }
      if (faceLoops.length) {
        const faceRev = /\breversed\b/.test(rec.line);
        const outer = faceRev ? [...faceLoops[0]].reverse() : faceLoops[0];
        const holes = faceLoops
          .slice(1)
          .map((h) => (faceRev ? [...h].reverse() : h));
        triangulate3DPolygon(outer, holes, positions);
        continue;
      }
    }
    // Legacy fallback: face pointing directly to 3+ point records
    const facePts = rec.refs.map((r) => pts.get(r)).filter(Boolean);
    if (facePts.length >= 3) {
      triangulate3DPolygon(facePts, [], positions);
    }
  }

  if (!positions.length) {
    throw new Error("No triangulatable faces found in ACIS SAT file");
  }
  return positions;
}

export function importVDAFS(text) {
  const joined = text.replace(/\r?\n/g, " ");
  const surfRe = /=\s*SURF\s*\/([^=]+?)(?=\b[A-Z0-9_]+\s*=|\bEND\b|$)/gi;
  const positions = [];
  let m;
  while ((m = surfRe.exec(joined))) {
    const nums = parseStepNums(m[1]);
    // Standard SURF / nu, nv, u0, u1, v0, v1, degU, degV, x0,y0,z0, x1,y1,z1, x2,y2,z2, x3,y3,z3
    if (nums.length >= 20) {
      const p0 = nums.slice(8, 11);
      const p1 = nums.slice(11, 14);
      const p2 = nums.slice(14, 17);
      const p3 = nums.slice(17, 20);
      positions.push(
        r4(p0[0]),
        r4(p0[1]),
        r4(p0[2]),
        r4(p1[0]),
        r4(p1[1]),
        r4(p1[2]),
        r4(p2[0]),
        r4(p2[1]),
        r4(p2[2]),
      );
      if (Math.hypot(p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]) > 1e-4) {
        positions.push(
          r4(p1[0]),
          r4(p1[1]),
          r4(p1[2]),
          r4(p3[0]),
          r4(p3[1]),
          r4(p3[2]),
          r4(p2[0]),
          r4(p2[1]),
          r4(p2[2]),
        );
      }
    }
  }
  if (!positions.length) throw new Error("No SURF patches found in VDAFS file");
  return positions;
}

export function importOFF(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, "").trim())
    .filter(Boolean);
  let i = 0;
  if (lines[0]?.toUpperCase().startsWith("OFF")) {
    const rest = lines[0].slice(3).trim();
    if (rest) lines[0] = rest;
    else i = 1;
  }
  const [vCount, fCount] = lines[i++].split(/\s+/).map(Number);
  const verts = [];
  for (let v = 0; v < vCount && i < lines.length; v++, i++) {
    const [x, y, z] = lines[i].split(/\s+/).map(Number);
    verts.push([x, y, z]);
  }
  const positions = [];
  for (let f = 0; f < fCount && i < lines.length; f++, i++) {
    const parts = lines[i].split(/\s+/).map(Number);
    const n = parts[0];
    const poly = [];
    for (let k = 1; k <= n; k++) {
      if (verts[parts[k]]) poly.push(verts[parts[k]]);
    }
    if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
  }
  if (!positions.length) throw new Error("No faces found in OFF file");
  return positions;
}

export function importVRMLFallback(text) {
  const ptMatch = text.match(/point\s*\[([\s\S]*?)\]/i);
  const idxMatch = text.match(/coordIndex\s*\[([\s\S]*?)\]/i);
  if (!ptMatch || !idxMatch) return null;
  const nums = parseStepNums(ptMatch[1]);
  const verts = [];
  for (let i = 0; i + 2 < nums.length; i += 3) {
    verts.push([nums[i], nums[i + 1], nums[i + 2]]);
  }
  const idxNums = parseStepNums(idxMatch[1]);
  const positions = [];
  let poly = [];
  for (const idx of idxNums) {
    if (idx < 0) {
      if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
      poly = [];
    } else if (verts[idx]) {
      poly.push(verts[idx]);
    }
  }
  if (poly.length >= 3) triangulate3DPolygon(poly, [], positions);
  return positions.length ? positions : null;
}
