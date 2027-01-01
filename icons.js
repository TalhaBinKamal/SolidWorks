import { partIcons } from "./partIcons";
import { workshopIcons } from "./workshopIcons";
// Authentic SolidWorks 2014-style full-color shaded SVG pictograms.
// Uses classic pre-2016 SolidWorks palette: golden-amber bosses, steel-blue cuts/planes,
// emerald action arrows, red/yellow/green rebuild traffic light, and colorful display beachball.

const DEFS = `
  <linearGradient id="sw-gold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fff4a8"/>
    <stop offset="48%" stop-color="#f2c44c"/>
    <stop offset="100%" stop-color="#b87e1b"/>
  </linearGradient>
  <linearGradient id="sw-gold-side" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#e5ae34"/>
    <stop offset="100%" stop-color="#9e6914"/>
  </linearGradient>
  <linearGradient id="sw-gold-top" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#fff9cc"/>
    <stop offset="100%" stop-color="#f6cf5b"/>
  </linearGradient>
  <linearGradient id="sw-blue" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#d8ecff"/>
    <stop offset="50%" stop-color="#6daae8"/>
    <stop offset="100%" stop-color="#275ea3"/>
  </linearGradient>
  <linearGradient id="sw-plane" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#d9eeff" stop-opacity=".95"/>
    <stop offset="100%" stop-color="#7eb6eb" stop-opacity=".95"/>
  </linearGradient>
  <linearGradient id="sw-steel" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#f4f7fb"/>
    <stop offset="55%" stop-color="#bcc8d9"/>
    <stop offset="100%" stop-color="#6c7d94"/>
  </linearGradient>
  <linearGradient id="sw-green" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#7ce88c"/>
    <stop offset="100%" stop-color="#198334"/>
  </linearGradient>
  <linearGradient id="sw-red" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ff6b63"/>
    <stop offset="100%" stop-color="#b81b15"/>
  </linearGradient>
  <linearGradient id="sw-folder" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#ffe78a"/>
    <stop offset="100%" stop-color="#dda12a"/>
  </linearGradient>
  <radialGradient id="sw-ball" cx="35%" cy="30%" r="70%">
    <stop offset="0%" stop-color="#fffce0"/>
    <stop offset="45%" stop-color="#f5c64b"/>
    <stop offset="100%" stop-color="#966316"/>
  </radialGradient>
`;

export function injectIconDefs() {
  let svg = document.getElementById("sw-defs");
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "sw-defs";
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "absolute";
    svg.style.pointerEvents = "none";
    document.body.prepend(svg);
  }
  svg.innerHTML = `<defs>${DEFS}</defs>`;
}

const CUBE = `
  <polygon points="3,10 15,4 27,9 15,15" fill="url(#sw-gold-top)" stroke="#755217" stroke-width="1"/>
  <polygon points="3,10 15,15 15,27 3,21" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  <polygon points="15,15 27,9 27,21 15,27" fill="url(#sw-gold-side)" stroke="#755217" stroke-width="1"/>
`;

const BLUE_CUBE = `
  <polygon points="3,10 15,4 27,9 15,15" fill="#d3e9ff" stroke="#224c82" stroke-width="1"/>
  <polygon points="3,10 15,15 15,27 3,21" fill="#7cb3eb" stroke="#224c82" stroke-width="1"/>
  <polygon points="15,15 27,9 27,21 15,27" fill="#3c74b8" stroke="#224c82" stroke-width="1"/>
`;

const CYLINDER = `
  <path d="M6,9 V22 A9,4 0 0,0 24,22 V9 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  <ellipse cx="15" cy="9" rx="9" ry="4" fill="url(#sw-gold-top)" stroke="#755217" stroke-width="1"/>
`;

const BEACHBALL = `
  <circle cx="15" cy="15" r="11.5" fill="#ffffff" stroke="#364b68" stroke-width="1.1"/>
  <path d="M15,3.5 A11.5,11.5 0 0,1 26.5,15 L15,15 Z" fill="#e53935"/>
  <path d="M26.5,15 A11.5,11.5 0 0,1 15,26.5 L15,15 Z" fill="#2e8b57"/>
  <path d="M15,26.5 A11.5,11.5 0 0,1 3.5,15 L15,15 Z" fill="#2b73c9"/>
  <path d="M3.5,15 A11.5,11.5 0 0,1 15,3.5 L15,15 Z" fill="#f7c931"/>
  <circle cx="15" cy="15" r="11.5" fill="none" stroke="#2f435e" stroke-width="1.1"/>
  <ellipse cx="11.5" cy="10.5" rx="4.2" ry="2.6" fill="#ffffff" fill-opacity=".48" transform="rotate(-25 11.5 10.5)"/>
`;

