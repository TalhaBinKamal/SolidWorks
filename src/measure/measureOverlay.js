import * as T from "three";
import { sameEntity } from "./measureGeometry";

const colors = ["#c12d22", "#24803a", "#145fc9"];
const xy = (p) => p.x.toFixed(1) + "," + p.y.toFixed(1);
function segment(p, q, stroke, width = 1.4, dash = "") {
  return `<path d="M${xy(p)}L${xy(q)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-dasharray="${dash}"/>`;
}
function arrow(a, b) {
  const v = b.clone().sub(a).normalize(),
    n = new T.Vector2(-v.y, v.x);
  const base = a.clone().addScaledVector(v, 10);
  return `<path fill="#182844" d="M${xy(a)} L${xy(base.clone().addScaledVector(n, 2.4))} L${xy(base.addScaledVector(n, -2.4))}Z"/>`;
}
function dot(p, color, r = 4) {
  return `<circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${color}" stroke="white" stroke-width="1.2"/>`;
}

export function measureOverlay(svg, project) {
  let offset = new T.Vector2(),
    drag,
    redraw;
  svg.onpointerdown = (e) => {
    if (!e.target.closest("[data-callout]")) return;
    e.stopPropagation();
    e.preventDefault();
    drag = new T.Vector2(e.clientX, e.clientY).sub(offset);
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = (e) => {
    if (!drag) return;
    offset.set(e.clientX, e.clientY).sub(drag);
    redraw();
  };
  svg.onlostpointercapture = () => (drag = null);
  function draw(items, hover, report, rows, frame, projection, format) {
    redraw = () => draw(items, hover, report, rows, frame, projection, format);
    const w = svg.clientWidth,
      h = svg.clientHeight;
    let str = "";
    const mark = (e, i) => {
      const color = i < 0 ? "#ff7900" : "#0068de";
      const p = project(e.pos);
      if (e.outline)
        str += `<polyline points="${e.outline.map((v) => xy(project(v))).join(" ")}" stroke="${color}" fill="#2177ca" fill-opacity=".07" stroke-dasharray="6 2" stroke-width="1.2"/>`;
      if (e.path)
        str += `<polyline points="${e.path.map((v) => xy(project(v))).join(" ")}" stroke="${color}" fill="none" stroke-linejoin="round" stroke-width="3.6"/>`;
      if (e.center) {
        const c = project(e.center);
        str += `<path d="M${c.x - 6} ${c.y}h12M${c.x} ${c.y - 6}v12" stroke="${color}" stroke-width="1.5"/>`;
      }
      if (e.kind === "point" || i >= 0)
        str += dot(p, color, e.kind === "point" ? 5 : 3.2);
      if (i >= 0 && items.length > 1) {
        const x = p.x + 10,
          y = p.y - 13;
        str += `<circle cx="${x}" cy="${y}" r="8" fill="#255c9e" stroke="#fff"/><text x="${x}" y="${y + 3.5}" text-anchor="middle" fill="white" font-weight="bold">${i + 1}</text>`;
      }
    };
    if (hover && !items.some((e) => sameEntity(e, hover))) mark(hover, -1);
    items.forEach(mark);
    if (!items.length) {
      svg.innerHTML = str;
      return;
    }
    const pair = report.pair || report.leader;
    let anchor = project(items.at(-1).pos);
    if (pair) {
      const [p, q] = pair,
        [a, b] = pair.map(project);
      const v = q.clone().sub(p);
      if (report.pair && rows.some((r) => r.kind === "delta")) {
        const cursor = p.clone();
        const parts = frame.axes.map((axis) => axis.dot(v));
        if (parts.filter((t) => Math.abs(t) > 1e-6).length > 1)
          parts.forEach((d, i) => {
            if (Math.abs(d) < 1e-6) return;
            const u = project(cursor);
            cursor.addScaledVector(frame.axes[i], d);
            const z = project(cursor);
            str +=
              segment(u, z, colors[i], 1.7, "6 3") + dot(z, colors[i], 2.5);
            const m = u.clone().lerp(z, 0.5);
            if (u.distanceTo(z) > 38)
              str += `<text x="${m.x + 5}" y="${m.y - 6}" fill="${colors[i]}" stroke="white" stroke-width="3" paint-order="stroke" font-weight="bold">Δ${"XYZ"[i]}${u.distanceTo(z) > 112 ? " " + format(rows.find((r) => r.label === "Δ" + "XYZ"[i])) : ""}</text>`;
          });
      }
      if (projection) {
        const c = project(
          q.clone().addScaledVector(projection, -v.dot(projection)),
        );
        str +=
          segment(a, c, "#7531ac", 2) + segment(c, b, "#7531ac", 1.2, "4 2");
      }
      str += segment(a, b, "white", 3.4) + segment(a, b, "#182844", 1.45);
      if (a.distanceTo(b) > 22) str += arrow(a, b) + arrow(b, a);
      else str += dot(a, "#153355", 3) + dot(b, "#153355", 3);
      anchor = a.clone().lerp(b, 0.5);
    }
    if (report.chain) {
      const pts = report.chain.map(project);
      pts.slice(1).forEach((p, i) => {
        str += segment(pts[i], p, "#194881", 2);
      });
    }
    if (report.corner) {
      const [a, c, b] = report.corner.map(project);
      const u = a.sub(c),
        v = b.sub(c);
      const radius = Math.min(53, u.length() * 0.55, v.length() * 0.55);
      const cross = u.cross(v);
      if (radius > 10 && Math.abs(cross) > 1e-6) {
        const start = c.clone().add(u.setLength(radius)),
          end = c.clone().add(v.setLength(radius));
        const sweep = cross > 0 ? 1 : 0;
        const mid = u.clone().add(v).setLength(radius).add(c);
        const step = (sweep ? 1 : -1) * 0.16;
        str +=
          `<path d="M${xy(start)} A${radius} ${radius} 0 0 ${sweep} ${xy(end)}" fill="none" stroke="#162541" stroke-width="1.5"/>` +
          arrow(start, start.clone().rotateAround(c, step)) +
          arrow(end, end.clone().rotateAround(c, -step));
        if (!report.chain) anchor = mid;
      }
    }
    const primary = rows.filter(
      (r) => !["delta", "coordinate"].includes(r.kind),
    );
    let focus = primary[0];
    if (items.length === 1 && items[0].radius)
      focus = rows.find((r) => r.label === "Diameter");
    if (items.length === 2 && focus?.value < 1e-7)
      focus = rows.find((r) => r.label === "Angle" && r.value > 1e-5) || focus;
    const lines = focus ? [focus] : rows;
    if (projection && report.pair)
      lines.push(rows.find((r) => r.label === "Projected distance"));
    const labels = lines.map((r) => [
      r.label + " = " + format(r),
      colors["XYZ".indexOf(r.label)] || "#132a47",
    ]);
    const width = Math.max(100, ...labels.map(([s]) => s.length * 7 + 16)),
      height = labels.length * 17 + 8;
    const x = T.MathUtils.clamp(
      anchor.x + 36 + offset.x,
      4,
      Math.max(5, w - width - 34),
    );
    const y = T.MathUtils.clamp(
      anchor.y - 55 - height / 2 + offset.y,
      3,
      Math.max(4, h - height - 18),
    );
    const end = new T.Vector2(
      T.MathUtils.clamp(anchor.x, x, x + width),
      T.MathUtils.clamp(anchor.y, y, y + height),
    );
    str +=
      segment(anchor, end, "#324761", 1.1) +
      dot(anchor, "#244160", 2.5) +
      `<g data-callout="true" transform="translate(${x},${y})">
       <rect x="2" y="2" width="${width}" height="${height}" rx="2" fill="#152338" opacity=".18"/>
       <rect width="${width}" height="${height}" rx="2" fill="#fffddc" stroke="#796e42"/>
       ${labels.map(([s, c], i) => `<text x="8" y="${17 + i * 17}" fill="${c}" font-size="12" font-weight="bold">${s}</text>`).join("")}
     </g>`;
    svg.innerHTML = str;
  }
  return {
    draw,
    reset() {
      offset.set(0, 0);
    },
  };
}
