import { keepSplits, moveSplits } from "./reshape";
import { spaceOf } from "../geometry/curves3d";
import { profileFrame, throughDepth } from "./extrusion";
import { applyBlend } from "./edgeBlends";
import { blockBlend, cavityTool } from "./modifiers";
import { formGeometry, revolveGeometry } from "./solidFeatures";
import { wirePoints } from "../sketch/sketcher";
import { spaceLines } from "../sketch/sketch3d";
import { sheetGeometry } from "../sheetMetal/sheetMetal";
import { memberGeometry, boxFrame } from "../weldments/members";
import { meshOf, surfaceGeometry } from "../surfaces/surfaces";
import { moldGeometry } from "../molds/molds";
import { gussetOutline } from "../weldments/weldPanels";
import { applyBodyFeature, isBodyFeature } from "./bodyFeatures";
import { cutSheet, inState, unrolled } from "../sheetMetal/sheetUnroll";
import { csg, moveFaces, planeCut, untilBody, withMesh } from "../geometry/solidOps";
import { resolveMeshSync } from "../files/diskStore.js";
import * as T from "three";
import { Brush, Evaluator, SUBTRACTION, ADDITION, INTERSECTION } from "three-bvh-csg";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  ensureSketchEntities,
  extractSketchShapes,
  extractThinFeatureShapes,
} from "../sketch/sketcher";

const tau = Math.PI * 2;

export const MATERIALS = [
  {
    name: "Plain Carbon Steel",
    category: "Steel",
    density: 7.8,
    color: "#bfc7d0",
    specular: 0x626b75,
    shininess: 46,
  },
  {
    name: "AISI 304",
    category: "Steel",
    density: 8.0,
    color: "#cfd6de",
    specular: 0x85909e,
    shininess: 72,
  },
  {
    name: "Cast Carbon Steel",
    category: "Steel",
    density: 7.8,
    color: "#9ba5b0",
    specular: 0x3b424a,
    shininess: 22,
  },
  {
    name: "6061 Alloy",
    category: "Aluminum Alloys",
    density: 2.7,
    color: "#d6dde5",
    specular: 0x909aa6,
    shininess: 68,
  },
  {
    name: "Brass",
    category: "Copper Alloys",
    density: 8.5,
    color: "#d6b359",
    specular: 0x967c35,
    shininess: 78,
  },
  {
    name: "Copper",
    category: "Copper Alloys",
    density: 8.9,
    color: "#c97c57",
    specular: 0x8f563a,
    shininess: 64,
  },
  {
    name: "Titanium",
    category: "Other Metals",
    density: 4.5,
    color: "#adb4bc",
    specular: 0x6d747d,
    shininess: 54,
  },
  {
    name: "ABS",
    category: "Plastics",
    density: 1.02,
    color: "#e6e8eb",
    specular: 0x454545,
    shininess: 35,
  },
  {
    name: "Acrylic (Medium-high impact)",
    category: "Plastics",
    density: 1.2,
    color: "#5b92cc",
    specular: 0x7098c4,
    shininess: 85,
  },
  {
    name: "Matte Rubber",
    category: "Rubber",
    density: 1.15,
    color: "#3e434a",
    specular: 0x1a1c1f,
    shininess: 8,
  },
];

export const getMaterial = (name) =>
  MATERIALS.find((m) => m.name === name) || MATERIALS[0];

export const example = () => ({
  name: "Bearing Support",
  docType: "Part",
  material: "Plain Carbon Steel",
  units: "MMGS",
  customProps: {
    Description: "Pillow Block Bearing Support",
    PartNo: "SW2014-BRG-01",
    DrawnBy: "Engineer",
    Revision: "A",
  },
  planes: [],
  items: [
    {
      type: "Base",
      name: "Base-Extrude1",
      sketchName: "Sketch1",
      width: 160,
      length: 92,
      height: 12,
      hole: 6,
    },
    {
      type: "Upright",
      name: "Boss-Extrude1",
      sketchName: "Sketch2",
      radius: 39,
      bore: 21,
      height: 65,
      depth: 34,
    },
    ...[-1, 1].map((side, i) => ({
      type: "Rib",
      name: "Rib" + (i + 1),
      sketchName: "Sketch" + (i + 3),
      side,
      width: 10,
      height: 48,
    })),
    {
      type: "Hub",
      name: "Boss-Extrude2",
      sketchName: "Sketch5",
      radius: 32,
      bore: 21,
      length: 52,
    },
    {
      type: "Bearing",
      name: "Bushing",
      sketchName: "Sketch6",
      radius: 21,
      bore: 16,
      length: 54,
      color: "#d4b461",
    },
  ],
});

function sample(name, items) {
  return {
    name,
    items,
    docType: "Part",
    planes: [],
    material: "Plain Carbon Steel",
    units: "MMGS",
    customProps: { Description: name },
  };
}

