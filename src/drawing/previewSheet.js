import { modelEdges, updateSilhouette } from "../geometry/modelEdges";
import * as T from "three";

// Authentic SolidWorks 2014 A3 Third-Angle Engineering Drawing Sheet generator.
export function drawing(renderer, model, name, meta = {}) {
  const sheet = document.createElement("canvas");
  const W = 2100,
    H = 1485;
  sheet.width = W;
  sheet.height = H;
  const ctx = sheet.getContext("2d");
  const box = new T.Box3().setFromObject(model);
  const mid = box.getCenter(new T.Vector3());
  const s = box.getSize(new T.Vector3());
  const scale = Math.min(
    720 / Math.max(s.x, s.z, 1),
    420 / Math.max(s.y, s.z, 1),
  );

  const scene = new T.Scene();
  const white = new T.ShaderMaterial({
    vertexShader:
      "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader:
      "void main(){gl_FragColor=vec4(vec3(gl_FragCoord.z),1.);}",
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const ink = new T.LineBasicMaterial({ color: 0x111111 });
  const edgeList = [];

  for (const o of model.children) {
    if (o.isMesh) {
      const edge = modelEdges(o.geometry);
      edgeList.push(edge);
      scene.add(new T.Mesh(o.geometry, white), new T.LineSegments(edge, ink));
    } else if (o.isLine) {
      scene.add(new T.Line(o.geometry, ink));
    }
  }

  // Sheet paper background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  const old = renderer.getSize(new T.Vector2());
  const ratio = renderer.getPixelRatio();
  const oldClip = renderer.localClippingEnabled;
  try {
    renderer.localClippingEnabled = false;
    renderer.setPixelRatio(1);
    renderer.setSize(860, 520, false);

    const views = [
      ["TOP VIEW", 540, 345, [0, 1, 0], s.x, s.z],
      ["FRONT VIEW", 540, 915, [0, 0, 1], s.x, s.y],
      ["RIGHT VIEW", 1490, 915, [1, 0, 0], s.z, s.y],
      ["ISOMETRIC VIEW", 1490, 345, [1, 0.85, 1], 0, 0],
    ];

    for (const [label, x, y, axis, dimW, dimH] of views) {
      const z = label.startsWith("ISO") ? 440 / Math.max(s.length(), 1) : scale;
      const cam = new T.OrthographicCamera(
        -430 / z,
        430 / z,
        260 / z,
        -260 / z,
        0.01,
        s.length() * 5 + 10,
      );
      if (label.startsWith("TOP")) cam.up.set(0, 0, -1);
      cam.position
        .copy(mid)
        .addScaledVector(
          new T.Vector3(...axis).normalize(),
          s.length() * 2 + 1,
        );
      cam.lookAt(mid);
      for (const edges of edgeList) updateSilhouette(edges, cam);
      renderer.render(scene, cam);

      const x0 = x - 430,
        y0 = y - 260;
      ctx.drawImage(renderer.domElement, x0, y0);
      const image = ctx.getImageData(x0, y0, 860, 520);
      const pixels = image.data;
      const depth = pixels.slice();
      for (let i = 0; i < pixels.length; i += 4) {
        const d = depth[i];
        const edge =
          d < 28 ||
          Math.abs(d - depth[i + 4]) > 6 ||
          Math.abs(d - depth[i + 860 * 4]) > 6;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = edge ? 15 : 255;
      }
      ctx.putImageData(image, x0, y0);

      let labelY = y + 258;
      // Draw crisp engineering dimension lines for orthographic views
      if (dimW > 0 && dimH > 0) {
        const pxW = dimW * z;
        const pxH = dimH * z;
        const left = x - pxW / 2;
        const right = x + pxW / 2;
        const top = y - pxH / 2;
        const bottom = y + pxH / 2;
        ctx.save();
        ctx.strokeStyle = "#2b4d78";
        ctx.fillStyle = "#1b3659";
        ctx.lineWidth = 1.4;
        ctx.font = "19px Tahoma, Arial";
        ctx.textAlign = "center";

        // Horizontal width dimension below view
        const dy = bottom + 34;
        ctx.beginPath();
        ctx.moveTo(left, bottom + 6);
        ctx.lineTo(left, dy + 10);
        ctx.moveTo(right, bottom + 6);
        ctx.lineTo(right, dy + 10);
        ctx.moveTo(left, dy);
        ctx.lineTo(right, dy);
        ctx.stroke();
        drawArrow(ctx, left, dy, 1, 0);
        drawArrow(ctx, right, dy, -1, 0);
        const wTxt = dimW.toFixed(2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(x - 36, dy - 12, 72, 22);
        ctx.fillStyle = "#1b3659";
        ctx.fillText(wTxt, x, dy + 6);
        labelY = dy + 32;

        // Vertical height dimension right of view
        const dx = right + 42;
        ctx.beginPath();
        ctx.moveTo(right + 6, top);
        ctx.lineTo(dx + 10, top);
        ctx.moveTo(right + 6, bottom);
        ctx.lineTo(dx + 10, bottom);
        ctx.moveTo(dx, top);
        ctx.lineTo(dx, bottom);
        ctx.stroke();
        drawArrow(ctx, dx, top, 0, 1);
        drawArrow(ctx, dx, bottom, 0, -1);
        ctx.save();
        ctx.translate(dx - 8, y);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(-36, -12, 72, 22);
        ctx.fillStyle = "#1b3659";
        ctx.fillText(dimH.toFixed(2), 0, 6);
        ctx.restore();
        ctx.restore();
      }

      // View title label
      ctx.fillStyle = "#111111";
      ctx.font = "bold 19px Tahoma, Arial";
      ctx.textAlign = "center";
      ctx.fillText(label, x, labelY);
    }
  } finally {
    renderer.localClippingEnabled = oldClip;
    renderer.setPixelRatio(ratio);
    renderer.setSize(old.x, old.y, false);
    edgeList.forEach((e) => e.dispose());
    ink.dispose();
    white.dispose();
  }

  // SolidWorks ANSI/ISO A3 Double Border & Zone Grid
  ctx.strokeStyle = "#151515";
  ctx.fillStyle = "#151515";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  ctx.lineWidth = 2;
  ctx.strokeRect(56, 56, W - 112, H - 112);

  // Zone ticks & letters/numbers
  ctx.font = "bold 17px Tahoma, Arial";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const cols = 8;
  for (let i = 0; i < cols; i++) {
    const x1 = 56 + (i * (W - 112)) / cols;
    const xc = 56 + ((i + 0.5) * (W - 112)) / cols;
    if (i > 0) {
      ctx.beginPath();
      ctx.moveTo(x1, 24);
      ctx.lineTo(x1, 56);
      ctx.moveTo(x1, H - 56);
      ctx.lineTo(x1, H - 24);
      ctx.stroke();
    }
    ctx.fillText(String(cols - i), xc, 40);
    ctx.fillText(String(cols - i), xc, H - 40);
  }
  const rows = ["D", "C", "B", "A"];
  for (let j = 0; j < rows.length; j++) {
    const y1 = 56 + (j * (H - 112)) / rows.length;
    const yc = 56 + ((j + 0.5) * (H - 112)) / rows.length;
    if (j > 0) {
      ctx.beginPath();
      ctx.moveTo(24, y1);
      ctx.lineTo(56, y1);
      ctx.moveTo(W - 56, y1);
      ctx.lineTo(W - 24, y1);
      ctx.stroke();
    }
    ctx.fillText(rows[j], 40, yc);
    ctx.fillText(rows[j], W - 40, yc);
  }

  // Authentic SolidWorks 2014 Title Block (bottom-right)
  const tbX = 1120,
    tbY = 1218,
    tbW = W - 56 - tbX,
    tbH = H - 56 - tbY;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(tbX, tbY, tbW, tbH);
  ctx.strokeStyle = "#111111";
  ctx.lineWidth = 2.2;
  ctx.strokeRect(tbX, tbY, tbW, tbH);

  // Horizontal & vertical title block dividers
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tbX + 340, tbY);
  ctx.lineTo(tbX + 340, tbY + tbH);
  ctx.moveTo(tbX, tbY + 66);
  ctx.lineTo(tbX + tbW, tbY + 66);
  ctx.moveTo(tbX, tbY + 132);
  ctx.lineTo(tbX + tbW, tbY + 132);
  ctx.moveTo(tbX + 660, tbY + 132);
  ctx.lineTo(tbX + 660, tbY + tbH);
  ctx.moveTo(tbX + 790, tbY + 132);
  ctx.lineTo(tbX + 790, tbY + tbH - 32);
  ctx.moveTo(tbX + 660, tbY + tbH - 32);
  ctx.lineTo(tbX + tbW, tbY + tbH - 32);
  ctx.stroke();

  // Third-angle projection symbol inside title block
  const px = tbX + 106,
    py = tbY + 172;
  ctx.beginPath();
  ctx.moveTo(px - 42, py - 12);
  ctx.lineTo(px + 2, py - 24);
  ctx.lineTo(px + 2, py + 24);
  ctx.lineTo(px - 42, py + 12);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px + 48, py, 22, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px + 48, py, 11, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([8, 4, 2, 4]);
  ctx.beginPath();
  ctx.moveTo(px - 52, py);
  ctx.lineTo(px + 80, py);
  ctx.moveTo(px + 48, py - 30);
  ctx.lineTo(px + 48, py + 30);
  ctx.stroke();
  ctx.setLineDash([]);

  // Title block text
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#444";
  ctx.font = "13px Tahoma, Arial";
  ctx.fillText("MATERIAL:", tbX + 12, tbY + 20);
  ctx.fillText("WEIGHT / MASS:", tbX + 12, tbY + 86);
  ctx.fillText("TITLE:", tbX + 354, tbY + 20);
  ctx.fillText("DWG NO. / DESCRIPTION:", tbX + 354, tbY + 86);
  ctx.fillText("DRAWN BY / DATE:", tbX + 354, tbY + 150);
  ctx.fillText("SIZE", tbX + 672, tbY + 148);
  ctx.fillText("REV", tbX + 802, tbY + 148);

  ctx.fillStyle = "#111";
  ctx.font = "bold 21px Tahoma, Arial";
  ctx.fillText(meta.material || "Plain Carbon Steel", tbX + 14, tbY + 50, 316);
  ctx.fillText(
    meta.massGrams != null
      ? `${meta.massGrams.toFixed(1)} g`
      : `${s.x.toFixed(1)} × ${s.y.toFixed(1)} × ${s.z.toFixed(1)} mm`,
    tbX + 14,
    tbY + 116,
    316,
  );
  ctx.font = "bold 30px Tahoma, Arial";
  ctx.fillText(name, tbX + 354, tbY + 54, 550);
  ctx.font = "20px Tahoma, Arial";
  ctx.fillText(
    `${meta.partNo || "SW2014-001"}  —  ${meta.description || "SOLIDWORKS 2014 Part Drawing"}`,
    tbX + 354,
    tbY + 116,
    550,
  );
  ctx.font = "18px Tahoma, Arial";
  ctx.fillText(
    `${meta.drawnBy || "Engineer"}   •   ${new Date().toISOString().slice(0, 10)}`,
    tbX + 354,
    tbY + 186,
    296,
  );
  ctx.font = "bold 22px Tahoma, Arial";
  ctx.fillText("A3", tbX + 676, tbY + 172);
  ctx.fillText(meta.revision || "A", tbX + 806, tbY + 172);

  // Bottom notes
  ctx.font = "15px Tahoma, Arial";
  ctx.fillStyle = "#222";
  ctx.fillText("SCALE: 1:1    SHEET 1 OF 1", tbX + 672, tbY + tbH - 10);
  ctx.font = "17px Tahoma, Arial";
  ctx.fillText(
    `UNLESS OTHERWISE SPECIFIED: DIMENSIONS ARE IN ${meta.units || "MMGS"}   |   THIRD ANGLE PROJECTION   |   DO NOT SCALE DRAWING`,
    72,
    H - 72,
  );
  ctx.font = "italic 16px Tahoma, Arial";
  ctx.fillStyle = "#666";
  ctx.fillText("SOLIDWORKS 2014 Educational / Web Edition", 72, H - 102);

  return sheet;
}

function drawArrow(ctx, x, y, dx, dy) {
  const len = 12,
    w = 4.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + dx * len - dy * w, y + dy * len + dx * w);
  ctx.lineTo(x + dx * len + dy * w, y + dy * len - dx * w);
  ctx.closePath();
  ctx.fill();
}
