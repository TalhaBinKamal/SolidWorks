// Reads a .SLDDRW or .DRWDOT file into sheets of lines, arcs, text and fills.
//
// SOLIDWORKS saves what it drew: the edges of each view (VBLists), where each
// view sits (Definition), and the notes, dimensions and sheet format
// (DisplayLists). It also saves a small picture of every sheet. The format is
// not documented, so each item is checked against that picture: only what the
// picture shows is placed on a sheet, and the reader counts what it left out.
// The record layouts follow notes from openswx (MIT, see public/licenses).
import { decodePng } from "./png.js";

const viewOf = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const finite = (...v) => v.every(Number.isFinite);

// Strings are stored as FF FE FF, a length byte and UTF-16.
function textAt(b, i, max = 254) {
  if (b[i] !== 0xff || b[i + 1] !== 0xfe || b[i + 2] !== 0xff) return null;
  const n = b[i + 3];
  if (!n || n > max || i + 4 + n * 2 > b.length) return null;
  let s = "";
  for (let k = 0; k < n; k++) s += String.fromCharCode(b[i + 4 + k * 2] | (b[i + 5 + k * 2] << 8));
  return s.includes("\0") ? null : s;
}

export function sheetNames(b) {
  const names = [];
  for (let i = 0; b && i + 4 < b.length; i++) {
    const s = textAt(b, i);
    if (s == null) continue;
    names.push(s);
    i += 3 + s.length * 2;
  }
  return names;
}

// A sheet record is its scale (two numbers), two bytes, height, width and 1.
// Sizes are in metres. Sheets come in order; a template can repeat its own.
export function sheetSizes(b) {
  const v = viewOf(b), found = [];
  const size = (x) => x >= 0.05 && x <= 5;
  const ratio = (x) => x >= 1e-3 && x <= 1e4;
  for (let i = 0; i + 35 <= b.length; i++) {
    if (b[i + 34] !== 1 || (b[i + 7] & 0x7f) < 0x3f || (b[i + 7] & 0x7f) > 0x40) continue;
    const num = v.getFloat64(i, true), den = v.getFloat64(i + 8, true);
    const h = v.getFloat64(i + 18, true), w = v.getFloat64(i + 26, true);
    if (!ratio(num) || !ratio(den) || !size(h) || !size(w)) continue;
    found.push({ w, h, scale: `${+num.toFixed(4)}:${+den.toFixed(4)}`, at: i });
  }
  return found;
}

// Turns a point on a sheet (metres, from the lower left) into a place in its
// saved picture, which keeps the sheet's shape and centres it.
function pictureCheck(pic, { w, h }) {
  // The paper has a colour of its own: the most common one.
  const levels = new Uint32Array(256);
  for (const g of pic.grey) levels[g]++;
  const ink = levels.indexOf(Math.max(...levels)) - 24;
  const k = Math.min(pic.w / w, pic.h / h);
  const ox = (pic.w - w * k) / 2, oy = (pic.h - h * k) / 2;
  const inked = (x, y) => {
    const px = Math.round(ox + x * k - 0.5), py = Math.round(oy + (h - y) * k - 0.5);
    for (let j = py - 1; j <= py + 1; j++)
      for (let i = px - 1; i <= px + 1; i++)
        if (i >= 0 && j >= 0 && i < pic.w && j < pic.h && pic.grey[j * pic.w + i] < ink) return true;
    return false;
  };
  // The share of a polyline that the picture shows.
  return (points) => {
    let seen = 0, all = 0;
    for (let n = 1; n < points.length; n++) {
      const [a, b] = [points[n - 1], points[n]];
      const steps = Math.min(200, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * k)));
      for (let s = 0; s <= steps; s++, all++)
        seen += inked(a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps);
    }
    return all ? seen / all : 0;
  };
}

const LINE = new Set([64, 72, 80]), ARC = new Set([112, 120, 128]), FILL = new Set([92, 104, 120]);
const TEXT = [74, 98, 114, 130, 138, 146], FONT = new Set([74, 82, 98]);
// Size without the pattern's name, and where that name is.
const PEN = [[26, 16], [42, 24], [46, 26], [58, 26]];