export const presets = {
  "Sheet Metal Tray": () =>
    sample("Sheet Metal Tray", [
      {
        type: "SheetMetal",
        command: "Base Flange/Tab",
        name: "Base-Flange1",
        thickness: 1.5,
        radius: 2,
        kFactor: 0.42,
        flat: false,
        orientation: 0,
        profile: {
          type: "Sketch",
          plane: "Top",
          entities: [
            { kind: "rect", x1: -65, x2: 65, y1: -40, y2: 40 },
            ...[-48, 48].flatMap((cx) =>
              [-25, 25].map((cy) => ({ kind: "circle", cx, cy, r: 4 })),
            ),
          ],
        },
        bends: [20, 30, 20, 30].map((length) => ({
          length,
          angle: 90,
          reverse: false,
        })),
      },
    ]),
  "Lofted Surface": () =>
    sample("Lofted Surface", [
      {
        type: "Surface",
        command: "Lofted Surface",
        name: "Lofted-Surface1",
        color: "#87c5dc",
        radius: 47,
        endRadius: 19,
        shift: 30,
        height: 75,
        twist: 50,
      },
    ]),
  "Split Mold": () => {
    const source = {
      type: "Cylinder",
      name: "Pattern",
      radius: 25,
      height: 45,
    };
    return sample("Split Mold", [
      { ...source, hidden: true },
      ...[false, true].map((upper) => ({
        type: "Mold",
        command: "Tooling Split",
        name: upper ? "Cavity1" : "Core1",
        source,
        upper,
        gap: 48,
        axis: 1,
        offset: 0,
        shrink: 1,
        margin: 15,
        color: upper ? "#96bbce" : "#b9c3d3",
      })),
    ]);
  },
  "Welded Frame": () =>
    sample(
      "Welded Frame",
      boxFrame({
        span: 400,
        rise: 225,
        run: 240,
        width: 20,
        height: 20,
        wall: 2,
        section: 0,
        lower: true,
      }).map((m, i) => ({ ...m, name: "Primary-Member" + (i + 1) })),
    ),
  "Bearing Support": example,
  "Flange Coupling": () => ({
    name: "Flange Coupling",
    docType: "Part",
    material: "AISI 304",
    units: "MMGS",
    customProps: {
      Description: "4-Bolt Shaft Flange Coupling",
      PartNo: "SW2014-FLG-04",
      DrawnBy: "Engineer",
      Revision: "A",
    },
    planes: [],
    items: [
      {
        type: "Flange",
        name: "Boss-Extrude1",
        sketchName: "Sketch1",
        radius: 58,
        bore: 18,
        height: 14,
        boltRadius: 43,
        hole: 5.5,
        holes: 6,
      },
      {
        type: "Hub",
        name: "Boss-Extrude2",
        sketchName: "Sketch2",
        radius: 29,
        bore: 18,
        length: 44,
        y: -43,
        rx: 90,
      },
    ],
  }),
  "L-Bracket": () => ({
    name: "L-Bracket",
    docType: "Part",
    material: "6061 Alloy",
    units: "MMGS",
    customProps: {
      Description: "Mounting L-Bracket",
      PartNo: "SW2014-BRK-02",
      DrawnBy: "Engineer",
      Revision: "A",
    },
    planes: [],
    items: [
      {
        type: "Block",
        name: "Base-Extrude1",
        sketchName: "Sketch1",
        width: 90,
        height: 12,
        depth: 56,
        fillet: 1.5,
        y: 6,
      },
      {
        type: "Block",
        name: "Boss-Extrude1",
        sketchName: "Sketch2",
        width: 12,
        height: 70,
        depth: 56,
        fillet: 1.5,
        x: -39,
        y: 41,
      },
      {
        type: "Rib",
        name: "Rib1",
        sketchName: "Sketch3",
        side: 1,
        width: 8,
        height: 46,
        x: -71,
        y: 0,
      },
    ],
  }),
};

function addHole(s, x, y, r) {
  const p = new T.Path();
  p.absarc(x, y, r, 0, tau, true);
  s.holes.push(p);
}

function extrudeShape(s, d, b = 0, chamfer = 0, draftDeg = 0, inset = false) {
  const bevel = Math.min(Math.max(b, chamfer), Math.max(0, d / 2 - 0.05));
  const segs = chamfer > b ? 1 : 3;
  const g = new T.ExtrudeGeometry(s, {
    depth: Math.max(0.05, d - 2 * bevel),
    bevelEnabled: bevel > 0.001,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: inset ? -bevel : 0,
    bevelSegments: segs,
    curveSegments: 48,
  });
  g.translate(0, 0, bevel);
  if (draftDeg && Math.abs(draftDeg) > 0.01) {
    const pos = g.attributes.position;
    const rad = (draftDeg * Math.PI) / 180;
    const box = new T.Box3().setFromBufferAttribute(pos);
    const cx = (box.min.x + box.max.x) / 2;
    const cy = (box.min.y + box.max.y) / 2;
    const span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, 1) / 2;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      const shrink = Math.max(0.15, 1 - (z * Math.tan(rad)) / span);
      pos.setX(i, cx + (pos.getX(i) - cx) * shrink);
      pos.setY(i, cy + (pos.getY(i) - cy) * shrink);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  }
  return g;
}

