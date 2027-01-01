// Decodes a non-interlaced 8-bit PNG to grey levels. Used in a worker and in
// Node, where the browser's own decoder is not available.
import { unzlibSync } from "three/addons/libs/fflate.module.js";

export function decodePng(b) {
  const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (u32(0) !== 0x89504e47) return null;
  let w, h, depth, type, palette;
  const data = [];
  for (let i = 8; i + 8 <= b.length; ) {
    const n = u32(i), name = String.fromCharCode(...b.subarray(i + 4, i + 8)), at = i + 8;
    if (name === "IHDR") {
      [w, h, depth, type] = [u32(at), u32(at + 4), b[at + 8], b[at + 9]];
      if (b[at + 12] || w * h > 5e7 || (depth !== 8 && type !== 3 && type !== 0) || depth > 8) return null;
    } else if (name === "PLTE") palette = b.subarray(at, at + n);
    else if (name === "IDAT") data.push(...[b.subarray(at, at + n)]);
    else if (name === "IEND") break;
    i = at + n + 4;
  }
  const all = new Uint8Array(data.reduce((n, d) => n + d.length, 0));
  let n = 0;
  for (const d of data) { all.set(d, n); n += d.length; }
  let raw;
  try { raw = unzlibSync(all); } catch { return null; }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const stride = Math.ceil((w * channels * depth) / 8), step = Math.max(1, (channels * depth) >> 3);
  if (raw.length < (stride + 1) * h) return null;
  const grey = new Uint8Array(w * h);
  let last = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)], row = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= step ? row[x - step] : 0, up = last[x], c = x >= step ? last[x - step] : 0;
      if (filter === 1) row[x] += a;
      else if (filter === 2) row[x] += up;
      else if (filter === 3) row[x] += (a + up) >> 1;
      else if (filter === 4) {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        row[x] += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
    }
    for (let x = 0; x < w; x++) {
      let value;
      if (channels === 1) {
        const k = depth === 8 ? row[x] : (row[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        value = type === 3 ? Math.min(palette[k * 3], palette[k * 3 + 1], palette[k * 3 + 2]) : depth === 8 ? k : (k * 255) / ((1 << depth) - 1);
      } else if (channels === 2) value = 255 - ((255 - row[x * 2]) * row[x * 2 + 1]) / 255;
      else {
        value = Math.min(row[x * channels], row[x * channels + 1], row[x * channels + 2]);
        if (channels === 4) value = 255 - ((255 - value) * row[x * 4 + 3]) / 255;
      }
      grey[y * w + x] = value;
    }
    last = row;
  }
  return { w, h, grey };
}