const ICONS = {
  ...workshopIcons,
  ...partIcons,
  // Brand logo
  SWLogo: `
    <rect x="2" y="2" width="26" height="26" rx="2.5" fill="url(#sw-red)" stroke="#80110c" stroke-width="1.2"/>
    <path d="M2,13 Q15,9 28,13 V2.5 H2 Z" fill="#ffffff" fill-opacity=".18"/>
    <text x="15" y="20.5" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="13.5" fill="#ffffff" letter-spacing="-0.8">SW</text>
  `,

  // Menu Bar / Standard Toolbar
  New: `
    <path d="M6,3 H18 L24,9 V27 H6 Z" fill="#ffffff" stroke="#5b6d85" stroke-width="1.2"/>
    <path d="M18,3 V9 H24" fill="#d9e5f5" stroke="#5b6d85" stroke-width="1"/>
    <path d="M11,10 L12.3,13.2 L15.5,14.5 L12.3,15.8 L11,19 L9.7,15.8 L6.5,14.5 L9.7,13.2 Z" fill="#f6c431" stroke="#a66f0c" stroke-width=".7"/>
  `,
  Open: `
    <path d="M3,8 H11 L13.5,10.5 H26 V24 H3 Z" fill="url(#sw-folder)" stroke="#8c6216" stroke-width="1.1"/>
    <path d="M3,13 H27 L24.5,24 H3 Z" fill="#ffe68c" stroke="#8c6216" stroke-width="1.1"/>
  `,
  Save: `
    <path d="M4,4 H22 L26,8 V26 H4 Z" fill="url(#sw-blue)" stroke="#1f497d" stroke-width="1.2"/>
    <rect x="8" y="4" width="12" height="8" fill="#e8eef6" stroke="#1f497d" stroke-width="1"/>
    <rect x="15" y="5.5" width="3" height="5" fill="#275ea3"/>
    <rect x="8" y="16" width="14" height="10" fill="#ffffff" stroke="#1f497d" stroke-width="1"/>
    <line x1="10.5" y1="19.5" x2="19.5" y2="19.5" stroke="#8ba3c2" stroke-width="1.2"/>
    <line x1="10.5" y1="22.5" x2="19.5" y2="22.5" stroke="#8ba3c2" stroke-width="1.2"/>
  `,
  "Save As": `
    <path d="M3,4 H20 L24,8 V25 H3 Z" fill="url(#sw-blue)" stroke="#1f497d" stroke-width="1.1"/>
    <rect x="7" y="4" width="10" height="7" fill="#e8eef6" stroke="#1f497d" stroke-width=".9"/>
    <rect x="7" y="15" width="12" height="10" fill="#ffffff" stroke="#1f497d" stroke-width=".9"/>
    <path d="M16,25 L26,15 L29,18 L19,28 L15,29 Z" fill="#f7c948" stroke="#8c5f08" stroke-width="1" stroke-linejoin="round"/>
  `,
  Imported: `
    <polygon points="15,4 26,9.5 15,15 4,9.5" fill="#8fd6cb" stroke="#1c665d" stroke-width="1.1"/>
    <polygon points="4,9.5 15,15 15,26 4,20.5" fill="#4fb3a4" stroke="#1c665d" stroke-width="1.1"/>
    <polygon points="26,9.5 15,15 15,26 26,20.5" fill="#2f877b" stroke="#1c665d" stroke-width="1.1"/>
    <path d="M15,2 V10 M12,7 L15,10 L18,7" fill="none" stroke="#1f5ea8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  Print: `
    <rect x="8" y="4" width="14" height="7" fill="#ffffff" stroke="#5c6c80" stroke-width="1.1"/>
    <rect x="4" y="10" width="22" height="10" rx="1.5" fill="url(#sw-steel)" stroke="#4c5c70" stroke-width="1.1"/>
    <rect x="8" y="16" width="14" height="10" fill="#ffffff" stroke="#5c6c80" stroke-width="1.1"/>
    <circle cx="22.5" cy="13" r="1.2" fill="#2ea84a"/>
    <line x1="10.5" y1="19.5" x2="19.5" y2="19.5" stroke="#6c7d94" stroke-width="1.2"/>
    <line x1="10.5" y1="22.5" x2="17.5" y2="22.5" stroke="#6c7d94" stroke-width="1.2"/>
  `,
  Undo: `
    <path d="M12,7 L4,14 L12,21 V16.5 C19,16.5 23,19 25,24 C25,15 20,11 12,11 Z" fill="url(#sw-blue)" stroke="#1e4b85" stroke-width="1.1" stroke-linejoin="round"/>
  `,
  Redo: `
    <path d="M18,7 L26,14 L18,21 V16.5 C11,16.5 7,19 5,24 C5,15 10,11 18,11 Z" fill="url(#sw-blue)" stroke="#1e4b85" stroke-width="1.1" stroke-linejoin="round"/>
  `,
  Select: `
    <polygon points="7,4 7,24 12.5,19 16.5,26.5 19.5,25 15.5,17.5 22,17.5" fill="#ffffff" stroke="#1e2d40" stroke-width="1.4" stroke-linejoin="round"/>
  `,
  Rebuild: `
    <rect x="9" y="2.5" width="12" height="25" rx="2" fill="#4f5966" stroke="#232a33" stroke-width="1.2"/>
    <circle cx="15" cy="8" r="3.2" fill="#ff3b30" stroke="#7a0e09" stroke-width=".8"/>
    <circle cx="15" cy="15" r="3.2" fill="#ffd426" stroke="#856500" stroke-width=".8"/>
    <circle cx="15" cy="22" r="3.2" fill="#32d74b" stroke="#0d691d" stroke-width=".8"/>
  `,
  FileProperties: `
    <path d="M5,3 H19 L25,9 V27 H5 Z" fill="#ffffff" stroke="#4f6582" stroke-width="1.2"/>
    <line x1="9" y1="11" x2="21" y2="11" stroke="#3669a8" stroke-width="1.6"/>
    <line x1="9" y1="15.5" x2="21" y2="15.5" stroke="#6f87a6" stroke-width="1.4"/>
    <line x1="9" y1="20" x2="17" y2="20" stroke="#6f87a6" stroke-width="1.4"/>
    <circle cx="21" cy="22" r="4.5" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  `,
  Options: `
    <circle cx="15" cy="15" r="8.5" fill="url(#sw-steel)" stroke="#42546b" stroke-width="1.3" stroke-dasharray="3.2 2.1"/>
    <circle cx="15" cy="15" r="6.2" fill="url(#sw-steel)" stroke="#42546b" stroke-width="1.1"/>
    <circle cx="15" cy="15" r="2.7" fill="#ffffff" stroke="#42546b" stroke-width="1.1"/>
  `,

  // Features CommandManager
  "Extruded Boss/Base": `
    <polygon points="3,22 14,16 26,21 15,27" fill="none" stroke="#1859b5" stroke-width="1.3" stroke-dasharray="2.2 1.4"/>
    <polygon points="4,12 15,7 25,11 14,16" fill="url(#sw-gold-top)" stroke="#755217" stroke-width="1"/>
    <polygon points="4,12 14,16 14,25 4,21" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <polygon points="14,16 25,11 25,20 14,25" fill="url(#sw-gold-side)" stroke="#755217" stroke-width="1"/>
    <path d="M19,10 V4.5 H16 L21.5,0.5 L27,4.5 H24 V10 Z" fill="url(#sw-green)" stroke="#125922" stroke-width=".9"/>
  `,
  "Revolved Boss/Base": `
    <line x1="6" y1="2" x2="6" y2="28" stroke="#1859b5" stroke-width="1.4" stroke-dasharray="4 2 1.2 2"/>
    <path d="M10,7 H22 C26,10 26,20 22,23 H10 C14,20 14,10 10,7 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <path d="M4,19 C1,24 14,27 24,23" fill="none" stroke="#198334" stroke-width="2"/>
    <polygon points="26,21 20,21.5 23.5,26" fill="#198334"/>
  `,
  "Extruded Cut": `
    ${CUBE}
    <polygon points="9,9 17,5.5 22,7.8 14,11.3" fill="#dce5f2" stroke="#224c82" stroke-width="1"/>
    <polygon points="9,9 14,11.3 14,21 9,18.5" fill="#9fb6d6" stroke="#224c82" stroke-width="1"/>
    <polygon points="14,11.3 22,7.8 22,17.5 14,21" fill="#6b8ab8" stroke="#224c82" stroke-width="1"/>
    <path d="M15,2 V7.5 H12.5 L16.5,11.5 L20.5,7.5 H18 V2 Z" fill="url(#sw-blue)" stroke="#1b4375" stroke-width=".8"/>
  `,
  "Revolved Cut": `
    ${CYLINDER}
    <path d="M15,9 L24,9 L24,20 L15,17 Z" fill="#b7cae3" stroke="#224c82" stroke-width="1"/>
    <line x1="15" y1="2" x2="15" y2="28" stroke="#1859b5" stroke-width="1.3" stroke-dasharray="3 1.5"/>
  `,
  "Hole Wizard": `
    ${CUBE}
    <ellipse cx="15" cy="9.5" rx="4.8" ry="2.3" fill="#5e4316" stroke="#3d2a0c" stroke-width=".9"/>
    <path d="M10.5,9.5 V20 A4.5,2.2 0 0,0 19.5,20 V9.5" fill="none" stroke="#20529e" stroke-width="1.1" stroke-dasharray="2.2 1.3"/>
    <path d="M17,1 L22,3 L16,12 L13.5,13 L13,10.5 Z" fill="url(#sw-steel)" stroke="#324154" stroke-width="1"/>
  `,
  Fillet: `
    <path d="M4,12 Q4,6 10,5 L24,9 L24,22 L12,27 L4,22 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <path d="M12,27 V16 Q12,11 17,9 L24,9 L24,22 Z" fill="url(#sw-gold-side)" stroke="#755217" stroke-width="1"/>
    <path d="M5,11 Q9,8 14,11 Q17,12.5 17,15.5 L12,17 Q11,13.5 5,11 Z" fill="url(#sw-blue)" stroke="#1c4f94" stroke-width="1"/>
  `,
  Chamfer: `
    <polygon points="4,13 11,6 25,9 25,22 14,27 4,22" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <polygon points="4,13 11,6 16,11 14,16" fill="url(#sw-blue)" stroke="#1c4f94" stroke-width="1"/>
    <polygon points="14,16 25,9 25,22 14,27" fill="url(#sw-gold-side)" stroke="#755217" stroke-width="1"/>
  `,
  Shell: `
    ${CUBE}
    <polygon points="7,10 15,6.3 23,9.5 15,13.2" fill="#829fc7" stroke="#234b80" stroke-width="1"/>
    <polygon points="7,10 15,13.2 15,22 7,18.5" fill="#bfd4f0" stroke="#234b80" stroke-width=".9"/>
    <polygon points="15,13.2 23,9.5 23,18.5 15,22" fill="#5d7ea8" stroke="#234b80" stroke-width=".9"/>
  `,
  Rib: `
    <polygon points="4,5 10,5 10,20 26,20 26,25 4,25" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <polygon points="10,9 22,20 10,20" fill="url(#sw-blue)" stroke="#1f4e8c" stroke-width="1.1"/>
  `,
  "Linear Pattern": `
    <g transform="translate(0,0) scale(.48)">${CUBE}</g>
    <g transform="translate(13,0) scale(.48)">${CUBE}</g>
    <g transform="translate(0,13) scale(.48)">${CUBE}</g>
    <g transform="translate(13,13) scale(.48)">${CUBE}</g>
    <path d="M5,26 H23" stroke="#1966c2" stroke-width="1.8"/>
    <polygon points="26,26 21,23.5 21,28.5" fill="#1966c2"/>
  `,
  "Circular Pattern": `
    <circle cx="15" cy="15" r="9.5" fill="none" stroke="#1859b5" stroke-width="1.3" stroke-dasharray="2.5 1.5"/>
    <circle cx="15" cy="5.5" r="3" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
    <circle cx="24.5" cy="15" r="3" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
    <circle cx="15" cy="24.5" r="3" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
    <circle cx="5.5" cy="15" r="3" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
    <circle cx="15" cy="15" r="1.8" fill="#1859b5"/>
  `,
  Mirror: `
    <polygon points="3,23 11,7 11,23" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <polygon points="27,23 19,7 19,23" fill="url(#sw-gold-top)" stroke="#755217" stroke-width="1"/>
    <line x1="15" y1="2" x2="15" y2="28" stroke="#165bc2" stroke-width="1.6" stroke-dasharray="3 1.5"/>
  `,
  "Reference Plane": `
    <polygon points="3,18 13,6 27,10 17,22" fill="url(#sw-plane)" stroke="#1d5ca8" stroke-width="1.3"/>
    <polygon points="3,23 13,11 27,15 17,27" fill="#d9eeff" fill-opacity=".45" stroke="#1d5ca8" stroke-width="1" stroke-dasharray="2 1.5"/>
  `,
  Block: CUBE,
  Cylinder: CYLINDER,
  Sphere: `<circle cx="15" cy="15" r="11.5" fill="url(#sw-ball)" stroke="#755217" stroke-width="1.1"/>`,
  Combine: `
    <g transform="translate(0,1) scale(.66)">${CUBE}</g>
    <g transform="translate(10,9) scale(.66)">${CUBE}</g>
  `,
  Subtract: `
    <g transform="translate(0,1) scale(.68)">${CUBE}</g>
    <g transform="translate(10,9) scale(.68)">${BLUE_CUBE}</g>
  `,
  "Move/Copy": `
    <g transform="translate(0,7) scale(.64)">${CUBE}</g>
    <path d="M14,12 L24,5 M24,5 H18.5 M24,5 V10.5" fill="none" stroke="#188332" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  "Edit Feature": `
    <g transform="translate(-1,3) scale(.75)">${CUBE}</g>
    <path d="M16,14 L25,5 L28,8 L19,17 L15,18 Z" fill="#f7d348" stroke="#755217" stroke-width="1"/>
  `,

  // Sketch CommandManager
  Sketch: `
    <path d="M4,24 V7 H12 M4,24 H23" fill="none" stroke="#165bc2" stroke-width="2"/>
    <rect x="4" y="19" width="5" height="5" fill="#d8ecff" stroke="#165bc2" stroke-width="1.1"/>
    <path d="M13,17 L24,6 L27,9 L16,20 L12,21 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <circle cx="4" cy="24" r="2.2" fill="#239b43"/>
  `,
  "Smart Dimension": `
    <line x1="4" y1="22" x2="26" y2="22" stroke="#364b68" stroke-width="1.8"/>
    <line x1="5" y1="9" x2="5" y2="23" stroke="#1d5ca8" stroke-width="1.2"/>
    <line x1="25" y1="9" x2="25" y2="23" stroke="#1d5ca8" stroke-width="1.2"/>
    <line x1="5" y1="12" x2="25" y2="12" stroke="#1d5ca8" stroke-width="1.4"/>
    <polygon points="5,12 10,9.8 10,14.2" fill="#1d5ca8"/>
    <polygon points="25,12 20,9.8 20,14.2" fill="#1d5ca8"/>
    <text x="15" y="9" text-anchor="middle" font-family="Tahoma, Arial" font-size="8.5" font-weight="bold" fill="#164a8a">25</text>
  `,
  Line: `
    <line x1="5" y1="24" x2="25" y2="6" stroke="#165bc2" stroke-width="2.2"/>
    <circle cx="5" cy="24" r="2.6" fill="#35b34f" stroke="#135c23" stroke-width="1"/>
    <circle cx="25" cy="6" r="2.6" fill="#35b34f" stroke="#135c23" stroke-width="1"/>
  `,
  Centerline: `
    <line x1="4" y1="25" x2="26" y2="5" stroke="#165bc2" stroke-width="1.8" stroke-dasharray="5 2 1.5 2"/>
    <circle cx="4" cy="25" r="2.2" fill="#f7c931" stroke="#755217" stroke-width=".9"/>
    <circle cx="26" cy="5" r="2.2" fill="#f7c931" stroke="#755217" stroke-width=".9"/>
  `,
  Rectangle: `
    <rect x="5" y="7" width="20" height="16" fill="#d8ecff" fill-opacity=".45" stroke="#165bc2" stroke-width="1.8"/>
    <circle cx="5" cy="7" r="2.5" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
    <circle cx="25" cy="23" r="2.5" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
  `,
  "Center Rectangle": `
    <rect x="5" y="7" width="20" height="16" fill="#d8ecff" fill-opacity=".45" stroke="#165bc2" stroke-width="1.8"/>
    <line x1="5" y1="7" x2="25" y2="23" stroke="#165bc2" stroke-width="1" stroke-dasharray="2.5 1.5"/>
    <line x1="25" y1="7" x2="5" y2="23" stroke="#165bc2" stroke-width="1" stroke-dasharray="2.5 1.5"/>
    <circle cx="15" cy="15" r="2.5" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
    <circle cx="25" cy="7" r="2.3" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
  `,
  "Straight Slot": `
    <rect x="4" y="10" width="22" height="10" rx="5" fill="#d8ecff" fill-opacity=".45" stroke="#165bc2" stroke-width="1.8"/>
    <line x1="9" y1="15" x2="21" y2="15" stroke="#165bc2" stroke-width="1.1" stroke-dasharray="2.5 1.5"/>
    <circle cx="9" cy="15" r="2" fill="#f58b1f" stroke="#7a3e00" stroke-width=".8"/>
    <circle cx="21" cy="15" r="2" fill="#f58b1f" stroke="#7a3e00" stroke-width=".8"/>
  `,
  Circle: `
    <circle cx="15" cy="15" r="10.5" fill="#d8ecff" fill-opacity=".45" stroke="#165bc2" stroke-width="1.8"/>
    <circle cx="15" cy="15" r="2.3" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
    <circle cx="25.5" cy="15" r="2.1" fill="#35b34f" stroke="#135c23" stroke-width=".9"/>
  `,
  Polygon: `
    <polygon points="15,4 25,9.5 25,20.5 15,26 5,20.5 5,9.5" fill="#d8ecff" fill-opacity=".45" stroke="#165bc2" stroke-width="1.8"/>
    <circle cx="15" cy="15" r="7.5" fill="none" stroke="#165bc2" stroke-width="1" stroke-dasharray="2 1.5"/>
    <circle cx="15" cy="15" r="2.1" fill="#f58b1f" stroke="#7a3e00" stroke-width=".8"/>
  `,
  "Grid Snap": `
    <path d="M5,5 V25 M12,5 V25 M19,5 V25 M25,5 V25 M5,5 H25 M5,12 H25 M5,19 H25 M5,25 H25" stroke="#6f87a6" stroke-width="1"/>
    <circle cx="19" cy="12" r="3" fill="#f7c931" stroke="#855a09" stroke-width="1"/>
  `,
  "Exit Sketch": `
    <path d="M5,23 V9 H15 M5,23 H21" fill="none" stroke="#165bc2" stroke-width="2"/>
    <path d="M16,6 L25,13 L16,20 V15.5 H11 V10.5 H16 Z" fill="url(#sw-blue)" stroke="#1a4882" stroke-width="1"/>
  `,

  // Assembly CommandManager
  "Insert Part": `
    <g transform="translate(0,5) scale(.65)">${BLUE_CUBE}</g>
    <g transform="translate(11,1) scale(.62)">${CUBE}</g>
    <path d="M22,19 V26 M18.5,22.5 H25.5" stroke="#198334" stroke-width="2.4" stroke-linecap="round"/>
  `,
  "Bill of Materials": `
    <rect x="4" y="5" width="24" height="22" fill="#fff" stroke="#364c6b" stroke-width="1.8"/>
    <path d="M4,11 H28 M4,16.5 H28 M4,22 H28 M10,5 V27 M22,5 V27" stroke="#364c6b" stroke-width="1.3"/>
    <rect x="4" y="5" width="24" height="6" fill="#9db8dc" stroke="#364c6b" stroke-width="1.8"/>
  `,
  "New Motion Study": `
    <circle cx="16" cy="16" r="11" fill="#eef4fb" stroke="#364c6b" stroke-width="2"/>
    <path d="M13,10.5 L22,16 L13,21.5 Z" fill="#198334"/>
  `,
  "Edit Exploded View": `
    <g transform="translate(2,13) scale(.55)">${CUBE}</g>
    <g transform="translate(13,1) scale(.55)">${BLUE_CUBE}</g>
  `,
  Mate: `
    <path d="M20.5,8.5 L10.5,18.5 A3.2,3.2 0 0,0 15,23 L24,14 A5.2,5.2 0 0,0 16.6,6.6 L7.5,15.7 A7.2,7.2 0 0,0 17.7,25.9 L25,18.6" fill="none" stroke="#364c6b" stroke-width="2.1" stroke-linecap="round"/>
  `,
  Duplicate: `
    <g transform="translate(0,0) scale(.62)">${CUBE}</g>
    <g transform="translate(11,10) scale(.62)">${BLUE_CUBE}</g>
  `,
  "Move Component": `
    <g transform="translate(2,7) scale(.62)">${BLUE_CUBE}</g>
    <path d="M15,12 L25,4 M25,4 H19 M25,4 V10" fill="none" stroke="#165bc2" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  "Rotate Component": `
    <g transform="translate(4,4) scale(.65)">${BLUE_CUBE}</g>
    <path d="M5,20 C6,27 24,27 25,20" fill="none" stroke="#198334" stroke-width="2"/>
    <polygon points="27,17 22,19.5 26.5,23" fill="#198334"/>
  `,
  "Exploded View": `
    <g transform="translate(0,11) scale(.54)">${CUBE}</g>
    <g transform="translate(14,0) scale(.54)">${BLUE_CUBE}</g>
    <line x1="12" y1="17" x2="18" y2="11" stroke="#d93829" stroke-width="1.6" stroke-dasharray="2.5 1.5"/>
  `,

  // Evaluate & Drawing
  Measure: `
    <path d="M5,21 L21,5 L26,10 L10,26 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1.1"/>
    <path d="M9,17 L11.5,19.5 M12.5,13.5 L14.5,15.5 M16,10 L18.5,12.5 M19.5,6.5 L21.5,8.5" stroke="#593c0e" stroke-width="1.2"/>
  `,
  "Mass Properties": `
    <line x1="15" y1="5" x2="15" y2="25" stroke="#596a80" stroke-width="2"/>
    <line x1="8" y1="25" x2="22" y2="25" stroke="#596a80" stroke-width="2.2"/>
    <line x1="5" y1="10" x2="25" y2="10" stroke="#755217" stroke-width="2"/>
    <path d="M5,10 L2.5,17 H10.5 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <path d="M25,10 L19.5,17 H27.5 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  `,
  "Zebra Stripes": `
    <circle cx="15" cy="15" r="11" fill="#ffffff" stroke="#2c3e55" stroke-width="1.2"/>
    <path d="M7,8 Q15,12 23,8 M5,13 Q15,17 25,13 M5,18 Q15,22 25,18 M8,23 Q15,25 22,23" fill="none" stroke="#1e2a38" stroke-width="2.2"/>
  `,
  "Make Drawing": `
    <rect x="3" y="4" width="24" height="22" fill="#ffffff" stroke="#365580" stroke-width="1.3"/>
    <rect x="6" y="7" width="8" height="7" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="6" y="16" width="8" height="7" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="16" y="16" width="8" height="7" fill="#eef4fb" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="16" y="7" width="8" height="7" fill="#ffebad" stroke="#855e14" stroke-width="1"/>
  `,
  "Export STL": `
    <g transform="translate(0,-1) scale(.75)">${BLUE_CUBE}</g>
    <path d="M21,14 V22 H17.5 L22.5,27.5 L27.5,22 H24 V14 Z" fill="url(#sw-green)" stroke="#125922" stroke-width=".9"/>
  `,

  // Heads-Up View Toolbar
  "Zoom to Fit": `
    <rect x="5" y="5" width="16" height="16" fill="none" stroke="#1d5ca8" stroke-width="1.6" stroke-dasharray="4 2"/>
    <circle cx="13" cy="13" r="5" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.5"/>
    <line x1="17" y1="17" x2="25" y2="25" stroke="#42546b" stroke-width="2.8" stroke-linecap="round"/>
  `,
  "Rotate View": `<path d="M25 11A11 11 0 1 0 26 20" fill="none" stroke="#1d62b8" stroke-width="2.6"/><path d="M27 4V13H18Z" fill="#1d62b8"/>`,
  "Zoom to Area": `
    <rect x="4" y="4" width="14" height="12" fill="#ffebad" fill-opacity=".5" stroke="#b87e1b" stroke-width="1.4" stroke-dasharray="2.5 1.5"/>
    <circle cx="16" cy="16" r="5.5" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.5"/>
    <line x1="20" y1="20" x2="26" y2="26" stroke="#42546b" stroke-width="2.8" stroke-linecap="round"/>
  `,
  "Previous View": `
    <rect x="4" y="5" width="22" height="20" rx="1.5" fill="#eef4fb" stroke="#4c6482" stroke-width="1.2"/>
    <path d="M13,10 L7,15 L13,20 V17 H22 V13 H13 Z" fill="url(#sw-blue)" stroke="#1a4882" stroke-width="1"/>
  `,
  "Section View": `
    <polygon points="3,10 15,4 15,27 3,21" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <polygon points="15,4 27,9 27,21 15,27" fill="#e6ecf5" stroke="#7d8ea6" stroke-width="1" stroke-dasharray="2 1.5"/>
    <line x1="15" y1="2" x2="15" y2="28" stroke="#c92420" stroke-width="2"/>
  `,
  "View Orientation": `
    <g transform="scale(.86) translate(2,2)">${BLUE_CUBE}</g>
    <polygon points="15,2 11,7 19,7" fill="#f2c44c" stroke="#755217" stroke-width=".8"/>
  `,
  "Display Style": BLUE_CUBE,
  "Hide/Show Items": `
    <path d="M2.5,15 Q15,4 27.5,15 Q15,26 2.5,15 Z" fill="#ffffff" stroke="#2c4e7a" stroke-width="1.5"/>
    <circle cx="15" cy="15" r="5" fill="url(#sw-blue)" stroke="#1d4475" stroke-width="1"/>
    <circle cx="15" cy="15" r="2" fill="#18273a"/>
  `,
  Appearance: BEACHBALL,
  "Apply Scene": `
    <rect x="3" y="5" width="24" height="20" rx="1.5" fill="url(#sw-plane)" stroke="#3e5b80" stroke-width="1.2"/>
    <circle cx="21" cy="10" r="3" fill="#ffe266" stroke="#b88412" stroke-width=".8"/>
    <polygon points="4,24 11,14 17,20 21,16 26,24" fill="#5da65d" stroke="#2e6b2e" stroke-width=".9"/>
  `,
  "View Settings": `
    <rect x="3" y="4" width="24" height="17" rx="1.5" fill="url(#sw-blue)" stroke="#2c4a70" stroke-width="1.3"/>
    <rect x="5.5" y="6.5" width="19" height="12" fill="#f0f6fc"/>
    <path d="M10,25 H20 M15,21 V25" stroke="#4a5c73" stroke-width="2"/>
    <circle cx="15" cy="12.5" r="3.5" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
  `,

  // Tree & Manager Icons
  FeatureManager: `
    <rect x="3" y="4" width="7" height="7" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <path d="M6.5,11 V23 H12 M6.5,17 H12" fill="none" stroke="#425875" stroke-width="1.5"/>
    <rect x="12" y="14" width="13" height="5" fill="#d8ecff" stroke="#24538c" stroke-width="1"/>
    <rect x="12" y="21" width="13" height="5" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  `,
  PropertyManager: `
    <rect x="4" y="3" width="22" height="24" rx="1.5" fill="#ffffff" stroke="#365780" stroke-width="1.2"/>
    <rect x="4" y="3" width="22" height="6" fill="url(#sw-blue)" stroke="#365780" stroke-width="1.1"/>
    <path d="M8,15 L10.5,17.5 L15,12.5" fill="none" stroke="#188332" stroke-width="2" stroke-linecap="round"/>
    <line x1="17" y1="15.5" x2="23" y2="15.5" stroke="#5a708c" stroke-width="1.6"/>
    <line x1="8" y1="21.5" x2="23" y2="21.5" stroke="#5a708c" stroke-width="1.6"/>
  `,
  ConfigurationManager: `
    <rect x="4" y="4" width="9" height="7" fill="url(#sw-green)" stroke="#145924" stroke-width="1"/>
    <path d="M8.5,11 V23 H14 M8.5,17 H14" fill="none" stroke="#445870" stroke-width="1.5"/>
    <rect x="14" y="14" width="12" height="5.5" fill="url(#sw-steel)" stroke="#445870" stroke-width="1"/>
    <rect x="14" y="21" width="12" height="5.5" fill="url(#sw-steel)" stroke="#445870" stroke-width="1"/>
  `,
  DimXpertManager: `
    <circle cx="15" cy="15" r="10.5" fill="#eef4fb" stroke="#2d5a94" stroke-width="1.3"/>
    <text x="15" y="19.5" text-anchor="middle" font-family="Arial" font-weight="bold" font-size="13" fill="#1854a0">Ø</text>
  `,
  DisplayManager: BEACHBALL,

  // Tree Node Icons
  PartDoc: CUBE,
  AssemblyDoc: `
    <g transform="translate(0,2) scale(.62)">${BLUE_CUBE}</g>
    <g transform="translate(11,9) scale(.62)">${CUBE}</g>
  `,
  Folder: `
    <path d="M3,8 H11 L13.5,11 H26 V24 H3 Z" fill="url(#sw-folder)" stroke="#8a6116" stroke-width="1.1"/>
  `,
  Sensors: `
    <circle cx="15" cy="15" r="10" fill="#eef5fc" stroke="#2f5a91" stroke-width="1.3"/>
    <path d="M15,15 L21,9" stroke="#d12a22" stroke-width="2" stroke-linecap="round"/>
    <circle cx="15" cy="15" r="2.2" fill="#2f5a91"/>
  `,
  Material: `
    <polygon points="15,4 26,10 15,16 4,10" fill="url(#sw-steel)" stroke="#40536b" stroke-width="1.1"/>
    <polygon points="4,15 15,21 26,15" fill="none" stroke="#40536b" stroke-width="1.3"/>
    <polygon points="4,20 15,26 26,20" fill="none" stroke="#40536b" stroke-width="1.3"/>
  `,
  Plane: `
    <polygon points="4,20 12,7 26,10 18,23" fill="url(#sw-plane)" stroke="#1d5ca8" stroke-width="1.4"/>
  `,
  Origin: `
    <path d="M12,6 V19 H25 M12,19 L5,25" fill="none" stroke="#1859b5" stroke-width="2" stroke-linecap="round"/>
    <circle cx="12" cy="19" r="2.3" fill="#d92b24"/>
  `,
  SketchNode: `
    <rect x="4" y="6" width="16" height="16" fill="#e6f2ff" stroke="#165bc2" stroke-width="1.4"/>
    <circle cx="19" cy="19" r="5.5" fill="none" stroke="#165bc2" stroke-width="1.4"/>
  `,
  Delete: `
    <path d="M7,7 L23,23 M23,7 L7,23" stroke="#cc221d" stroke-width="3.2" stroke-linecap="round"/>
  `,
  "Hide/Show": `
    <path d="M3,15 Q15,5 27,15 Q15,25 3,15 Z" fill="#ffffff" stroke="#2c4e7a" stroke-width="1.5"/>
    <circle cx="15" cy="15" r="4.5" fill="#4f94db"/>
  `,

  // Task Pane icons
  Resources: `
    <polygon points="15,4 27,14 23,14 23,25 7,25 7,14 3,14" fill="url(#sw-blue)" stroke="#1f497d" stroke-width="1.2"/>
    <rect x="12.5" y="17" width="5" height="8" fill="#ffe58c" stroke="#755217" stroke-width=".9"/>
  `,
  DesignLibrary: `
    <rect x="4" y="5" width="6" height="20" fill="url(#sw-blue)" stroke="#1f497d" stroke-width="1"/>
    <rect x="12" y="5" width="6" height="20" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <rect x="20" y="5" width="6" height="20" fill="url(#sw-green)" stroke="#135c23" stroke-width="1"/>
  `,
  FileExplorer: `
    <path d="M3,9 H11 L13.5,11.5 H26 V24 H3 Z" fill="url(#sw-folder)" stroke="#8c6216" stroke-width="1.1"/>
    <circle cx="20" cy="19" r="5" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.3"/>
    <line x1="23.5" y1="22.5" x2="27" y2="26" stroke="#1d5ca8" stroke-width="2.2"/>
  `,
  ViewPalette: `
    <rect x="4" y="4" width="22" height="22" fill="#ffffff" stroke="#3c587a" stroke-width="1.2"/>
    <rect x="6.5" y="7" width="7" height="7" fill="url(#sw-gold)" stroke="#755217" stroke-width=".9"/>
    <rect x="16.5" y="7" width="7" height="7" fill="url(#sw-blue)" stroke="#1f497d" stroke-width=".9"/>
    <rect x="6.5" y="16.5" width="7" height="7" fill="#d8ecff" stroke="#1f497d" stroke-width=".9"/>
    <rect x="16.5" y="16.5" width="7" height="7" fill="#dce4ef" stroke="#4c6482" stroke-width=".9"/>
  `,
  CustomProperties: `
    <rect x="4" y="4" width="22" height="22" fill="#ffffff" stroke="#3c587a" stroke-width="1.2"/>
    <rect x="4" y="4" width="22" height="5.5" fill="url(#sw-blue)" stroke="#3c587a" stroke-width="1"/>
    <line x1="13" y1="9.5" x2="13" y2="26" stroke="#8aa0bd" stroke-width="1"/>
    <line x1="4" y1="15" x2="26" y2="15" stroke="#8aa0bd" stroke-width="1"/>
    <line x1="4" y1="20.5" x2="26" y2="20.5" stroke="#8aa0bd" stroke-width="1"/>
  `,

  // Confirmation corner
  Finish: `
    <path d="M5,16 L12,23 L25,7" fill="none" stroke="#178c2e" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  "Cancel Sketch": `
    <path d="M6,6 L24,24 M24,6 L6,24" fill="none" stroke="#c9231e" stroke-width="3.6" stroke-linecap="round"/>
  `,

  // Standard Views
  Isometric: BLUE_CUBE,
  Dimetric: BLUE_CUBE,
  Trimetric: BLUE_CUBE,
  HLR: `<path d="M4 10 15 5 26 10V21L15 26 4 21Z" fill="#fff" stroke="#2c5385" stroke-width="1.5"/><path d="M4 10 15 15 26 10M15 15V26" fill="none" stroke="#2c5385" stroke-width="1.5"/>`,
  HLV: `<path d="M4 10 15 5 26 10V21L15 26 4 21Z" fill="#fff" stroke="#2c5385" stroke-width="1.5"/><path d="M4 21 15 16 26 21M15 5V16" fill="none" stroke="#9aa5b1" stroke-width="1.3"/><path d="M4 10 15 15 26 10M15 15V26" fill="none" stroke="#2c5385" stroke-width="1.5"/>`,
  Shadows: `<ellipse cx="18" cy="24" rx="10" ry="3.5" fill="#9aa5b1"/><path d="M6 9 14 5 22 9V19L14 23 6 19Z" fill="url(#sw-blue)" stroke="#1d5ca8"/>`,
  "Zoom to Selection": `<circle cx="12" cy="12" r="8" fill="#eef5fc" stroke="#2c5385" stroke-width="2"/><path d="M18 18 27 27" stroke="#2c5385" stroke-width="3"/><path d="M8 12 12 9 16 12 12 15Z" fill="#ffd666" stroke="#855e14"/>`,
  Back: `<rect x="5" y="5" width="20" height="20" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.4" stroke-dasharray="3 2"/><path d="M25 5 5 25" stroke="#1d5ca8"/>`,
  Left: `<rect x="5" y="5" width="20" height="20" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.4" stroke-dasharray="3 2"/><path d="M5 15H25" stroke="#1d5ca8"/>`,
  Bottom: `<rect x="5" y="5" width="20" height="20" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.4" stroke-dasharray="3 2"/><path d="M15 5V25" stroke="#1d5ca8"/>`,
  Front: `<rect x="5" y="5" width="20" height="20" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.4"/><rect x="5" y="5" width="20" height="20" fill="url(#sw-blue)" fill-opacity=".6"/>`,
  Top: `<polygon points="4,12 15,6 26,12 15,18" fill="url(#sw-blue)" stroke="#1d5ca8" stroke-width="1.3"/><path d="M4,12 V20 L15,26 L26,20 V12" fill="none" stroke="#7c96b8" stroke-width="1.2"/>`,
  Right: `<polygon points="15,6 26,11 26,22 15,27" fill="url(#sw-blue)" stroke="#1d5ca8" stroke-width="1.3"/><path d="M15,6 L4,11 V22 L15,27" fill="none" stroke="#7c96b8" stroke-width="1.2"/>`,
  NormalTo: `
    <rect x="6" y="8" width="18" height="16" fill="url(#sw-plane)" stroke="#1d5ca8" stroke-width="1.3"/>
    <path d="M15,24 V6 M11,10 L15,5 L19,10" fill="none" stroke="#188332" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  Wireframe: `
    <polygon points="4,10 15,4 26,9 15,15" fill="none" stroke="#1d5ca8" stroke-width="1.3"/>
    <path d="M4,10 V21 L15,27 L26,21 V9 M15,15 V27" fill="none" stroke="#1d5ca8" stroke-width="1.3"/>
  `,
  Edges: `
    <polygon points="4,10 15,4 26,9 15,15" fill="#e6edf5" stroke="#1c2733" stroke-width="1.5"/>
    <polygon points="4,10 15,15 15,27 4,21" fill="#c7d3e3" stroke="#1c2733" stroke-width="1.5"/>
    <polygon points="15,15 26,9 26,21 15,27" fill="#9fb0c7" stroke="#1c2733" stroke-width="1.5"/>
  `,
  ZoomIn: `
    <circle cx="13" cy="13" r="8" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.5"/>
    <path d="M13,9 V17 M9,13 H17" stroke="#1d5ca8" stroke-width="2"/>
    <line x1="19" y1="19" x2="26" y2="26" stroke="#42546b" stroke-width="2.8" stroke-linecap="round"/>
  `,
  ZoomOut: `
    <circle cx="13" cy="13" r="8" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1.5"/>
    <path d="M9,13 H17" stroke="#1d5ca8" stroke-width="2"/>
    <line x1="19" y1="19" x2="26" y2="26" stroke="#42546b" stroke-width="2.8" stroke-linecap="round"/>
  `,

  // 2D Engineering Drawing & Annotation Icons
  DrawingDoc: `
    <rect x="3" y="4" width="24" height="22" fill="#ffffff" stroke="#365580" stroke-width="1.3"/>
    <rect x="6" y="7" width="8" height="7" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="6" y="16" width="8" height="7" fill="#d8ecff" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="16" y="16" width="8" height="7" fill="#eef4fb" stroke="#1d5ca8" stroke-width="1"/>
    <rect x="16" y="7" width="8" height="7" fill="#ffebad" stroke="#855e14" stroke-width="1"/>
  `,
  "Hidden Line": `
    <line x1="4" y1="24" x2="26" y2="6" stroke="#2c4a70" stroke-width="2" stroke-dasharray="4 3"/>
    <circle cx="4" cy="24" r="2.2" fill="#6daae8" stroke="#1c4c85" stroke-width=".9"/>
    <circle cx="26" cy="6" r="2.2" fill="#6daae8" stroke="#1c4c85" stroke-width=".9"/>
  `,
  "3 Point Arc": `
    <path d="M5,23 Q15,3 25,21" fill="none" stroke="#165bc2" stroke-width="2"/>
    <circle cx="5" cy="23" r="2.4" fill="#35b34f" stroke="#135c23" stroke-width=".9"/>
    <circle cx="15" cy="12" r="2.4" fill="#f58b1f" stroke="#7a3e00" stroke-width=".9"/>
    <circle cx="25" cy="21" r="2.4" fill="#35b34f" stroke="#135c23" stroke-width=".9"/>
  `,
  "Area Hatch": `
    <rect x="4" y="6" width="22" height="18" fill="#f4f8fd" stroke="#165bc2" stroke-width="1.6"/>
    <path d="M4,14 L12,6 M4,22 L20,6 M10,24 L26,8 M18,24 L26,16" stroke="#426796" stroke-width="1.3"/>
  `,
  Note: `
    <text x="15" y="21" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="21" fill="#184e94">A</text>
    <path d="M4,25 H26" stroke="#755217" stroke-width="1.6"/>
  `,
  Balloon: `
    <circle cx="19" cy="10" r="7.5" fill="#fff7cc" stroke="#184e94" stroke-width="1.5"/>
    <text x="19" y="13.5" text-anchor="middle" font-family="Tahoma, Arial" font-weight="bold" font-size="10" fill="#184e94">1</text>
    <line x1="13.5" y1="15.5" x2="5" y2="25" stroke="#184e94" stroke-width="1.6"/>
    <polygon points="4,26 10,23.5 6.5,20" fill="#184e94"/>
  `,
  "Center Mark": `
    <circle cx="15" cy="15" r="9.5" fill="none" stroke="#5b7291" stroke-width="1.3"/>
    <path d="M15,2 V11 M15,19 V28 M2,15 H11 M19,15 H28 M12.5,15 H17.5 M15,12.5 V17.5" stroke="#165bc2" stroke-width="1.6"/>
  `,
  "Datum Feature": `
    <rect x="8" y="4" width="14" height="13" fill="#ffffff" stroke="#184e94" stroke-width="1.5"/>
    <text x="15" y="14" text-anchor="middle" font-family="Tahoma, Arial" font-weight="bold" font-size="10.5" fill="#184e94">A</text>
    <line x1="15" y1="17" x2="15" y2="23" stroke="#184e94" stroke-width="1.6"/>
    <polygon points="15,22 9,27 21,27" fill="#184e94"/>
  `,
  "Section Line": `
    <rect x="5" y="9" width="20" height="12" fill="#e6f0fc" stroke="#426796" stroke-width="1.2"/>
    <line x1="15" y1="3" x2="15" y2="27" stroke="#c92420" stroke-width="2" stroke-dasharray="5 2 1.5 2"/>
    <polygon points="15,3 22,5.5 15,8" fill="#c92420"/>
    <polygon points="15,22 22,24.5 15,27" fill="#c92420"/>
  `,
  "Detail View": `
    <circle cx="12" cy="13" r="8" fill="#eef5fc" stroke="#165bc2" stroke-width="1.4" stroke-dasharray="3 2"/>
    <circle cx="21" cy="21" r="6" fill="#ffebad" stroke="#855e14" stroke-width="1.4"/>
    <text x="21" y="24" text-anchor="middle" font-size="9" font-weight="bold" fill="#593c0e">B</text>
  `,
  "Projected View": `
    <rect x="3" y="10" width="11" height="11" fill="url(#sw-blue)" stroke="#1d4d8a"/>
    <rect x="18" y="10" width="9" height="11" fill="#fff" stroke="#1d4d8a" stroke-dasharray="2 1"/>
    <path d="M14 7H22M19 4.5 22.5 7 19 9.5" fill="none" stroke="#c92420" stroke-width="1.5"/>
  `,
  "Auxiliary View": `
    <path d="M3 26V14L14 26Z" fill="url(#sw-blue)" stroke="#1d4d8a"/>
    <path d="M15 4 26 15 21 20 10 9Z" fill="#fff" stroke="#1d4d8a" stroke-dasharray="2 1"/>
    <path d="M9 19 13 15" stroke="#c92420" stroke-width="1.5"/>
  `,
  "Aligned Section": `
    <circle cx="15" cy="16" r="10" fill="url(#sw-steel)" stroke="#2c5385"/>
    <circle cx="15" cy="16" r="2.5" fill="#fff" stroke="#2c5385"/>
    <path d="M15 2V16L26 24" fill="none" stroke="#c92420" stroke-width="1.5" stroke-dasharray="4 1.5"/>
    <path d="M15 3H20M18 1 20.5 3 18 5" fill="none" stroke="#c92420"/>
  `,
  "Alternate Position View": `
    <path d="M4 26V21H20V26Z" fill="url(#sw-steel)" stroke="#2c5385"/>
    <path d="M10 21 7 6 11 5 14 21Z" fill="url(#sw-blue)" stroke="#1d4d8a"/>
    <path d="M11 21 22 8 25 11 15 21Z" fill="none" stroke="#c92420" stroke-dasharray="3 1 1 1"/>
  `,
  "Add Sheet": `
    <path d="M5 3H18L24 9V27H5Z" fill="#fff" stroke="#2c5385"/>
    <path d="M18 3V9H24" fill="#dbe8f6" stroke="#2c5385"/>
    <path d="M14 13V23M9 18H19" stroke="#2a8a3c" stroke-width="2.4"/>
  `,
  "Broken-out Section": `
    <path d="M3 5H27V25H3Z" fill="url(#sw-steel)" stroke="#2c5385"/>
    <path d="M9 9Q17 5 21 11T19 21Q10 24 8 17T9 9Z" fill="#ffebad" stroke="#c92420"/>
    <path d="M10 18 18 9M12 21 21 12" stroke="#855e14"/>
  `,
  "Break": `
    <path d="M2 9H11L9 13 13 17 11 21H2Z" fill="url(#sw-steel)" stroke="#2c5385"/>
    <path d="M28 9H19L17 13 21 17 19 21H28Z" fill="url(#sw-steel)" stroke="#2c5385"/>
    <path d="M12 5 9 13 13 17 10 26M20 5 17 13 21 17 18 26" fill="none" stroke="#c92420"/>
  `,
  "Crop View": `
    <path d="M8 3V22H27M3 8H22V27" fill="none" stroke="#2c5385" stroke-width="2"/>
    <circle cx="15" cy="15" r="5" fill="#ffebad" stroke="#855e14"/>
  `,
  "Model Items": `
    <path d="M5 11 15 6 25 11V21L15 26 5 21Z" fill="url(#sw-gold)" stroke="#8a6412"/>
    <path d="M3 4H27M3 2V7M27 2V7" stroke="#184e94" stroke-width="1.4"/>
  `,
  "Auto Balloon": `
    <rect x="10" y="10" width="10" height="10" fill="url(#sw-steel)" stroke="#5b7291"/>
    <g fill="#fff7cc" stroke="#184e94" stroke-width="1.3"><circle cx="6" cy="6" r="4"/><circle cx="24" cy="6" r="4"/><circle cx="6" cy="24" r="4"/><circle cx="24" cy="24" r="4"/></g>
  `,
  "Surface Finish": `<path d="M5 15 11 25 23 4H28M7.5 15H17" fill="none" stroke="#184e94" stroke-width="2"/>`,
  "Weld Symbol": `<path d="M2 26 9 15H28M14 15V23L22 15" fill="none" stroke="#184e94" stroke-width="2"/><path d="M1 28 7 25 3 21Z" fill="#184e94"/>`,
  "Hole Callout": `
    <circle cx="9" cy="20" r="6" fill="#fff" stroke="#5b7291" stroke-width="1.6"/>
    <path d="M13 15 19 7H28" fill="none" stroke="#184e94" stroke-width="1.5"/><circle cx="23" cy="13" r="3" fill="none" stroke="#184e94"/><path d="M20 16 26 10" stroke="#184e94"/>
  `,
  "Datum Target": `<circle cx="18" cy="11" r="8" fill="#fff" stroke="#184e94" stroke-width="1.5"/><path d="M10 11H26M12 17 5 25M3 23 7 27M3 27 7 23" stroke="#184e94" stroke-width="1.5"/>`,
  "Revision Symbol": `<path d="M15 4 27 25H3Z" fill="#fff7cc" stroke="#184e94" stroke-width="1.6"/><text x="15" y="22" text-anchor="middle" font-family="Tahoma, Arial" font-weight="bold" font-size="11" fill="#184e94">A</text>`,
  "Revision Cloud": `<path d="M6 9A4 4 0 0 1 13 7 4 4 0 0 1 20 7 4 4 0 0 1 25 12 4 4 0 0 1 25 19 4 4 0 0 1 19 23 4 4 0 0 1 12 23 4 4 0 0 1 5 20 4 4 0 0 1 4 13 4 4 0 0 1 6 9Z" fill="#fff" stroke="#c92420" stroke-width="1.6"/>`,
  "Hole Table": `<rect x="4" y="5" width="22" height="20" fill="#fff" stroke="#2c5385" stroke-width="1.3"/><path d="M4 11H26M4 18H26M12 5V25" stroke="#6f87a6"/><circle cx="19" cy="14.5" r="2.2" fill="none" stroke="#c92420" stroke-width="1.3"/>`,
  "Revision Table": `<rect x="4" y="5" width="22" height="20" fill="#fff" stroke="#2c5385" stroke-width="1.3"/><path d="M4 11H26M4 18H26M12 5V25" stroke="#6f87a6"/><path d="M19 13 21.5 17H16.5Z" fill="#c92420"/>`,
  "General Table": `<rect x="4" y="5" width="22" height="20" fill="#fff" stroke="#2c5385" stroke-width="1.3"/><path d="M4 11.5H26M4 18H26M11.5 5V25M18.5 5V25" stroke="#6f87a6"/>`,
  "BOM Table": `
    <rect x="4" y="5" width="22" height="20" fill="#ffffff" stroke="#2c5385" stroke-width="1.3"/>
    <rect x="4" y="5" width="22" height="5" fill="url(#sw-blue)"/>
    <path d="M4,15 H26 M4,20 H26 M10,10 V25 M19,10 V25" stroke="#6f87a6" stroke-width="1"/>
  `,
  "Sheet Format": `
    <rect x="3" y="4" width="24" height="22" fill="#ffffff" stroke="#2c5385" stroke-width="1.4"/>
    <rect x="5.5" y="6.5" width="19" height="17" fill="none" stroke="#6f87a6" stroke-width="1"/>
    <rect x="14" y="17.5" width="10.5" height="6" fill="#ffebad" stroke="#855e14" stroke-width="1"/>
  `,
  "Standard 3 View": `
    <rect x="3" y="4" width="24" height="22" fill="#ffffff" stroke="#2c5385" stroke-width="1.2"/>
    <rect x="5.5" y="6.5" width="8" height="6.5" fill="url(#sw-blue)" stroke="#1d4d8a" stroke-width=".9"/>
    <rect x="5.5" y="16" width="8" height="7" fill="url(#sw-blue)" stroke="#1d4d8a" stroke-width=".9"/>
    <rect x="16.5" y="16" width="8" height="7" fill="url(#sw-blue)" stroke="#1d4d8a" stroke-width=".9"/>
  `,
  "Model View": `
    <rect x="3" y="4" width="24" height="22" fill="#ffffff" stroke="#2c5385" stroke-width="1.2"/>
    <g transform="translate(5,5) scale(.65)">${CUBE}</g>
  `,
  "Trim Entities": `
    <line x1="4" y1="22" x2="26" y2="8" stroke="#165bc2" stroke-width="2"/>
    <line x1="15" y1="15" x2="26" y2="8" stroke="#d93829" stroke-width="2.2" stroke-dasharray="2.5 2"/>
    <circle cx="9" cy="10" r="3" fill="none" stroke="#42546b" stroke-width="1.4"/>
    <circle cx="19" cy="22" r="3" fill="none" stroke="#42546b" stroke-width="1.4"/>
    <path d="M11.5,11.5 L17,20 M16,12 L11,19" stroke="#42546b" stroke-width="1.4"/>
  `,
  "Sketch Fillet": `
    <path d="M5,25 V14 Q5,6 13,6 H25" fill="none" stroke="#165bc2" stroke-width="2.2"/>
    <path d="M5,14 V6 H13" fill="none" stroke="#9ab4d6" stroke-width="1.2" stroke-dasharray="2 1.5"/>
    <circle cx="13" cy="14" r="2.2" fill="#f58b1f" stroke="#7a3e00" stroke-width=".8"/>
  `,
  "Offset Entities": `
    <rect x="4" y="9" width="16" height="14" fill="none" stroke="#165bc2" stroke-width="1.8"/>
    <rect x="9" y="5" width="16" height="14" fill="none" stroke="#d97706" stroke-width="1.8"/>
    <path d="M20,16 L25,11" stroke="#198334" stroke-width="1.8"/>
  `,
  "Mirror Entities": `
    <polygon points="4,24 11,8 11,24" fill="#d8ecff" stroke="#165bc2" stroke-width="1.5"/>
    <polygon points="26,24 19,8 19,24" fill="#ffe89e" stroke="#b87e1b" stroke-width="1.5"/>
    <line x1="15" y1="3" x2="15" y2="27" stroke="#165bc2" stroke-width="1.6" stroke-dasharray="4 2 1.2 2"/>
  `,
  "Add Relation": `
    <rect x="4" y="4" width="13" height="13" rx="2" fill="#2ea84a" stroke="#145c25" stroke-width="1.1"/>
    <text x="10.5" y="13.5" text-anchor="middle" font-family="Tahoma, Arial" font-weight="bold" font-size="10" fill="#ffffff">⊥</text>
    <rect x="13" y="13" width="13" height="13" rx="2" fill="#2ea84a" stroke="#145c25" stroke-width="1.1"/>
    <text x="19.5" y="22.5" text-anchor="middle" font-family="Tahoma, Arial" font-weight="bold" font-size="10" fill="#ffffff">=</text>
  `,
  "Swept Boss/Base": `
    <path d="M5,24 C5,12 15,16 25,6" fill="none" stroke="#165bc2" stroke-width="1.5" stroke-dasharray="2.5 1.5"/>
    <path d="M3,22 C4,10 15,12 22,4 L27,9 C19,17 9,17 8,26 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <ellipse cx="24.5" cy="6.5" rx="3.8" ry="2.2" transform="rotate(45 24.5 6.5)" fill="url(#sw-gold-top)" stroke="#755217" stroke-width=".9"/>
  `,
  "Lofted Boss/Base": `
    <polygon points="4,24 14,27 26,22 16,19" fill="#d8ecff" stroke="#165bc2" stroke-width="1.2"/>
    <path d="M4,24 C6,15 9,11 10,7 L22,7 C23,12 25,16 26,22 L14,27 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
    <ellipse cx="16" cy="7" rx="6" ry="2.8" fill="url(#sw-gold-top)" stroke="#165bc2" stroke-width="1.1"/>
  `,
  "Edit Sketch": `
    <rect x="4" y="8" width="15" height="15" fill="#e6f2ff" stroke="#165bc2" stroke-width="1.6"/>
    <path d="M14,16 L24,6 L27,9 L17,19 L13,20 Z" fill="url(#sw-gold)" stroke="#755217" stroke-width="1"/>
  `,
  "Interference Detection": `
    <rect x="3" y="7" width="14" height="16" rx="1" fill="url(#sw-blue)" stroke="#16468a" stroke-width="1.1"/>
    <rect x="13" y="7" width="14" height="16" rx="1" fill="url(#sw-gold)" stroke="#755217" stroke-width="1.1"/>
    <rect x="13" y="7" width="4" height="16" fill="#e02424" stroke="#800f0f" stroke-width="1"/>
  `,
  "Draft Analysis": `
    <polygon points="5,25 9,6 15,6 13,25" fill="#2ea84a" stroke="#165924" stroke-width="1"/>
    <polygon points="15,6 21,6 25,25 13,25" fill="#e03030" stroke="#821616" stroke-width="1"/>
    <polygon points="13,25 15,6 17,6 17,25" fill="#f5c938" stroke="#997710" stroke-width=".8"/>
    <line x1="15" y1="2" x2="15" y2="7" stroke="#165bc2" stroke-width="1.6"/>
    <polygon points="15,1 12.5,4.5 17.5,4.5" fill="#165bc2"/>
  `,
  Curvature: `
    <path d="M4,24 C6,10 15,6 26,6 L26,24 Z" fill="none"/>
    <defs><linearGradient id="sw-curv" x1="0" y1="1" x2="1" y2="0"><stop offset="0%" stop-color="#1945a8"/><stop offset="40%" stop-color="#28b85c"/><stop offset="75%" stop-color="#f7d22d"/><stop offset="100%" stop-color="#e32b2b"/></linearGradient></defs>
    <path d="M4,24 Q7,8 26,6 L26,24 Z" fill="url(#sw-curv)" stroke="#233754" stroke-width="1.1"/>
  `,
  Check: `
    <circle cx="15" cy="15" r="11" fill="#2ea84a" stroke="#145c25" stroke-width="1.2"/>
    <polyline points="9.5,15.5 13.5,19.5 21,11" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  "Section Properties": `
    <polygon points="5,24 5,10 15,5 25,10 25,24" fill="#d8ecff" stroke="#165bc2" stroke-width="1.4"/>
    <line x1="8" y1="22" x2="22" y2="10" stroke="#165bc2" stroke-width=".9" opacity=".6"/>
    <line x1="8" y1="15" x2="17" y2="7" stroke="#165bc2" stroke-width=".9" opacity=".6"/>
    <line x1="14" y1="23" x2="23" y2="15" stroke="#165bc2" stroke-width=".9" opacity=".6"/>
    <circle cx="15" cy="16" r="2.8" fill="#e63030" stroke="#ffffff" stroke-width=".9"/>
    <line x1="15" y1="10" x2="15" y2="22" stroke="#e63030" stroke-width="1"/>
    <line x1="9" y1="16" x2="21" y2="16" stroke="#e63030" stroke-width="1"/>
  `,
  "Performance Evaluation": `
    <circle cx="15" cy="16" r="10.5" fill="#f3f7fc" stroke="#2c4f7c" stroke-width="1.4"/>
    <path d="M7.5,16 A7.5,7.5 0 0,1 22.5,16" fill="none" stroke="#2ea84a" stroke-width="2.4"/>
    <path d="M18.5,9.5 A7.5,7.5 0 0,1 22.5,16" fill="none" stroke="#e03030" stroke-width="2.4"/>
    <line x1="15" y1="16" x2="20.5" y2="11" stroke="#1a2433" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="15" cy="16" r="2" fill="#1a2433"/>
  `,
};

for (const name of ["Swept", "Lofted"])
  ICONS[name + " Cut"] = ICONS[name + " Boss/Base"].replaceAll(
    /sw-gold(-top)?/g,
    "sw-blue",
  );
export function swIcon(name, fallback) {
  const body = ICONS[name];
  if (body) {
    return `<svg class="sw-ico" viewBox="0 0 30 30" aria-hidden="true">${body}</svg>`;
  }
  return fallback ? fallback(name) : `<svg class="sw-ico" viewBox="0 0 30 30" aria-hidden="true">${CUBE}</svg>`;
}