function makeRoundedBox(w, h, d, fillet = 0, chamfer = 0) {
  const r = Math.min(Math.max(fillet, chamfer), Math.min(w, h, d) * 0.4);
  if (r <= 0.01) return new T.BoxGeometry(w, h, d);
  const s = new T.Shape();
  const x = w / 2,
    y = h / 2;
  if (chamfer > fillet) {
    s.moveTo(-x + r, -y);
    s.lineTo(x - r, -y);
    s.lineTo(x, -y + r);
    s.lineTo(x, y - r);
    s.lineTo(x - r, y);
    s.lineTo(-x + r, y);
    s.lineTo(-x, y - r);
    s.lineTo(-x, -y + r);
    s.closePath();
  } else {
    s.moveTo(-x + r, -y);
    s.lineTo(x - r, -y);
    s.absarc(x - r, -y + r, r, -tau / 4, 0);
    s.lineTo(x, y - r);
    s.absarc(x - r, y - r, r, 0, tau / 4);
    s.lineTo(-x + r, y);
    s.absarc(-x + r, y - r, r, tau / 4, tau / 2);
    s.lineTo(-x, -y + r);
    s.absarc(-x + r, -y + r, r, tau / 2, tau * 0.75);
  }
  return extrudeShape(s, d, fillet > 0 ? r * 0.45 : 0, chamfer > 0 ? r * 0.45 : 0)
    .translate(0, 0, -d / 2);
}

function makeSlotShape(a, b, radius) {
  const s = new T.Shape();
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const ang = Math.atan2(dy, dx);
  const r = Math.max(radius || 8, 1);
  s.absarc(a[0], a[1], r, ang + Math.PI / 2, ang + (3 * Math.PI) / 2, false);
  s.absarc(b[0], b[1], r, ang - Math.PI / 2, ang + Math.PI / 2, false);
  s.closePath();
  return s;
}

