import { lostReference } from "./featureRefs";

// What's Wrong entries for one body. `issues` come from the rebuild.
export function featureIssues(f, issues = []) {
  const out = issues.map((i) => ({
    name: i.name || f.name,
    message: i.message,
    error: true,
    op: i.op,
    blend: i.blend,
  }));
  const lost = lostReference(f);
  if (lost) out.push({ name: f.name, message: lost });
  if (f.driveError) out.push({ name: f.name, message: f.driveError, error: true });
  f.ops?.forEach((op, k) => {
    const message = !op.suppressed && lostReference(op.item);
    if (message && !out.some((i) => i.op === k))
      out.push({ name: op.item.name || "Feature", message, op: k });
  });
  return out;
}
