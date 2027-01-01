// PropertyManager of the Hole Wizard.
import * as T from "three";
import { profileFrame, throughDepth } from "../../features/extrusion";
import { attach } from "../../features/featureRefs";
import {
  holeLabel, holeOps, holeProblem, holeSize, holeTypes, pipeNames, screwSizes, sizeNames,
} from "../../features/holeWizard";
import { geometry } from "../../features/model";
import { faceOverlay, meshTriangles } from "../../geometry/faces";
import { bounds, size } from "../bodies";
import { activeUnit, fmtLen, line } from "../currentDocument";
import { change } from "../documents";
import { notice, propForm } from "../dom";
import { state } from "../state";
import { render } from "../viewport/camera";
import { clearFace, setReferencePicker } from "../viewport/picking";
import { model, previewGroup, scene, sectionLayer } from "../viewport/scene";
import { openPropertyManager } from "./propertyManager";

// Hole Wizard PropertyManager. editHole is the operation to edit, if any.
export function openHoleWizard(f, editHole) {
  if (!f || line(f)) return notice("Select a solid body for Hole Wizard");
  const box = bounds(f);
  const c = box.getCenter(new T.Vector3());
  const sz = size(f);
  const previewMat = new T.MeshPhongMaterial({
    color: 0xffc824,
    transparent: true,
    opacity: 0.6,
    side: T.DoubleSide,
  });
  const saved=editHole==null?null:f.ops[editHole].holeSpec;
  let defaults=saved?.values||{};
  // Holes saved before the size tables used another list of sizes.
  if(saved&&!saved.tables&&defaults.isoSize){
    const old=f.ops[editHole],head=f.ops[editHole+1]?.item;
    defaults={...defaults,isoSize:0,diameter:old.item.radius*2,
      ...(head&&saved.count>1?{cboreDia:2*(head.radiusTop?head.radiusTop-0.01*Math.tan(T.MathUtils.degToRad(defaults.sinkAngle/2)):head.radius),
        ...(head.radiusTop?{}:{cboreDepth:head.height-0.01})}:{})};
  }
  const unit=activeUnit();
  const showLength=n=>+(n*unit.factor).toPrecision(10);
  let host = saved?.host||state.selectedFace?.support;
  if(saved?.host){
    // A transformed body carries the tool pose with it.
    const moved=profileFrame(f.ops[editHole].item).multiply(new T.Matrix4().fromArray(saved.toolFrame).invert());
    host={matrix:moved.multiply(new T.Matrix4().fromArray(saved.host.matrix)).toArray()};
  }
  let hostPatch = state.selectedFace?.patch;
  const hit = state.selectedFace?.point;
  let local = host
    ? new T.Matrix4().fromArray(host.matrix).invert()
    : null;
  const initial = host && hit ? hit.clone().applyMatrix4(local) : null;
  let extent = host
    ? throughDepth(
        model.children.find((o) => o.userData.id === state.sel),
        local.clone().invert(),
        true,
        0,
      )
    : sz.y + 1;
  const positions=structuredClone(saved?.positions||[]);
  function holeTools(v) {
    const locations = v.multi
      ? [...positions, { x: v.x, z: v.z }]
      : [{ x: v.x, z: v.z }];
    return locations.flatMap((pt) => holeAt({ ...v, ...pt }));
  }
  function holeAt(v) {
    // Cylinders run along local Y. Map it onto the picked face normal.
    return holeOps(v, extent, (obj, y) => {
      if (host) {
        const m = new T.Matrix4()
          .fromArray(host.matrix)
          .multiply(new T.Matrix4().makeTranslation(v.x, v.z, y))
          .multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
        obj.support = { matrix: m.toArray() };
      } else Object.assign(obj, { x: v.x, y: box.max.y + y, z: v.z });
      return obj;
    });
  }
  // Without a picked face the holes sit on the top of the body.
  const topFace = () => {
    const g = model.children.find((o) => o.userData.id === state.sel)?.geometry;
    return g && meshTriangles(g).some((t) => t.normal.y > 0.99999 && Math.abs(t.verts[0].y - box.max.y) < 1e-3)
      ? new T.Matrix4().makeRotationX(-Math.PI / 2).setPosition(c.x, box.max.y, c.z).toArray() : null;
  };
  const link = (ops) => {
    const face = host?.matrix || topFace();
    if (face)
      for (const op of ops)
        op.item.support = attach(state.doc, { matrix: op.item.support?.matrix || new T.Matrix4().toArray(), face }, f);
    return ops;
  };
  const placeHole = ({hit, support, patch, item, edge}) => {
    if (!support || item !== f) return notice("Pick a flat face on the active solid.");
    const controls = propForm.elements;
    if (hostPatch !== patch && !(host && support.matrix.every((x,i)=>Math.abs(x-host.matrix[i])<1e-5))) {
      if (controls.multi.checked && positions.length)
        return notice("Finish these holes or clear Keep previous positions before switching faces.");
      host = support;
      hostPatch = patch;
      positions.length = 0;
      local = new T.Matrix4().fromArray(host.matrix).invert();
      extent = throughDepth(hit.object, local.clone().invert(), true, 0);
      controls.x.previousElementSibling.textContent = "Face X ("+unit.len+")";
      controls.z.previousElementSibling.textContent = "Face Y ("+unit.len+")";
      clearFace();
      state.faceMark = faceOverlay(hit, patch, true, sectionLayer.planesFor(hit.object));
      scene.add(state.faceMark);
    } else if (controls.multi.checked) {
      if (positions.length >= 31) return notice("Accept these positions before adding more holes.");
      positions.push({ x: +controls.x.value/unit.factor, z: +controls.z.value/unit.factor });
    }
    // Clicking a circular edge centers the hole on it.
    const p = (edge?.ring?.center || hit.point).clone().applyMatrix4(local);
    controls.x.value = showLength(p.x);
    controls.z.value = showLength(p.y);
    propForm.oninput();
  };
  openPropertyManager(
    "Hole Specification",
    [
      {
        title: "Hole Specifications",
        fields: {
          holeType: { label: "Type", options: holeTypes, value: defaults.holeType??0 },
          isoSize: { label: "Size", options: sizeNames, value: defaults.isoSize??0 },
          pipeSize: { label: "Size", options: pipeNames, value: defaults.pipeSize??0 },
          fit: { label: "Fit", options: ["Close", "Normal", "Loose"], value: defaults.fit??1 },
          diameter: { internalLength:true, label: "Diameter", value: defaults.diameter??10, min: 0.01 },
          sinkAngle: {
            label: "Included angle (°)",
            value: defaults.sinkAngle??90,
            min: 10,
            max: 170,
          },
          cboreDia: { internalLength:true,label: "Head diameter", value: defaults.cboreDia??16, min: 0.01 },
          cboreDepth: { internalLength:true,label: "Head / Blind Depth", value: defaults.cboreDepth??6, min: 0.01 },
        },
      },
      {
        title: "End Condition",
        fields: {
          end: { label: "End", options: ["Through All", "Blind"], value: defaults.end??0 },
          depth: { internalLength:true,label: "Hole depth", value: defaults.depth??20, min: 0.01 },
          tip: { label: "Drill tip (°)", value: defaults.tip??(saved?180:118), min: 30, max: 180 },
          threadDepth: { internalLength:true,label: "Thread depth", value: defaults.threadDepth??15, min: 0.01 },
        },
      },
      {
        title: "Positions",
        fields: {
          multi: {
            label: "Keep previous positions", type: "checkbox", value: defaults.multi??false,
          },
          x: {
            internalLength:true,label: host ? "Face X" : "X Position",
            value: defaults.x??+(initial?.x ?? c.x).toFixed(5),
          },
          z: {
            internalLength:true,label: host ? "Face Y" : "Z Position",
            value: defaults.z??+(initial?.y ?? c.z).toFixed(5),
          },
        },
      },
    ],
    (v) =>
      change(() => {
        const ops=link(holeTools(v));
        ops[0].holeSpec={values:v,tables:true,label:holeLabel(v,1+(v.multi?positions.length:0)),positions:v.multi?positions:[],count:ops.length,
          host:host?{matrix:host.matrix}:null,toolFrame:profileFrame(ops[0].item).toArray()};
        if(saved){
          // Patterns find the edited hole by the same numbers.
          const old=f.ops.slice(editHole,editHole+saved.count);
          ops.forEach((op,i)=>{if(old[i]?.item.fid)op.item.fid=old[i].item.fid;});
          for(const op of f.ops)if(op.item.seeds?.includes(old[0].item.fid))
            op.item.seeds=op.item.seeds.filter(id=>!old.slice(ops.length).some(o=>o.item.fid===id));
          if(old[0].item.name&&!/ Hole$/.test(old[0].item.name))ops[0].item.name=old[0].item.name;
          f.ops.splice(editHole,saved.count,...ops);
          for(const blend of f.edgeBlends||[])
            if(blend.after>=editHole+saved.count)blend.after+=ops.length-saved.count;
        }else (f.ops??=[]).push(...ops);
        state.expandedNodes.add("feat-"+state.sel);
      }),
    {
      icon: "Hole Wizard",
      status: true,
      info: "Click a planar face to place the hole. Pick more positions on the same face with Keep previous positions.",
      onPreview: (v) => {
        previewGroup.traverse((o) => o.geometry?.dispose());
        previewGroup.clear();
        const controls = propForm.elements;
        const type = v.holeType, preset = !!v.isoSize;
        const show = (key, on, locked = false) => {
          controls[key].closest(".pm-row").hidden = !on;
          controls[key].disabled = !on || locked;
        };
        const size = holeSize(v);
        show("isoSize", type !== 5);
        show("pipeSize", type === 5);
        show("fit", type < 4 && preset);
        show("diameter", type < 4 && !preset);
        show("cboreDia", (type === 1 || type === 2) && !preset);
        show("cboreDepth", type === 3 || (type === 1 && !preset));
        show("sinkAngle", type === 2);
        show("end", type !== 0 && type !== 3);
        show("depth", !size.through && type !== 3);
        show("tip", !size.through);
        show("threadDepth", type === 4 && !size.through);
        const msg = propForm.querySelector(".work-status");
        let list=propForm.querySelector(".hole-list");
        if(!list){
          list=document.createElement("div");list.className="blend-list hole-list";
          controls.multi.closest(".pm-group-content").append(list);
        }
        list.hidden=!v.multi||!positions.length;
        list.replaceChildren(...positions.map(({x,z},index)=>{
          const row=document.createElement("button");row.type="button";
          row.textContent=(index+1)+" · "+fmtLen(x)+", "+fmtLen(z)+" "+unit.len;
          row.title="Remove position";
          row.onclick=()=>{positions.splice(index,1);propForm.oninput();};
          return row;
        }));
        const duplicate=v.multi&&positions.some(p=>Math.hypot(p.x-v.x,p.z-v.z)<1e-6);
        const problem = duplicate ? "Select a different hole position."
          : propForm.checkValidity() ? holeProblem(v) : "Enter a valid value in each highlighted field.";
        const valid = !problem;
        propForm.querySelector(".pm-ok").disabled = !valid;
        msg.classList.toggle("invalid", !valid);
        if (!valid) {
          msg.textContent = problem;
          return render();
        }
        const number = (v.multi ? positions.length : 0) + 1;
        msg.textContent =
          number + " × " + (size.thread ? size.thread.thread + " · tap drill " : "") + "Ø" +
          showLength(size.dia) + " " + unit.len +
          (type === 1 || type === 2 ? " · head Ø" + showLength(size.headDia) + " " + unit.len : "") +
          (size.through ? " · through" : " · depth " + showLength(size.depth) + " " + unit.len);
        previewMat.depthTest = false;
        previewMat.opacity = 0.48;
        for (const op of holeTools(v)) {
          const mesh = new T.Mesh(geometry(op.item), previewMat);
          mesh.renderOrder = 6;
          previewGroup.add(mesh);
        }
        render();
      },
      onCleanup: () => {
        setReferencePicker(null);
        clearFace();

        previewGroup.traverse((o) => o.geometry?.dispose());
        previewGroup.clear();
        previewMat.dispose();
        render();
      },
    },
  );
  setReferencePicker(placeHole);
  propForm.elements.isoSize.addEventListener("change", (e) => {
    const spec = screwSizes[+e.target.value - 1];
    if (spec) propForm.elements.sinkAngle.value = spec.angle;
    propForm.oninput();
  });
  return;
}