function shape(f) {
  let s = new T.Shape();
  const { width: w, height: h, radius: r, length: l, depth: d } = f;
  switch (f.type) {
    case "Form":
      return formGeometry(f, geometry);
    case "SheetMetal":
      return sheetGeometry(f);
    case "Surface":
    case "Thicken":
      return surfaceGeometry(f, geometry);
    case "Member":
      return memberGeometry(f);
    case "EndCap":
    case "Gusset": {
      if (f.type === "Gusset") {
        s.setFromPoints(gussetOutline(f));
        s.closePath();
      } else if (f.round) s.absarc(0, 0, f.width / 2, 0, tau);
      else {
        const a = f.width / 2,
          b = f.height / 2;
        s.moveTo(-a, -b);
        s.lineTo(a, -b);
        s.lineTo(a, b);
        s.lineTo(-a, b);
        s.closePath();
      }
      return new T.ExtrudeGeometry(s, {
        depth: f.thickness,
        bevelEnabled: false,
        curveSegments: 36,
      })
        .translate(
          0,
          0,
          f.type === "Gusset" ? [-f.thickness / 2, 0, -f.thickness][f.side || 0] + (f.offset || 0) : f.start ? -f.thickness : 0,
        )
        .applyMatrix4(new T.Matrix4().fromArray(f.frame));
    }
    case "Mold":
      return moldGeometry(f, geometry);
    case "Imported": {
      const g = new T.BufferGeometry();
      const cached = !f.positions?.length && f.meshRef ? resolveMeshSync(f.meshRef) : null;
      const srcPos = f.positions?.length >= 9 ? f.positions : cached?.positions;
      const srcNorm = f.normals?.length ? f.normals : cached?.normals;
      const srcIdx = f.indices?.length ? f.indices : cached?.indices;
      const srcEnds = f.faceEnds?.length ? f.faceEnds : cached?.faceEnds;
      const raw = srcPos?.length >= 9 ? srcPos : [0, 0, 0, 10, 0, 0, 0, 10, 0];
      g.setAttribute("position", new T.BufferAttribute(new Float32Array(raw), 3));
      if (srcIdx?.length) {
        if (srcIdx instanceof Uint32Array || srcIdx instanceof Uint16Array) {
          g.setIndex(new T.BufferAttribute(srcIdx, 1));
        } else {
          g.setIndex(srcIdx);
        }
      }
      // Booleans retessellate the body, invalidating import triangle IDs.
      if (g.index && !f.ops?.length && !f.shell) {
        const ends = srcEnds ? Array.from(srcEnds) : null;
        if (
          Array.isArray(ends) && ends.at(-1) === g.index.count / 3 &&
          ends.every((end, i) => Number.isInteger(end) && end > (ends[i-1] ?? 0))
        ) g.userData.faceEnds = ends;
        else if (f.format === "Parasolid") g.userData.legacyParasolid = true;
      }
      if (srcNorm?.length === raw.length)
        g.setAttribute("normal", new T.BufferAttribute(new Float32Array(srcNorm), 3));
      else g.computeVertexNormals();
      g.setAttribute("uv", new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (f.scale && Math.abs(f.scale - 1) > 1e-4) {
        g.scale(f.scale, f.scale, f.scale);
      }
      return g;
    }
    case "Base": {
      const x = w / 2,
        y = l / 2,
        a = Math.min(10, x * 0.4, y * 0.4);
      s.moveTo(-x + a, -y);
      s.lineTo(x - a, -y);
      s.absarc(x - a, -y + a, a, -tau / 4, 0);
      s.lineTo(x, y - a);
      s.absarc(x - a, y - a, a, 0, tau / 4);
      s.lineTo(-x + a, y);
      s.absarc(-x + a, y - a, a, tau / 4, tau / 2);
      s.lineTo(-x, -y + a);
      s.absarc(-x + a, -y + a, a, tau / 2, tau * 0.75);
      for (const i of [-1, 1])
        for (const j of [-1, 1]) addHole(s, i * (x - 15), j * (y - 15), f.hole);
      return extrudeShape(s, h, f.fillet ?? 0.8, f.chamfer ?? 0).rotateX(
        -tau / 4,
      );
    }
    case "Flange": {
      s.absarc(0, 0, r, 0, tau);
      if (f.bore > 0) addHole(s, 0, 0, f.bore);
      const count = f.holes || 6;
      const br = f.boltRadius || r * 0.72;
      for (let i = 0; i < count; i++) {
        const ang = (i * tau) / count;
        addHole(s, Math.cos(ang) * br, Math.sin(ang) * br, f.hole || 5);
      }
      return extrudeShape(s, h || 14, f.fillet ?? 0.8, f.chamfer ?? 0).rotateX(
        -tau / 4,
      );
    }
    case "Upright":
      s.moveTo(-r, 12);
      s.lineTo(r, 12);
      s.lineTo(r, h);
      s.absarc(0, h, r, 0, tau / 2);
      s.closePath();
      addHole(s, 0, h, f.bore);
      return extrudeShape(s, d, f.fillet ?? 0.7, f.chamfer ?? 0).translate(
        0,
        0,
        -d / 2,
      );
    case "Rib":
      s.moveTo(38, 12);
      s.lineTo(71, 12);
      s.lineTo(38, 12 + h);
      s.closePath();
      return extrudeShape(s, w, f.fillet ?? 0.6, f.chamfer ?? 0)
        .translate(0, 0, -w / 2)
        .rotateY(f.side === 1 ? 0 : Math.PI);
    case "Bearing":
    case "Hub":
      s.absarc(0, 0, r, 0, tau);
      addHole(s, 0, 0, f.bore);
      return extrudeShape(s, l, f.fillet ?? 0.45, f.chamfer ?? 0).translate(
        0,
        65,
        -l / 2,
      );
    case "Block":
      if (f.blend && (f.fillet || f.chamfer)) return blockBlend(f);
      return makeRoundedBox(w, h, d, f.fillet || 0, f.chamfer || 0);
    case "Cylinder": {
      if (f.tip) {
        // Blind drill point. The stated height runs to the full diameter.
        const drop = r / Math.tan(T.MathUtils.degToRad(f.tip / 2));
        return new T.LatheGeometry(
          [
            [0, -h / 2 - drop],
            [r, -h / 2],
            [f.radiusTop ?? r, h / 2],
            [0, h / 2],
          ].map((p) => new T.Vector2(...p)),
          72,
        );
      }
      if (f.fillet || f.chamfer) {
        s.absarc(0, 0, r, 0, tau);
        return extrudeShape(s, h, f.fillet || 0, f.chamfer || 0, 0, f.blend)
          .translate(0, 0, -h / 2)
          .rotateX(-tau / 4);
      }
      return new T.CylinderGeometry(
        f.radiusTop ?? r,
        f.radiusBottom ?? r,
        h,
        72,
      );
    }
    case "Sphere":
      return new T.SphereGeometry(r, 48, 32);
    case "HexNut": {
      const rr = r || 12;
      for (let i = 0; i < 6; i++) {
        const a = (i * tau) / 6;
        const px = Math.cos(a) * rr,
          py = Math.sin(a) * rr;
        if (i === 0) s.moveTo(px, py);
        else s.lineTo(px, py);
      }
      s.closePath();
      addHole(s, 0, 0, f.bore || rr * 0.52);
      return extrudeShape(s, h || 9, 0.4, 0.8)
        .translate(0, 0, -(h || 9) / 2)
        .rotateX(-tau / 4);
    }
    case "Sweep": {
      const pathPts =
        f.pathPoints?.length >= 2
          ? f.pathPoints.map((p) => new T.Vector3(p[0], p[1], p[2] || 0))
          : [
              new T.Vector3(0, 0, 0),
              new T.Vector3(0, f.height * 0.45 || 25, 0),
              new T.Vector3(f.span * 0.5 || 35, f.height * 0.85 || 48, 0),
              new T.Vector3(f.span || 70, f.height || 55, 0),
            ];
      const curve = new T.CatmullRomCurve3(pathPts);
      const circle = new T.Shape();
      circle.absarc(0, 0, f.radius || 8, 0, tau);
      return new T.ExtrudeGeometry(circle, {
        steps: 64,
        extrudePath: curve,
        bevelEnabled: false,
        curveSegments: 16,
      });
    }
    case "Loft": {
      const hLoft = f.height || 50;
      const segs = 64;
      const sampleProfile = (kind, rVal, wVal, yVal) => {
        const pts = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          if (kind === "Square") {
            const perim = t * 4;
            const half = wVal / 2;
            let px = 0,
              pz = 0;
            if (perim < 1) {
              px = -half + perim * wVal;
              pz = -half;
            } else if (perim < 2) {
              px = half;
              pz = -half + (perim - 1) * wVal;
            } else if (perim < 3) {
              px = half - (perim - 2) * wVal;
              pz = half;
            } else {
              px = -half;
              pz = half - (perim - 3) * wVal;
            }
            pts.push([px, yVal, pz]);
          } else {
            const ang = t * tau - Math.PI * 0.75;
            pts.push([Math.cos(ang) * rVal, yVal, Math.sin(ang) * rVal]);
          }
        }
        return pts;
      };
      const pBot = sampleProfile(
        f.bottomKind || "Square",
        f.bottomSize / 2 || 28,
        f.bottomSize || 56,
        0,
      );
      const pTop = sampleProfile(
        f.topKind || "Circle",
        f.topSize / 2 || 18,
        f.topSize || 36,
        hLoft,
      );
      const rings = 24;
      const positions = [];
      const indices = [];
      for (let rIdx = 0; rIdx <= rings; rIdx++) {
        const u = rIdx / rings;
        // Smoothstep blend for organic SolidWorks Loft curvature
        const k = u * u * (3 - 2 * u);
        for (let i = 0; i <= segs; i++) {
          positions.push(
            pBot[i][0] * (1 - k) + pTop[i][0] * k,
            pBot[i][1] * (1 - u) + pTop[i][1] * u,
            pBot[i][2] * (1 - k) + pTop[i][2] * k,
          );
        }
      }
      const stride = segs + 1;
      for (let rIdx = 0; rIdx < rings; rIdx++) {
        for (let i = 0; i < segs; i++) {
          const a = rIdx * stride + i;
          const b = a + 1;
          const c = (rIdx + 1) * stride + i;
          const dIdx = c + 1;
          indices.push(a, c, b, b, c, dIdx);
        }
      }
      // Bottom and Top caps
      const botCenterIdx = positions.length / 3;
      positions.push(0, 0, 0);
      const topCenterIdx = positions.length / 3;
      positions.push(0, hLoft, 0);
      for (let i = 0; i < segs; i++) {
        indices.push(botCenterIdx, i, i + 1);
        const ti = rings * stride + i;
        indices.push(topCenterIdx, ti + 1, ti);
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
      g.setIndex(indices);
      g.computeVertexNormals();
      return g;
    }
    case "Sketch": {
      if (f.space) return new T.BufferGeometry().setFromPoints(spaceLines(spaceOf(f, geometry)));
      ensureSketchEntities(f);
      let shapes = f.thin
        ? extractThinFeatureShapes(f)
        : extractSketchShapes(f);

      if (!f.thin && f.contours && (d || f.revolve)) {
        if (!f.contours.length || f.contours.some(i=>!shapes[i]))
          throw Error("Choose at least one available sketch contour.");
        shapes=f.contours.map(i=>shapes[i]);
      }
      if (f.revolve && f.axisKind != null) return revolveGeometry(shapes, f);
      if (f.revolve) {
        const mainShape = shapes[0];
        if (!mainShape) return new T.BufferGeometry();
        const profile = mainShape
          .getPoints(48)
          .map((p) => new T.Vector2(Math.max(0.01, p.x - f.axisX), p.y));
        if (T.ShapeUtils.isClockWise(profile)) profile.reverse();
        profile.push(profile[0].clone());
        const angleRad =
          (T.MathUtils.clamp(f.angle || 360, 5, 360) * tau) / 360;
        return new T.LatheGeometry(profile, 72, 0, angleRad).translate(
          f.axisX,
          0,
          0,
        );
      }

      if (!d) {
        // Un-extruded 3D sketch preview wire
        const allPts = [];
        for (const e of f.entities) {
          const pts = wirePoints(e);
          if (e.kind === "point") {
            const [x, y] = pts[0];
            allPts.push(
              new T.Vector3(x - 1, y, 0),
              new T.Vector3(x + 1, y, 0),
              new T.Vector3(x, y - 1, 0),
              new T.Vector3(x, y + 1, 0),
            );
          }
          for (let i = 1; i < pts.length; i++)
            allPts.push(
              new T.Vector3(...pts[i - 1], 0),
              new T.Vector3(...pts[i], 0),
            );
        }
        return new T.BufferGeometry().setFromPoints(
          allPts.length ? allPts : [new T.Vector3(0, 0, 0)],
        );
      }

      if (f.sideBounds) shapes = otherSide(shapes, f.sideBounds);
      const geoms = shapes.map((sh) => extrudeProfile(sh, f));
      if (!geoms.length) throw Error("No extrudable profile. Check sketch contours or enable Thin Feature.");
      if (geoms.length === 1) return geoms[0];
      const merged = mergeGeometries(
        geoms.map((g) => (g.index ? g.toNonIndexed() : g)),
        false,
      );
      geoms.forEach((g) => g.dispose());
      return merged;
    }
  }
}

// A cut with Flip Side to Cut removes everything outside the profile.
function otherSide(shapes, [x, y, u, v]) {
  const outer = new T.Shape(
    [
      [x, y],
      [u, y],
      [u, v],
      [x, v],
    ].map((p) => new T.Vector2(...p)),
  );
  outer.holes = shapes.map((sh) => new T.Path(sh.getPoints(48).reverse()));
  return [
    outer,
    ...shapes.flatMap((sh) => sh.holes.map((h) => new T.Shape(h.getPoints(48).reverse()))),
  ];
}

// Direction 1 runs along the sketch normal, or against it when reversed.
// Direction 2 runs the other way. Each has its own draft from the sketch plane.
function extrudeProfile(sh, f) {
  const d = f.depth,
    d2 = f.depth2 > 0 ? f.depth2 : 0,
    total = d + d2;
  const mid = f.endCondition === "Mid Plane";
  const draft = (f.draft || 0) * (f.draftOut ? -1 : 1),
    draft2 = f.draft2 == null ? draft : f.draft2 * (f.draft2Out ? -1 : 1);
  const low = mid ? -total / 2 : f.reverse ? -d : -d2,
    high = low + total;
  let g;
  if (f.fillet || f.chamfer || (!draft && !draft2 && !f.endPlane))
    return extrudeShape(sh, total, f.fillet || 0, f.chamfer || 0, 0, f.blend)
      .translate(0, 0, low);
  const tan = (a) => Math.tan(T.MathUtils.degToRad(a));
  const up = f.reverse ? draft2 : draft,
    down = f.reverse ? draft : draft2;
  // Walls on either side of the sketch plane tilt on their own. Draft each
  // side as a solid, then join them without the shared section.
  const side = (from, to, angle) => {
    const part = new T.ExtrudeGeometry(sh, {
      depth: to - from,
      bevelEnabled: false,
      curveSegments: 48,
    }).translate(0, 0, from);
    if (!angle) return part;
    return moveFaces(
      part,
      (t, v) =>
        Math.abs(t.normal.z) > 0.5 ? null : -Math.abs(v.z) * tan(angle),
      "Reduce the draft angle or depth. Opposite walls meet before the end.",
      [new T.Vector3(0, 0, 1)],
    );
  };
  if (low < -1e-9 && high > 1e-9 && (draft || draft2)) {
    const points = [];
    for (const part of [side(low, 0, down), side(0, high, up)]) {
      const p = (part.index ? part.toNonIndexed() : part).attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        if ([0, 1, 2].every((k) => Math.abs(p.getZ(i + k)) < 1e-6)) continue;
        for (let k = 0; k < 3; k++)
          points.push(new T.Vector3().fromBufferAttribute(p, i + k));
      }
    }
    g = meshOf(points);
  } else g = side(low, high, low < -1e-9 ? down : up);
  if (f.endPlane) {
    const n = new T.Vector3(...f.endPlane.normal),
      o = new T.Vector3(...f.endPlane.origin);
    const sketchSide = -o.dot(n) > 0;
    g = planeCut(g, n, o, sketchSide);
  }
  return g;
}

