import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "apps/demo/dist");
const dest = join(root, "dist");

if (!existsSync(join(src, "index.html"))) {
  console.error("apps/demo/dist/index.html is missing. Run the demo Vite build first.");
  process.exit(1);
}

rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log("copied apps/demo/dist -> dist");
