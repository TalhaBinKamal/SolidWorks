import { drawing } from "./sheet";
import "./style.css";
import "./classic.css";
import { classic } from "./classic";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { STLExporter } from "three/addons/exporters/STLExporter.js";
import { icons } from "lucide";
import { example, geometry } from "./model";
const $ = (s) => document.querySelector(s),
  canvas = $("canvas"),
  area = $("article"),
  draft = $("#draft"),
  dialog = $("dialog");
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const pic = (n) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round">' +
  (icons[n] || icons.Box)
    .map(
      ([k, v]) =>
        "<" +
        k +
        " " +
        Object.entries(v)
          .map(([a, b]) => a + '="' + b + '"')
          .join(" ") +
        "/>",
    )
    .join("") +
  "</svg>";
let doc = JSON.parse(localStorage.getItem("cad1") || "null") || example(),
  sel = -1,
  tab = "Features",
  plane = "Front",
  tool = "",
  points = [],
  undo = [],
  redo = [],
  wire = false,
  edges = true,
  view = "Isometric",
  snap = true;
const item = () => doc.items[sel],
  line = (f) => f.type === "Sketch" && !f.depth && !f.revolve;
const scene = new T.Scene(),
  camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 10000),
  renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const orbit = new OrbitControls(camera, canvas),
  model = new T.Group();
