import assert from "node:assert/strict";
import { createServer } from "vite";
import * as T from "three";

// The tightest radius that Curvature reports, on shapes with a known radius.
const server = await createServer({ server: { middlewareMode: true, hmr: false }, configFile: false });
try {
  const { geometry } = await server.ssrLoadModule("/src/features/model.js");
  const { buildCurvatureAnalysisOverlay } = await server.ssrLoadModule("/src/evaluate/bodyChecks.js");
  const radius = (f) => buildCurvatureAnalysisOverlay([new T.Mesh(geometry(f))]).stats.minRadius;
  const near = (a, b, d) => assert.ok(Math.abs(a - b) <= d, a + " vs " + b);
  near(radius({ type: "Cylinder", radius: 10, height: 30 }), 10, 0.05);
  near(radius({ type: "Sphere", radius: 20 }), 20, 0.4);
  const block = { type: "Block", width: 60, height: 40, depth: 30 };
  assert.equal(radius(block), null, "sharp edges are not curved");
  const hole = { cut: true, item: { type: "Cylinder", radius: 6, height: 80, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
  near(radius({ ...block, ops: [hole] }), 6, 0.1);
  console.log("Curvature checks passed");
} finally {
  await server.close();
}