const SYMBOLS = {
  "MOD-DIAM": "⌀", "MOD-PM": "±", "MOD-DEG": "°", "HOLE-DEPTH": "↧", "HOLE-SPOT": "⌴", "HOLE-SINK": "⌵",
  "IGTOL-PARA": "∥", "IGTOL-PERP": "⟂", "IGTOL-POSI": "⌖", "IGTOL-FLAT": "⏥", "IGTOL-SYMMETRY": "⌯", "IGTOL-CONC": "◎",
  "IGTOL-CIRC": "○", "IGTOL-CYL": "⌭", "IGTOL-LPROF": "⌒", "IGTOL-SPROF": "⌓", "IGTOL-ANGULAR": "∠", "IGTOL-STRAIGHT": "⏤",
  "MOD-MC": "Ⓜ", "MOD-LC": "Ⓛ", "MOD-BOX": "□",
};
// Notes, dimensions, tables and the sheet format, in sheet coordinates.
export function drawnItems(b) {
  const v = viewOf(b), items = [];
  const f = (i) => v.getFloat64(i, true), u = (i) => v.getUint32(i, true);
  const on = (x) => Number.isFinite(x) && x >= -0.01 && x <= 5;
  let pen = { color: "", dash: "" }, font = null;
  const add = (item, ...key) => items.push({ ...item, color: pen.color, key: key.join() });
  for (let i = 0; i + 56 <= b.length; i++) {
    if (b[i + 5] || b[i + 6] || b[i + 7]) continue;
    const size = u(i), kind = b[i + 4];
    if (size > 6000) continue;
    if (kind === 4 && LINE.has(size)) {
      const [x1, y1, x2, y2] = [f(i + 8), f(i + 16), f(i + 32), f(i + 40)];
      if (![x1, y1, x2, y2].every(on) || Math.hypot(x2 - x1, y2 - y1) < 1e-7) continue;
      add({ kind: "line", dash: pen.dash, points: [[x1, y1], [x2, y2]] }, "l", x1, y1, x2, y2);
      i += 55;
    } else if ((kind === 2 || kind === 101) && ARC.has(size) && i + 108 <= b.length) {
      const [x1, y1, x2, y2, cx, cy, nz] = [8, 16, 32, 40, 56, 64, 96].map((o) => f(i + o));
      const r = Math.hypot(x1 - cx, y1 - cy);
      if (![x1, y1, x2, y2].every(on) || !finite(cx, cy, nz) || Math.abs(Math.abs(nz) - 1) > 1e-8 || r < 1e-6 || r > 5 || Math.abs(r - Math.hypot(x2 - cx, y2 - cy)) > Math.max(1e-7, r * 1e-5)) continue;
      const from = Math.atan2(y1 - cy, x1 - cx);
      let span = (Math.atan2(y2 - cy, x2 - cx) - from) * nz;
      while (span <= 1e-9) span += 2 * Math.PI;
      const n = Math.max(4, Math.ceil(span / 0.2));
      const points = Array.from({ length: n + 1 }, (_, s) => {
        const t = from + (nz * span * s) / n;
        return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
      });
      add({ kind: kind === 2 && u(i + 104) === 1 ? "fill" : "arc", dash: pen.dash, points, cx, cy, r, full: span > 2 * Math.PI - 1e-6 }, "a", x1, y1, x2, y2, cx, cy);
      i += 103;
    } else if (kind === 6 && FILL.has(size) && i + 88 <= b.length && u(i + 8) === 1 && u(i + 12) === 3) {
      const points = [16, 40, 64].map((o) => [f(i + o), f(i + o + 8)]);
      if (!points.flat().every(on)) continue;
      add({ kind: "fill", points }, "t", ...points.flat());
      i += 87;
    } else if (kind === 10 && FONT.has(size - 2 * b[i + 43])) {
      const family = textAt(b, i + 40, 127);
      let height = f(i + 8);
      if (height === -1) height = (u(i + 16) * 0.0254 * 0.75) / 72;
      if (!family || !(height > 1e-4 && height < 0.3)) continue;
      const flags = u(i + 36);
      font = { height, family, bold: !!(flags & 8), italic: !!(flags & 1), at: i };
      i += 53;
    } else if (kind === 18 && TEXT.some((n) => size === n + 10 * b[i + 51])) {
      const value = textAt(b, i + 48);
      const [x, y, turn] = [f(i + 8), f(i + 16), f(i + 36)];
      if (value == null || !on(x) || !on(y) || !finite(turn) || Math.abs(turn) > 6.4) continue;
      // After the characters comes the width of each one, as drawn.
      const tail = i + 52 + value.length * 2;
      let width = 0;
      if (tail + 6 + value.length * 4 <= b.length && u(tail + 2) === value.length)
        for (let c = 0; c < value.length; c++) width += v.getFloat32(tail + 6 + c * 4, true);
      const style = font && i - font.at < 2000 ? font : { height: 0.0025, family: "Century Gothic" };
      const { at, ...rest } = style;
      if (value.trim()) add({ kind: "text", ...rest, value, x, y, turn, width: width > 0 && width < 2 ? width : 0 }, "s", value, x, y, turn);
      i = tail - 1;
    } else if (kind === 7 && size === 130 + 6 * b[i + 59]) {
      // Releases up to about 2004 keep all lines of a text together, placed by
      // the top left corner (0), the lower left corner (1) or the top centre (5).
      const value = textAt(b, i + 56), [x, y] = [f(i + 8), f(i + 16)], corner = u(i + 48);
      if (value == null || !font || !on(x) || !on(y) || ![0, 1, 5].includes(corner)) continue;
      const { at, ...rest } = font, lines = value.replaceAll("\r", "").trimEnd().split("\n"), step = rest.height * (4 / 3);
      lines.forEach((line, n) => {
        const text = line.replace(/<([A-Z0-9]+-[A-Z0-9_-]+)>/g, (all, name) => SYMBOLS[name] || all);
        const down = (n + 1 - (corner === 1 ? lines.length : 0)) * step;
        if (text.trim()) add({ kind: "text", ...rest, value: text, x: x - (corner === 5 ? text.length * rest.height * 0.4 : 0), y: y - down, turn: 0, width: 0 }, "o", text, x, y, n);
      });
      i += 59 + value.length * 2;
    } else if (kind === 19) {
      // A symbol inside a text, by library and name. Some releases store its
      // lines right after it, which are then read like any others.
      const at = [i + 52, i + 48].find((o) => textAt(b, o, 40) != null);
      if (at == null) continue;
      const library = textAt(b, at, 40), next = at + 4 + library.length * 2, name = textAt(b, next, 40);
      if (name == null) continue;
      const end = next + 4 + name.length * 2;
      const drawn = end + 12 <= b.length && ((LINE.has(u(end + 4)) && u(end + 8) === 4) || (ARC.has(u(end + 4)) && [2, 101].includes(u(end + 8))));
      const [x, y, turn, tall] = [f(i + 8), f(i + 16), f(at - 16), f(at - 8)];
      if (!drawn && on(x) && on(y) && finite(turn) && Math.abs(turn) < 6.4 && tall > 1e-5 && tall < 1)
        add({ kind: "text", height: tall / 1.35, family: "Arial Unicode MS", value: SYMBOLS[library + "-" + name] || `<${library}-${name}>`, x, y, turn, width: 0 }, "y", library, name, x, y);
      i = end - 1;
    } else if (kind === 12) {
      const layout = PEN.find(([n, at]) => size === n + 2 * b[i + at + 3] && textAt(b, i + at, 127) != null);
      if (!layout) continue;
      const name = textAt(b, i + layout[1], 127).toUpperCase();
      const color = "#" + [8, 9, 10].map((o) => b[i + o].toString(16).padStart(2, "0")).join("");
      pen = { color: color === "#000000" ? "" : color, dash: /HIDDEN|DASH/.test(name) ? "hidden" : /CENT|CHAIN|PHANTOM|STITCH/.test(name) ? "centre" : "" };
      i += layout[1] - 1;
    }
  }
  return items;
}

