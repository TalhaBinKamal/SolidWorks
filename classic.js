// Small shaded pictograms for the CommandManager.
const cube =
  '<path fill="#ffea80" d="M2 8 13 2 26 7 15 14Z"/><path fill="#eeb844" d="M2 8 15 14V27L2 21Z"/><path fill="#ad7b24" d="M15 14 26 7V20L15 27Z"/>';
const tube =
  '<path fill="url(#brass)" d="M6 7V22A9 4 0 0 0 24 22V7"/><ellipse fill="#ffe88b" cx="15" cy="7" rx="9" ry="4"/>';
const hole =
  '<ellipse fill="#74521b" cx="14" cy="8" rx="5" ry="2.6"/><path stroke="#3256ad" stroke-dasharray="2 1" d="M9 8V20Q14 25 19 20V8"/>';
const art = {
  Box: cube,
  Cylinder: tube,
  Globe: '<circle cx="15" cy="15" r="12" fill="url(#ball)"/>',
  PackagePlus:
    cube +
    '<path fill="#36aa58" stroke="#19562d" d="M21 10V4H18L23 0 28 4H25V10Z"/>',
  PackageMinus: cube + hole,
  Drill:
    cube + hole + '<path fill="#cbd7e8" d="M14 6 21 0 24 3 17 10 13 11Z"/>',
  Rotate3d:
    tube +
    '<path stroke="#1341bb" stroke-width="2" fill="none" d="M5 11C-8 25 37 25 25 11M25 17V11L30 13"/>',
  Columns3: [0, 1, 2, 3]
    .map(
      (i) =>
        '<g transform="translate(' +
        (i % 2) * 14 +
        " " +
        Math.floor(i / 2) * 14 +
        ') scale(.53)">' +
        cube +
        "</g>",
    )
    .join(""),
  FlipHorizontal2:
    '<path fill="#ffda62" d="M2 23 11 6V23ZM28 23 19 6V23Z"/><path stroke="#0755bd" stroke-dasharray="3 1" d="M15 0V30"/>',
  Combine: cube + '<g transform="translate(12 10) scale(.7)">' + cube + "</g>",
  Diff:
    cube +
    '<path fill="#ebeff4" stroke="#2b5092" d="M11 13 19 9 29 14 21 18V29L11 24Z"/>',
};
export function classic(n, fallback) {
  return art[n]
    ? '<svg viewBox="0 0 30 30"><g stroke="#674c23" stroke-width=".85" stroke-linejoin="round">' +
        art[n] +
        "</g></svg>"
    : fallback(n);
}
