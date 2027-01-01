import * as T from "three";
import { bodyLabel } from "../features/bodyNames";
import { massProperties } from "../features/model";
import { meshTriangles } from "../geometry/faces";
import { planeFrame, sliceMesh } from "../geometry/section";
import { extractSketchShapes } from "../sketch/sketcher";

// Integrate signed polygon moments in the local section coordinate system.
// Rings may have either winding, depth determines the sign of the contribution.
export function sectionProperties(rings) {
  let area = 0,
    perimeter = 0,
    x = 0,
    y = 0,
    xx = 0,
    yy = 0,
    xy = 0;
  const offset = rings[0]?.loop[0];
  for (const { loop, depth } of rings) {
    const sign = (depth % 2 ? -1 : 1) * Math.sign(T.ShapeUtils.area(loop));
    for (let j = loop.length - 1, i = 0; i < loop.length; j = i++) {
      const a = loop[j].clone().sub(offset),
        b = loop[i].clone().sub(offset);
      const d = sign * a.cross(b);
      perimeter += a.distanceTo(b);
      area += d / 2;
      x += (d * (a.x + b.x)) / 6;
      y += (d * (a.y + b.y)) / 6;
      xx += (d * (a.x ** 2 + a.x * b.x + b.x ** 2)) / 12;
      yy += (d * (a.y ** 2 + a.y * b.y + b.y ** 2)) / 12;
      xy += (d * (2 * a.x * a.y + a.x * b.y + b.x * a.y + 2 * b.x * b.y)) / 24;
    }
  }
  if (!(area > 1e-10))
    throw Error(
      "No closed region on this plane. Move the plane inside a solid or choose another profile.",
    );
  x /= area;
  y /= area;
  const ix = yy - area * y * y,
    iy = xx - area * x * x,
    ixy = xy - area * x * y;
  const delta = Math.hypot((ix - iy) / 2, ixy);
  return {
    area,
    perimeter,
    center: new T.Vector2(x, y).add(offset),
    ix,
    iy,
    ixy,
    principal: [(ix + iy) / 2 - delta, (ix + iy) / 2 + delta],
  };
}

// Symmetric 3x3 eigensystem by successive Jacobi rotations.
export function principalMoments(inertia) {
  const m = inertia.map((row) => row.slice());
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let step = 0; step < 30; step++) {
    const [p, q] = [
      [0, 1],
      [1, 2],
      [0, 2],
    ].sort(([i, j], [k, l]) => Math.abs(m[k][l]) - Math.abs(m[i][j]))[0];
    if (
      Math.abs(m[p][q]) <
      1e-14 * Math.max(1e-14, ...m.map((r, i) => Math.abs(r[i])))
    )
      break;
    const a = Math.atan2(2 * m[p][q], m[q][q] - m[p][p]) / 2;
    const c = Math.cos(a),
      s = Math.sin(a);
    const rot = (a, b) => [c * a - s * b, s * a + c * b];
    for (let i = 0; i < 3; i++) {
      [m[p][i], m[q][i]] = rot(m[p][i], m[q][i]);
      [axes[p][i], axes[q][i]] = rot(axes[p][i], axes[q][i]);
    }
    for (const row of m) [row[p], row[q]] = rot(row[p], row[q]);
  }
  return axes
    .map((axis, i) => ({ axis, moment: m[i][i] }))
    .sort((a, b) => a.moment - b.moment);
}

export function checkGeometry(g) {
  const tris = meshTriangles(g);
  const edges = new Set();
  let degenerate = 0,
    open = 0,
    shared = 0,
    shortest = Infinity;
  for (const tri of tris) {
    if (!tri.normal.lengthSq()) degenerate++;
    for (const edge of tri.edges) edges.add(edge);
  }
  for (const edge of edges) {
    if (edge.faces.length === 1) open++;
    if (edge.faces.length > 2) shared++;
    shortest = Math.min(shortest, edge.a.distanceTo(edge.b));
  }
  return { triangles: tris.length, degenerate, open, shared, shortest };
}

export function csvReport(rows) {
  const quote = (value) => '"' + String(value).replaceAll('"', '""') + '"';
  return new Blob(
    ["\ufeff" + rows.map((r) => r.map(quote).join(",")).join("\r\n")],
    { type: "text/csv" },
  );
}

