// 30-unit CommandManager glyphs, shaded with the shared 2014 palette.
const plate =
  '<path d="M2 17 14 11 28 16 16 23Z" fill="url(#sw-gold-top)"/><path d="M2 17v3l14 6v-3Z" fill="url(#sw-gold)"/><path d="M16 23v3l12-7v-3Z" fill="url(#sw-gold-side)"/>';
const flange =
  '<path d="M14 11V3l14 5v8Z" fill="url(#sw-gold)"/><path d="M12 12V4l2-1v8Z" fill="#ffe798"/>';
const flat =
  '<path d="M2 13 9 10V6l7-3 6 4v2l6 3v5l-6 3v4l-7 3-6-4v-2l-7-3Z" fill="url(#sw-gold-top)"/><path d="M9 10l13 5M9 15l13 5" stroke="#4269ac" stroke-dasharray="2 1"/>';
const arrow =
  '<path d="M4 12Q4 4 14 5V2l6 5-7 4V8q-6-1-9 4Z" fill="url(#sw-green)" stroke="#126336"/>';
const blue =
  '<path d="M2 16Q9 5 16 11T28 7v11q-5 9-12 4T2 27Z" fill="url(#sw-plane)" stroke="#245889"/>';
const surface =
  '<path d="M2 13Q7 5 15 10T28 5L23 19Q18 27 11 22T2 27Z" fill="url(#sw-gold-top)"/><path d="M15 10l-4 12M2 20q4-8 11-4t12-4" fill="none" stroke="#b08727"/>';
const up =
  '<path d="M16 18V5m-4 4 4-5 4 5" fill="none" stroke="#2066bc" stroke-width="2"/>';
const cut = '<path d="M10 27 20 3" stroke="#cf301a" stroke-width="2"/>';
const block =
  '<path d="M2 13 14 7 28 13 16 20Z" fill="url(#sw-steel)"/><path d="M2 13v8l14 7v-8Z" fill="url(#sw-blue)"/><path d="M16 20v8l12-7v-8Z" fill="#5589bf"/>';
const hole =
  '<ellipse cx="15" cy="13" rx="6" ry="3" fill="#8b6215"/><path d="M10 14q5-4 10 0-5 4-10 0Z" fill="#f3c545"/>';
const bar =
  '<path d="M2 14 18 4 28 8 12 19Z" fill="url(#sw-gold-top)"/><path d="M12 19 28 8v8L12 27Z" fill="url(#sw-gold)"/><path d="M2 14v8l10 5v-8Z" fill="#eab83b"/><path d="M4 17v4l6 3v-4Z" fill="#72501b"/>';
const frame =
  '<g fill="none" stroke-linejoin="round"><path d="M3 8 15 3 27 8 15 14Z M3 8V22L15 28 27 22V8M15 14V28M15 3V16L3 22M15 16L27 22" stroke="#365678" stroke-width="3"/><path d="M3 8 15 3 27 8 15 14Z M3 8V22L15 28 27 22V8M15 14V28M15 3V16L3 22M15 16L27 22" stroke="#b0cfed" stroke-width="1.3"/></g>';