const unitMatrix = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function rotationAt(v, i) {
  const m = Array.from({ length: 9 }, (_, k) => v.getFloat64(i + k * 8, true));
  if (!finite(...m)) return null;
  for (let a = 0; a < 3; a++)
    for (let c = a; c < 3; c++) {
      const dot = m[a * 3] * m[c * 3] + m[a * 3 + 1] * m[c * 3 + 1] + m[a * 3 + 2] * m[c * 3 + 2];
      if (Math.abs(dot - (a === c)) > 1e-8) return null;
    }
  return m;
}
// The transform from model to sheet stands in front of a view's bounds.
function transformBefore(b, v, at) {
  const ok = (m, i) => {
    const [x, y, z, scale] = [0, 8, 16, 24].map((o) => v.getFloat64(i + o, true));
    return m && finite(x, y, z) && scale >= 1e-4 && scale <= 1e4 ? { m, move: [x, y], scale } : null;
  };
  if (at >= 112) {
    for (const back of [112, 106, 107, 108, 109, 110, 111]) {
      const m = at >= back && rotationAt(v, at - back), found = m && ok(m, at - back + 72);
      if (found && back === 112) return found;
    }
  }
  for (let turned = 0; turned <= 3; turned++) {
    let i = at - 102 - turned * 72, first = null, good = i >= 0;
    for (let t = 0; good && t < 3; t++) {
      const flag = b[i++];
      if (flag > 1 || i + (flag ? 105 : 33) > at) { good = false; break; }
      const m = flag ? rotationAt(v, i) : unitMatrix;
      i += flag ? 72 : 0;
      const here = ok(m, i);
      if (!here || b[i + 32]) good = false;
      first ||= here;
      i += 33;
    }
    if (good && i === at) return first;
  }
  return null;
}
// Each view: its bounds on the sheet, the inner bounds of its edges, a point.
export function viewPlacements(b) {
  const v = viewOf(b), found = [];
  for (let i = 112; i + 88 <= b.length; i++) {
    const high = b[i + 23] & 0x7f;
    if (high !== 0x3f && high !== 0x40) continue;
    const r = Array.from({ length: 8 }, (_, k) => v.getFloat64(i + k * 8, true));
    if (!finite(...r) || r.some((x) => Math.abs(x) > 6) || !(r[0] < r[2] && r[1] < r[3] && r[4] < r[6] && r[5] < r[7])) continue;
    const inset = [r[4] - r[0], r[5] - r[1], r[2] - r[6], r[3] - r[7]];
    if (!inset.every((x) => x === 0) && !inset.every((x) => x >= 1e-4 && x <= 1.2)) continue;
    const place = transformBefore(b, v, i);
    if (place) found.push({ ...place, outer: r.slice(0, 4), inner: r.slice(4), at: i });
  }
  return found;
}

