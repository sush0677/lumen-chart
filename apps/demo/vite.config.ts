import { defineConfig, loadEnv } from "vite";
import { fileURLToPath } from "node:url";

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
  // Static / Pages builds never see a vendor key. Local `vite` (serve) may
  // inject TWELVE_DATA_API_KEY into the *server* proxy only.
  const staticDemo = command === "build";
  const key = staticDemo
    ? ""
    : env.TWELVE_DATA_API_KEY || process.env.TWELVE_DATA_API_KEY || "";
  const pagesBase = process.env.LUMEN_BASE ?? "/lumen-chart/";

  return {
    envDir: root,
    envPrefix: "VITE_",
    base: staticDemo ? pagesBase : "/",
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
      proxy: {
        "/api/td": {
          target: "https://api.twelvedata.com",
          changeOrigin: true,
          rewrite(path) {
            const stripped = path.replace(/^\/api\/td/, "");
            const u = new URL(stripped, "https://api.twelvedata.com");
            if (key) u.searchParams.set("apikey", key);
            return u.pathname + u.search;
          },
        },
        "/api/quotes": {
          target: "wss://ws.twelvedata.com",
          changeOrigin: true,
          ws: true,
          rewrite() {
            const q = key ? `?apikey=${encodeURIComponent(key)}` : "";
            return `/v1/quotes/price${q}`;
          },
        },
      },
    },
    define: {
      "import.meta.env.LUMEN_HAS_KEY": JSON.stringify(Boolean(key)),
      "import.meta.env.LUMEN_STATIC": JSON.stringify(staticDemo),
    },
    build: {
      sourcemap: false,
      outDir: "dist",
      emptyOutDir: true,
    },
  };
});