orbit.mouseButtons = {
  LEFT: T.MOUSE.ROTATE,
  MIDDLE: T.MOUSE.PAN,
  RIGHT: T.MOUSE.PAN,
};
scene.add(model, new T.HemisphereLight(0xffffff, 0xbac9e2, 1.45));
for (const [x, y, z, p] of [
  [-4, 8, 4, 2.2],
  [5, 4, -4, 1.2],
  [0, 1, 6, 0.55],
]) {
  const light = new T.DirectionalLight(0xffffff, p);
  light.position.set(x, y, z);
  scene.add(light);
}
const dims = () => [area.clientWidth, area.clientHeight];
function render() {
  renderer.render(scene, camera);
  const axis = $("#axis");
  axis.innerHTML = ["X", "Y", "Z"]
    .map((n, i) => {
      let v = new T.Vector3()
        .setComponent(i, 1)
        .applyQuaternion(camera.quaternion.clone().invert());
      let x = v.x * 36,
        y = -v.y * 36,
        c = ["#d64036", "#27924a", "#245ed2"][i];
      return (
        '<g stroke="' +
        c +
        '" fill="' +
        c +
        '"><path stroke-width="2" d="M54 54 l' +
        x +
        " " +
        y +
        '"/><circle cx="' +
        (54 + x) +
        '" cy="' +
        (54 + y) +
        '" r="2"/><text stroke="none" x="' +
        (50 + x * 1.3) +
        '" y="' +
        (58 + y * 1.3) +
        '">' +
        n +
        "</text></g>"
      );
    })
    .join("");
  $("#viewname").textContent = tool
    ? plane + " Plane · " + (snap ? "5 mm grid" : "Free")
    : "*" + view;
}
orbit.addEventListener("change", render);
orbit.addEventListener("start", () => {
  view = "Custom";
});
function fit(name) {
  const [w, h] = dims(),
    box = new T.Box3().setFromObject(model),
    mid = box.getCenter(new T.Vector3());
  if (name) {
    view = name;
    camera.position.copy(mid).addScaledVector(
      new T.Vector3(
        ...{
          Isometric: [0.68, 0.58, 1],
          Front: [0, 0, 1],
          Top: [0, 1, 0.00001],
          Right: [1, 0, 0],
        }[name],
      ),
      1200,
    );
  } else camera.position.add(mid.clone().sub(orbit.target));
  orbit.target.copy(mid);
  orbit.update();
  camera.updateMatrixWorld();
  let ext = new T.Box3();
  model.children.forEach((o) => {
    let p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++)
      ext.expandByPoint(
        new T.Vector3()
          .fromBufferAttribute(p, i)
          .applyMatrix4(camera.matrixWorldInverse),
      );
  });
  let size = ext.getSize(new T.Vector3());
  camera.zoom = 0.69 * Math.min(w / (size.x || 200), h / (size.y || 150));
  camera.updateProjectionMatrix();
  render();
}
function resize() {
  let [w, h] = dims();
  renderer.setSize(w, h, false);
  Object.assign(camera, {
    left: -w / 2,
    right: w / 2,
    top: h / 2,
    bottom: -h / 2,
  });
  camera.updateProjectionMatrix();
  if (tool) draw();
  else render();
}
function rebuild() {
  model.traverse((o) => {
    o.geometry?.dispose();
    o.material?.dispose();
  });
  model.clear();
  doc.items.forEach((f, i) => {
    if (f.hidden) return;
    const g = geometry(f),
      color = i === sel ? "#ee9934" : f.color || "#5386bd";
    let obj = line(f)
      ? new T.Line(
          g,
          new T.LineBasicMaterial({ color: i === sel ? color : 0x114bd7 }),
        )
      : new T.Mesh(
          g,
          new T.MeshPhongMaterial({
            color,
            specular: 0x454951,
            shininess: 28,
            side: T.DoubleSide,
            wireframe: wire,
            flatShading: false,
            polygonOffset: true,
            polygonOffsetFactor: 1,
            polygonOffsetUnits: 1,
          }),
        );
    if (edges && !line(f) && !wire)
      obj.add(
        new T.LineSegments(
          new T.EdgesGeometry(g, 24),
          new T.LineBasicMaterial({ color: 0x132d48 }),
        ),
      );
    obj.userData.id = i;
    model.add(obj);
  });
  ui();
  render();
}
function change(fn, zoom = false) {
  const prev = JSON.stringify(doc);
  try {
    fn();
    rebuild();
    if (zoom) fit();
    localStorage.setItem("cad1", JSON.stringify(doc));
    undo.push(prev);
    if (undo.length > 60) undo.shift();
    redo = [];
  } catch (e) {
    doc = JSON.parse(prev);
    sel = -1;
    rebuild();
    notice(
      "Cannot apply this operation. Check the dimensions or project file.",
    );
    console.error(e);
  }
}
function historyStep(a, b) {
  if (a.length) {
    b.push(JSON.stringify(doc));
    doc = JSON.parse(a.pop());
    sel = -1;
    localStorage.setItem("cad1", JSON.stringify(doc));
    rebuild();
    fit();
  }
}
function notice(s) {
  $("#hint").textContent = s;
}
const ribbons = {
  Features:
    "Extruded Boss/Base:PackagePlus,Revolved Boss/Base:Rotate3d,|,Extruded Cut:PackageMinus,Hole Wizard:Drill,|,Linear Pattern:Columns3,Mirror:FlipHorizontal2,|,Block:Box,Cylinder:Cylinder,Sphere:Globe,|,Combine:Combine,Subtract:Diff,Move/Copy:Move3d,|,Appearance:Palette,Measure:Ruler,Edit Feature:SquarePen",
  Sketch:
    "Sketch:PenTool,|,Line:Slash,Rectangle:RectangleHorizontal,Circle:Circle,Polygon:Pentagon,|,Smart Dimension:Scaling,Grid Snap:Grid3x3,|,Extruded Boss/Base:PackagePlus,Extruded Cut:PackageMinus,Exit Sketch:LogOut",
  Assembly:
    "Insert Part:PackagePlus,Duplicate:Copy,|,Move Component:Move3d,Rotate Component:Rotate3d,Mate:Paperclip,|,Linear Pattern:Columns3,Mirror:FlipHorizontal2,Hide/Show:Eye,Delete:Trash2",
  Drawing:
    "Make Drawing:DraftingCompass,|,Measure:Ruler,Properties:ClipboardList",
  Evaluate:
    "Measure:Ruler,Properties:ClipboardList,|,Zoom to Fit:Maximize,Wireframe:Box,Edges:Hexagon,|,Export STL:Download",
  View: "Isometric:Box,Front:Square,Top:PanelTop,Right:PanelRight,|,Zoom to Fit:Maximize,Zoom In:ZoomIn,Zoom Out:ZoomOut,|,Wireframe:Boxes,Edges:Hexagon,Hide/Show:Eye",
};
const menus = {
  File: "New:File,Open:FolderOpen,Save:Save,Rename:Pencil,Export STL:Download,Sample Part:Box",
  Edit: "Undo:Undo2,Redo:Redo2,Edit Feature:SquarePen,Duplicate:Copy,Delete:Trash2",
  View: ribbons.View,
  Insert:
    "Sketch:PenTool,Block:Box,Cylinder:Cylinder,Sphere:Globe,Insert Part:PackagePlus",
  Tools: "Measure:Ruler,Properties:ClipboardList,Appearance:Palette",
  Help: "Quick Help:CircleHelp",
};
function buttons(list, style = "") {
  return list
    .split(",")
    .map((v) => {
      let [n, icon] = v.split(":");
      let on =
        n === tab ||
        n === tool ||
        (n === "Grid Snap" && snap) ||
        (n === "Wireframe" && wire);
      return n === "|"
        ? "<i></i>"
        : '<button class="' +
            (on ? "active" : "") +
            '" title="' +
            n +
            '" data-act="' +
            n +
            '">' +
            (icon ? (style === "large" ? classic(icon, pic) : pic(icon)) : "") +
            (style === "icon"
              ? ""
              : style === "large"
                ? n.replace(" ", "<br>")
                : n) +
            "</button>";
    })
    .join("");
}
$("nav").innerHTML = buttons(Object.keys(menus).join(","));
$("#quick").innerHTML = buttons(
  "New:File,Open:FolderOpen,Save:Save,|,Undo:Undo2,Redo:Redo2,|,Rebuild:RefreshCw,Select:MousePointer2",
  "icon",
);
$("#help").onclick = () => act("Quick Help");
$("#managers").innerHTML = buttons(
  "Feature Tree:ListTree,Edit Feature:SlidersHorizontal,Properties:ClipboardList,Appearance:Palette",
  "icon",
);
$("#rail").innerHTML = buttons(
  "Isometric:House,Open:FolderOpen,Insert Part:Boxes,Appearance:Palette,Properties:ClipboardList",
  "icon",
);
const commands = [
  ...new Set(
    [...Object.values(ribbons), ...Object.values(menus)]
      .join(",")
      .split(",")
      .map((v) => v.split(":")[0])
      .filter((v) => v !== "|"),
  ),
];
$("#commands").innerHTML = commands
  .map((n) => '<option value="' + n + '"></option>')
  .join("");
