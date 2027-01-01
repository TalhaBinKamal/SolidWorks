// Center of mass marker, zebra stripes and clearing of analysis colors.
import * as T from "three";
import { massProperties } from "../../features/model";
import { state } from "../state";
import { comMarkerGroup, evalGroup, model } from "./scene";

export function clearEvalOverlay() {
  evalGroup.traverse((o) => {
    o.geometry?.dispose();
    if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
    else o.material?.dispose();
  });
  evalGroup.clear();
  state.evalMode = "";
}

export function updateComMarker() {
  comMarkerGroup.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  comMarkerGroup.clear();
  if (!state.showComMarker) return;
  const solidMeshes = model.children.filter(
    (o) => o.isMesh && !o.geometry?.userData?.surface,
  );
  if (!solidMeshes.length) return;
  const mp = massProperties(solidMeshes, state.doc.material);
  if (mp.volumeMm3 < 1e-4) return;
  const c = mp.centerOfMass;
  const box = new T.Box3().setFromObject(model);
  const span = box.isEmpty() ? 40 : box.getSize(new T.Vector3()).length();
  const r = Math.max(2.2, Math.min(8, span * 0.028));
  const arm = r * 3.4;
  const sphere = new T.Mesh(
    new T.SphereGeometry(r, 20, 14),
    new T.MeshBasicMaterial({ color: 0xe91e78, depthTest: false }),
  );
  sphere.position.copy(c);
  sphere.renderOrder = 100;
  const lineMat = new T.LineBasicMaterial({ color: 0xe91e78, depthTest: false });
  const axesPts = [
    new T.Vector3(c.x - arm, c.y, c.z),
    new T.Vector3(c.x + arm, c.y, c.z),
    new T.Vector3(c.x, c.y - arm, c.z),
    new T.Vector3(c.x, c.y + arm, c.z),
    new T.Vector3(c.x, c.y, c.z - arm),
    new T.Vector3(c.x, c.y, c.z + arm),
  ];
  const cross = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(axesPts),
    lineMat,
  );
  cross.renderOrder = 100;
  comMarkerGroup.add(sphere, cross);
}

// Zebra Stripes evaluation shader
export function createZebraMaterial() {
  return new T.ShaderMaterial({
    clipping: true,
    uniforms: {
      stripes: { value: Math.PI * state.zebraSettings.stripes },
      direction: {
        value: new T.Vector2(
          Math.sin((state.zebraSettings.direction * Math.PI) / 180),
          Math.cos((state.zebraSettings.direction * Math.PI) / 180),
        ),
      },
      threshold: { value: Math.cos((state.zebraSettings.thickness * Math.PI) / 100) },
      polarity: { value: state.zebraSettings.invert ? -1 : 1 },
    },
    side: T.DoubleSide,
    vertexShader: `
      #include <clipping_planes_pars_vertex>
      varying vec3 vNormalView;
      void main() {
        vNormalView = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }
    `,
    fragmentShader: `
      #include <clipping_planes_pars_fragment>
      uniform vec2 direction;
      uniform float stripes, threshold, polarity;
      varying vec3 vNormalView;
      void main() {
        #include <clipping_planes_fragment>
        vec3 reflected = reflect(vec3(0.,0.,-1.), normalize(vNormalView));
        float s = polarity * sin(dot(direction, reflected.xy) * stripes);
        float width = max(0.015, fwidth(s)*0.65);
        float c = smoothstep(threshold-width, threshold+width, s);
        gl_FragColor = vec4(mix(vec3(0.08, 0.1, 0.14), vec3(0.96, 0.98, 1.0), c), 1.0);
      }
    `,
  });
}
