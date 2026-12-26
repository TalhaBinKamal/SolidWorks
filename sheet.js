import * as T from "three";

// Render the same geometry in third-angle projection without changing the model camera.
export function drawing(renderer, model, name) {
  const sheet = document.createElement("canvas");
  sheet.width = 2100;
  sheet.height = 1485;
  const ctx = sheet.getContext("2d"),
    box = new T.Box3().setFromObject(model),
    mid = box.getCenter(new T.Vector3()),
    s = box.getSize(new T.Vector3());
  const scale = Math.min(800 / Math.max(s.x, s.z), 480 / Math.max(s.y, s.z));
  const scene = new T.Scene(),
    white = new T.ShaderMaterial({
      vertexShader:
        "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader:
        "void main(){gl_FragColor=vec4(vec3(gl_FragCoord.z),1.);}",
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
    ink = new T.LineBasicMaterial({ color: 0x111111 });
  const edgeList = [];
  for (const o of model.children) {
    if (o.isMesh) {
      const edge = new T.EdgesGeometry(o.geometry, 24);
      edgeList.push(edge);
      scene.add(new T.Mesh(o.geometry, white), new T.LineSegments(edge, ink));
    } else scene.add(new T.Line(o.geometry, ink));
  }
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 2100, 1485);
  ctx.fillStyle = "#111";
  ctx.lineWidth = 2;
  ctx.strokeRect(38, 38, 2024, 1409);
  const old = renderer.getSize(new T.Vector2()),
    ratio = renderer.getPixelRatio();
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(940, 560, false);
    for (const [label, x, y, axis] of [
      ["TOP", 530, 350, [0, 1, 0]],
      ["FRONT", 530, 1000, [0, 0, 1]],
      ["RIGHT", 1550, 1000, [1, 0, 0]],
      ["ISOMETRIC", 1550, 350, [1, 1, 1]],
    ]) {
      const z = label === "ISOMETRIC" ? 480 / s.length() : scale;
      const cam = new T.OrthographicCamera(
        -470 / z,
        470 / z,
        280 / z,
        -280 / z,
        0.01,
        s.length() * 5 + 10,
      );
      if (label === "TOP") cam.up.set(0, 0, -1);
      cam.position
        .copy(mid)
        .addScaledVector(
          new T.Vector3(...axis).normalize(),
          s.length() * 2 + 1,
        );
      cam.lookAt(mid);
      renderer.render(scene, cam);
      // Detect depth discontinuities as well as sharp edges, including the
      // silhouettes of smooth cylinders and the rims of through holes.
      const x0 = x - 470,
        y0 = y - 280;
      ctx.drawImage(renderer.domElement, x0, y0);
      const image = ctx.getImageData(x0, y0, 940, 560),
        pixels = image.data;
      const depth = pixels.slice();
      for (let i = 0; i < pixels.length; i += 4) {
        const d = depth[i];
        const edge =
          d < 30 ||
          Math.abs(d - depth[i + 4]) > 6 ||
          Math.abs(d - depth[i + 940 * 4]) > 6;
        pixels[i] = pixels[i + 1] = pixels[i + 2] = edge ? 18 : 255;
      }
      ctx.putImageData(image, x0, y0);
      ctx.font = "21px Arial";
      ctx.textAlign = "center";
      ctx.fillText(label, x, y + 289);
    }
  } finally {
    renderer.setPixelRatio(ratio);
    renderer.setSize(old.x, old.y, false);
    edgeList.forEach((e) => e.dispose());
    ink.dispose();
    white.dispose();
  }
  ctx.textAlign = "left";
  ctx.font = "24px Arial";
  ctx.strokeRect(38, 1320, 2024, 127);
  ctx.fillText(
    "OVERALL SIZE   " +
      s
        .toArray()
        .map((v) => v.toFixed(2))
        .join(" × ") +
      " mm",
    65,
    1370,
  );
  ctx.fillText("THIRD ANGLE     /     DO NOT SCALE", 65, 1415);
  ctx.strokeRect(1220, 1320, 842, 127);
  ctx.font = "bold 36px Arial";
  ctx.fillText(name, 1240, 1373, 796);
  ctx.font = "22px Arial";
  ctx.fillText(
    "SolidCAD   •   A3                                     SHEET 1 OF 1",
    1240,
    1420,
  );
  return sheet;
}
