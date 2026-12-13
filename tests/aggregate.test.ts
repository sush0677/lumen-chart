import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IngestEngine, aggregateBars, periodStartMs } from "@lumen-chart/core";
import { bar } from "./helpers.ts";

describe("timeframe aggregation", () => {
  it("rolls 1m bars into 5m OHLCV", () => {
    const t0 = periodStartMs(1_700_000_000_000, "5m");
    const mins = [0, 1, 2, 3, 4].map((i) =>
      bar(t0 + i * 60_000, [100 + i, 101 + i, 99, 100.5 + i], 10),
    );
    const out = aggregateBars(mins, "1m", "5m");
    assert.equal(out.length, 1);
    assert.equal(out[0]?.open, 100);
    assert.equal(out[0]?.close, 104.5);
    assert.equal(out[0]?.high, 105);
    assert.equal(out[0]?.volume, 50);
  });

  it("setTimeframe aggregates from the canonical store without a re-download", () => {
    const eng = new IngestEngine("1m");
    const t0 = periodStartMs(1_700_000_000_000, "5m");
    const mins = Array.from({ length: 15 }, (_, i) =>
      bar(t0 + i * 60_000, [10, 11, 9, 10], 1),
    );
    eng.setHistory(mins, "1m");
    eng.setTimeframe("5m");
    assert.equal(eng.displayTimeframe, "5m");
    assert.equal(eng.canonical.length, 15);
    assert.equal(eng.view.length, 3);
  });
});
