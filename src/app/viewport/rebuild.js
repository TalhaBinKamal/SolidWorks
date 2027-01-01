// Rebuilds every body of the open document and its display.
import * as T from "three";
import * as assembly from "../../assembly/assembly";
import { featureIssues } from "../../features/featureHistory";
import { getMaterial } from "../../features/materials";
import { evaluate } from "../../features/model";
import { decorations } from "../../features/workshopUI";
import { hydrateDocFromDisk, resolveMeshSync } from "../../files/diskStore";
import { modelEdges } from "../../geometry/modelEdges";
import { newSection } from "../../geometry/section";
import { drawWelds } from "../../weldments/welds";
import { assemblyApp } from "../assemblyTools";
import { isDrawingDoc, line } from "../currentDocument";
import { refreshSensors, stopMeasure } from "../panels/measureTools";
import { ui } from "../shell/refresh";
import { state } from "../state";
import { render, resize } from "./camera";
import { clearEvalOverlay, createZebraMaterial, updateComMarker } from "./evaluationOverlays";
import { clearFace } from "./picking";
import { rebuildHelpers } from "./referenceGeometry";
import { explodeLines, model, renderer, sectionLayer, shadowFloor, weldGroup } from "./scene";

export const errorCount = () => state.bodyIssues.reduce((n, list) => n + (list?.length || 0), 0);
export function rebuild() {
  state.boxed = [];
  const tRebuildStart = performance.now();
  state.rebuildTimings = [];
  state.bodyIssues = [];
  clearEvalOverlay();
  stopMeasure();
  clearFace();
  model.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  model.clear();
  explodeLines.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  explodeLines.clear();

  if (!state.sectionEditor) state.sectionState = state.doc.sectionView || newSection();
  const limit = state.rollbackIdx === null ? state.doc.items.length : state.rollbackIdx;

  // If any visible item's mesh was offloaded to local IndexedDB disk while hidden,
  // reload it on demand from disk and rebuild once ready.
  const needsDiskHydrate = state.doc.items.some(
    (f, i) =>
      i < limit &&
      !f.hidden &&
      f.meshRef &&
      !f.positions?.length &&
      !resolveMeshSync(f.meshRef),
  );
  if (needsDiskHydrate) {
    hydrateDocFromDisk(state.doc, { includeHidden: false }).then(() => rebuild());
  }

  // Automatic iPad / Large-Model WebGL memory guard
  const isTouchDevice =
    (typeof navigator !== "undefined" &&
      (navigator.maxTouchPoints > 1 || /iPad|iPhone|Android/i.test(navigator.userAgent))) ||
    false;
  const estVisibleTris = state.doc.items.reduce((sum, f, i) => {
    if (i >= limit || f.hidden) return sum;
    if (f.indices?.length) return sum + Math.floor(f.indices.length / 3);
    if (f.positions?.length) return sum + Math.floor(f.positions.length / 9);
    const rec = f.meshRef ? resolveMeshSync(f.meshRef) : null;
    if (rec?.indices?.length) return sum + Math.floor(rec.indices.length / 3);
    if (rec?.positions?.length) return sum + Math.floor(rec.positions.length / 9);
    return sum;
  }, 0);
  const heavyWebGL = estVisibleTris > 150000 || (isTouchDevice && estVisibleTris > 50000);
  const ultraDenseWebGL = estVisibleTris > 250000 || (isTouchDevice && estVisibleTris > 100000);
  const targetPr = heavyWebGL ? 1 : Math.min(devicePixelRatio || 1, 2);
  if (renderer.getPixelRatio() !== targetPr) {
    renderer.setPixelRatio(targetPr);
    resize();
  }
  renderer.shadowMap.enabled = state.showShadows && !ultraDenseWebGL;

  // Compute global center for Exploded View offsets
  const explodeShift = assembly.explodeOffsets(state.doc);
  const solidOffsets = [];
  state.doc.items.forEach((f, i) => {
    if (i >= limit || f.hidden) return;
    if (line(f) && !state.showSketches) return;

    const tItem0 = performance.now();
    const made = evaluate(f);
    const g = made.geometry;
    state.bodyIssues[i] = featureIssues(f, made.issues);
    const tItemMs = performance.now() - tItem0;
    const triCount = line(f)
      ? 0
      : g.index
        ? Math.floor(g.index.count / 3)
        : Math.floor((g.attributes?.position?.count || 0) / 3);
    state.rebuildTimings.push({
      name: f.name || f.type,
      type: f.command || (line(f) ? "Sketch" : f.type),
      ms: tItemMs,
      triangles: triCount,
      vertices: g.attributes?.position?.count || 0,
    });
    const isSel = i === state.sel;
    const bodyMat = getMaterial(f.physicalMaterial || state.doc.material);
    const itemDisplay = f.displayStyle || state.displayStyle;
    const isWire = itemDisplay === "Wireframe";
    const isHLR = itemDisplay === "HLR";
    const isHLV = itemDisplay === "HLV";
    const skipHeavyEdges = !isWire && !isHLR && !isHLV && triCount > 120000;
    const showEdges =
      !skipHeavyEdges && (itemDisplay === "Shaded With Edges" || isHLR || isHLV);

    let obj;
    if (line(f)) {
      obj = new T.LineSegments(
        g,
        new T.LineBasicMaterial({
          color: isSel ? 0x1290ff : 0x165bc2,
        }),
      );
    } else {
      let mat;
      if (state.zebraMode && !isWire) {
        mat = createZebraMaterial();
      } else {
        const baseColor = isHLR || isHLV ? "#f8fafd" : f.color || bodyMat.color;
        const finish = !isHLR && !isHLV && f.sourceAppearance;
        mat = new T.MeshPhongMaterial({
          // Line styles show flat white faces, whatever the light.
          emissive: isHLR || isHLV ? 0xffffff : 0x000000,
          color: baseColor,
          specular:
            finish ? new T.Color().setScalar(finish.specular * 0.18) : isHLR || isHLV ? 0x000000 : state.realView ? bodyMat.specular : 0x333a44,
          shininess: finish ? Math.max(1, finish.shininess * 128) : isHLR || isHLV ? 0 : state.realView ? bodyMat.shininess : 22,
          side: T.DoubleSide,
          // Keep a pickable mesh while drawing only CAD edges in wireframe.
          colorWrite: !isWire,
          depthWrite: !isWire,
          transparent: !!f.transparent,
          opacity: f.transparent ? 1 - (finish?.transparency || 0.52) : 1,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
      }
      obj = new T.Mesh(g, mat);
      obj.castShadow = state.showShadows && !ultraDenseWebGL && !isWire && !isHLR && !isHLV;
      obj.receiveShadow = state.showShadows && !ultraDenseWebGL && !isWire && !isHLR && !isHLV;

      if (showEdges || isWire) {
        const edgeGeom = modelEdges(g);
        obj.add(
          new T.LineSegments(
            edgeGeom,
            new T.LineBasicMaterial({
              depthTest: !isWire,
              color: isSel ? 0x004ec4 : 0x1d252e,
            }),
          ),
        );
        // Edges behind the faces, in gray.
        if (isHLV)
          obj.add(
            new T.LineSegments(
              edgeGeom,
              new T.LineBasicMaterial({ depthFunc: T.GreaterDepth, depthWrite: false, color: 0x9aa5b1 }),
            ),
          );
      }
    }

    if (state.exploded && !line(f)) {
      const c = new T.Box3().setFromBufferAttribute(g.attributes.position).getCenter(new T.Vector3());
      const shift = explodeShift.get(f.cadId) || new T.Vector3();
      obj.position.copy(shift);
      solidOffsets.push([c, c.clone().add(shift)]);
    }

    obj.userData.physicalMaterial = f.physicalMaterial;
    obj.userData.appearanceColor = f.color || bodyMat.color;
    obj.userData.baseColor = line(f)
      ? 0x165bc2
      : isHLR || isHLV
        ? "#f8fafd"
        : f.color || bodyMat.color;
    obj.userData.id = i;
    if (obj.isMesh) decorations(obj, f);
    model.add(obj);
  });

  // Draw dashed red explode lines when Exploded View is active
  if (state.exploded && solidOffsets.length) {
    for (const [p1, p2] of solidOffsets) {
      if (p1.distanceTo(p2) < 1) continue;
      const lg = new T.BufferGeometry().setFromPoints([p1, p2]);
      const l = new T.Line(
        lg,
        new T.LineDashedMaterial({
          color: 0x2068c7,
          dashSize: 5,
          gapSize: 3,
        }),
      );
      l.computeLineDistances();
      explodeLines.add(l);
    }
  }

  // Position shadow floor just below lowest model Y
  const box = new T.Box3().setFromObject(model);
  shadowFloor.visible =
    state.showShadows && !ultraDenseWebGL && !box.isEmpty() && state.displayStyle.startsWith("Shaded");
  if (!box.isEmpty()) shadowFloor.position.y = box.min.y - 0.35;

  rebuildHelpers();
  state.schemeShown = null;
  state.weldState = drawWelds(assemblyApp(), weldGroup, !isDrawingDoc() && !state.exploded);
  updateComMarker();
  state.totalRebuildMs = performance.now() - tRebuildStart;
  if (state.sectionEditor) state.sectionEditor.refresh();
  else sectionLayer.update(state.sectionState);
  refreshSensors();
  ui();
  render();
}