$("#search").onkeydown = (e) => {
  if (e.key !== "Enter") return;
  let input = e.target,
    q = input.value.toLowerCase().trim(),
    n =
      commands.find((x) => x.toLowerCase() === q) ||
      commands.find((x) => x.toLowerCase().includes(q));
  if (q && n) {
    input.blur();
    input.value = "";
    act(n);
  }
};
function ui() {
  $("#corner").innerHTML = tool
    ? buttons("Finish:Check,Cancel Sketch:X", "icon")
    : "";

  $("#title").textContent = doc.name + "  -  SolidCAD 2014";
  $("#ribbon").innerHTML = buttons(ribbons[tab], "large");
  $("#tabs").innerHTML = buttons(Object.keys(ribbons).join(","));
  $("#heads").innerHTML = buttons(
    "Zoom to Fit:Scan,Zoom In:ZoomIn,Zoom Out:ZoomOut,|,Isometric:Box,Front:Square,Top:PanelTop,Right:PanelRight,|,Wireframe:Boxes,Hide/Show:Eye,Appearance:Palette",
    "icon",
  );
  $("#modes").innerHTML = buttons(
    "Model:Box,Sketch:PenTool,Assembly:Boxes,Make Drawing:FileImage",
  );
  $("#status").textContent = tool
    ? "Editing Sketch"
    : tab === "Assembly"
      ? "Editing Assembly"
      : "Editing Part";
  notice(
    tool
      ? "Click to draw · Enter finishes a path · Esc exits"
      : item()
        ? item().name + " selected · Double-click to edit"
        : "Drag to rotate · Right-drag to pan · Scroll to zoom",
  );
  tree();
}
function tree() {
  const row = (n, icon, a, cl = "", arrow = "") =>
    '<button class="' +
    cl +
    '" data-act="' +
    a +
    '"><small>' +
    arrow +
    "</small>" +
    classic(icon, pic) +
    escape(n) +
    "</button>";
  $("#tree").innerHTML =
    row(doc.name + " (Default)", "Box", "Rename", "", "▾") +
    row(
      "Solid Bodies (" + doc.items.filter((f) => !line(f)).length + ")",
      "Folder",
      "Zoom to Fit",
      "gold",
      "▸",
    ) +
    row("Annotations", "Folder", "Properties", "gold", "▸") +
    row("Material <Custom>", "Layers", "Appearance") +
    ["Front", "Top", "Right"]
      .map((n) =>
        row(
          n + " Plane",
          "SquareDashed",
          n,
          tool && plane === n ? "active" : "",
        ),
      )
      .join("") +
    row("Origin", "Axis3d", "Isometric") +
    doc.items
      .map((f, i) =>
        f.name.toLowerCase().includes($("#filter input").value.toLowerCase())
          ? row(
              (f.hidden ? "(hidden) " : "") + f.name,
              line(f) ? "PenTool" : f.type === "Rib" ? "TriangleRight" : "Box",
              "id" + i,
              (sel === i ? "active " : "") + "gold",
              f.ops ? "▸" : "",
            )
          : "",
      )
      .join("");
}
$("#filter input").oninput = tree;
function menu(n, b) {
  const el = document.createElement("div");
  el.id = "menu";
  el.innerHTML = buttons(menus[n].replaceAll(",|", ""));
  let r = b.getBoundingClientRect();
  el.style.cssText = "left:" + r.left + "px;top:" + r.bottom + "px";
  document.body.append(el);
}
document.addEventListener("click", (e) => {
  $("#menu")?.remove();
  let b = e.target.closest("[data-act]");
  if (!b) return;
  let n = b.dataset.act;
  if (b.closest("nav")) menu(n, b);
  else act(n);
});
$("#tree").ondblclick = () => {
  if (item()) act("Edit Feature");
};
let down;
canvas.onpointerdown = (e) => (down = [e.clientX, e.clientY]);
canvas.onpointerup = (e) => {
  if (
    !down ||
    e.button ||
    Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4
  )
    return;
  const ray = new T.Raycaster(),
    [w, h] = dims();
  ray.setFromCamera(
    { x: (e.offsetX / w) * 2 - 1, y: 1 - (e.offsetY / h) * 2 },
    camera,
  );
  sel =
    ray.intersectObjects(model.children, false)[0]?.object.userData.id ?? -1;
  rebuild();
};
canvas.ondblclick = () => {
  if (item()) act("Edit Feature");
};
function form(title, fields, cb, info = "") {
  const el = $("form");
  el.innerHTML =
    "<h3>" +
    escape(title) +
    "</h3>" +
    info +
    Object.entries(fields)
      .map(
        ([k, v]) =>
          "<label>" +
          escape(k[0].toUpperCase() + k.slice(1)) +
          (Array.isArray(v)
            ? "<select>" +
              v
                .map(
                  (s, i) =>
                    '<option value="' + i + '">' + escape(s) + "</option>",
                )
                .join("") +
              "</select>"
            : '<input required type="' +
              (typeof v === "number"
                ? 'number" step="any" min="' +
                  ([
                    "x",
                    "y",
                    "z",
                    "rx",
                    "ry",
                    "rz",
                    "axisX",
                    "spacing",
                    "offset",
                  ].includes(k)
                    ? -100000
                    : 0.001) +
                  '" max="100000'
                : k === "color"
                  ? "color"
                  : "text") +
              '" value="' +
              escape(v) +
              '">') +
          "</label>",
      )
      .join("") +
    '<div><button type="button">Cancel</button><button>OK</button></div>';
  el.querySelector("button").onclick = () => dialog.close();
  el.onsubmit = (e) => {
    e.preventDefault();
    let out = {};
    el.querySelectorAll("input,select").forEach(
      (node, i) =>
        (out[Object.keys(fields)[i]] =
          node.type === "number" || node.tagName === "SELECT"
            ? +node.value
            : node.value),
    );
    dialog.close();
    cb(out);
  };
  const docked =
    innerWidth > 650 &&
    !$("aside").hidden &&
    !["Quick Help", "New", "Sample Part", "Rename"].includes(title);
  dialog.classList.toggle("docked", docked);
  if (docked) {
    const rect = $("aside").getBoundingClientRect();
    dialog.style.cssText =
      "left:" +
      rect.left +
      "px;top:" +
      rect.top +
      "px;width:" +
      rect.width +
      "px;height:" +
      rect.height +
      "px";
    el.querySelector("div").after(
      Object.assign(document.createElement("small"), {
        textContent: "Lengths in mm  /  Angles in degrees",
      }),
    );
  } else dialog.style.cssText = "";
  dialog.showModal();
  if (title.startsWith("Extruded")) {
    const f = item(),
      axis = { Front: "z", Top: "y", Right: "x" }[f.plane];
    const mat = new T.MeshBasicMaterial({
      color: 0xffc000,
      transparent: true,
      opacity: 0.55,
      side: T.DoubleSide,
    });
    let preview;
    fit("Isometric");
    const update = () => {
      if (preview) {
        scene.remove(preview);
        preview.geometry.dispose();
      }
      let [depth, offset] = Array.from(
        el.querySelectorAll("input"),
        (node) => +node.value,
      );
      if (depth > 0) {
        preview = new T.Mesh(geometry({ ...f, depth, [axis]: offset }), mat);
        scene.add(preview);
      }
      render();
    };
    el.oninput = update;
    update();
    dialog.addEventListener(
      "close",
      () => {
        el.oninput = null;
        if (preview) {
          scene.remove(preview);
          preview.geometry.dispose();
        }
        mat.dispose();
        render();
      },
      { once: true },
    );
  }
}
const bounds = (f) =>
  new T.Box3().setFromBufferAttribute(geometry(f).attributes.position);
