import * as T from "three";

// Hole Wizard sizes in millimetres. Clearance holes are close, normal and
// loose, after ISO 273 for metric sizes. Counterbores follow the charts made
// for ASME socket head screws, as deep as the head is high. Countersinks are
// the theoretical sharp head diameters of ISO 10642 and ASME B18.3.
const metric = [
  // size, pitch, tap drill, close, normal, loose, head bore, sink
  ["M1.6", 0.35, 1.25, 1.7, 1.8, 2, 3.5, null],
  ["M2", 0.4, 1.6, 2.2, 2.4, 2.6, 4.4, 4.7],
  ["M2.5", 0.45, 2.05, 2.7, 2.9, 3.1, 5.4, 5.88],
  ["M3", 0.5, 2.5, 3.2, 3.4, 3.6, 6.5, 6.72],
  ["M4", 0.7, 3.3, 4.3, 4.5, 4.8, 8.25, 8.96],
  ["M5", 0.8, 4.2, 5.3, 5.5, 5.8, 9.75, 11.2],
  ["M6", 1, 5, 6.4, 6.6, 7, 11.25, 13.44],
  ["M8", 1.25, 6.8, 8.4, 9, 10, 14.25, 17.92],
  ["M10", 1.5, 8.5, 10.5, 11, 12, 17.25, 22.4],
  ["M12", 1.75, 10.2, 13, 13.5, 14.5, 19.25, 26.88],
  ["M14", 2, 12, 15, 15.5, 16.5, 22.25, 30.8],
  ["M16", 2, 14, 17, 17.5, 18.5, 25.5, 33.6],
  ["M20", 2.5, 17.5, 21, 22, 24, 31.5, 40.32],
  ["M24", 3, 21, 25, 26, 28, 37.5, null],
  ["M30", 3.5, 26.5, 31, 33, 35, 47.5, null],
  ["M36", 4, 32, 37, 39, 42, 56.5, null],
].map(([name, pitch, tap, close, normal, loose, bore, sink]) => ({
  name,
  nominal: +name.slice(1),
  thread: name + "x" + pitch,
  tap,
  fits: [close, normal, loose],
  bore,
  head: +name.slice(1),
  sink,
  angle: 90,
}));
const inch = [
  ["#4", 0.112, 40, 0.089, 0.116, 0.1285, 0.144, 0.2188, 0.255],
  ["#6", 0.138, 32, 0.1065, 0.144, 0.1495, 0.1695, 0.2812, 0.307],
  ["#8", 0.164, 32, 0.136, 0.1695, 0.18, 0.1935, 0.3125, 0.359],
  ["#10", 0.19, 24, 0.1495, 0.196, 0.2055, 0.221, 0.375, 0.411],
  ["1/4", 0.25, 20, 0.201, 0.257, 0.2656, 0.2812, 0.4375, 0.531],
  ["5/16", 0.3125, 18, 0.257, 0.3281, 0.3438, 0.375, 0.5312, 0.656],
  ["3/8", 0.375, 16, 0.3125, 0.3906, 0.4062, 0.4375, 0.625, 0.781],
  ["7/16", 0.4375, 14, 0.368, 0.4531, 0.4688, 0.5, 0.7188, 0.844],
  ["1/2", 0.5, 13, 0.4219, 0.5156, 0.5312, 0.5625, 0.8125, 0.938],
  ["5/8", 0.625, 11, 0.5312, 0.6406, 0.6562, 0.6875, 1, 1.188],
  ["3/4", 0.75, 10, 0.6562, 0.7656, 0.7812, 0.8125, 1.1875, 1.438],
  ["7/8", 0.875, 9, 0.7656, 0.8906, 0.9062, 0.9375, 1.375, 1.688],
  ["1", 1, 8, 0.875, 1.0156, 1.0312, 1.0625, 1.625, 1.938],
].map(([name, nominal, tpi, tap, close, normal, loose, bore, sink]) => ({
  name,
  nominal: nominal * 25.4,
  thread: name + "-" + tpi,
  tap: tap * 25.4,
  fits: [close, normal, loose].map((x) => x * 25.4),
  bore: bore * 25.4,
  head: nominal * 25.4,
  sink: sink * 25.4,
  angle: 82,
}));
// NPT: outside diameter, threads per inch, tap drill and effective thread length (L2).
const pipe = [
  ["1/8", 0.405, 27, 0.332, 0.2639],
  ["1/4", 0.54, 18, 0.4375, 0.4018],
  ["3/8", 0.675, 18, 0.5781, 0.4078],
  ["1/2", 0.84, 14, 0.7188, 0.5337],
  ["3/4", 1.05, 14, 0.9219, 0.5457],
  ["1", 1.315, 11.5, 1.1562, 0.6828],
].map(([name, od, tpi, tap, length]) => ({
  name,
  nominal: od * 25.4,
  thread: name + "-" + tpi + " NPT",
  tap: tap * 25.4,
  length: length * 25.4,
}));
export const holeTypes = [
  "Simple Through Hole",
  "Counterbore",
  "Countersink",
  "Blind Hole",
  "Straight Tap",
  "Tapered Tap",
];
const TAP = 4,
  PIPE = 5;
