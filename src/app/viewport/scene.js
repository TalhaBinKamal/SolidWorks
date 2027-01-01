// The Three.js scene: camera, renderer, lights, floor and the groups things are drawn in.
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createSectionLayer } from "../../geometry/section";
import { canvas } from "../dom";

export const scene = new T.Scene();
export const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 20000);
export const renderer = new T.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.localClippingEnabled = true;

export const orbit = new OrbitControls(camera, canvas);
orbit.mouseButtons = {
  LEFT: null,
  MIDDLE: T.MOUSE.ROTATE,
  RIGHT: null,
};
orbit.enableDamping = false;
orbit.zoomToCursor = true;

export const model = new T.Group();
export const helpers = new T.Group();
export const previewGroup = new T.Group();
export const explodeLines = new T.Group();
export const evalGroup = new T.Group();
export const comMarkerGroup = new T.Group();
export const dimxpertGroup = new T.Group();
export const weldGroup = new T.Group();
export const sketch3dLayer = new T.Group();
scene.add(model, helpers, previewGroup, explodeLines, evalGroup, comMarkerGroup, dimxpertGroup, weldGroup, sketch3dLayer);

// Studio 3-point lighting matching SolidWorks 2014 RealView / 3 Point Faded
const hemiLight = new T.HemisphereLight(0xf6f9ff, 0x99adc7, 1.25);
const keyLight = new T.DirectionalLight(0xffffff, 1.9);
keyLight.position.set(-140, 260, 180);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 10;
keyLight.shadow.camera.far = 1200;
keyLight.shadow.camera.left = -260;
keyLight.shadow.camera.right = 260;
keyLight.shadow.camera.top = 260;
keyLight.shadow.camera.bottom = -260;
keyLight.shadow.bias = -0.0006;
keyLight.shadow.normalBias = 0.22;

const fillLight = new T.DirectionalLight(0xeef5ff, 0.95);
fillLight.position.set(180, 110, -140);
const rimLight = new T.DirectionalLight(0xffffff, 0.65);
rimLight.position.set(20, 60, 240);
scene.add(hemiLight, keyLight, fillLight, rimLight);

export const shadowFloor = new T.Mesh(
  new T.PlaneGeometry(1800, 1800),
  new T.ShadowMaterial({ opacity: 0.16 }),
);
shadowFloor.rotation.x = -Math.PI / 2;
shadowFloor.receiveShadow = true;
scene.add(shadowFloor);

export const sectionLayer = createSectionLayer(scene, model);
