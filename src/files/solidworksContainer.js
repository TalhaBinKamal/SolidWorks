// Reads the named streams of a .SLDPRT, .SLDASM, .SLDDRW or template file.
// Releases up to 2014 are OLE2 compound files. Releases from 2015 on use a
// ZIP-like record per stream, with the name's bytes rotated.
import CFB from "cfb";
import { inflateSync, unzlibSync } from "three/addons/libs/fflate.module.js";

const MAX_BYTES = 512 * 1024 * 1024;
const MARKER = [0x14, 0, 6, 0, 8, 0];
// Precedes every chunked block: display lists of 2014 and older, and bodies.
const FRAME = [
  0x23, 0x1d, 0xd5, 0x71, 0xda, 0x81, 0x48, 0xa2, 0xa8, 0x58, 0x98, 0xb2, 0x1b,
  0x89, 0xef, 0x99,
];
const u32 = (b, i) =>
  (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const at = (b, i, pattern) => pattern.every((v, k) => b[i + k] === v);
const find = (b, pattern, from) => {
  for (let i = b.indexOf(pattern[0], from); i >= 0; i = b.indexOf(pattern[0], i + 1))
    if (at(b, i, pattern)) return i;
  return -1;
};

export const isOle = (b) => at(b, 0, [0xd0, 0xcf, 0x11, 0xe0]);

function join(parts) {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let n = 0;
  for (const part of parts) {
    out.set(part, n);
    n += part.length;
  }
  return out;
}

// A framed block: 16-byte tag, then chunks of inflated size, compressed size
// and zlib data. Returns null for a damaged block, never half of one.
function unframe(b, start) {
  const parts = [];
  let i = start + FRAME.length,
    total = 0;
  while (i + 8 <= b.length) {
    const size = u32(b, i),
      packed = u32(b, i + 4);
    if (!size || !packed || i + 8 + packed > b.length) break;
    if ((total += size) > MAX_BYTES) return null;
    try {
      const data = unzlibSync(b.subarray(i + 8, i + 8 + packed), {
        out: new Uint8Array(size),
      });
      if (data.length !== size) return null;
      parts.push(data);
    } catch {
      return null;
    }
    i += 8 + packed;
  }
  return parts.length ? { data: join(parts), end: i } : null;
}

// Every framed block in a stream, in file order. wanted(offset) can skip one.
export function framedBlocks(b, wanted = () => true) {
  const blocks = [];
  for (let i = find(b, FRAME, 0); i >= 0; i = find(b, FRAME, i)) {
    const block = unframe(b, i);
    if (block && wanted(i)) blocks.push(block.data);
    i = block?.end ?? i + FRAME.length;
  }
  return blocks;
}

// PKWARE DCL "implode", used by releases up to about 2008. The code tables are
// the fixed ones of the format, as (repeat << 4 | length) runs.
const runs = (list) => {
  const lengths = [];
  for (const v of list) for (let k = (v >> 4) + 1; k--; ) lengths.push(v & 15);
  const count = new Array(14).fill(0);
  for (const n of lengths) count[n]++;
  const offsets = [0, 0];
  for (let n = 1; n < 13; n++) offsets[n + 1] = offsets[n] + count[n];
  const symbols = [];
  lengths.forEach((n, s) => n && (symbols[offsets[n]++] = s));
  return { count, symbols };
};
const LITERALS = runs([
  11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7,
  6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5, 7, 24, 6,
  11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12, 8, 12, 5, 38, 5,
  38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253, 253, 252,
  252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173,
]);
const LENGTHS = runs([2, 35, 36, 53, 38, 23]);
const DISTANCES = runs([2, 20, 53, 230, 247, 151, 248]);
const LENGTH_BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];

export function explode(b) {
  if (b[0] > 1 || b[1] < 4 || b[1] > 6) return null;
  const out = [];
  let pos = 2,
    held = 0,
    left = 0;
  const bit = () => {
    if (!left) {
      if (pos >= b.length) throw Error();
      held = b[pos++];
      left = 8;
    }
    const v = held & 1;
    held >>= 1;
    left--;
    return v;
  };
  const bits = (n) => {
    let v = 0;
    for (let k = 0; k < n; k++) v |= bit() << k;
    return v;
  };
  const symbol = ({ count, symbols }) => {
    let code = 0,
      first = 0,
      index = 0;
    for (let n = 1; n <= 13; n++) {
      code |= bit() ^ 1;
      if (code < first + count[n]) return symbols[index + code - first];
      index += count[n];
      first = (first + count[n]) << 1;
      code <<= 1;
    }
    throw Error();
  };
  try {
    for (;;) {
      if (!bit()) {
        out.push(b[0] ? symbol(LITERALS) : bits(8));
        continue;
      }
      const s = symbol(LENGTHS);
      const length = LENGTH_BASE[s] + bits(LENGTH_EXTRA[s]);
      if (length === 519) return Uint8Array.from(out);
      const low = length === 2 ? 2 : b[1];
      const distance = (symbol(DISTANCES) << low) + bits(low) + 1;
      if (distance > out.length || out.length > MAX_BYTES / 8) return null;
      for (let k = 0; k < length; k++) out.push(out[out.length - distance]);
    }
  } catch {
    return null;
  }
}

function oleStreams(bytes) {
  const compound = CFB.read(bytes, { type: "array" });
  const streams = [];
  compound.FileIndex.forEach((entry, i) => {
    if (entry.type !== 2 || !entry.content?.length) return;
    const path = compound.FullPaths[i].replace(/^[^/]+\//, "");
    const name = path.replace(/__(ZLB|Zip)$/i, "");
    const raw = new Uint8Array(entry.content);
    streams.push({
      name,
      read() {
        if (path === name) return raw;
        if (/zlb$/i.test(path)) return unframe(raw, 0)?.data ?? null;
        return explode(raw) ?? (raw.length > 4 ? explode(raw.subarray(4)) : null);
      },
    });
  });
  return streams;
}

function modernStreams(bytes) {
  const streams = new Map();
  const turn = bytes[7] & 7;
  const text = new TextDecoder();
  for (let i = find(bytes, MARKER, 4); i >= 0; i = find(bytes, MARKER, i)) {
    const head = i - 4;
    const packed = u32(bytes, head + 18),
      size = u32(bytes, head + 22),
      length = u32(bytes, head + 26);
    const start = head + 30 + length;
    i++;
    if (!length || length > 1024 || !packed || !size || size > MAX_BYTES) continue;
    if (start + packed > bytes.length) continue;
    const name = bytes.slice(head + 30, start);
    for (let k = 0; k < name.length; k++)
      name[k] = (name[k] << turn) | (name[k] >> (8 - turn));
    if (name.some((c) => c < 32)) continue;
    let data;
    const read = () => {
      if (data !== undefined) return data;
      try {
        data = inflateSync(bytes.subarray(start, start + packed), {
          out: new Uint8Array(size),
        });
        if (data.length !== size) data = null;
      } catch {
        data = null;
      }
      return data;
    };
    // Filler records imitate real ones. Only real ones inflate to their size.
    const key = text.decode(name);
    if (streams.get(key)?.read()) continue;
    streams.set(key, { name: key, read });
  }
  return [...streams.values()];
}

// [{ name, read() }]. read() unpacks on demand and returns null when damaged.
export function streamsOf(bytes) {
  try {
    return isOle(bytes) ? oleStreams(bytes) : modernStreams(bytes);
  } catch {
    return [];
  }
}
