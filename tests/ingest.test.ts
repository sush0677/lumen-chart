import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IngestEngine, periodStartMs } from "@lumen-chart/core";
import { bar, sequence, tick } from "./helpers.ts";

describe("ingest", () => {
  it("mutates the forming bar in place for ticks in the current bucket", () => {
    const eng = new IngestEngine("1m");
    const start = periodStartMs(1_700_000_060_000, "1m");
    eng.nowMs = () => start + 10_000;
    eng.setHistory([bar(start, [100, 101, 99, 100.5], 5)], "1m");
    const before = eng.canonical.close.length;
    eng.pushTick(tick(start + 1_000, 102, 2));
    assert.equal(eng.canonical.length, before);
    assert.equal(eng.canonical.close[0], 102);
    assert.equal(eng.canonical.high[0], 102);
    assert.equal(eng.canonical.volume[0], 7);
    assert.equal(eng.canonical.pedigree[0]?.kind, "live");
    assert.equal(eng.canonical.pedigree[0]?.tickCount, 2);
  });

  it("size-0 quotes update the last bar instead of opening a zero-volume bar", () => {
    const eng = new IngestEngine("1m");
    const start = periodStartMs(1_700_000_000_000, "1m");
    eng.nowMs = () => start + 3_600_000;
    eng.setHistory([bar(start, [100, 101, 99, 100], 50)], "1m");
    eng.pushTick(tick(start + 3_600_000, 100.5, 0));
    assert.equal(eng.canonical.length, 1);
    assert.equal(eng.canonical.close[0], 100.5);
    assert.equal(eng.canonical.high[0], 101);
    assert.equal(eng.canonical.volume[0], 50);
  });

  it("seals the previous bar and appends when the tick is in the next bucket", () => {
    const eng = new IngestEngine("1m");
    const start = periodStartMs(1_700_000_000_000, "1m");
    eng.nowMs = () => start + 90_000;
    eng.setHistory([bar(start, [100, 101, 99, 100], 1)], "1m");
    eng.pushTick(tick(start + 60_000, 103, 4));
    assert.equal(eng.canonical.length, 2);
    assert.equal(eng.canonical.periodStart[1], start + 60_000);
    assert.equal(eng.canonical.open[1], 103);
    assert.equal(eng.canonical.pedigree[1]?.kind, "live");
  });

  it("setHistory replaces the store", () => {
    const eng = new IngestEngine("1m");
    eng.setHistory(sequence("1m", 5));
    assert.equal(eng.canonical.length, 5);
    eng.setHistory(sequence("1m", 2));
    assert.equal(eng.canonical.length, 2);
  });

  it("loading coarser history does not try to aggregate down", () => {
    const eng = new IngestEngine("1m");
    const t0 = periodStartMs(1_700_000_000_000, "5m");
    eng.setHistory([bar(t0, [10, 11, 9, 10]), bar(t0 + 300_000, [10, 11, 9, 10.5])], "5m");
    assert.equal(eng.displayTimeframe, "5m");
    assert.equal(eng.canonicalTimeframe, "5m");
    assert.equal(eng.view.length >= 2, true);
  });

  it("inserts gap placeholders for missing buckets", () => {
    const eng = new IngestEngine("1m");
    const a = periodStartMs(1_700_000_000_000, "1m");
    eng.setHistory([bar(a, [1, 1, 1, 1]), bar(a + 3 * 60_000, [2, 2, 2, 2])], "1m");
    const kinds = eng.canonical.pedigree.map((p) => p.kind);
    assert.ok(kinds.includes("gap"));
  });
});
