// BMP, TIFF, PDF and HTML writers.
import UTIF from "three/addons/libs/utif.module.js";

export function canvasToBMP(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d");
  const img = ctx.getImageData(0, 0, w, h).data;
  const rowSize = Math.floor((24 * w + 31) / 32) * 4;
  const pixelBytes = rowSize * h;
  const fileSize = 54 + pixelBytes;
  const buf = new ArrayBuffer(fileSize);
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  // BITMAPFILEHEADER
  dv.setUint8(0, 0x42);
  dv.setUint8(1, 0x4d);
  dv.setUint32(2, fileSize, true);
  dv.setUint32(10, 54, true);
  // BITMAPINFOHEADER
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, pixelBytes, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);

  for (let y = 0; y < h; y++) {
    const srcRow = (h - 1 - y) * w * 4;
    const dstRow = 54 + y * rowSize;
    for (let x = 0; x < w; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      u8[di] = img[si + 2]; // B
      u8[di + 1] = img[si + 1]; // G
      u8[di + 2] = img[si]; // R
    }
  }
  return new Uint8Array(buf);
}

export function canvasToTIFF(canvas) {
  const ctx = canvas.getContext("2d");
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return new Uint8Array(UTIF.encodeImage(img.data, canvas.width, canvas.height));
}

function dataUrlToBytes(dataUrl) {
  const b64 = dataUrl.split(",")[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Genuine PDF 1.4 writer with embedded DCTDecode (JPEG) page at exact ISO/ANSI dimensions
// One page for each canvas, filled with its picture.
export function canvasToPDF(pages, title = "SOLIDWORKS 2014") {
  const enc = new TextEncoder(), chunks = [], offsets = [0];
  let offset = 0;
  const push = (v) => {
    const b = typeof v === "string" ? enc.encode(v) : v;
    chunks.push(b);
    offset += b.length;
  };
  const object = (n, ...body) => {
    offsets[n] = offset;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };
  // Millimeters to points (1 inch = 25.4 mm = 72 pt)
  const pt = (mm) => Number(((mm / 25.4) * 72).toFixed(2));
  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + 3 * i} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  object(3, `<< /Title (${String(title).replace(/[()\\]/g, "")}) /Creator (SOLIDWORKS 2014) /Producer (SOLIDWORKS 2014 Web Translator) >>`);
  pages.forEach(({ canvas, size }, i) => {
    const n = 4 + 3 * i, [w, h] = size.map(pt), k = Math.min(w / canvas.width, h / canvas.height);
    const [a, b] = [canvas.width * k, canvas.height * k];
    const jpeg = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.94));
    const draw = `q\n${a.toFixed(2)} 0 0 ${b.toFixed(2)} ${((w - a) / 2).toFixed(2)} ${((h - b) / 2).toFixed(2)} cm\n/Im0 Do\nQ\n`;
    object(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`);
    object(n + 1, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream");
    object(n + 2, `<< /Length ${draw.length} >>\nstream\n${draw}endstream`);
  });
  const start = offset;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(offset);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

export function exportEDrawingsHTML(doc, previewDataUrl, massInfo) {
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  const features = (doc.items || [])
    .map(
      (f, i) =>
        `<tr><td>${i + 1}</td><td>${esc(f.name || f.type)}</td><td>${esc(f.type)}</td></tr>`,
    )
    .join("");
  const props = Object.entries(doc.customProps || {})
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>SOLIDWORKS eDrawings — ${esc(doc.name)}</title>
<style>
  body { font-family: Tahoma, Segoe UI, sans-serif; margin: 0; background: #dfe7f2; color: #1b2838; }
  header { background: linear-gradient(180deg, #eff4fb, #c7d6e9); border-bottom: 1px solid #8ea6c4; padding: 10px 18px; display: flex; justify-content: space-between; align-items: center; }
  header h1 { margin: 0; font-size: 16px; color: #18345a; }
  main { display: grid; grid-template-columns: 1fr 300px; gap: 12px; padding: 14px; max-width: 1380px; margin: auto; }
  .card { background: #fff; border: 1px solid #9ab0cc; border-radius: 3px; padding: 12px; box-shadow: 0 2px 6px rgba(0,0,0,0.06); }
  .preview img { width: 100%; height: auto; display: block; border: 1px solid #d2dce8; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
  th, td { border: 1px solid #d5dfe9; padding: 4px 7px; text-align: left; }
  th { background: #eef3fa; color: #244064; }
  h3 { margin: 0 0 8px; font-size: 13px; color: #1e3d66; border-bottom: 1px solid #d8e2ee; padding-bottom: 4px; }
</style>
</head>
<body>
<header>
  <h1>SOLIDWORKS 2014 eDrawings Review — ${esc(doc.name)} (${esc(doc.docType || "Part")})</h1>
  <span>Material: <b>${esc(massInfo?.material || doc.material || "Plain Carbon Steel")}</b> · Units: <b>${esc(doc.units || "MMGS")}</b></span>
</header>
<main>
  <section class="card preview"><img src="${previewDataUrl}" alt="${esc(doc.name)}"/></section>
  <aside style="display:flex;flex-direction:column;gap:10px">
    <div class="card">
      <h3>Custom Properties</h3>
      <table>${props || "<tr><td>No custom properties</td></tr>"}</table>
    </div>
    ${
      massInfo
        ? `<div class="card">
      <h3>Mass Properties</h3>
      <table>
        <tr><th>Mass</th><td>${massInfo.massGrams.toFixed(2)} g</td></tr>
        <tr><th>Volume</th><td>${massInfo.volumeMm3.toFixed(1)} mm³</td></tr>
        <tr><th>Surface Area</th><td>${massInfo.surfaceAreaMm2.toFixed(1)} mm²</td></tr>
      </table>
    </div>`
        : ""
    }
    <div class="card">
      <h3>FeatureManager Tree (${(doc.items || []).length})</h3>
      <table><tr><th>#</th><th>Feature</th><th>Type</th></tr>${features || "<tr><td colspan='3'>Empty</td></tr>"}</table>
    </div>
  </aside>
</main>
</body>
</html>`;
}