// Through cuts are evaluated against the material at this point in
// history. Resizing the parent must not turn a through hole into a pocket.
function cutterFor(g, op) {
  let part = op.item;
  const mesh = { geometry: g, matrixWorld: new T.Matrix4() };
  if (part.type === "Sketch" && !part.revolve && (part.depth || part.endCondition)) {
    const frame = profileFrame(part);
    const measure = (reverse) =>
      throughDepth(mesh, frame, reverse, part.faceOffset || 0);
    if (op.cut && part.flipSide) {
      const box = new T.Box3()
        .setFromBufferAttribute(g.attributes.position)
        .applyMatrix4(frame.clone().invert())
        .expandByScalar(5);
      part = {
        ...part,
        sideBounds: [box.min.x, box.min.y, box.max.x, box.max.y],
      };
    }
    if (part.endCondition?.startsWith("Through All")) {
      const both = part.endCondition === "Through All - Both";
      const depth = both
        ? Math.max(measure(true), measure(false))
        : measure(part.reverse);
      if (depth <= 0)
        throw Error(
          (op.cut ? "Through cut" : "Through All") +
            " points away from the target. Reverse its direction.",
        );
      part = { ...part, depth, depth2: both ? depth : part.depth2 };
    }
    if (part.end2 === "Through All") {
      const depth2 = measure(!part.reverse);
      if (depth2 <= 0) throw Error("No material lies in direction 2.");
      part = { ...part, depth2 };
    }
    return part;
  }
  if (part.type === "Cylinder" && part.throughHole) {
    const frame = profileFrame(part),
      axis = new T.Vector3().fromArray(frame.elements, 4);
    const center = new T.Vector3().setFromMatrixPosition(frame).dot(axis);
    const p = g.attributes.position,
      v = new T.Vector3();
    let extent = part.height / 2;
    for (let i = 0; i < p.count; i++)
      extent = Math.max(
        extent,
        Math.abs(v.fromBufferAttribute(p, i).dot(axis) - center) + 0.01,
      );
    return { ...part, height: extent * 2 };
  }
  return part;
}
export const toolMesh = (g, op) => geometry(g ? cutterFor(g, op) : op.item, g, op.cut);

