// IGES 5.3 writer with fixed 80-column records.
import { igesReal } from "./cadNumbers";
import { UNIT_SCALES } from "./saveFormats";

function padIgesLine(content, sec, seq) {
  const c = content.length > 72 ? content.slice(0, 72) : content.padEnd(72, " ");
  return c + sec + String(seq).padStart(7, " ");
}

function igesHollerith(str) {
  return `${str.length}H${str}`;
}

function wrapIgesTokens(tokens, maxCols) {
  const lines = [];
  let cur = "";
  for (let i = 0; i < tokens.length; i++) {
    const isLast = i === tokens.length - 1;
    const tok = tokens[i] + (isLast ? ";" : ",");
    if (cur.length + tok.length > maxCols && cur.length > 0) {
      lines.push(cur);
      cur = tok;
    } else {
      cur += tok;
    }
  }
  if (cur.length) lines.push(cur);
  return lines;
}

export function exportIGES(data, docName, unitKey = "mm") {
  const safeName = String(docName || "Part1").replace(/[^A-Za-z0-9_\-. ]/g, "_");
  const uInfo = UNIT_SCALES[unitKey] || UNIT_SCALES.mm;
  const unitCode = uInfo.igesFlag;
  const unitName = unitKey.toUpperCase();
  const out = [];

  // S section
  out.push(padIgesLine("SOLIDWORKS 2014 IGES 5.3 B-Rep Export", "S", 1));

  // G section (token-safe wrapping at 72 cols)
  const now = new Date();
  const ts =
    String(now.getFullYear()) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0") +
    "." +
    String(now.getHours()).padStart(2, "0") +
    String(now.getMinutes()).padStart(2, "0") +
    String(now.getSeconds()).padStart(2, "0");
  const gTokens = [
    "1H,",
    "1H;",
    igesHollerith(safeName),
    igesHollerith(`${safeName}.igs`),
    igesHollerith("SOLIDWORKS 2014"),
    igesHollerith("SOLIDWORKS 2014 IGES Translator"),
    "32",
    "38",
    "6",
    "308",
    "15",
    igesHollerith(safeName),
    "1.0",
    String(unitCode),
    igesHollerith(unitName),
    "1",
    "0.01",
    igesHollerith(ts),
    "1.0E-05",
    "10000.0",
    igesHollerith("Engineer"),
    igesHollerith("SOLIDWORKS"),
    "11",
    "0",
    igesHollerith(ts),
  ];
  const gLines = wrapIgesTokens(gTokens, 72);
  gLines.forEach((line, idx) => out.push(padIgesLine(line, "G", idx + 1)));

  // D and P sections: IGES 5.3 Manifold Solid B-Rep per body
  // (186 MSBO -> 514 Shell -> 510 Face -> 508 Loop -> 504 Edge List -> 502 Vertex List + 110 Line + 128 Plane Patch)
  const dLines = [];
  const pLines = [];
  let dSeq = 0;
  let pSeq = 0;
  const f8 = (v) => String(v).padStart(8, " ");

  const addEntity = (type, form, status, tokensWithType, label = "") => {
    const de = dSeq + 1;
    const pStart = pSeq + 1;
    const chunks = wrapIgesTokens(tokensWithType, 64);
    for (let i = 0; i < chunks.length; i++) {
      pSeq++;
      const line64 = chunks[i].padEnd(64, " ") + String(de).padStart(8, " ");
      pLines.push(padIgesLine(line64, "P", pSeq));
    }
    const d1 =
      f8(type) +
      f8(pStart) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      f8(0) +
      status;
    const d2 =
      f8(type) +
      f8(0) +
      f8(0) +
      f8(chunks.length) +
      f8(form) +
      f8("") +
      f8("") +
      f8(label) +
      f8(0);
    dSeq++;
    dLines.push(padIgesLine(d1, "D", dSeq));
    dSeq++;
    dLines.push(padIgesLine(d2, "D", dSeq));
    return de;
  };

  for (const body of data.bodies) {
    const verts = body.vertices;
    const tris = body.triangles;
    if (!tris.length) continue;

    // 1. Type 502 Vertex List (1-based indexing)
    const vToks = ["502", String(verts.length)];
    for (let i = 0; i < verts.length; i++) {
      vToks.push(igesReal(verts[i][0]), igesReal(verts[i][1]), igesReal(verts[i][2]));
    }
    const vListDE = addEntity(502, 1, "00010000", vToks);

    // 2. Deduplicated undirected edges -> Type 110 Line + Type 504 Edge List
    const edgeMap = new Map();
    const edgeToks = ["504", "0"]; // placeholder for edge count at index 1
    let edgeCount = 0;
    const getEdge = (u, v) => {
      const fwd = u < v;
      const a = fwd ? u : v;
      const b = fwd ? v : u;
      const key = `${a}|${b}`;
      let idx = edgeMap.get(key);
      if (!idx) {
        const pa = verts[a],
          pb = verts[b];
        const lineDE = addEntity(110, 0, "00010000", [
          "110",
          igesReal(pa[0]),
          igesReal(pa[1]),
          igesReal(pa[2]),
          igesReal(pb[0]),
          igesReal(pb[1]),
          igesReal(pb[2]),
        ]);
        edgeCount++;
        edgeToks.push(
          String(lineDE),
          String(vListDE),
          String(a + 1),
          String(vListDE),
          String(b + 1),
        );
        idx = edgeCount;
        edgeMap.set(key, idx);
      }
      return { idx, orient: fwd ? 1 : 0 };
    };

    // 3. Analytic Type 190 Plane Surfaces (with deduplicated Type 116 Points & Type 123 Directions)
    const ptDEMap = new Map();
    const getPtDE = (vi) => {
      let de = ptDEMap.get(vi);
      if (!de) {
        const p = verts[vi];
        de = addEntity(116, 0, "00010000", [
          "116",
          igesReal(p[0]),
          igesReal(p[1]),
          igesReal(p[2]),
          "0",
        ]);
        ptDEMap.set(vi, de);
      }
      return de;
    };
    const dirDEMap = new Map();
    const getDirDE = (dx, dy, dz) => {
      const k = `${dx.toFixed(6)},${dy.toFixed(6)},${dz.toFixed(6)}`;
      let de = dirDEMap.get(k);
      if (!de) {
        de = addEntity(123, 0, "00010000", [
          "123",
          igesReal(dx),
          igesReal(dy),
          igesReal(dz),
        ]);
        dirDEMap.set(k, de);
      }
      return de;
    };

    const faceInfos = [];
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      const pa = verts[a],
        pb = verts[b],
        pc = verts[c];
      const ux = pb[0] - pa[0],
        uy = pb[1] - pa[1],
        uz = pb[2] - pa[2];
      const vx = pc[0] - pa[0],
        vy = pc[1] - pa[1],
        vz = pc[2] - pa[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz);
      const uLen = Math.hypot(ux, uy, uz);
      if (nLen < 1e-10 || uLen < 1e-10) continue;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
      const surfDE = addEntity(190, 1, "00010000", [
        "190",
        String(getPtDE(a)),
        String(getDirDE(nx, ny, nz)),
        String(getDirDE(ux / uLen, uy / uLen, uz / uLen)),
      ]);
      faceInfos.push({
        surfDE,
        edges: [getEdge(a, b), getEdge(b, c), getEdge(c, a)],
      });
    }

    edgeToks[1] = String(edgeCount);
    const edgeListDE = addEntity(504, 1, "00010001", edgeToks);

    // 4. Type 508 Loops & Type 510 Faces -> Type 514 Shell -> Type 186 MSBO
    const shellToks = ["514", String(faceInfos.length)];
    for (let i = 0; i < faceInfos.length; i++) {
      const fi = faceInfos[i];
      const loopToks = ["508", "3"];
      for (let k = 0; k < 3; k++) {
        loopToks.push(
          "0",
          String(edgeListDE),
          String(fi.edges[k].idx),
          String(fi.edges[k].orient),
          "0",
        );
      }
      const loopDE = addEntity(508, 1, "00010000", loopToks);
      const faceDE = addEntity(510, 1, "00010000", [
        "510",
        String(fi.surfDE),
        "1",
        "1",
        String(loopDE),
      ]);
      shellToks.push(String(faceDE), "1");
    }

    if (body.isClosed) {
      const shellDE = addEntity(514, 1, "00010000", shellToks);
      addEntity(186, 0, "00000000", ["186", String(shellDE), "1", "0"], "SOLID");
    } else {
      addEntity(514, 2, "00000000", shellToks, "SHELL");
    }
  }

  for (let i = 0; i < dLines.length; i++) out.push(dLines[i]);
  for (let i = 0; i < pLines.length; i++) out.push(pLines[i]);
  const term = `S${String(1).padStart(7, "0")}G${String(gLines.length).padStart(7, "0")}D${String(dSeq).padStart(7, "0")}P${String(pSeq).padStart(7, "0")}`;
  out.push(padIgesLine(term, "T", 1));
  return out.join("\r\n") + "\r\n";
}