const size = (f) => bounds(f).getSize(new T.Vector3());
const move = (f, k, d) => {
  f[k] = (f[k] || 0) + d;
  f.ops?.forEach((o) => move(o.item, k, d));
};
function add(f) {
  change(() => {
    sel = doc.items.push(f) - 1;
  }, true);
}
function endSketch() {
  tool = "";
  points = [];
  draft.style.display = "none";
  canvas.style.opacity = "";
  orbit.enabled = true;
  ui();
}
let scale = 4;
function draw(cursor) {
  camera.zoom = scale;
  camera.updateProjectionMatrix();
  render();
  let [w, h] = dims(),
    cx = w / 2,
    cy = h / 2,
    step = scale * 5;
  let str =
    '<defs><pattern id="grid" width="' +
    step +
    '" height="' +
    step +
    '" x="' +
    cx +
    '" y="' +
    cy +
    '" patternUnits="userSpaceOnUse"><path d="M0 ' +
    step +
    " V0 H" +
    step +
    '" stroke="#99afc4" fill="none"/></pattern></defs><rect width="100%" height="100%" fill="url(#grid)"/><path stroke="#789c8d" d="M0 ' +
    cy +
    " H" +
    w +
    " M" +
    cx +
    " 0 V" +
    h +
    '"/>';
  let pt = ([x, y]) => [cx + x * scale, cy - y * scale];
  let path = (p, closed) =>
    '<polyline fill="' +
    (closed ? "#6a9cdc27" : "none") +
    '" stroke="#1460bb" stroke-width="2" points="' +
    (closed ? [...p, p[0]] : p).map(pt).join(" ") +
    '"/>';
  let circle = (p, r) =>
    '<circle cx="' +
    pt(p)[0] +
    '" cy="' +
    pt(p)[1] +
    '" r="' +
    r * scale +
    '" stroke="#1460bb" stroke-width="2" fill="#6a9cdc27"/>';
  for (let f of doc.items)
    if (line(f) && !f.hidden && f.plane === plane)
      str +=
        f.kind === "Circle"
          ? circle(f.points[0], f.radius)
          : path(f.points, f.closed);
  if (points.length && cursor) {
    const a = points[0];
    str +=
      tool === "Circle"
        ? circle(a, dist(a, cursor))
        : tool === "Rectangle"
          ? path(rect(a, cursor), true)
          : path([...points, cursor], tool === "Polygon");
  }
  draft.innerHTML = str;
}
const dist = ([x, y], [u, v]) => Math.hypot(x - u, y - v),
  rect = ([x, y], [u, v]) => [
    [x, y],
    [u, y],
    [u, v],
    [x, v],
  ];
