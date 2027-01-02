// Draws a body's look: reflections, transparency, light and surface finish.
import * as T from "three";
import { PATTERNS } from "../../features/appearances";

// A small studio to reflect: bright panels overhead and to the sides, above a
// darker floor. Values over 1 let metals show highlights in their own color.
let studio;
function studioMap() {
  if (studio) return studio;
  const n = 64;
  const axes = [
    (u, v) => [1, -v, -u], (u, v) => [-1, -v, u], (u, v) => [u, 1, v],
    (u, v) => [u, -1, -v], (u, v) => [u, -v, 1], (u, v) => [-u, -v, -1],
  ];
  const step = (a, b, x) => T.MathUtils.smoothstep(x, a, b);
  const faces = axes.map((axis) => {
    const data = new Uint16Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const d = new T.Vector3(...axis((2 * (x + 0.5)) / n - 1, (2 * (y + 0.5)) / n - 1)).normalize();
        const turn = Math.atan2(d.x, d.z);
        const panel = step(0.12, 0.3, d.y) * (1 - step(0.72, 0.88, d.y)) * step(0.1, 0.5, Math.cos(2 * turn - 0.9));
        const light = 0.55 + 0.45 * step(-0.5, 0.9, d.y) + 0.85 * panel + 0.5 * step(0.9, 0.98, d.y) -
          0.25 * step(-0.12, 0, d.y) * (1 - step(0, 0.16, d.y));
        for (const [k, tint] of [0.98, 1, 1.03, 1].entries())
          data[4 * (y * n + x) + k] = T.DataUtils.toHalfFloat(k < 3 ? light * tint : 1);
      }
    const face = new T.DataTexture(data, n, n, T.RGBAFormat, T.HalfFloatType);
    face.needsUpdate = true;
    return face;
  });
  studio = new T.CubeTexture(faces);
  Object.assign(studio, {
    format: T.RGBAFormat, type: T.HalfFloatType, magFilter: T.LinearFilter,
    minFilter: T.LinearFilter, generateMipmaps: false, needsUpdate: true,
  });
  return studio;
}