export const screwSizes = [...metric, ...inch];
export const sizeNames = [
  "Custom",
  ...metric.map((s) => "Metric " + s.name),
  ...inch.map((s) => "Inch " + s.name),
];
export const pipeNames = pipe.map((s) => s.thread);

// Resolve the sizes of one specification.
export function holeSize(v) {
  const type = v.holeType,
    spec = screwSizes[v.isoSize - 1];
  const through = type === 0 || (type !== 3 && v.end !== 1);
  // A plain blind hole keeps its depth in the field it has always used.
  const depth = type === 3 ? v.cboreDepth : v.depth;
  const out = { through, depth, tip: through ? 0 : v.tip, angle: v.sinkAngle };
  if (type === PIPE) {
    const p = pipe[v.pipeSize || 0];
    return { ...out, dia: p.tap, taper: Math.min(p.length, through ? p.length : depth), thread: p };
  }
  if (type === TAP) {
    const s = spec || screwSizes[metric.findIndex((m) => m.name === "M6")];
    return { ...out, dia: s.tap, thread: s, threadDepth: through ? null : Math.min(v.threadDepth, depth) };
  }
  if (!spec)
    return { ...out, dia: v.diameter, headDia: v.cboreDia, headDepth: v.cboreDepth };
  return {
    ...out,
    spec,
    dia: spec.fits[v.fit ?? 1],
    headDia: type === 2 ? spec.sink : spec.bore,
    headDepth: spec.head,
  };
}
export function holeProblem(v) {
  const s = holeSize(v),
    head = v.holeType === 1 || v.holeType === 2;
  if (v.holeType === 2 && s.headDia == null)
    return "Flat head screws are not standard in this size. Choose a smaller size or Custom.";
  if (head && !(s.headDia > s.dia)) return "Check dimensions. The head must be wider than the bore.";
  if (v.holeType === 1 && !s.through && s.depth <= s.headDepth)
    return "Make the hole deeper than its counterbore.";
  return "";
}
export function holeLabel(v, count) {
  const s = holeSize(v);
  const mm = (x) => "Ø" + +x.toFixed(2);
  const text = s.thread ? s.thread.thread + (v.holeType === TAP ? " Tapped" : "")
    : s.spec ? s.spec.name + [" Clearance", " CBORE", " CSK", " Clearance"][v.holeType]
      : "";
  return text && count + " × " + text + " · " + mm(s.dia) + " mm";
}

// Cutting tools of one hole. `place` turns a cylinder, given by the height of
// its middle above the face, into an operation on the body.
export function holeOps(v, extent, place) {
  const s = holeSize(v);
  // The top clears the surface slightly, for a clean subtraction.
  const lift = 0.01;
  const make = (name, diameter, depth, extra = {}) => {
    const height = depth + lift;
    return {
      cut: true,
      item: place({ type: "Cylinder", name, height, radius: diameter / 2, ...extra }, lift - height / 2),
    };
  };
  const names = ["Through Hole", "CBore Hole", "CSink Hole", "Blind Hole", "Tapped Hole", "Pipe Tap Hole"];
  const tools = [make(names[v.holeType], s.dia, s.through ? extent : s.depth,
    s.through ? { throughHole: true } : s.tip < 180 && s.tip > 0 ? { tip: s.tip } : {})];
  if (s.thread)
    tools[0].item.thread = {
      name: s.thread.thread,
      diameter: s.thread.nominal,
      depth: s.taper || s.threadDepth || extent,
    };
  const cone = (name, wide, depth) => {
    const grow = (lift * (wide - s.dia)) / 2 / depth;
    return make(name, s.dia, depth, { radiusTop: wide / 2 + grow, radiusBottom: s.dia / 2 });
  };
  if (v.holeType === 1) tools.push(make("Counterbore Head", Math.max(s.headDia, s.dia), s.headDepth));
  if (v.holeType === 2)
    tools.push(
      cone("Countersink Cone", s.headDia,
        (s.headDia - s.dia) / (2 * Math.tan(T.MathUtils.degToRad(s.angle / 2)))),
    );
  // Pipe threads taper 1 in 16 on the diameter.
  if (v.holeType === PIPE) tools.push(cone("Pipe Taper", s.dia + s.taper / 16, s.taper));
  return tools;
}

// Cosmetic threads: a dashed cylinder at the nominal diameter.
export function threadLines(f, frameOf) {
  const points = [];
  for (const op of f.ops || []) {
    const { thread } = op.item;
    if (!thread || op.suppressed) continue;
    const frame = frameOf(op.item),
      r = thread.diameter / 2,
      top = op.item.height / 2 - 0.01;
    const at = (a, y) =>
      new T.Vector3(r * Math.cos(a), y, r * Math.sin(a)).applyMatrix4(frame);
    const n = 48;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n,
        b = (2 * Math.PI * (i + 1)) / n;
      for (const y of [top, top - thread.depth]) points.push(at(a, y), at(b, y));
    }
    for (let i = 0; i < 4; i++)
      points.push(at((Math.PI * i) / 2, top), at((Math.PI * i) / 2, top - thread.depth));
  }
  return points;
}