export function evaluateReport(cmd, ctx) {
  const {
    model,
    doc,
    selection,
    support,
    section,
    sketch,
    openModal,
    units,
    escape,
    download,
  } = ctx;
  const meshes = model.children.filter((o) => o.isMesh && o.visible);
  const names = meshes.map((m) => bodyLabel(doc.items[m.userData.id]));
  const isSection = cmd === "Section Properties",
    check = cmd === "Check Geometry";
  const choices = [];
  if (isSection) {
    if (sketch)
      choices.push([
        "Sketch · " + sketch.name,
        () => {
          const shapes = extractSketchShapes(structuredClone(sketch));
          return shapes.flatMap((s) => [
            { loop: s.getPoints(128), depth: 0 },
            ...s.holes.map((h) => ({ loop: h.getPoints(128), depth: 1 })),
          ]);
        },
      ]);
    if (support?.loops?.length)
      choices.push([
        "Selected planar face",
        () => {
          const rings = support.loops.map((loop) =>
            loop.map((p) => new T.Vector2(...p)),
          );
          rings.sort(
            (a, b) =>
              Math.abs(T.ShapeUtils.area(b)) - Math.abs(T.ShapeUtils.area(a)),
          );
          return rings.map((loop, i) => ({ loop, depth: i ? 1 : 0 }));
        },
      ]);
    if (section.active) {
      const center = new T.Box3()
        .setFromObject(model)
        .getCenter(new T.Vector3());
      section.planes.forEach((spec, i) =>
        choices.push([
          "Section plane " + (i + 1),
          () => {
            const frame = planeFrame(spec, center).frame;
            return meshes
              .filter(
                (m) =>
                  !m.geometry.userData.surface &&
                  !section.excluded.includes(m.userData.id),
              )
              .flatMap((m) => sliceMesh(m, frame).loops);
          },
        ]),
      );
    }
    if (!choices.length)
      return ctx.notice(
        "Select a planar face, open a sketch or enable Section View first.",
      );
  } else if (!meshes.length) return ctx.notice("Show a body to evaluate.");
  const selected = meshes.findIndex((m) => m.userData.id === selection);
  const options = (list, index) =>
    list
      .map(
        (label, i) =>
          '<option value="' +
          i +
          '" ' +
          (index === i ? "selected" : "") +
          ">" +
          escape(label) +
          "</option>",
      )
      .join("");
  openModal(
    cmd,
    '<div class="report-controls"><label>Evaluate <select id="report-scope">' +
      (isSection
        ? options(
            choices.map((c) => c[0]),
            0,
          )
        : options(["All visible bodies", ...names], selected + 1)) +
      '</select></label><label>Units <select id="report-units">' +
      options(
        Object.keys(units),
        Math.max(0, Object.keys(units).indexOf(doc.units)),
      ) +
      '</select></label><label>Decimals <select id="report-digits">' +
      options([0, 1, 2, 3, 4, 5, 6, 7, 8], 2) +
      '</select></label></div><div id="report-values"></div>' +
      '<p class="pm-info">' +
      (isSection
        ? "Values use the local plane axes. Each plane is evaluated separately, including holes. Overlapping bodies are summed."
        : check
          ? "Checks welded triangle edges. Open surfaces and split edges can have unmatched edges. This check does not detect self-intersections."
          : "Results use model coordinates and each body’s assigned material. Overlapping bodies are summed. Surface bodies contribute area only.") +
      '</p><button type="button" id="report-copy">Copy</button> <button type="button" id="report-csv">Save CSV</button>' +
      (isSection || check
        ? ""
        : '<label> <input type="checkbox" id="mp-show-com" ' +
          (ctx.showComMarker ? "checked" : "") +
          "> Show center of mass of all visible solids</label>"),
    null,
    { okText: "Close", cancelText: "", wide: true },
  );
  const get = (id) => document.getElementById("report-" + id);
  const marker = document.getElementById("mp-show-com");
  if (marker) marker.onchange = () => ctx.setComMarker(marker.checked);
  let data = [],
    previous,
    results;
  function refresh() {
    const index = +get("scope").value,
      u = Object.values(units)[+get("units").value],
      dp = +get("digits").value;
    const format = (x) =>
      Math.abs(x) < 0.5 * 10 ** -dp ? (0).toFixed(dp) : x.toFixed(dp);
    const row = (label, value) => data.push([label, value]);
    const distance = (n, power = 1) =>
      format(n * u.factor ** power) +
      " " +
      u.len +
      ["", "", "²", "³", "⁴"][power];
    const vector = (v, factor = 1) =>
      v.map((n) => format(n * factor)).join(", ");
    const inertia = (n) =>
      format(n * u.massFactor * u.factor ** 2) +
      " " +
      u.mass +
      "·" +
      u.len +
      "²";
    const bodies = index ? [meshes[index - 1]] : meshes;
    data = [];
    try {
      if (index !== previous) {
        results = isSection
          ? sectionProperties(choices[index][1]())
          : check
            ? bodies.map((m) => checkGeometry(m.geometry))
            : massProperties(bodies, doc.material);
        previous = index;
      }
      if (isSection) {
        const { area, perimeter, center, ix, iy, ixy, principal } = results;
        row("Area", distance(area, 2));
        row("Perimeter", distance(perimeter));
        row(
          "Centroid (X, Y)",
          vector(center.toArray(), u.factor) + " " + u.len,
        );
        row("Centroidal Ixx", distance(ix, 4));
        row("Centroidal Iyy", distance(iy, 4));
        row("Product Ixy", distance(ixy, 4));
        row("Polar moment", distance(ix + iy, 4));
        row(
          "Principal moments",
          principal.map((n) => distance(n, 4)).join(" / "),
        );
        row(
          "Radii of gyration (X, Y)",
          [ix, iy]
            .map((n) => distance(Math.sqrt(Math.max(0, n) / area)))
            .join(" / "),
        );
      } else if (check) {
        results.forEach(
          ({ triangles, degenerate, open, shared, shortest }, i) => {
            row("Body", doc.items[bodies[i].userData.id].name);
            row("Triangles", triangles);
            row("Degenerate triangles", degenerate);
            row("Unmatched edges", open);
            row("Non-manifold edges", shared);
            if (isFinite(shortest))
              row("Shortest triangle edge", distance(shortest));
          },
        );
      } else {
        const m = results;
        row("Material", m.material + " (" + (m.mixed ? "average " + format(m.density) : m.density) + " g/cm³)");
        row("Mass", format(m.massGrams * u.massFactor) + " " + u.mass);
        row("Volume", distance(m.volumeMm3, 3));
        row("Surface Area", distance(m.surfaceAreaMm2, 2));
        row(
          "Bounding Box (X × Y × Z)",
          m.box
            .getSize(new T.Vector3())
            .toArray()
            .map((n) => format(n * u.factor))
            .join(" × ") +
            " " +
            u.len,
        );
        if (m.volumeMm3 > 0) {
          row(
            "Center of Mass (X, Y, Z)",
            vector(m.centerOfMass.toArray(), u.factor) + " " + u.len,
          );
          for (const [i, { moment, axis }] of principalMoments(
            m.inertia,
          ).entries())
            row(
              "Principal moment P" + (i + 1) + " and axis",
              inertia(moment) + "  (" + vector(axis) + ")",
            );
          m.inertia.forEach((r, i) =>
            row(
              "Inertia at center · " +
                "XYZ"[i] +
                " (" +
                u.mass +
                "·" +
                u.len +
                "²)",
              vector(r, u.massFactor * u.factor ** 2),
            ),
          );
          const c = m.centerOfMass.toArray();
          m.inertia.forEach((r, i) => {
            const atOrigin = r.map(
              (v, j) =>
                v +
                m.massGrams *
                  ((i === j ? m.centerOfMass.lengthSq() : 0) - c[i] * c[j]),
            );
            row(
              "Inertia at origin · " +
                "XYZ"[i] +
                " (" +
                u.mass +
                "·" +
                u.len +
                "²)",
              vector(atOrigin, u.massFactor * u.factor ** 2),
            );
          });
        }
      }
      get("values").innerHTML =
        '<table class="mp-table">' +
        data
          .map(
            ([k, v]) =>
              "<tr><th>" + escape(k) + "</th><td>" + escape(v) + "</td></tr>",
          )
          .join("") +
        "</table>";
    } catch (error) {
      get("values").textContent = error.message;
      data = [];
    }
    get("copy").disabled = get("csv").disabled = !data.length;
    get("copy").textContent = "Copy";
  }
  const rows = () => [
    [cmd, get("scope").selectedOptions[0].textContent],
    ...data,
  ];
  get("csv").onclick = () => download(csvReport(rows()), "csv");
  get("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(
        rows()
          .map((r) => r.join("\t"))
          .join("\n"),
      );
      get("copy").textContent = "Copied";
    } catch {
      const range = document.createRange();
      range.selectNodeContents(get("values"));
      window.getSelection().removeAllRanges();
      window.getSelection().addRange(range);
      get("copy").textContent = "Ctrl+C";
    }
  };
  for (const id of ["scope", "units", "digits"]) get(id).onchange = refresh;
  refresh();
}
