#!/usr/bin/env node
/**
 * Core must stay portable: no document/window/canvas in packages/core/src.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../packages/core/src", import.meta.url).pathname;
const FORBIDDEN =
  /(?<![\w-])(document|window|HTMLCanvasElement|CanvasRenderingContext2D|requestAnimationFrame|ResizeObserver|addEventListener)(?![\w-])/;

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else if (p.endsWith(".ts")) files.push(p);
  }
  return files;
}

const hits = [];
for (const file of walk(ROOT)) {
  const text = readFileSync(file, "utf8");
  for (const [i, line] of text.split("\n").entries()) {
    if (FORBIDDEN.test(line) && !line.includes("FORBIDDEN") && !line.trim().startsWith("//")) {
      hits.push(`${file}:${i + 1}: ${line.trim()}`);
    }
  }
}

if (hits.length) {
  console.error("DOM/browser APIs leaked into core:\n" + hits.join("\n"));
  process.exit(1);
}
console.log("ok: packages/core/src has no document/window/canvas APIs");
