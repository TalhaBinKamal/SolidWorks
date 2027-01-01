// Writes the drawn sheet as lines, circles and text, so that an exported
// drawing holds everything that is on the sheet.
export function sheetGeometry(svgText, { line, circle, text }) {
  const svg = new DOMParser().parseFromString(svgText, "image/svg+xml").documentElement;
  const [, , w, h] = svg.getAttribute("viewBox").split(" ");
  svg.setAttribute("width", w);
  svg.setAttribute("height", h);
  svg.style.cssText = "position:fixed;left:0;top:0;visibility:hidden";
  document.body.append(svg);
  try {
    for (const el of svg.querySelectorAll("line,polyline,polygon,rect,circle,ellipse,path,text")) {
      if (el.closest("defs,clipPath,pattern")) continue;
      const m = el.getCTM(), at = (x, y) => [m.a * x + m.c * y + m.e, h - (m.b * x + m.d * y + m.f)];
      const css = getComputedStyle(el), size = Math.hypot(m.a, m.b);
      if (el.tagName === "text") {
        const length = el.getComputedTextLength(), shift = { middle: 0.5, end: 1 }[css.textAnchor] || 0;
        const x = el.x.baseVal[0]?.value || 0, y = el.y.baseVal[0]?.value || 0;
        const turn = (-Math.atan2(m.b, m.a) * 180) / Math.PI;
        if (el.textContent.trim()) text(...at(x - length * shift, y), el.textContent.trim(), parseFloat(css.fontSize) * size * 0.72, turn);
        continue;
      }
      if (css.stroke === "none") continue;
      const dashes = css.strokeDasharray === "none" ? 0 : css.strokeDasharray.split(",").length;
      const layer = ["VISIBLE", "VISIBLE", "HIDDEN", "HIDDEN", "CENTER", "CENTER", "PHANTOM"][Math.min(6, dashes)];
      const run = (points, closed) => {
        for (let i = 1; i < points.length + (closed ? 1 : 0); i++) line(...at(...points[i - 1]), ...at(...points[i % points.length]), layer);
      };
      const n = (k) => el[k].baseVal.value;
      if (el.tagName === "circle") circle(...at(n("cx"), n("cy")), n("r") * size, layer);
      else if (el.tagName === "line") run([[n("x1"), n("y1")], [n("x2"), n("y2")]]);
      else if (el.points) run([...el.points].map((p) => [p.x, p.y]), el.tagName === "polygon");
      else if (el.tagName === "path" && !/[^MLZ\d\s.,e-]/.test(el.getAttribute("d"))) {
        for (const part of el.getAttribute("d").split("M").slice(1)) {
          const v = part.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
          run(Array.from({ length: v.length / 2 }, (_, i) => [v[2 * i], v[2 * i + 1]]), part.includes("Z"));
        }
      } else if (el.tagName === "rect" && !n("rx")) {
        const [x, y, a, b] = ["x", "y", "width", "height"].map(n);
        run([[x, y], [x + a, y], [x + a, y + b], [x, y + b]], true);
      } else {
        const L = el.getTotalLength(), k = Math.min(200, Math.max(8, Math.ceil(L / 1.5)));
        run(Array.from({ length: k + 1 }, (_, i) => { const p = el.getPointAtLength((L * i) / k); return [p.x, p.y]; }));
      }
    }
  } finally {
    svg.remove();
  }
}
