// Arrays are compact columns in the CommandManager. Keep the complete command
// list available to command search even for tools in a split button menu.
export const partTabs = {
  Evaluate: [
    "Measure",
    "Mass Properties",
    "Section Properties",
    ["Interference Detection", "Clearance Verification", "Hole Alignment"],
    "|",
    ["Draft Analysis", "Undercut Analysis", "Parting Lines"],
    ["Curvature", "Deviation Analysis", "Thickness Analysis"],
    ["Zebra Stripes", "Symmetry Check", "Check Geometry"],
    ["Sensor", "Performance Evaluation", "Section View"],
    "|",
    "Zoom to Fit",
    "Wireframe",
    "Edges",
    "|",
    "Export STL",
  ],
  Features: [
    "Extruded Boss/Base",
    "Revolved Boss/Base",
    ["Swept Boss/Base", "Lofted Boss/Base", "Boundary Boss/Base"],
    "|",
    "Extruded Cut",
    "Hole Wizard",
    "Revolved Cut",
    ["Swept Cut", "Lofted Cut", "Boundary Cut"],
    "|",
    "Fillet",
    "Linear Pattern",
    ["Rib", "Draft", "Shell"],
    ["Wrap", "Dome", "Mirror"],
    ["Split Line", "Flex", "Move/Copy"],
    "|",
    "Reference Plane",
    ["Combine", "Intersect", "Split"],
    ["Block", "Cylinder", "Sphere"],
    "|",
    ["Edit Feature", "Edit Sketch"],
  ],
  Sketch: [
    "Sketch",
    "3D Sketch",
    "Smart Dimension",
    "|",
    ["Line", "Rectangle", "Straight Slot"],
    ["Circle", "3 Point Arc", "Polygon"],
    ["Spline", "Ellipse", "Sketch Fillet"],
    ["Point", "Sketch Text", "Center Rectangle"],
    "|",
    "Trim Entities",
    "Convert Entities",
    "Offset Entities",
    "|",
    ["Mirror Entities", "Linear Sketch Pattern", "Move Entities"],
    "|",
    "Add Relation",
    "Construction Geometry",
    ["Grid Snap", "Check Sketch for Feature", "Select"],
    "|",
    "Extruded Boss/Base",
    "Extruded Cut",
    "Exit Sketch",
  ],
};
export const flyouts = {
  "Delete Face": ["Delete Face", "Replace Face"],
  "Trim Surface": ["Trim Surface", "Untrim Surface"],
  "Move Component": ["Move Component", "Rotate Component"],
  "Exploded View": ["Exploded View", "Edit Exploded View"],
  "Check Geometry": ["Check Geometry", "Check"],
  "Zebra Stripes": ["Zebra Stripes", "Zebra Settings"],
  "Section View": ["Section View", "Edit Section"],
  "Export STL": ["Export STL", "Export Selected STL"],
  Line: ["Line", "Centerline", "Midpoint Line"],
  Rectangle: [
    "Rectangle",
    "Center Rectangle",
    "3 Point Corner Rectangle",
    "3 Point Center Rectangle",
    "Parallelogram",
  ],
  "Straight Slot": [
    "Straight Slot",
    "Centerpoint Straight Slot",
    "3 Point Arc Slot",
    "Centerpoint Arc Slot",
  ],
  Circle: ["Circle", "Perimeter Circle"],
  "3 Point Arc": ["Centerpoint Arc", "Tangent Arc", "3 Point Arc"],
  Spline: ["Spline", "Equation Driven Curve"],
  Ellipse: ["Ellipse", "Partial Ellipse", "Parabola", "Conic"],
  Polygon: ["Regular Polygon", "Polygon"],
  "Sketch Fillet": ["Sketch Fillet", "Sketch Chamfer"],
  "Convert Entities": ["Convert Entities", "Convert Selected Edges"],
  "Trim Entities": ["Trim Entities", "Extend Entities", "Split Entities", "Jog Line"],
  "Linear Sketch Pattern": ["Linear Sketch Pattern", "Circular Sketch Pattern"],
  "Move Entities": [
    "Move Entities",
    "Copy Entities",
    "Rotate Entities",
    "Scale Entities",
  ],
  "Add Relation": ["Add Relation", "Display/Delete Relations"],
  "Linear Pattern": [
    "Linear Pattern",
    "Circular Pattern",
    "Curve Driven Pattern",
    "Sketch Driven Pattern",
    "Fill Pattern",
    "Mirror",
  ],
  Combine: ["Combine", "Subtract", "Intersect"],
  Fillet: ["Fillet", "Face Fillet", "Chamfer"],
  Flex: ["Flex", "Deform", "Indent"],
  "Split Line": ["Split Line", "Projected Curve", "Helix and Spiral"],
  "Reference Plane": ["Reference Plane", "Reference Axis", "Reference Point"],
};
export function splitButtons(render, tool) {
  return (name, mode) => {
    const choices = flyouts[name];
    const base = render(name, mode);
    if (!choices) return base;
    const active = choices.includes(tool);
    return `<div class="split-command${active ? " current-choice" : ""}">${base}<button type="button" class="more-tools" data-tools="${name}" title="${choices.join(" / ")}" aria-label="More ${name} tools" aria-haspopup="true">▾</button></div>`;
  };
}
export function partRibbon(tab, render, tool) {
  const button = splitButtons(render, tool);
  return partTabs[tab]
    .map((entry, i) => {
      if (!Array.isArray(entry)) return button(entry, "large");
      const compact = tab === "Sketch" && i <= 6;
      return `<div class="cmd-column${compact ? " mini" : ""}">${entry.map((name) => button(name, compact ? "icon" : "row")).join("")}</div>`;
    })
    .join("");
}
