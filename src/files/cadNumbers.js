// Number formatting shared by the CAD file writers.

export const r4 = (n) => {
  const v = Math.abs(n) < 1e-8 ? 0 : n;
  return Number(v.toFixed(4));
};

export const r6 = (n) => {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  return Number(v.toFixed(6));
};

// Format real number strictly for ISO-10303-21 STEP (must always include a decimal point)
export function stepReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0.";
  const s = Number(v.toFixed(12)).toString();
  if (s.includes("e") || s.includes("E")) {
    const [m, e] = s.toUpperCase().split("E");
    return (m.includes(".") ? m : m + ".") + "E" + e;
  }
  return s.includes(".") ? s : s + ".";
}

export function igesReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0.0";
  const s = Number(v.toFixed(6)).toString();
  return s.includes(".") || s.includes("e") || s.includes("E") ? s : s + ".0";
}

export function satReal(n) {
  const v = Math.abs(n) < 1e-10 ? 0 : n;
  if (v === 0) return "0";
  if (Math.abs(v) < 1e-4) {
    const [m, e] = v.toExponential(6).split("e");
    const sign = e[0];
    const exp = String(Math.abs(Number(e))).padStart(3, "0");
    return `${m.replace(/\.?0+$/, "")}e${sign}${exp}`;
  }
  return String(Number(v.toFixed(6)));
}
