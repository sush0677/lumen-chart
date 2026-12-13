import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computePriceRange, defaultPriceScale, formatClipMessage } from "@lumen-chart/core";

function columns(values: { h: number; l: number; o: number; c: number }[]) {
  return {
    highs: values.map((v) => v.h),
    lows: values.map((v) => v.l),
    opens: values.map((v) => v.o),
    closes: values.map((v) => v.c),
  };
}

describe("explainable auto-scale", () => {
  it("fit-all keeps the wild wick", () => {
    const cols = columns([
      { o: 100, h: 101, l: 99, c: 100.5 },
      { o: 100.5, h: 160, l: 100, c: 101 },
      { o: 101, h: 102, l: 100, c: 101.2 },
    ]);
    const { range, clip } = computePriceRange({
      ...cols,
      from: 0,
      to: 3,
      state: defaultPriceScale("fit-all"),
    });
    assert.equal(clip, null);
    assert.ok(range.max >= 160);
  });

  it("fit-body ignores wicks", () => {
    const cols = columns([
      { o: 100, h: 140, l: 60, c: 101 },
      { o: 101, h: 150, l: 50, c: 102 },
    ]);
    const { range } = computePriceRange({
      ...cols,
      from: 0,
      to: 2,
      state: defaultPriceScale("fit-body"),
    });
    assert.ok(range.max < 140);
    assert.ok(range.min > 60);
  });

  it("robust clips a 4σ wick and returns a reason", () => {
    const quiet = Array.from({ length: 40 }, () => ({ o: 100, h: 100.4, l: 99.6, c: 100.1 }));
    quiet.push({ o: 100, h: 180, l: 99.7, c: 100.2 });
    const cols = columns(quiet);
    const { range, clip } = computePriceRange({
      ...cols,
      from: 0,
      to: quiet.length,
      state: defaultPriceScale("robust"),
    });
    assert.ok(clip, "expected a clip reason");
    assert.equal(clip!.side, "high");
    assert.ok(clip!.sigma >= 4);
    assert.ok(range.max < 180);
    assert.match(formatClipMessage(clip!), /clipped .*σ wick/);
  });

  it("locked range does not clip", () => {
    const state = defaultPriceScale("locked");
    state.locked = { min: 90, max: 110 };
    const cols = columns([{ o: 100, h: 500, l: 1, c: 100 }]);
    const { range, clip } = computePriceRange({ ...cols, from: 0, to: 1, state });
    assert.equal(clip, null);
    assert.ok(range.max < 200);
    assert.ok(range.min > 50);
  });
});