// The edges of a view come in five lists, which tell the visible ones from
// those behind a face: outlines of round faces, edges, and the hatch.
const LISTS = [null, "hidden", null, "hidden", "hatch"];
// What follows a record in releases up to 2023: wide numbers, bytes, bytes of
// an optional box, closing bytes, bytes of an optional end, short style.
const OLD_LISTS = [
  [false, 0, 0, 0, 0, true], [false, 0, 0, 0, 0], [false, 4, 0, 0, 0], [false, 8, 0, 0, 0],
  [false, 28, 0, 0, 0], [true, 32, 100, 0, 8], [true, 28, 82, 36, 0], [true, 28, 83, 36, 0],
];
// The edges SOLIDWORKS saved for each view, in model coordinates.
export function viewEdges(b) {
  const v = viewOf(b), starts = [];
  const f = (i) => v.getFloat64(i, true), u = (i) => v.getUint32(i, true);
  const header = (i) => {
    if (i + 42 > b.length) return false;
    const norm = f(i) ** 2 + f(i + 8) ** 2 + f(i + 16) ** 2, scale = f(i + 32);
    return Math.abs(norm - 1) < 1e-8 && scale > 1e-6 && scale < 1e6;
  };
  const name = "uiViewBucket_c";
  let first = -1;
  for (let i = 0; i + name.length < Math.min(b.length, 4096) && first < 0; i++)
    if ([...name].every((c, k) => b[i + k] === c.charCodeAt(0))) first = i + name.length;
  if (first < 0 || !header(first)) return [];
  starts.push(first);
  // Later views carry a class number instead of the name, mostly 0x8001.
  let token = [1, 0x80];
  const repeated = (i) => b[i] === token[0] && b[i + 1] === token[1] && header(i + 2);
  const marked = [];
  for (let i = first + 42; i + 44 <= b.length; i++)
    if (b[i + 1] >= 0x80 && b[i + 42] === 25 && !b[i + 43] && header(i + 2)) marked.push([b[i], b[i + 1]]);
  if (marked.length && !marked.some((t) => t[0] === 1 && t[1] === 0x80)) token = marked[0];
  for (let i = first; i + 44 <= b.length; i++) if (repeated(i)) starts.push(i + 2);
  return starts.map((start, n) => {
    const end = n + 1 < starts.length ? starts[n + 1] - 2 : b.length;
    const modern = [], current = [], seen = new Set();
    const keep = (list, points, type) => {
      const key = points.flat().map((x) => Math.round(x * 1e8)).join();
      if (!seen.has(key)) list.push({ points, type });
      seen.add(key);
    };
    const read = (at, count, wide) => {
      const points = [];
      for (let p = 0; p < count; p++) {
        const q = [0, 1, 2].map((k) => (wide ? f(at + (p * 3 + k) * 8) : v.getFloat32(at + (p * 3 + k) * 4, true)));
        if (!q.every((x) => Math.abs(x) < 1e6)) return null;
        points.push(q);
      }
      return points;
    };
    for (let i = start + 42; i + 8 <= end; i++) {
      const type = b[i];
      if (b[i + 1] !== 3 || b[i + 2] || b[i + 3] || ![1, 3, 0x11, 0x13, 0x21, 0x23, 0x31, 0x33, 0x41].includes(type)) continue;
      const count = u(i + 4);
      if (count < 2 || count > 1e5 || count * 24 > end - i - 8) continue;
      const points = read(i + 8, count, true);
      if (!points) continue;
      // Bits of the type: 2 tangent, 16 outline of a round face, 32 shown.
      const hatch = type === 1 && count === 2 && u(i - 8) === 0xffffffff;
      if (hatch || type !== 0x41) modern.push({ points, hatch, round: !!(type & 16), shown: !!(type & 32), type: type & 2 ? "tangent" : "edge", at: i });
      i += 7 + count * 24;
    }
    // Older releases use another record: component, tangent flag, point count,
    // points, then the exact curve and a style. Returns where it ends.
    const record = (i, wide, short) => {
      if (i + 33 > end || u(i) > 0xffff || u(i + 4) > 1) return null;
      const step = wide ? 24 : 12, count = u(i + 8);
      if (count < 2 || count > (end - i - 12) / step) return null;
      const curve = i + 12 + count * step;
      if (curve + 9 > end || b[curve] || u(curve + 1) > 255) return null;
      const values = u(curve + 5);
      if (values > 4096) return null;
      const tail = curve + 9 + (values ? values * 8 + 4 : 0);
      if (tail + (short ? 4 : 12) > end || (!short && (u(tail + 4) || u(tail + 8) !== 0xffffffff))) return null;
      const points = read(i + 12, count, wide);
      return points && { points, type: b[i + 4] ? "tangent" : "edge", end: tail + (short ? 4 : 12) };
    };
    // They come as five lists, which tell visible edges from hidden ones.
    const sorted = ([wide, gap, box, rest, flag, short]) => {
      const list = [];
      seen.clear();
      let i = start + 48;
      const set = () => (i += 4) <= end && u(i - 4) <= 1 ? u(i - 4) : null;
      for (const kind of LISTS) {
        if (i + 4 > end) return [];
        let n = u(i);
        for (i += 4; n--; ) {
          const edge = record(i + 4, wide, short);
          if (!edge) return [];
          i = edge.end + gap;
          for (const bytes of [box, flag]) {
            if (!bytes) continue;
            const on = set();
            if (on === null) return [];
            i += on * bytes;
          }
          if ((i += rest) > end) return [];
          keep(list, edge.points, kind || edge.type);
        }
      }
      return list;
    };
    const scanned = (wide) => {
      const list = [];
      seen.clear();
      for (let i = start + 42; i + 33 <= end; i++) {
        if (b[i + 2] || b[i + 3] || b[i + 4] > 1 || b[i + 5]) continue;
        const edge = record(i, wide);
        if (!edge) continue;
        keep(list, edge.points, edge.type);
        i = edge.end - 1;
      }
      return list;
    };
    // Each list opens with its number of records, 12 bytes before the first.
    const groups = [];
    for (let n = 0; n < modern.length; ) {
      const length = u(modern[n].at - 12), group = modern.slice(n, n + length);
      if (!length || group.length < length) { groups.length = 0; break; }
      groups.push(group);
      n += length;
    }
    let list = groups.length ? Math.min(3, (groups[0][0].at - 12 - (start + 48)) / 4) : 0;
    groups.forEach((group, n) => {
      if (!group[0].round && list < 2) list = 2;
      if (group[0].hatch) list = 4;
      for (const e of group) if (LISTS[list]) e.type = LISTS[list];
      if (n + 1 < groups.length) list++;
    });
    const wanted = modern.some((e) => e.shown) ? modern.filter((e) => e.shown || e.hatch) : modern;
    for (const e of wanted) keep(current, e.points, e.hatch ? "hatch" : e.type);
    const lists = [current, ...OLD_LISTS.map(sorted), scanned(true), scanned(false)];
    return { start, end, direction: [f(start), f(start + 8), f(start + 16)], scale: 1 / f(start + 32), edges: lists.reduce((p, q) => (q.length > p.length ? q : p)) };
  });
}

