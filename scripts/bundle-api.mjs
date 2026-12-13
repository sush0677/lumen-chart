import { build } from "esbuild";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  absWorkingDir: root,
  entryPoints: [join(root, "apps/demo/proxy/vendor-http.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: join(root, "api/_vendor.mjs"),
  logLevel: "info",
});
