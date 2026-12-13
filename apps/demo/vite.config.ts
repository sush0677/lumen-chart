import { defineConfig, loadEnv } from "vite";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  const key = env.TWELVE_DATA_API_KEY || process.env.TWELVE_DATA_API_KEY || "";

  return {
    envDir: root,
    envPrefix: "VITE_",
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
    },
  };
});
