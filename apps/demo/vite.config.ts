import { defineConfig, loadEnv } from "vite";
import { fileURLToPath } from "node:url";
import { twelveVitePlugin } from "./proxy/twelve-proxy.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));

function assertNoVendorKeyInClient(): void {
  const leaked = Object.keys(process.env).filter(
    (k) => k.startsWith("VITE_") && /TWELVE|API_KEY|SECRET|TOKEN/i.test(k),
  );
  if (leaked.length) {
    throw new Error(
      `Refusing to build: ${leaked.join(", ")} would leak into the client bundle.`,
    );
  }
}

export default defineConfig(({ mode, command }) => {
  assertNoVendorKeyInClient();
  const env = loadEnv(mode, root, "");
  // Server-only, and only for `vite` dev. Never define this into the client;
  // never copy the key into process.env during `vite build` (Pages / dist).
  if (
    command !== "build" &&
    env.TWELVE_DATA_API_KEY &&
    !process.env.TWELVE_DATA_API_KEY
  ) {
    process.env.TWELVE_DATA_API_KEY = env.TWELVE_DATA_API_KEY;
  }

  const staticDemo = command === "build";
  // Pages workflow sets LUMEN_BASE=/lumen-chart/. Cursor / npm start uses "/".
  const base = staticDemo ? (process.env.LUMEN_BASE ?? "/") : "/";

  return {
    envDir: root,
    envPrefix: "VITE_",
    base,
    plugins: staticDemo ? [] : [twelveVitePlugin()],
    resolve: {
      alias: {
        "@lumen-chart/core": fileURLToPath(
          new URL("../../packages/core/src/index.ts", import.meta.url),
        ),
        "@lumen-chart/canvas": fileURLToPath(
          new URL("../../packages/render-canvas/src/index.ts", import.meta.url),
        ),
      },
    },
    server: {
      host: "127.0.0.1",
      port: 5173,
    },
    build: {
      sourcemap: false,
      outDir: "dist",
      emptyOutDir: true,
    },
  };
});
