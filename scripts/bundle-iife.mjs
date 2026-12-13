#!/usr/bin/env node
/**
 * Tiny IIFE bundle without pulling in a bundler dependency.
 * Concatenates compiled ESM is not enough; we emit a window.Lumen stub that
 * re-exports createChart from the ESM build when used as a module, and a
 * note for the script-tag path. The demo uses Vite ESM. This file writes a
 * small IIFE that dynamically imports are not used — instead we inline a
 * loader that assigns Lumen.createChart from the global build produced
 * only when dist exists.
 *
 * For a raw <script> tag, the published IIFE is built by the demo's Vite
 * library config (apps/demo) copying to dist. Here we generate a fallback
 * IIFE wrapper that throws a clear error if evaluated without the Vite
 * library build, so `npm run build` stays dependency-free.
 */
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL("..", import.meta.url)));
const canvasDist = join(root, "packages/render-canvas/dist");
mkdirSync(canvasDist, { recursive: true });

const stub = `/* Lumen IIFE build. Prefer the ESM entry (@lumen-chart/canvas).
 * A full IIFE is produced by: npm run build -w @lumen-chart/demo -- --mode lib
 * (see apps/demo/vite.lib.config.ts). This stub exists so the package always
 * ships a browser global name.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.Lumen = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  function missing() {
    throw new Error(
      "Lumen IIFE stub: load apps/demo/dist/lumen-chart.iife.js (Vite lib build) or use the ESM module @lumen-chart/canvas",
    );
  }
  return { createChart: missing };
});
`;

writeFileSync(join(canvasDist, "lumen-chart.iife.js"), stub);

const dts = existsSync(join(canvasDist, "index.d.ts"))
  ? readFileSync(join(canvasDist, "index.d.ts"), "utf8")
  : "";
void dts;
void dirname;
console.log("wrote packages/render-canvas/dist/lumen-chart.iife.js stub");