const icons = {
  "Base Flange/Tab": plate + flange,
  "Weld Bead":
    plate + '<path d="M14 11V2l14 5v9Z" fill="url(#sw-gold)"/><path d="M12 13q-1-4 3-3 0-1 2 0 1-1 3 1 1-1 3 1 2-1 3 1 3 0 2 3l-4 2Z" fill="#8d9299" stroke="#4b4f55" stroke-width=".8"/>',
  "Lofted Bend":
    '<path d="M2 22Q3 8 12 9T22 3l6 4Q20 14 15 15T9 27Z" fill="url(#sw-gold)"/><path d="M2 22Q3 8 12 9T22 3M9 27q-1-11 6-12T28 7" fill="none" stroke="#245889" stroke-width="1.5"/>',
  "Miter Flange":
    plate +
    '<path d="M14 11V3l14 5v8Z" fill="url(#sw-gold)"/><path d="M2 17V9l12-6v8Z" fill="#ffe798"/><path d="M14 11V3" stroke="#cf301a" stroke-width="1.6"/>' + arrow,
  "Cross-Break": flat + '<path d="M5 17 25 12M11 9 19 21" stroke="#cf301a" stroke-width="1.5"/>',
  "Closed Corner": plate + '<path d="M14 11V3l14 5v8Z" fill="url(#sw-gold)"/><path d="M14 11V3L2 9v8Z" fill="#ffe798"/><path d="M14 2v10" stroke="#2066bc" stroke-width="2"/>',
  Rip: block + '<path d="M15 12v15" stroke="#fff" stroke-width="3"/><path d="M13.5 12v15m3-15v15" stroke="#cf301a" stroke-width="1"/>',
  Vent: flat + '<ellipse cx="15" cy="15" rx="8" ry="5" fill="#33485f"/><path d="M7 15h16M15 10v10" stroke="#f3c545" stroke-width="1.6"/>',
  "Forming Tool": flat + '<path d="M9 15q6 8 12 0-6-4-12 0Z" fill="#8b6215"/><path d="M12 2h6v6h3l-6 6-6-6h3Z" fill="#7d8b9a" stroke="#3b4754"/>',
  Jog:
    '<path d="M2 21 10 17V9l12-6 6 3-11 6v8L8 25Z" fill="url(#sw-gold-top)"/><path d="M10 17V9l7 3v8Z" fill="url(#sw-gold)"/><path d="M23 12v11m-3-8 3-3 3 3m-6 5 3 3 3-3" stroke="#2066bc" stroke-width="1.6" fill="none"/>',
  "Sketched Bend":
    plate + '<path d="M14 18 9 5l9-3 10 14Z" fill="url(#sw-gold)"/><path d="M8 20 21 14" stroke="#cf301a" stroke-width="1.6" stroke-dasharray="3 2"/>',
  Hem:
    plate +
    '<path d="M3 17Q0 12 4 10l13-6q4-1 6 3l-13 6-6-2 3 6Z" fill="url(#sw-gold)"/>',
  "Edge Flange": plate + flange + arrow,
  "Convert to Sheet Metal": block + arrow,
  Unfold: flat + arrow,
  Fold:
    plate +
    flange +
    '<g transform="translate(0 17) scale(1 -1)">' +
    arrow +
    "</g>",
  Flatten:
    flat +
    '<path d="M13 14H2l4-4m-4 4 4 4m11-4h11l-4-4m4 4-4 4" fill="none" stroke-width="1.8" stroke="#188042"/>',
  "Export Flat DXF":
    flat +
    '<path d="M12 17h17v11H12Z" fill="#fff" stroke="#214476"/><text x="13" y="25" font-family="Arial" font-weight="bold" font-size="7" fill="#183c7c" stroke="none">DXF</text>',
  "Extruded Surface": blue + up,
  "Revolved Surface":
    '<path d="M8 6q7-5 14 0l5 17q-12 7-24 0Z" fill="url(#sw-gold)"/><ellipse cx="15" cy="6" rx="7" ry="3" fill="#fff5c6"/><path d="M15 1v28" stroke="#245889" stroke-dasharray="3 2"/>' +
    arrow,
  "Swept Surface":
    '<path d="M2 24C3 2 20 15 21 3l7 3C26 23 13 10 11 27Z" fill="url(#sw-gold)"/><path d="M2 24q5-5 9 3" stroke="#245889" fill="none"/>',
  "Lofted Surface":
    '<path d="M10 6Q11 16 3 21l11 6 13-6Q20 15 22 6Z" fill="url(#sw-gold)"/><path d="M14 27 16 8" stroke="#ac7116"/><ellipse cx="16" cy="6" rx="6" ry="3" fill="#d2e8ff" stroke="#215f9c"/>',
  "Planar Surface":
    plate +
    '<path d="M3 12 15 6 27 11 15 17Z" stroke="#22539a" fill="url(#sw-plane)"/>',
  "Offset Surface":
    blue + '<g transform="translate(0 -5)">' + surface + "</g>" + up,
  "Trim Surface": surface + cut,
  "Untrim Surface": surface + '<path d="M20 20 27 24M20 20l1 5m-1-5 5-1" stroke="#2066bc" stroke-width="1.8" fill="none"/>',
  "Replace Face": block + '<path d="M3 9Q10 1 16 5t11 0" fill="none" stroke="#2d9fd0" stroke-width="2.4"/>',
  Freeform: surface + '<path d="M9 14v-8m7 7V4m6 8V6" stroke="#7a3db8" stroke-width="1.4"/><g fill="#7a3db8"><circle cx="9" cy="6" r="2"/><circle cx="16" cy="4" r="2"/><circle cx="22" cy="6" r="2"/></g>',
  Core: block + '<path d="M11 15h8v12h-8Z" fill="#7d8b9a" stroke="#3b4754"/><path d="M15 13V3m-3 3 3-3 3 3" stroke="#cf301a" stroke-width="1.8" fill="none"/>',
  "Knit Surface":
    surface +
    '<path d="M15 10 11 22m1-10 6 2m-7 1 6 2m-7 1 6 2" stroke="#187948" stroke-width="1.5"/>',
  "Boundary Surface": blue + up,
  "Filled Surface": surface + '<circle cx="15" cy="14" r="4" fill="#58bf68" stroke="#187948"/>',
  "Ruled Surface": surface + '<path d="M6 6V1m6 4V0m6 4V0" stroke="#c73525" stroke-width="1.8"/>',
  "Extend Surface": surface + '<path d="M19 22h9m-4-4 4 4-4 4" stroke="#218442" stroke-width="2" fill="none"/>',
  "Delete Face": block + '<path d="M17 15 28 26M17 26 28 15" stroke="#c73525" stroke-width="3"/>',
  "Thickened Cut": block + cut,
  "Cut With Surface": block + surface,
  "Undercut Analysis": block + '<path d="M3 20h12v6H3Z" fill="#ec5448"/>' + up,
  "Thickness Analysis": '<path d="M4 5h22v6H4Zm0 14h22v6H4Z" fill="#9db8dc" stroke="#22539a"/><path d="M15 12v6m-3-3 3 3 3-3m-6 0 3-3 3 3" stroke="#c73525" fill="none" stroke-width="1.6"/>',
  "Symmetry Check": '<path d="M12 6 3 24h9Z" fill="#58bf68"/><path d="M18 6l9 18h-9Z" fill="#9db8dc"/><path d="M15 2v26" stroke="#22539a" stroke-dasharray="3 2"/>',
  "Clearance Verification": '<path d="M2 8h9v14H2Zm17 0h9v14h-9Z" fill="#9db8dc" stroke="#22539a"/><path d="M11 15h8m-6-2-2 2 2 2m4-4 2 2-2 2" stroke="#c73525" fill="none" stroke-width="1.6"/>',
  Sensor: '<circle cx="15" cy="15" r="11" fill="#fff" stroke="#22539a" stroke-width="2"/><path d="M15 15 21 8" stroke="#c73525" stroke-width="2.4"/><circle cx="15" cy="15" r="2.4" fill="#22539a"/>',
  "Auto Dimension Scheme": block + '<path d="M2 27h26M2 24v5m26-5v5" stroke="#c73525" stroke-width="1.8"/>',
  "Location Dimension": '<path d="M4 4v22M26 4v22M4 15h22m-18-3-4 3 4 3m14-6 4 3-4 3" stroke="#22539a" fill="none" stroke-width="1.9"/>',
  "Size Dimension": '<circle cx="15" cy="15" r="9" fill="#dbe8f8" stroke="#22539a" stroke-width="2"/><path d="M6 24 24 6" stroke="#c73525" stroke-width="2"/>',
  Datum: '<path d="M8 4h14v12H8Z" fill="#fff" stroke="#22539a" stroke-width="2"/><path d="M12 14 15 6l3 8m-5-3h4M15 16v5M10 27l5-6 5 6Z" stroke="#22539a" fill="#22539a" stroke-width="1.5"/>',
  "Geometric Tolerance": '<path d="M2 9h26v12H2ZM11 9v12M20 9v12" fill="#fff" stroke="#22539a" stroke-width="1.8"/><circle cx="6.5" cy="15" r="2.5" fill="none" stroke="#c73525" stroke-width="1.5"/><path d="M6.5 11v8M3 15h7" stroke="#c73525"/>',
  "Show Tolerance Status": '<path d="M3 6h7v18H3Z" fill="#58bf68"/><path d="M11 6h7v18h-7Z" fill="#f2cf35"/><path d="M19 6h7v18h-7Z" fill="#ec5448"/>',
  "Copy Scheme": '<path d="M3 4h14v10H3Z" fill="#fff" stroke="#123f8c" stroke-width="1.6"/><path d="M6 9h8" stroke="#123f8c"/><path d="M13 16h14v10H13Z" fill="#dff0d8" stroke="#2a8a3c" stroke-width="1.6"/><path d="M16 21h8" stroke="#2a8a3c"/><path d="M6 17v5h4M8 19.500 10.500 22 8 24.500" fill="none" stroke="#c73525" stroke-width="1.5"/>',
  TolAnalyst: '<path d="M3 20h10v7H3ZM17 14h10v13H17Z" fill="#9fc0e6" stroke="#1d4d8a"/><path d="M3 4v10M27 4v8M4 7h22" stroke="#c73525" stroke-width="1.5"/><path d="M8 4 4 7l4 3M22 4l4 3-4 3" fill="none" stroke="#c73525" stroke-width="1.5"/>',
  "Deviation Analysis": '<path d="M2 24Q9 12 15 15T28 8V20Q20 20 15 24T2 27Z" fill="#9fc0e6" stroke="#1d4d8a"/><path d="M7 16V7M5 9l2-3 2 3M15 14V5M13 7l2-3 2 3" stroke="#2a8a3c" stroke-width="1.6" fill="none"/><path d="M23 10V2M21 4l2-3 2 3" stroke="#c73525" stroke-width="1.6" fill="none"/>',
  "Hole Alignment": '<path d="M2 15h26v11H2Z" fill="#9fc0e6" stroke="#1d4d8a"/><path d="M5 4h20v11H5Z" fill="#cfe0f3" stroke="#1d4d8a"/><path d="M11 15h7v11h-7ZM13 4h7v11h-7Z" fill="#fff" stroke="#1d4d8a"/><path d="M14.500 2v26M16.500 2v26" stroke="#c73525" stroke-dasharray="4 1.500"/>',
  "Delete All Tolerances": '<path d="M2 9h26v12H2ZM11 9v12" fill="#fff" stroke="#7b8795" stroke-width="1.8"/><path d="M8 4 24 26M24 4 8 26" stroke="#c73525" stroke-width="2.6"/>',
  Thicken: blue + surface,
  "Draft Analysis":
    '<path d="M9 6 2 21l13 6V11Z" fill="#58bf68"/><path d="M15 11v16l13-6-6-15Z" fill="#ec5448"/><path d="M9 6 15 3l7 3-7 5Z" fill="#ffda3d"/>' +
    up,
  "Parting Lines":
    block +
    '<path d="M2 17 16 24 28 17" fill="none" stroke="#f24517" stroke-width="2"/>' +
    up,
  "Clear Analysis":
    block +
    '<path d="M15 4 27 16M15 16 27 4" stroke="#c73525" stroke-width="3"/>',
  Scale:
    block +
    '<path d="M9 17 26 2m-8 0h8v8M2 20v8h8" stroke-width="2" stroke="#218442" fill="none"/>',
  "Shut-off Surfaces": block + hole,
  "Parting Surfaces":
    block +
    '<path d="M1 16 13 10 29 16 16 24Z" fill="url(#sw-gold-top)" fill-opacity=".85"/>' +
    hole,
  "Tooling Split":
    block +
    hole +
    '<g transform="translate(4 -3) scale(.7 .6)">' +
    block +
    "</g>",
  Cavity:
    block +
    hole +
    '<path d="M11 4v6q4 4 8 0V4Z" fill="url(#sw-gold)"/><ellipse cx="15" cy="4" rx="4" ry="2" fill="#fff2be"/>',
  "Structural Member": bar,
  "Primary Member": bar,
  "Secondary Member":
    frame +
    '<path d="M3 15 15 21 27 15" stroke="#da8310" stroke-width="3" fill="none"/>',
  Frame: frame,
  "Corner Management":
    frame +
    '<path d="M3 8 15 14 27 8M15 14V28" stroke-width="3" fill="none" stroke="#c37a16"/>',
  "Trim/Extend": bar + cut,
  "End Cap":
    bar +
    '<path d="M1 14 12 19v9L1 23Z" fill="url(#sw-blue)" stroke="#224874"/>',
  Gusset:
    '<path d="M3 3h5v18h19v5H3Z" fill="url(#sw-steel)" stroke="#425875"/><path d="M9 5 26 21H9Z" fill="url(#sw-gold)"/>',
  "Cut List":
    '<path d="M4 4h22v23H4Z" fill="white" stroke="#284971"/><path d="M4 4H26V10H4Z" fill="url(#sw-gold)"/><path d="M4 15H26M4 21H26M11 10V27M21 10V27" stroke="#4273aa"/>',
};
export const workshopIcons = Object.fromEntries(
  Object.entries(icons).map(([key, value]) => [
    key,
    '<g stroke="#6d541f" stroke-width="1" stroke-linejoin="round">' +
      value +
      "</g>",
  ]),
);
