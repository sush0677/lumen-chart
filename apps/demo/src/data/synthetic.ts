import { emptyPedigree, periodStartMs, timeframeMs, type Bar, type Tick, type Timeframe } from "@lumen-chart/core";

export function synthBars(count: number, tf: Timeframe, seed = 180, now = Date.now()): Bar[] {
  const step = timeframeMs(tf);
  const last = periodStartMs(now, tf);
  const bars: Bar[] = [];
  let price = seed;
  for (let i = count - 1; i >= 0; i--) {
    const t = last - i * step;
    const drift = Math.sin(i / 18) * 0.15;
    const shock = i % 97 === 0 ? price * 0.08 : 0; // wild wick for robust-scale demo
    const open = price;
    const delta = (Math.sin(i * 0.37) + Math.cos(i * 0.11)) * 0.35 + drift;
    const close = Math.max(0.5, open + delta);
    const high = Math.max(open, close) + Math.abs(Math.sin(i)) * 0.22 + shock;
    const low = Math.min(open, close) - Math.abs(Math.cos(i * 0.7)) * 0.22;
    bars.push({
      periodStartMs: t,
      open,
      high,
      low,
      close,
      volume: 800 + ((i * 17) % 4000),
      pedigree: emptyPedigree(i < 8 ? "live" : "historical"),
    });
    price = close;
  }
  return bars;
}

export function synthTick(last: Bar, now = Date.now()): Tick {
  const n = Math.sin(now / 800) * 0.12 + (now % 17) * 0.001;
  return {
    tsMs: now,
    price: Math.max(0.5, last.close + n),
    size: 10 + (now % 40),
  };
}