function cursor(e) {
  const [w, h] = dims(),
    step = snap ? 5 : 0.01;
  return [(e.offsetX - w / 2) / scale, (h / 2 - e.offsetY) / scale].map(
    (x) => Math.round(x / step) * step,
  );
}
draft.onpointermove = (e) => {
  let p = cursor(e);
  draw(p);
  notice(
    p.map((n) => n.toFixed(2)).join(", ") +
      " mm · " +
      (tool === "Polygon" || tool === "Line"
        ? "Enter to finish"
        : "Click to set point"),
  );
};
draft.onwheel = (e) => {
  scale = T.MathUtils.clamp(scale * (e.deltaY < 0 ? 1.15 : 0.87), 1, 30);
  draw();
};
draft.onclick = (e) => {
  let p = cursor(e);
  if (points.length >= 3 && dist(points[0], p) < 6 / scale) return finish(true);
  if (points.length && dist(points.at(-1), p) < 0.001) return;
  points.push(p);
  if (points.length === 2 && ["Circle", "Rectangle"].includes(tool))
    finish(true);
  else draw(p);
};
function finish(closed = tool === "Polygon") {
  if (points.length < (tool === "Polygon" ? 3 : 2)) return;
  let [a, b] = points;
  if (tool === "Rectangle" && (a[0] === b[0] || a[1] === b[1]))
    return notice("Choose an opposite corner");
  const f = {
    type: "Sketch",
    name: "Sketch" + (doc.items.length + 1),
    kind: tool,
    plane,
    closed,
    points: tool === "Rectangle" ? rect(a, b) : points,
  };
  if (tool === "Circle") {
    f.radius = dist(a, b);
    f.points = [a];
  }
  endSketch();
  add(f);
  fit(plane);
}
function combine(target, source, cut, profile = doc.items[source]) {
  change(() => {
    let f = doc.items[target];
    (f.ops ??= []).push({ item: profile, cut });
    doc.items.splice(source, 1);
    sel = doc.items.indexOf(f);
  }, true);
}
function act(n) {
  if (dialog.open) return;
  if (n === "Finish") {
    if (points.length >= 2) finish();
    else endSketch();
    return;
  }
  if (n === "Cancel Sketch" || n === "Select") {
    endSketch();
    sel = -1;
    rebuild();
    return;
  }
  if (n === "Rebuild") {
    rebuild();
    fit();
    return;
  }

  if (n.startsWith("id")) {
    sel = +n.slice(2);
    rebuild();
    return;
  }
  if (n === "Sketch" && tab === "Sketch" && !tool) {
    act("Rectangle");
    return;
  }
  if (n in ribbons) {
    endSketch();
    tab = n;
    ui();
    return;
  }
  if (n === "Grid Snap") {
    snap = !snap;
    ui();
    render();
    return;
  }
  if (["Line", "Circle", "Rectangle", "Polygon"].includes(n)) {
    tab = "Sketch";
    tool = n === "Sketch" ? "Rectangle" : n;
    points = [];
    orbit.enabled = false;
    fit(plane);
    camera.position.sub(orbit.target);
    orbit.target.set(0, 0, 0);
    orbit.update();
    canvas.style.opacity = ".32";
    draft.style.display = "block";
    draw();
    ui();
    render();
    return;
  }
  if (tool) {
    if (points.length >= 2) finish();
    endSketch();
  }
  let f = item();
  const others = doc.items
    .map((v, i) => i)
    .filter((i) => i !== sel && !line(doc.items[i]));
  const names = others.map((i) => doc.items[i].name);
  const edit = (fields, fn, zoom = false) =>
    form(n, fields, (v) => change(() => fn(v), zoom));
  switch (n) {
    case "Model":
    case "Exit Sketch":
      tab = "Features";
      ui();
      return;
    case "New":
    case "Sample Part":
      return form(
        n,
        n === "New" ? { name: "Part1" } : {},
        (v) => {
          change(() => {
            doc = v.name ? { ...v, items: [] } : example();
            sel = -1;
            tab = "Features";
          });
          fit("Isometric");
        },
        "<p>Replace the current workspace? Save a copy first to keep it.</p>",
      );
    case "Rename":
      return edit({ name: doc.name }, (v) => (doc.name = v.name));
    case "Undo":
      return historyStep(undo, redo);
    case "Redo":
      return historyStep(redo, undo);
    case "Save":
      return download(JSON.stringify(doc), "scadweb");
    case "Open":
    case "Insert Part":
      $("#file").dataset.mode = n;
      $("#file").click();
      return;
    case "Export STL": {
      let meshes = new T.Group();
      model.children
        .filter((o) => o.isMesh)
        .forEach((o) => meshes.add(new T.Mesh(o.geometry)));
      if (!meshes.children.length)
        return notice("Create or show a solid first");
      return download(new STLExporter().parse(meshes, { binary: true }), "stl");
    }
    case "Quick Help":
      return form(
        "SolidCAD",
        {},
        () => {},
        "<p>File → New starts a blank part. Choose Front, Top or Right Plane in the tree. Under Sketch select Rectangle or Circle and click twice. For a polygon, click vertices then press Enter. Choose Extruded Boss/Base for depth.</p><p>Double-click a body to edit. Assembly → Insert Part loads a saved .scadweb project. Mate aligns bounding faces once. All lengths are mm and rotations are degrees.</p><p>Drawing → Make Drawing opens a four-view sheet. F9 toggles the tree. Ctrl+1/4/5/7 switches views. Ctrl+S saves a copy. Ctrl+Z undoes. F fits the view. Esc cancels sketching. Work autosaves locally.</p>",
      );
    case "Feature Tree":
      $("#filter input").value = "";
      tree();
      return;
    case "Zoom to Fit":
      return fit();
    case "Zoom In":
    case "Zoom Out":
      camera.zoom *= n === "Zoom In" ? 1.25 : 0.8;
      camera.updateProjectionMatrix();
      return render();
    case "Front":
    case "Top":
    case "Right":
      plane = n;
      return fit(n);
    case "Isometric":
      return fit(n);
    case "Wireframe":
      wire = !wire;
      return rebuild();
    case "Edges":
      edges = !edges;
      return rebuild();
    case "Block":
    case "Cylinder":
    case "Sphere":
      return form(
        n,
        n === "Block"
          ? { width: 60, height: 40, depth: 30 }
          : n === "Sphere"
            ? { radius: 25 }
            : { radius: 20, height: 45 },
        (v) => add({ type: n, name: n + (doc.items.length + 1), ...v }),
      );
    case "Make Drawing": {
      if (!model.children.length) return notice("Show a part first");
      const sheet = drawing(renderer, model, doc.name);
      render();
      const popup = document.createElement("dialog");
      popup.id = "sheet";
      popup.innerHTML =
        "<section><b>Sheet1 — A3</b><button>Save PNG</button><button>Close</button></section>";
      popup.append(sheet);
      document.body.append(popup);
      popup.querySelector("button").onclick = () =>
        sheet.toBlob((blob) => download(blob, "png"));
      popup.querySelector("button:last-child").onclick = () => popup.close();
      popup.onclose = () => popup.remove();
      popup.showModal();
      return;
    }
    case "Hole Wizard": {
      if (!f || line(f)) return notice("Select a solid for the through hole");
      const box = bounds(f),
        c = box.getCenter(new T.Vector3()),
        sz = size(f);
      return form(
        n,
        { diameter: 10, x: c.x, z: c.z },
        (v) =>
          change(() => {
            (f.ops ??= []).push({
              cut: true,
              item: {
                type: "Cylinder",
                name: "Through Hole",
                radius: v.diameter / 2,
                height: sz.y + 2,
                x: v.x,
                y: c.y,
                z: v.z,
              },
            });
          }),
        "<p>Through All · Top Plane (Y direction)</p>",
      );
    }
    case "Revolved Boss/Base": {
      if (!f || !line(f) || !f.closed)
        return notice("Select a closed sketch to revolve");
      const left = Math.min(...f.points.map((p) => p[0])) - (f.radius || 0);
      return form(
        n,
        { axisX: left - 10 },
        (v) => {
          if (v.axisX > left)
            return notice("Choose an axis at or left of the sketch");
          change(
            () =>
              Object.assign(f, {
                revolve: true,
                axisX: v.axisX,
                name: "Revolve" + (sel + 1),
              }),
            true,
          );
          tab = "Features";
          ui();
          fit("Isometric");
        },
        "<p>360° around a vertical sketch axis. Maximum X = " +
          left +
          " mm</p>",
      );
    }
    case "Extruded Cut":
    case "Extruded Boss/Base": {
      if (!f || !line(f) || !f.closed) {
        act("Rectangle");
        return notice(
          "Draw a closed profile, then select Extruded Boss/Base or Extruded Cut",
        );
      }
      let cut = n === "Extruded Cut";
      if (cut && !names.length) return notice("A cut needs a target body");
      return form(
        n,
        { depth: 25, offset: 0, ...(cut ? { target: names } : {}) },
        (v) => {
          let axis = { Front: "z", Top: "y", Right: "x" }[f.plane];
          if (cut) {
            combine(others[v.target], sel, true, {
              ...f,
              depth: v.depth,
              [axis]: v.offset,
            });
          } else
            change(() => {
              f.depth = v.depth;
              f[axis] = v.offset;
              f.name = "Boss-Extrude" + (sel + 1);
            }, true);
          tab = "Features";
          ui();
          fit("Isometric");
        },
      );
    }
    case "Properties":
    case "Measure": {
      let box = f ? bounds(f) : new T.Box3().setFromObject(model);
      let s = box.getSize(new T.Vector3());
      return form(
        n,
        {},
        () => {},
        "<p>" +
          escape(f?.name || doc.name) +
          "</p><p>Bounding dimensions (mm)</p>" +
          ["x", "y", "z"]
            .map(
              (k) => "<p>" + k.toUpperCase() + ": " + s[k].toFixed(3) + "</p>",
            )
            .join(""),
      );
    }
    case "Appearance":
      return edit({ color: f?.color || "#5386bd" }, (v) =>
        (f ? [f] : doc.items).forEach((o) => (o.color = v.color)),
      );
  }
  if (!f) return notice("Select a body or sketch in the design tree first");
  switch (n) {
    case "Delete":
      return change(() => {
        doc.items.splice(sel, 1);
        sel = -1;
      });
    case "Hide/Show":
      return change(() => (f.hidden = !f.hidden));
    case "Edit Feature":
    case "Smart Dimension": {
      let fields = { name: f.name };
      for (let k of [
        "width",
        "height",
        "depth",
        "radius",
        "length",
        "hole",
        "bore",
      ])
        if (k in f) fields[k] = f[k];
      if (f.points && !f.radius) {
        let xs = f.points.map((p) => p[0]),
          ys = f.points.map((p) => p[1]);
        fields.spanX = Math.max(...xs) - Math.min(...xs);
        fields.spanY = Math.max(...ys) - Math.min(...ys);
        if (!fields.spanX) delete fields.spanX;
        if (!fields.spanY) delete fields.spanY;
      }
      return edit(
        fields,
        (v) => {
          for (let [i, k] of ["spanX", "spanY"].entries())
            if (v[k]) {
              for (let p of f.points)
                p[i] =
                  f.points[0][i] + ((p[i] - f.points[0][i]) * v[k]) / fields[k];
              delete v[k];
            }
          Object.assign(f, v);
        },
        true,
      );
    }
    case "Move/Copy":
    case "Move Component":
    case "Rotate Component": {
      let fields = Object.fromEntries(
        ["x", "y", "z", "rx", "ry", "rz"].map((k) => [k, f[k] || 0]),
      );
      if (n === "Move/Copy") fields.mode = ["Move", "Copy"];
      return edit(
        fields,
        (v) => {
          if (v.mode) {
            f = structuredClone(f);
            sel = doc.items.push(f) - 1;
          }
          delete v.mode;
          for (let k in v) move(f, k, v[k] - (f[k] || 0));
        },
        true,
      );
    }
    case "Duplicate":
    case "Linear Pattern":
    case "Mirror": {
      const clone = (axis, delta) => {
        let c = structuredClone(f);
        c.name += "-" + (doc.items.length + 1);
        move(c, axis, delta);
        sel = doc.items.push(c) - 1;
        return c;
      };
      if (n === "Duplicate")
        return change(() => clone("x", size(f).x + 10), true);
      if (n === "Mirror")
        return edit(
          { plane: ["Right", "Top", "Front"] },
          (v) => {
            let c = clone("x", 0);
            c.flip = v.plane;
          },
          true,
        );
      return edit(
        { axis: ["X", "Y", "Z"], spacing: size(f).x + 5, count: 3 },
        (v) => {
          for (let i = 1; i < Math.min(100, Math.floor(v.count)); i++)
            clone("xyz"[v.axis], v.spacing * i);
        },
        true,
      );
    }
    case "Combine":
    case "Subtract":
    case "Mate": {
      if (!names.length || line(f)) return notice("Two solids are required");
      if (n === "Mate")
        return edit(
          {
            target: names,
            axis: ["X", "Y", "Z"],
            align: ["Touch positive face", "Touch negative face", "Center"],
            offset: 0,
          },
          (v) => {
            let a = bounds(f),
              b = bounds(doc.items[others[v.target]]),
              k = "xyz"[v.axis];
            move(
              f,
              k,
              v.offset +
                [
                  b.max[k] - a.min[k],
                  b.min[k] - a.max[k],
                  (b.min[k] + b.max[k] - a.min[k] - a.max[k]) / 2,
                ][v.align],
            );
          },
          true,
        );
      return form(n, { tool: names }, (v) =>
        combine(sel, others[v.tool], n === "Subtract"),
      );
    }
  }
}
function download(data, ext) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data]));
  a.download = doc.name + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$("#file").onchange = async (e) => {
  let input = e.target;
  try {
    let v = JSON.parse(await input.files[0].text());
    if (!Array.isArray(v.items) || typeof v.name !== "string") throw Error();
    change(() => {
      if (input.dataset.mode === "Open") {
        doc = v;
        sel = -1;
      } else {
        sel = doc.items.length;
        doc.items.push(...v.items);
      }
    }, true);
  } catch {
    notice("Choose a valid .scadweb project");
  }
  input.value = "";
};
onkeydown = (e) => {
  if ($("dialog[open]") || e.target.matches("input")) return;
  if (e.key === "F9") {
    e.preventDefault();
    $("aside").toggleAttribute("hidden");
    return;
  }
  if (e.ctrlKey && "15784".includes(e.key)) {
    e.preventDefault();
    act({ 1: "Front", 5: "Top", 7: "Isometric", 8: plane, 4: "Right" }[e.key]);
    return;
  }
  if (e.key === "Escape") {
    endSketch();
    sel = -1;
    rebuild();
    return;
  }
  if (e.key === "Enter" && tool) return finish();
  let action =
    e.ctrlKey || e.metaKey
      ? { s: "Save", z: "Undo", y: "Redo" }[e.key]
      : { Delete: "Delete", f: "Zoom to Fit", F1: "Quick Help" }[e.key];
  if (action) {
    e.preventDefault();
    act(action);
  }
};
resize();
rebuild();
fit("Isometric");
new ResizeObserver(resize).observe(area);
