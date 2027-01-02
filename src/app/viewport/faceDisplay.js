// Draws the faces of a body that have an appearance of their own.
import * as T from "three";
import { meshTriangles } from "../../geometry/faces";
import { applyLook } from "./finishes";

function part(body, triangles, material) {
  const g = new T.BufferGeometry(), from = body.geometry.index;
  for (const [name, attribute] of Object.entries(body.geometry.attributes)) g.setAttribute(name, attribute);
  g.setIndex(triangles.flatMap((i) => [0, 1, 2].map((k) => (from ? from.getX(3 * i + k) : 3 * i + k))));
  const mesh = new T.Mesh(g, material);
  mesh.receiveShadow = body.receiveShadow;
  body.add(mesh);
  return mesh;
}

// The body itself stays whole for picking, measuring, shadows and export. Its
// own triangles are only left out of the picture, where the parts replace them.
const skip = function () { this.geometry.setDrawRange(0, 0); };
const restore = function () { this.geometry.setDrawRange(0, Infinity); };

export function showFaces(body, faces, realView) {
  const shown = body.userData.faceParts;
  const same = (shown?.length || 0) === faces.length && faces.every((f, i) => shown[i].patch === f.patch);
  if (!same) {
    body.remove(...(body.userData.parts || []));
    for (const mesh of body.userData.parts || []) {
      mesh.geometry.dispose();
      if (mesh.material !== body.material) mesh.material.dispose();
    }
    body.userData.parts = [];
    body.userData.faceParts = [];
    if (faces.length) {
      const sets = new Map(faces.map((f) => [f.patch, []])), rest = [];
      meshTriangles(body.geometry).forEach((t, i) => (sets.get(t.patch) || rest).push(i));
      const made = faces.map(({ patch }) => {
        const mat = new T.MeshPhongMaterial({
          side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
          clippingPlanes: body.material.clippingPlanes, clipIntersection: body.material.clipIntersection, clipShadows: true,
        });
        return { patch, mesh: part(body, sets.get(patch), mat) };
      });
      body.userData.faceParts = made;
      body.userData.parts = [...made.map((f) => f.mesh), ...(rest.length ? [part(body, rest, body.material)] : [])];
    }
    body.onBeforeRender = faces.length ? skip : T.Object3D.prototype.onBeforeRender;
    body.onAfterRender = faces.length ? restore : T.Object3D.prototype.onAfterRender;
  }
  faces.forEach(({ look }, i) => applyLook(body.userData.faceParts[i].mesh.material, look, body.geometry, realView));
}
