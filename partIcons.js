const path = (d, color = "#165ac0", w = 1.8) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round"/>`;
const dot = (x, y) =>
  `<circle cx="${x}" cy="${y}" r="2.4" fill="#ff9d00" stroke="#602e10"/>`;
const ring = (x, y, r) =>
  `<circle cx="${x}" cy="${y}" r="${r}" stroke="#1862bd" stroke-width="1.7" fill="#cee6ff"/>`;
const circle = ring(15, 15, 11);
const rectangle = path("M3 23 7 6 27 6 23 23Z");
const arc = path("M3 24Q12 -10 27 23") + dot(3, 24) + dot(27, 23);
const box =
  '<path d="M3 11 14 5 27 11 16 18Z" fill="url(#sw-gold-top)"/><path d="M3 11v10l13 7V18Z" fill="url(#sw-gold)"/><path d="M16 18v10l11-7V11Z" fill="url(#sw-gold-side)"/>';
const green = (d) => path(d, "#1d9439", 2.5);
const solid = (d) =>
  '<g stroke="#695032" stroke-width="1.1" stroke-linejoin="round">' +
  d +
  "</g>";
const boundary = solid(
  '<path d="M4 23Q11 17 8 5L25 8Q19 14 26 25L14 28Z" fill="url(#sw-gold)"/>' +
    path("M8 5Q14 11 25 8M14 28Q18 14 16 9", "#8e6d23", 1),
);
const draft = solid(
  '<path d="M3 23 8 7 17 11 16 28Z" fill="url(#sw-gold)"/><path d="M16 28 17 11 23 7 28 22Z" fill="url(#sw-gold-side)"/><path d="M8 7 16 3 23 7 17 11Z" fill="url(#sw-gold-top)"/>',
);
const slot = path(
  "M3 18Q5 5 18 4Q27 4 25 11Q24 14 20 14Q13 14 12 20Q5 29 3 18Z",
);
const arrow = green("M4 18H25M19 12 25 18 19 24");
const grid = ring(6, 6, 3) + ring(24, 6, 3) + ring(6, 24, 3) + ring(24, 24, 3);
export const partIcons = {
  "Check Geometry": solid(box) + green("M11 18 17 25 29 9"),
  "Section Properties":
    rectangle +
    path("M4 18 13 6 M9 23 22 6 M17 23 26 12", "#c58613", 2) +
    path("M15 2V28 M1 15H29", "#333", 1),
  "Edit Section": solid(box) + path("M4 25 26 4", "#be2132", 2),
  "Zebra Settings":
    circle +
    path("M10 7Q16 12 9 22 M16 5Q22 13 14 25 M22 8Q25 14 21 21", "#292c30", 2),
  "Export Selected STL": solid(box) + arrow,
  "Convert Selected Edges":
    rectangle + path("M7 6 27 6", "#e78512", 3) + green("M13 15 18 20 28 9"),
  "Midpoint Line": path("M3 25L26 4") + dot(14, 15),
  "3D Sketch": path("M4 24 12 18V6L26 10") + dot(4, 24) + dot(12, 18) + dot(12, 6) + dot(26, 10),
  Point: path("M7 7 23 23M7 23 23 7") + dot(15, 15),
  "3 Point Corner Rectangle": rectangle + dot(3, 23) + dot(7, 6) + dot(27, 6),
  "3 Point Center Rectangle": rectangle + dot(15, 15) + dot(7, 6),
  Parallelogram: rectangle + dot(3, 23) + dot(27, 6),
  "Perimeter Circle": circle + dot(4, 15) + dot(15, 4) + dot(26, 15),
  "Centerpoint Arc": arc + dot(15, 23),
  "Tangent Arc": path("M3 26V14A10 10 0 0 1 23 14") + dot(3, 14) + dot(23, 14),
  Spline:
    path("M3 23C6 -15 22 46 27 6") + dot(3, 23) + dot(15, 15) + dot(27, 6),
  Ellipse:
    '<ellipse cx="15" cy="15" rx="14" ry="8" fill="#e3f0ff" stroke="#155cb9" stroke-width="1.8" transform="rotate(-32 15 15)"/>' +
    dot(15, 15),
  "Partial Ellipse": path("M5 22C-2 10 16 -2 25 7 28 11 26 16 22 19") + dot(5, 22) + dot(22, 19) + dot(14, 13),
  Parabola: path("M3 3Q15 48 27 3") + dot(15, 25) + dot(15, 17),
  Conic: path("M3 26Q6 5 27 4") + path("M3 26 6 5 27 4", "#8a97a8", 1) + dot(3, 26) + dot(6, 5) + dot(27, 4),
  "Equation Driven Curve": path("M2 15Q8 -6 14 15T27 15") + path("M3 28H15M3 24H15M19 22 26 29M26 22 19 29", "#e78512"),
  "Jog Line": path("M2 22H10V8H20V22H28") + dot(10, 8) + dot(20, 8),
  "Sketch Text":
    path("M4 26 14 4H16L26 26M9 18H21", "#175499", 3) +
    path("M2 27H28", "#555", 1),
  "Centerpoint Straight Slot":
    '<rect x="2" y="8" rx="7" width="26" height="14" fill="#d6edff" stroke="#1958c0" stroke-width="1.8"/>' +
    dot(15, 15),
  "3 Point Arc Slot": slot + dot(7, 19) + dot(20, 9) + dot(10, 12),
  "Centerpoint Arc Slot": slot + dot(20, 21),
  "Regular Polygon": path("M2 15 9 4H21L28 15 21 26H9Z") + dot(15, 15),
  "Sketch Chamfer": path("M3 26V12L12 3H27") + path("M3 12 12 3", "#fa8d00", 3),
  "Split Entities": path("M3 26L27 2") + dot(15, 14),
  "Extend Entities": path("M2 24 22 8M23 2V28") + arrow,
  "Linear Sketch Pattern": grid + arrow,
  "Circular Sketch Pattern":
    ring(15, 5, 3) +
    ring(5, 15, 3) +
    ring(15, 25, 3) +
    ring(25, 15, 3) +
    dot(15, 15),
  "Move Entities": arrow + green("M11 12 5 18 11 24M15 4V28M10 10 15 4 20 10"),
  "Copy Entities": ring(8, 10, 6) + ring(22, 10, 6) + arrow,
  "Rotate Entities":
    green("M5 23A12 12 0 1 1 26 12M19 9 26 13 29 5") + dot(15, 15),
  "Scale Entities":
    path("M3 27V16H14V27ZM3 13V3H27V27H17") + green("M10 20 22 8M14 8H22V16"),
  "Check Sketch for Feature": rectangle + green("M7 15 14 23 28 5"),
  "Display/Delete Relations":
    green("M5 3V19M13 3V19") + path("M13 13 26 26M26 13 13 26", "#cb2514", 2.5),
  "Construction Geometry":
    '<path d="M3 26 27 3" stroke="#1759c3" stroke-width="2" stroke-dasharray="8 3 2 3"/>' +
    dot(3, 26) +
    dot(27, 3),
  "Convert Entities": rectangle + green("M13 15 18 20 28 9"),
  Wrap: solid(
    '<path d="M5 6v17q10 7 20 0V6Z" fill="url(#sw-gold)"/><ellipse cx="15" cy="6" rx="10" ry="4" fill="url(#sw-gold-top)"/>' +
      path("M7 19Q15 24 23 19M19 16 24 19 21 24"),
  ),
  "Sketch Driven Pattern": grid + dot(15, 15),
  "Fill Pattern":
    path("M4 7 20 3 27 14 21 26 6 25Z", "#1759c3") + ring(11, 11, 2) + ring(18, 10, 2) +
    ring(14, 17, 2) + ring(21, 17, 2) + ring(11, 22, 2),
  "Curve Driven Pattern":
    arc + ring(8, 13, 3) + ring(15, 7, 3) + ring(22, 13, 3),
  "Reference Axis": path("M3 25 27 4") + dot(8, 21) + dot(22, 8),
  "Reference Point": ring(15, 15, 4) + path("M15 3V27M3 15H27"),
  "Helix and Spiral": path("M6 26Q2 20 15 20T24 15Q24 12 15 13T6 9Q7 5 15 6T24 3", "#165ac0", 2) + path("M15 28V2", "#8a97a8", 1),
  "Projected Curve": path("M3 24Q9 17 15 22T27 19", "#165ac0", 2.4) + path("M5 9Q11 3 16 8T27 5", "#8a97a8", 1.6) + path("M5 11V19M16 10V18M27 7V15", "#e78512", 1.2),
  "Split Line": solid(box) + path("M14 5 8 8.5 10 14.5V24", "#d53319", 2.2),
  Flex: solid('<path d="M3 25V16Q3 5 15 5T27 16V25H20V17Q20 12 15 12T10 17V25Z" fill="url(#sw-gold)"/>') + path("M1 28H12M18 28H29", "#165ac0", 1.4),
  Deform: solid('<path d="M2 20Q9 20 11 12 15 2 19 12 21 20 28 20V27H2Z" fill="url(#sw-gold)"/>') + green("M15 17V7M11 11 15 6 19 11"),
  Indent: solid('<path d="M2 9H8V22H22V9H28V14H26V26H4V14H2Z" fill="url(#sw-gold)"/><path d="M10 2H20V20H10Z" fill="url(#sw-blue)"/>'),
  "Face Fillet": solid('<path d="M3 26V6H11Q25 7 26 20V26Z" fill="url(#sw-gold)"/>') + path("M11 6Q25 7 26 20", "#d53319", 2.4),
  Draft: draft,
  Dome: solid(
    box + '<path d="M5 11C5 -2 24 -2 25 11Q16 19 5 11Z" fill="url(#sw-gold)"/>',
  ),
  Split: solid(box) + path("M3 18 16 24 28 17", "#d53319", 2),
  Intersect:
    solid(box) +
    '<rect x="12" y="3" width="15" height="14" fill="#68acdc" opacity=".8" stroke="#254168"/>',
  "Boundary Boss/Base": boundary,
  "Boundary Cut": boundary.replaceAll("sw-gold", "sw-blue"),
};