// Finishes are computed from the position on the body, so that bodies need no
// texture coordinates. Fine detail fades out when it is smaller than a pixel.
const PATTERN_GLSL = /* glsl */ `
varying vec3 vFinish;
uniform float finishDiffuse;
float fHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fHash(i), fHash(i + vec3(1,0,0)), f.x), mix(fHash(i + vec3(0,1,0)), fHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(fHash(i + vec3(0,0,1)), fHash(i + vec3(1,0,1)), f.x), mix(fHash(i + vec3(0,1,1)), fHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fFade(vec3 p) { return 1.0 - smoothstep(0.35, 1.0, length(fwidth(p))); }
float fGrain(vec3 p, float low, float high) { return mix(0.5 * (low + high), mix(low, high, fNoise(p)), fFade(p)); }
vec2 fPlane(vec3 p) {
  vec3 n = abs(cross(dFdx(p), dFdy(p)));
  return n.z >= n.x && n.z >= n.y ? p.xy : n.x >= n.y ? p.zy : p.xz;
}
vec3 finishColor(vec3 color) {
  vec3 p = vFinish;
  vec2 q = fPlane(p), c;
  float f = 1.0;
#if FINISH == 1
  float ring = length(p.yz * vec2(1.0, 0.45) + vec2(4.0, 1.0)) * 3.0 + 1.6 * fNoise(p * vec3(0.25, 1.0, 1.0));
  f = mix(0.68, 1.06, smoothstep(0.0, 0.75, fract(ring)) * (1.0 - smoothstep(0.88, 1.0, fract(ring)))) * fGrain(p * vec3(1.5, 26.0, 26.0), 0.86, 1.1);
#elif FINISH == 2
  f = fGrain(p * vec3(0.8, 34.0, 34.0), 0.8, 1.14);
#elif FINISH == 3
  f = fGrain(p * 11.0, 0.5, 1.4) * fGrain(p * 23.0 + 7.0, 0.72, 1.22);
#elif FINISH == 4
  float vein = abs(sin(1.3 * p.x + 0.9 * p.y + 0.6 * p.z + 5.0 * fNoise(p * 0.9) + 2.0 * fNoise(p * 2.7)));
  f = mix(0.62, 1.03, smoothstep(0.0, 0.3, vein));
#elif FINISH == 5
  c = q * vec2(1.1, 2.6); c.x += 0.5 * mod(floor(c.y), 2.0);
  vec2 e = abs(fract(c) - 0.5);
  if (max(e.x + 0.015, e.y - 0.02) > 0.47 || e.y > 0.44) return vec3(0.62, 0.6, 0.56);
  f = mix(0.78, 1.15, fHash(vec3(floor(c), 3.0))) * fGrain(p * 14.0, 0.88, 1.1);
#elif FINISH == 6
  c = q * 7.0;
  float over = step(1.0, mod(floor(c.x) + floor(c.y), 2.0));
  vec2 t = fract(c) - 0.5;
  f = mix(0.95, mix(0.7, 1.25, over) * (1.1 - 1.1 * (over > 0.5 ? t.x * t.x : t.y * t.y)), fFade(vec3(c, 0.0)));
#elif FINISH == 7
  c = vec2(q.x + q.y, q.x - q.y) * 6.0; c = abs(fract(c) - 0.5);
  f = mix(0.92, mix(1.18, 0.6, smoothstep(0.25, 0.5, max(c.x, c.y))), fFade(vec3(q * 9.0, 0.0)));
#elif FINISH == 8
  if (length(fract(q * 3.5) - 0.5) < 0.34) discard;
#elif FINISH == 9
  c = q * 2.6; vec2 cell = floor(c); c = fract(c) - 0.5;
  c = mod(cell.x + cell.y, 2.0) < 1.0 ? vec2(c.x + c.y, c.x - c.y) : vec2(c.x - c.y, c.x + c.y);
  float bar = length(c * vec2(1.0, 3.6));
  f = bar < 0.52 ? 1.22 : bar < 0.64 ? 0.62 : 0.94;
#elif FINISH == 10
  f = fGrain(p * 9.0, 0.78, 1.16) * fGrain(p * 22.0, 0.84, 1.12);
#elif FINISH == 11
  c = floor(q * 1.5); f = mod(c.x + c.y, 2.0) < 1.0 ? 1.15 : 0.2;
#elif FINISH == 12
  c = fract(q * 3.0) - 0.5; f = length(c) < 0.36 ? 0.78 + 0.5 * (c.y + 0.3) : 1.0;
#elif FINISH == 13
  c = abs(fract(q * 1.2) - 0.5);
  f = max(c.x, c.y) > 0.475 ? 0.5 : mix(0.9, 1.08, fHash(vec3(floor(q * 1.2), 1.0)));
#elif FINISH == 14
  c = abs(fract(vec2(q.x + 0.6 * q.y, q.x - 0.6 * q.y) * 2.4) - 0.5); if (max(c.x, c.y) < 0.38) discard;
#elif FINISH == 15
  f = fGrain(p * 30.0, 0.78, 1.18);
#endif
  return color * f;
}
`;

// One function for every material, so that equal finishes share a program.
function finishShader(shader) {
  Object.assign(shader.uniforms, this.userData.finish);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vFinish;\nuniform vec4 finishFrame;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = (position - finishFrame.xyz) * finishFrame.w;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\n" + PATTERN_GLSL)
    .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = finishColor(diffuseColor.rgb) * finishDiffuse;");
}

// Sets everything about `mat` that a look decides, for a new body or a preview.
export function applyLook(mat, look, geometry, realView) {
  const color = new T.Color(look.color);
  mat.color.copy(color);
  mat.emissive.copy(color).multiplyScalar(look.luminous);
  if (realView) mat.specular.set(look.metal ? color : 0xffffff).multiplyScalar(0.7 * look.specular);
  else mat.specular.set(0x333a44);
  mat.shininess = realView ? 3 + 170 * (1 - look.spread) ** 2 : 22;
  mat.envMap = realView && look.reflection > 0 ? studioMap() : null;
  mat.reflectivity = look.reflection;
  // A metal tints what it reflects. Other surfaces reflect it as it is.
  mat.combine = look.metal ? T.MultiplyOperation : T.MixOperation;
  mat.opacity = 1 - look.transparency;
  mat.transparent = look.transparency > 0;

  const finish = Math.max(0, PATTERNS.indexOf(look.pattern));
  if (finish || look.diffuse !== 1) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere;
    const uniforms = (mat.userData.finish ||= { finishFrame: { value: new T.Vector4() }, finishDiffuse: { value: 1 } });
    uniforms.finishFrame.value.set(center.x, center.y, center.z, 4 / (radius || 1) / look.scale);
    uniforms.finishDiffuse.value = look.diffuse;
    mat.defines = { ...mat.defines, FINISH: finish };
    mat.onBeforeCompile = finishShader;
  } else if (mat.defines?.FINISH != null) {
    delete mat.defines.FINISH;
    delete mat.onBeforeCompile;
  }
  mat.needsUpdate = true;
}
