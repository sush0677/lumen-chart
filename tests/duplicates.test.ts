import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IngestEngine, periodStartMs } from "@lumen-chart/core";
import { bar, tick } from "./helpers.ts";

describe("duplicates", () => {
  it("drops the same ts + price/size hash and increments dupCount", () => {
    const eng = new IngestEngine("1m");
    const start = periodStartMs(1_700_000_000_000, "1m");
    eng.nowMs = () => start + 1_000;
    eng.setHistory([bar(start, [10, 10, 10, 10])], "1m");
    const t = tick(start + 200, 10.5, 3);
    assert.equal(eng.pushTick(t), true);
    assert.equal(eng.pushTick(t), false);
    assert.equal(eng.stats.dupCount, 1);
    assert.equal(eng.canonical.pedigree[0]?.dupCount, 1);
    assert.equal(eng.canonical.close[0], 10.5);
  });

  it("treats same ts with a different value as last-write-wins on live", () => {
    const eng = new IngestEngine("1m");
    const start = periodStartMs(1_700_000_000_000, "1m");
    eng.nowMs = () => start + 1_000;
    eng.setHistory([bar(start, [10, 10, 10, 10])], "1m");
    eng.pushTick(tick(start + 200, 11, 1));
    eng.pushTick(tick(start + 200, 12, 1));
    assert.equal(eng.canonical.close[0], 12);
    assert.equal(eng.stats.dupCount, 0);
  });
});
