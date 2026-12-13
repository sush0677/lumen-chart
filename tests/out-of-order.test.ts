import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IngestEngine, periodStartMs } from "@lumen-chart/core";
import { bar, tick } from "./helpers.ts";

describe("out-of-order ticks", () => {
  it("applies a late tick inside the 5s reorder window and increments lateCount", () => {
    const eng = new IngestEngine("1m", { reorderWindowMs: 5_000 });
    const t0 = periodStartMs(1_700_000_000_000, "1m");
    const t1 = t0 + 60_000;
    eng.nowMs = () => t1 + 2_000;
    eng.setHistory([bar(t0, [10, 11, 9, 10.5]), bar(t1, [10.5, 10.6, 10.4, 10.5])], "1m");
    // 4s before now, still inside the previous 1m bucket and the 5s window.
    const ok = eng.pushTick(tick(t1 - 2_000, 12, 1));
    assert.equal(ok, true);
    assert.equal(eng.stats.lateCount, 1);
    assert.equal(eng.canonical.high[0], 12);
    assert.equal(eng.canonical.pedigree[0]?.lateCount, 1);
    assert.equal(eng.canonical.pedigree[0]?.kind, "repaired");
  });

  it("drops a tick older than the reorder window", () => {
    const eng = new IngestEngine("1m", { reorderWindowMs: 5_000 });
    const t0 = periodStartMs(1_700_000_000_000, "1m");
    eng.nowMs = () => t0 + 20_000;
    eng.setHistory(
      [bar(t0, [10, 10, 10, 10]), bar(t0 + 60_000, [10, 10, 10, 10])],
      "1m",
    );
    eng.nowMs = () => t0 + 80_000;
    const ok = eng.pushTick(tick(t0 + 1_000, 99, 1));
    // Previous bucket, 79s late → drop.
    assert.equal(ok, false);
    assert.equal(eng.stats.droppedLate, 1);
    assert.equal(eng.canonical.close[0], 10);
  });
});