// While a part rebuilds, a failing feature is skipped and reported, so the
// rest of the part stays available. Previews and tests see the error itself.
let issues = null;
export function evaluate(f) {
  const outer = issues;
  issues = [];
  try {
    const g = geometry(f);
    return { geometry: g, issues };
  } catch (error) {
    const g = new T.BufferGeometry().setFromPoints(
      [0, 0, 0].map(() => new T.Vector3()),
    );
    g.computeVertexNormals();
    return {
      geometry: g,
      failed: true,
      issues: [{ name: f.name, message: error.message, base: true }, ...issues],
    };
  } finally {
    issues = outer;
  }
}
function attempt(name, key, run, fallback) {
  if (!issues) return run();
  try {
    const g = run();
    if (!g.attributes.position?.count)
      throw Error("The feature leaves no solid.");
    return g;
  } catch (error) {
    issues.push({ name, message: error.message, ...key });
    return fallback;
  }
}

// `around` is the body this tool will join or cut.
export function geometry(f, around, cut) {
  return withMesh(f, () => solid(f, around, cut));
}
function solid(f, around, cut) {
  const next = f.endCondition === "Up to Next",
    until = next || f.endCondition === "Up to Body";
  let stop;
  if (f.type === "Sketch" && until && !f.revolve) {
    stop = next && around ? around : f.until && geometry(f.until);
    if (!stop)
      throw Error("Select the body where this extrusion ends.");
    const reach = throughDepth(
      { geometry: stop, matrixWorld: new T.Matrix4() },
      profileFrame(f),
      f.reverse,
      f.faceOffset || 0,
    );
    if (reach <= 0)
      throw Error("No surface lies in this direction. Reverse the feature.");
    f = { ...f, depth: reach + 20 };
  }
  // A sheet that was cut is laid flat with its cuts. Features made on the flat
  // pattern belong to it alone.
  const folded = cutSheet(f);
  let g = folded ? unrolled(f, geometry(folded)) : shape(f);
  // Blend in the source frame before placement. Replay later edge features at
  // their original point in the boolean history so new cuts do not move picks.
  const blend = (after, shelled = false) => {
    for (const [k, op] of (f.edgeBlends || []).entries())
      if (op.after === after && !!op.shelled === shelled && !op.suppressed && inState(f, op))
        g = attempt(
          op.name || (op.round ? "Fillet" : "Chamfer") + (k + 1),
          { blend: k },
          () => keepSplits(g, applyBlend(g, op)),
          g,
        );
  };
  blend(0);
  if (f.shell > 0 && f.opening != null) {
    const ev = new Evaluator();
    ev.useCDTClipping = true;
    ev.useGroups = false;
    g = ev.evaluate(
      new Brush(g),
      new Brush(cavityTool(f)),
      SUBTRACTION,
    ).geometry;
  }
  blend(0, true);
  if (f.type === "Surface" || f.command === "Parting Surfaces") g.userData.surface = true;
  if (!folded) {
  if (f.faceOffset) g.translate(0, 0, f.faceOffset);
  if (f.support) {
    g.applyMatrix4(new T.Matrix4().fromArray(f.support.matrix));
  } else if (f.planeOffset) g.translate(0, 0, f.planeOffset);
  if (f.plane === "Top") g.rotateX(-tau / 4);
  if (f.plane === "Right") g.rotateY(tau / 4);
  g.rotateX(((f.rx || 0) * tau) / 360)
    .rotateY(((f.ry || 0) * tau) / 360)
    .rotateZ(((f.rz || 0) * tau) / 360)
    .translate(f.x || 0, f.y || 0, f.z || 0);
  if (g.userData.splits) moveSplits(g, profileFrame(f));
  }

  if (stop)
    g = untilBody(g, stop, {
      frame: profileFrame(f),
      start: f.faceOffset || 0,
      reach: f.depth,
      inside: next && cut,
    });

  const ev = new Evaluator();
  ev.useCDTClipping = true;
  ev.useGroups = false;

  if (f.shell && f.shell > 0 && f.opening == null && g.index !== undefined) {
    const box = new T.Box3().setFromBufferAttribute(g.attributes.position);
    const sz = box.getSize(new T.Vector3());
    const ctr = box.getCenter(new T.Vector3());
    const t = f.shell;
    if (sz.x > 2.2 * t && sz.y > 2.2 * t && sz.z > 2.2 * t) {
      const inner = new T.BoxGeometry(
        sz.x - 2 * t,
        sz.y - t + 2,
        sz.z - 2 * t,
      ).translate(ctr.x, ctr.y + t / 2 + 1, ctr.z);
      const a = new Brush(g),
        b = new Brush(inner);
      g = ev.evaluate(a, b, SUBTRACTION).geometry;
      inner.dispose();
    }
  }

  if (f.ops?.length) {
    for (const [index, op] of f.ops.entries()) {
      if (!op.suppressed && inState(f, op))
        g = attempt(
          op.item.name || "Feature " + (index + 1),
          { op: index },
          () =>
            keepSplits(g, isBodyFeature(op.item)
              ? applyBodyFeature(g, op.item, f.ops.slice(0, index), toolMesh)
              : csg(g, toolMesh(g, op), op.cut ? SUBTRACTION : op.common ? INTERSECTION : ADDITION)),
          g,
        );
      blend(index + 1);
    }
  }
  if (f.flip != null) {
    const a = [1, 1, 1];
    a[f.flip] = -1;
    g.scale(...a);
    // Reflections invert the winding. Preserve outward normals for further booleans.
    if (!g.index)
      g.setIndex(
        Array.from({ length: g.attributes.position.count }, (_, i) => i),
      );
    const idx = g.index.array;
    for (let i = 0; i + 2 < idx.length; i += 3)
      [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
  }
  return g;
}

// Compute mesh volume (mm^3), surface area (mm^2), mass (g), and center of mass (mm)
// across all visible solid meshes using signed tetrahedron integration.
export function massProperties(meshes, materialName) {
  const materials = new Set();
  let weightedVolume = 0;
  // Integrate about a nearby origin to avoid cancellation for translated parts.
  const box = new T.Box3();
  for (const { geometry: g } of meshes)
    if (g?.attributes.position)
      box.union(new T.Box3().setFromBufferAttribute(g.attributes.position));
  const origin = box.getCenter(new T.Vector3());
  const moments = new Float64Array(6);
  const pairs = [
    ["x", "x"],
    ["y", "y"],
    ["z", "z"],
    ["x", "y"],
    ["x", "z"],
    ["y", "z"],
  ];
  let totalVol = 0;
  let totalArea = 0;
  const com = new T.Vector3();
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  const ab = new T.Vector3(),
    ac = new T.Vector3(),
    cross = new T.Vector3();

  for (const mesh of meshes) {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes.position) continue;
    const pos = geom.attributes.position;
    const idx = geom.index;
    const count = idx ? idx.count : pos.count;
    let meshVol = 0;
    const meshCom = new T.Vector3();
    const second = new Float64Array(6);
    const sum = new T.Vector3();

    for (let i = 0; i < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0).sub(origin);
      b.fromBufferAttribute(pos, i1).sub(origin);
      c.fromBufferAttribute(pos, i2).sub(origin);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      cross.crossVectors(ab, ac);
      totalArea += cross.length() * 0.5;
      if (geom.userData.surface) continue;
      const v6 = a.dot(cross.crossVectors(b, c));
      meshVol += v6 / 6;
      // For tetrahedra (0,a,b,c), integral of q_i q_j is V/20
      // times the sum of vertex products plus the product of sums.
      sum.copy(a).add(b).add(c);
      for (let k = 0; k < 6; k++) {
        const [i, j] = pairs[k];
        second[k] +=
          (v6 * (sum[i] * sum[j] + a[i] * a[j] + b[i] * b[j] + c[i] * c[j])) /
          120;
      }
      meshCom.x += (v6 / 24) * (a.x + b.x + c.x);
      meshCom.y += (v6 / 24) * (a.y + b.y + c.y);
      meshCom.z += (v6 / 24) * (a.z + b.z + c.z);
    }
    const sign = meshVol < 0 ? -1 : 1;
    totalVol += Math.abs(meshVol);
    if (!meshVol) continue;
    const name = mesh.userData?.physicalMaterial || materialName;
    const density = getMaterial(name).density;
    materials.add(name);
    weightedVolume += Math.abs(meshVol) * density;
    com.addScaledVector(meshCom, sign * density);
    for (let k = 0; k < 6; k++) moments[k] += sign * density * second[k];
  }
  if (weightedVolume > 0) com.divideScalar(weightedVolume);
  const [xx, yy, zz, xy, xz, yz] = moments.map((m, k) => {
    const [i, j] = pairs[k];
    return (m - weightedVolume * com[i] * com[j]) / 1000;
  });
  const inertia = [
    [yy + zz, -xy, -xz],
    [-xy, xx + zz, -yz],
    [-xz, -yz, xx + yy],
  ];
  if (totalVol > 0) com.add(origin);
  const massGrams = weightedVolume / 1000;
  if (!materials.size) materials.add(materialName);
  const mat = getMaterial([...materials][0]);
  const mixed = materials.size > 1;
  const estimate = materials.has("Unspecified") ? " · unspecified bodies estimated as Plain Carbon Steel" : "";
  return {
    material: (mixed ? "Mixed materials" : materials.has("Unspecified") ? "Unspecified" : mat.name) + estimate,
    density: mixed ? weightedVolume / totalVol : mat.density,
    mixed,
    volumeMm3: totalVol,
    surfaceAreaMm2: totalArea,
    massGrams,
    centerOfMass: com,
    inertia,
    box,
  };
}
