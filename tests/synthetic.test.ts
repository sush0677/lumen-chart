import assert from "node:assert/strict";
import { test } from "node:test";
import { hashSymbol, synthBars } from "../apps/demo/src/data/synthetic.ts";

test("hashSymbol is stable and case-insensitive", () => {
  assert.equal(hashSymbol("AAPL"), hashSymbol("aapl"));
  assert.notEqual(hashSymbol("AAPL"), hashSymbol("MSFT"));
});

test("synthBars for different symbols are not the same series", () => {
  const now = 1_700_000_000_000;
  const aapl = synthBars(80, "1m", hashSymbol("AAPL"), now);
  const msft = synthBars(80, "1m", hashSymbol("MSFT"), now);
  assert.equal(aapl.length, msft.length);
  assert.notEqual(aapl[0]?.close, msft[0]?.close);
  assert.notEqual(aapl.at(-1)?.close, msft.at(-1)?.close);
});