// Where an edge of the model lands on the sheet.
const onSheet = ({ m, move, scale }) => ([x, y, z]) => [
  scale * (m[0] * x + m[3] * y + m[6] * z) + move[0],
  scale * (m[1] * x + m[4] * y + m[7] * z) + move[1],
];

// Flat patterns keep their turn apart from the placement, so the matrices just
// before it are also tried. Each must then fill the view's bounds exactly.
function turnsBefore(b, v, at) {
  const list = [];
  for (let i = Math.max(0, at - 700); i <= at - 72; i++) {
    if (b[i + 7] === 0 && b[i + 6] !== 0) continue;
    const m = rotationAt(v, i);
    if (!m) continue;
    list.push(m, [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
    i += 71;
  }
  return list;
}

// Pairs every placement with the saved edges that face its way and fill its
// bounds. A view without such a pair is not guessed.
function placedViews(definition, buckets, placements, believable) {
  const v = viewOf(definition), pairs = [];
  placements.forEach((place, p) => {
    const [x1, y1, x2, y2] = place.inner, reach = Math.max(x2 - x1, y2 - y1);
    const tried = [place.m, ...turnsBefore(definition, v, place.at)];
    buckets.forEach((bucket, n) => {
      if (!bucket.edges.length) return;
      tried.forEach((m, turn) => {
        if (Math.hypot(...[0, 1, 2].map((k) => m[6 + k] - bucket.direction[k])) > 1e-6) return;
        const project = onSheet({ ...place, m });
        const edges = bucket.edges.map((e) => ({ type: e.type, points: e.points.map(project) }));
        let [a, c, d, g] = [Infinity, Infinity, -Infinity, -Infinity], out = 0;
        for (const { points } of edges) {
          let inside = true;
          for (const [x, y] of points) {
            [a, c, d, g] = [Math.min(a, x), Math.min(c, y), Math.max(d, x), Math.max(g, y)];
            inside &&= x > place.outer[0] - 1e-5 && y > place.outer[1] - 1e-5 && x < place.outer[2] + 1e-5 && y < place.outer[3] + 1e-5;
          }
          out += !inside;
        }
        if (out > edges.length * 0.02) return;
        const off = Math.abs(a - x1) + Math.abs(c - y1) + Math.abs(d - x2) + Math.abs(g - y2);
        // Edges kept from before a change of scale, or turned apart, need a
        // closer fit than those that agree in every number.
        const same = !turn && Math.abs(bucket.scale / place.scale - 1) < 1e-6;
        if (!same && off > (turn ? 0.02 : 0.35) * reach) return;
        pairs.push({ p, n, off: off + (same ? 0 : reach), edges });
      });
    });
  });
  const views = placements.map((place) => ({ place, edges: [] })), used = new Set();
  for (const { p, n, off, edges } of pairs.sort((a, b) => a.off - b.off)) {
    if (used.has(n) || views[p].edges.length || !believable(placements[p], edges)) continue;
    used.add(n);
    Object.assign(views[p], { edges, off });
  }
  return views;
}

// 0 wireframe, 1 hidden lines visible, 2 hidden lines removed, 3 shaded.
function displayMode(b, at) {
  const end = [2, 0, 0, 0, 0, 0, 255, 255, 255, 255];
  for (let i = at + 88; i < Math.min(b.length - 18, at + 1112); i++)
    if (b[i] <= 3 && !b[i + 1] && b[i + 2] <= 1 && !b[i + 3] && b[i + 6] <= 1 && !b[i + 7] && end.every((x, k) => b[i + 8 + k] === x)) return b[i];
  return null;
}

const SEEN = 0.85;
const mm = (v) => Math.round(v * 1e6) / 1e3;

// Sheets made from one template have the same title block, stored once for each
// sheet in their order. The repeats show where each of them begins and ends.
function titleBlocks(items, count) {
  const places = new Map(), fixed = [];
  items.forEach((item, i) => places.set(item.key, [...(places.get(item.key) || []), i]));
  const repeats = [...places.values()].filter((list) => list.length === count);
  if (repeats.length < 8) return fixed;
  const blocks = Array.from({ length: count }, (_, n) => repeats.reduce(([a, z], list) => [Math.min(a, list[n]), Math.max(z, list[n])], [Infinity, -1]));
  if (blocks.some(([a], n) => n && a <= blocks[n - 1][1])) return fixed;
  blocks.forEach(([a, z], n) => { for (let i = a; i <= z; i++) fixed[i] = n; });
  return fixed;
}
// Notes and lines carry no sheet number, but each sheet's stand together.
// Finds the run of sheets that fits the saved pictures with the fewest changes.
function sections(items, sheets, shown) {
  const CHANGE = 12, from = [], fixed = titleBlocks(items, sheets.length);
  let cost = sheets.map(() => 0);
  for (const [i, item] of items.entries()) {
    const best = cost.indexOf(Math.min(...cost)), step = [];
    cost = sheets.map((s, n) => {
      const change = cost[best] + CHANGE < cost[n];
      step.push(change ? best : n);
      return (change ? cost[best] + CHANGE : cost[n]) + (fixed[i] == null ? !shown(s, item) : fixed[i] === n ? 0 : 1000);
    });
    from.push(step);
  }
  const owners = new Array(items.length);
  let at = cost.indexOf(Math.min(...cost));
  for (let n = items.length - 1; n >= 0; n--) {
    owners[n] = at;
    at = from[n][at];
  }
  return owners;
}

// streams → { sheets: [{ name, w, h, scale, views, items, picture }], leftOut }
export function readDrawing(streams) {
  const get = (name) => streams.find((s) => s.name === name)?.read();
  const definition = get("Contents/Definition"), lists = get("Contents/DisplayLists"), edges = get("Contents/VBLists");
  const names = sheetNames(get("SheetPreviews/SheetNames"));
  const pictures = streams
    .map((s) => ({ s, n: +(/^Images\/Sheet_(\d+)$/.exec(s.name)?.[1] ?? NaN) }))
    .filter((p) => p.n >= 0)
    .sort((p, q) => p.n - q.n)
    .map((p) => p.s.read());
  if (!definition) return null;
  const sizes = sheetSizes(definition);
  // Without names and pictures, only a single sheet is certain.
  const count = Math.max(names.length, pictures.length) || (sizes.length === 1 || sizes.length === 2 ? 1 : 0);
  if (!count) return null;
  // Each sheet's size is stored twice, for its default format and for itself.
  const per = sizes.length % count ? 0 : sizes.length / count;
  const items = lists ? drawnItems(lists) : [];
  const sheets = Array.from({ length: count }, (_, n) => {
    const size = per ? sizes[n * per + per - 1] : count === 1 && sizes.length ? sizes.at(-1) : null;
    const pic = pictures[n] && decodePng(pictures[n]);
    return { name: names[n] || "Sheet" + (n + 1), ...(size || { w: 0.42, h: 0.297, scale: "1:1", unsized: true }), png: pic && pictures[n], shape: pic && pic.w / pic.h, share: size && pic && pictureCheck(pic, size), views: [], items: [], undrawn: 0 };
  });
  const shown = (s, item) => !!s.share && (item.kind === "text" ? s.share(textBox(item)) >= 0.5 : s.share(item.points) >= SEEN);
  const inside = (s, points) => points.every(([x, y]) => x >= -1e-4 && y >= -1e-4 && x <= s.w + 1e-4 && y <= s.h + 1e-4);
  const owners = count === 1 ? items.map(() => 0) : sections(items, sheets, shown);
  let leftOut = 0;
  for (const s of sheets) Object.assign(s, { seen: 0, drawn: 0, keys: new Set() });
  items.forEach((item, n) => {
    const s = sheets[owners[n]];
    if (s.keys.has(item.key)) return;
    s.keys.add(item.key);
    if (!inside(s, item.kind === "text" ? [[item.x, item.y]] : item.points)) return leftOut++;
    s.items.push(item);
    if (item.kind === "text") return;
    s.drawn++;
    s.seen += shown(s, item);
  });
  // SOLIDWORKS can save a picture that is out of date, or has no views yet.
  for (const s of sheets) s.live = s.seen > s.drawn * 0.6;
  // Views off the paper are the view palette's, not part of any sheet.
  const [W, H] = ["w", "h"].map((k) => Math.max(...sheets.map((s) => s[k])));
  const placements = viewPlacements(definition).filter(({ inner: [x1, y1, x2, y2] }) => x2 > 0 && y2 > 0 && x1 < W && y1 < H);
  // A sheet's views stand between its two size records.
  const sheetOf = (place) => {
    if (count === 1) return 0;
    const before = sizes.filter((size) => size.at < place.at).length;
    return per > 1 && before % per ? Math.floor(before / per) : -1;
  };
  // How much of a view its sheet's picture shows, leaving out dashed and thin
  // lines. An up-to-date picture that lacks them proves a pair wrong.
  const look = (place, edges) => {
    const solid = edges.filter((e) => e.type === "edge"), s = sheets[sheetOf(place)];
    return s?.share && solid.length ? solid.filter((e) => s.share(e.points) >= SEEN).length / solid.length : 0;
  };
  const views = placedViews(definition, edges ? viewEdges(edges) : [], placements, (place, edges) => !sheets[sheetOf(place)]?.live || look(place, edges) >= SEEN);
  for (const view of views) Object.assign(view, { mode: displayMode(definition, view.place.at), share: look(view.place, view.edges), sheet: sheetOf(view.place) });
  const unplaced = views.filter((v) => v.sheet < 0).length;
  return { sheets, views, leftOut, unplaced };
}

const dataUrl = (b) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return "data:image/png;base64," + btoa(s);
};
// Neighbouring segments of a polyline, on a sheet measured from its top left.
function segments(edges, { h }, [ox, oy]) {
  return edges.flatMap(({ points }) =>
    points.slice(1).map((q, n) => [mm(points[n][0]) - ox, mm(h - points[n][1]) - oy, mm(q[0]) - ox, mm(h - q[1]) - oy].map((x) => +x.toFixed(3))),
  );
}
// Closed round edges, so that they can be dimensioned by their diameter.
function circlesOf(edges, { h }, [ox, oy]) {
  const found = [];
  for (const { points } of edges) {
    const open = points.slice(1), [a, z] = [points[0], points.at(-1)];
    if (open.length < 8 || Math.hypot(a[0] - z[0], a[1] - z[1]) > 1e-7) continue;
    const [x, y] = [0, 1].map((k) => open.reduce((sum, p) => sum + p[k], 0) / open.length);
    const r = Math.hypot(a[0] - x, a[1] - y);
    if (r > 1e-5 && open.every((p) => Math.abs(Math.hypot(p[0] - x, p[1] - y) - r) < r * 1e-3)) found.push({ x: mm(x) - ox, y: mm(h - y) - oy, r: mm(r) });
  }
  return found;
}
// A sheet's drawing in the app's own form, and what it could not show.
function sheetDrawing(sheet, views, number) {
  const entities = [], lost = { pictured: 0, missing: 0 }, { h, w } = sheet;
  for (const [n, view] of views.entries()) {
    const [x1, y1, x2, y2] = view.place.inner;
    const box = { type: "Model View", name: `Drawing View${number + n}`, x: mm(x1), y: mm(h - y2), w: mm(x2 - x1), h: mm(y2 - y1), c: [mm(x2 - x1) / 2, mm(y2 - y1) / 2], saved: true, scaleValue: view.place.scale };
    const edges = view.edges.filter((e) => e.type !== "hidden" || view.mode === 1 || view.mode === 0);
    if (edges.length) {
      const of = (...types) => segments(edges.filter((e) => types.includes(e.type)), sheet, [box.x, box.y]);
      entities.push({ ...box, lines: of("edge"), hidden: of("hidden"), thin: of("tangent", "hatch"), circles: circlesOf(edges.filter((e) => e.type === "edge"), sheet, [box.x, box.y]) });
    } else if (sheet.live && sheet.png) {
      lost.pictured++;
      entities.push({ ...box, img: dataUrl(sheet.png), crop: [w, h].map(mm), shape: sheet.shape, from: [box.x, box.y], note: "Low-resolution picture from the file" });
    } else {
      lost.missing++;
      entities.push({ ...box, lines: [], hidden: [], circles: [], error: "This view's lines are not saved in the file." });
    }
  }
  const strokes = new Map(), fills = [];
  for (const item of sheet.items) {
    if (item.kind === "text") {
      const { value, x, y, turn, height, width, family, bold, italic, color } = item;
      // Letters are about 1.35 times as tall as their capitals.
      entities.push({ type: "Note", text: value, x: mm(x), y: mm(h - y), fontSize: +(mm(height) * 1.35).toFixed(3), font: family, saved: true, ...(turn && { turn: +((-turn * 180) / Math.PI).toFixed(3) }), ...(width && { wide: mm(width) }), ...(bold && { bold }), ...(italic && { italic }), ...(color && { color }) });
      continue;
    }
    const d = "M" + item.points.map(([x, y]) => `${mm(x)} ${mm(h - y)}`).join("L");
    if (item.kind === "fill") fills.push({ d: d + "Z", color: item.color });
    else {
      const key = item.color + "|" + (item.dash || "");
      strokes.set(key, (strokes.get(key) || "") + d);
    }
  }
  const art = [...strokes].map(([key, d]) => ({ d, color: key.split("|")[0], dash: key.split("|")[1] }));
  if (art.length || fills.length) entities.unshift({ type: "Saved Linework", strokes: art, fills });
  return { drawing: { name: sheet.name, format: "Saved", size: { w: mm(w), h: mm(h) }, ownFormat: true, scale: sheet.scale, showGrid: false, entities, nextBalloon: 1, nextDatum: 0, nextSection: 0 }, lost };
}

// The app's drawing for a file's streams, or null if it holds no sheets.
export function drawingFrom(streams) {
  const read = readDrawing(streams);
  if (!read) return null;
  let number = 1, pictured = 0, missing = 0;
  const list = read.sheets.map((sheet, n) => {
    const views = read.views.filter((v) => v.sheet === n);
    const { drawing, lost } = sheetDrawing(sheet, views, number);
    number += views.length;
    pictured += lost.pictured;
    missing += lost.missing;
    return drawing;
  });
  const [first, ...rest] = list;
  const drawing = rest.length ? { ...first, sheets: [null, ...rest], active: 0 } : first;
  const unsized = read.sheets.filter((s) => s.unsized).map((s) => s.name);
  const empty = read.sheets.filter((s) => !s.items.length && !read.views.some((v) => read.sheets[v.sheet] === s)).map((s) => s.name);
  return { drawing, views: read.views.length, sheets: list.length, pictured, missing, unsized, empty, unplaced: read.unplaced };
}
function textBox({ x, y, turn, height, width, value }) {
  const w = width || value.length * height * 0.8, [c, s] = [Math.cos(turn), Math.sin(turn)], up = height / 2;
  return [[x - s * up, y + c * up], [x + c * w - s * up, y + s * w + c * up]];
}
