import { emptyPedigree, type Bar, type Tick, type Timeframe } from "@lumen-chart/core";
import { periodStartMs, timeframeMs } from "@lumen-chart/core";

export function bar(
  periodStartMs: number,
  ohlc: [number, number, number, number],
  volume = 1,
  kind: Bar["pedigree"]["kind"] = "historical",
): Bar {
  const [open, high, low, close] = ohlc;
  return {
    periodStartMs,
    open,
    high,
    low,
    close,
    volume,
    pedigree: { ...emptyPedigree(kind), tickCount: 1 },
  };
}

export function sequence(tf: Timeframe, count: number, start = 1_700_000_000_000): Bar[] {
  const step = timeframeMs(tf);
  const origin = periodStartMs(start, tf);
  const out: Bar[] = [];
  let px = 100;
  for (let i = 0; i < count; i++) {
    const open = px;
    const close = px + ((i % 3) - 1) * 0.5;
    out.push(
      bar(origin + i * step, [open, Math.max(open, close) + 0.2, Math.min(open, close) - 0.2, close], 10 + i),
    );
    px = close;
  }
  return out;
}

export function tick(tsMs: number, price: number, size = 1): Tick {
  return { tsMs, price, size };
}
