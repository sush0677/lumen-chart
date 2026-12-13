import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createEngine } from "@lumen-chart/core";
import { sequence } from "./helpers.ts";

const FORBIDDEN =
  /(?<![\w-])(document|window|HTMLCanvasElement|CanvasRenderingContext2D|requestAnimationFrame|ResizeObserver)(?![\w-])/;

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (p.endsWith(".ts")) acc.push(p);
  }
  return acc;
}

describe("portability", () => {
  it("core source has no document/window/canvas APIs", () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), "../packages/core/src");
    const hits: string[] = [];
    for (const file of walk(root)) {
      for (const [i, line] of readFileSync(file, "utf8").split("\n").entries()) {
        if (FORBIDDEN.test(line) && !line.trim().startsWith("//")) {
          hits.push(`${file}:${i + 1}:${line.trim()}`);
        }
      }
    }
    assert.deepEqual(hits, []);
  });

  it("engine getDrawCommands runs in Node (no canvas)", () => {
    const eng = createEngine();
    eng.resize(640, 360);
    eng.setHistory(sequence("1m", 80));
    const cmds = eng.getDrawCommands();
    assert.ok(cmds.length > 5);
    assert.equal(cmds[0]?.kind, "clear");
    assert.ok(cmds.some((c) => c.kind === "candle"));
  });
});
