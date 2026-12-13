import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../apps/demo/dist", import.meta.url));
const FORBIDDEN = [
  "TWELVE_DATA_API_KEY",
  "VITE_TWELVE_DATA",
  "apikey=",
  "twelvedata.com",
  "ws.twelvedata",
];

async function walk(dir) {
  const out = [];
  for (const name of await readdir(dir)) {
    const p = path.join(dir, name);
    if ((await stat(p)).isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const files = await walk(dist);
const hits = [];
for (const file of files) {
  if (!/\.(js|css|html|map|json|txt|svg)$/i.test(file)) continue;
  const text = await readFile(file, "utf8");
  for (const needle of FORBIDDEN) {
    if (text.includes(needle)) hits.push(`${path.relative(dist, file)}: ${needle}`);
  }
}
if (hits.length) {
  console.error("Static demo contains forbidden strings:\n" + hits.join("\n"));
  process.exit(1);
}
console.log("static demo clean: no vendor key or Twelve Data host in apps/demo/dist");
