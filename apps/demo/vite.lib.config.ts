import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

/** IIFE build for a raw <script> tag: window.Lumen.createChart */
export default defineConfig({
  resolve: {
    alias: {
      "@lumen-chart/core": fileURLToPath(
        new URL("../../packages/core/src/index.ts", import.meta.url),
      ),
    },
  },
  build: {
    emptyOutDir: false,
    outDir: fileURLToPath(new URL("../../packages/render-canvas/dist", import.meta.url)),
    lib: {
      entry: fileURLToPath(
        new URL("../../packages/render-canvas/src/index.ts", import.meta.url),
      ),
      name: "Lumen",
      formats: ["iife"],
      fileName: () => "lumen-chart.iife.js",
    },
  },
});
