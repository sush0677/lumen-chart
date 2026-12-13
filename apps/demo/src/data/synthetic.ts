import { emptyPedigree, periodStartMs, timeframeMs, type Bar, type Tick, type Timeframe } from "@lumen-chart/core";

/** Stable FNV-1a hash so each ticker gets its own synthetic path. */
export function hashSymbol(symbol: string): number {
  let h = 2166136261;
  const s = symbol.trim().toUpperCase() || "AAPL";
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function synthBars(count: number, tf: Timeframe, seed = 180, now = Date.now()): Bar[] {
  const step = timeframeMs(tf);
  const last = periodStartMs(now, tf);
  const bars: Bar[] = [];
  const wave = 10 + (seed % 29);
  const wiggle = 0.18 + ((seed >>> 5) % 50) / 100;
  const shockEvery = 71 + (seed % 53);
  let price = 20 + (seed % 800) + ((seed >>> 11) % 100) / 10;
  for (let i = count - 1; i >= 0; i--) {
    const t = last - i * step;
    const drift = Math.sin(i / wave) * 0.15;
    const shock = i % shockEvery === 0 ? price * 0.08 : 0;
    const open = price;
    const delta = (Math.sin(i * wiggle) + Math.cos(i * 0.11)) * 0.35 + drift;
    const close = Math.max(0.5, open + delta);
    const high = Math.max(open, close) + Math.abs(Math.sin(i)) * 0.22 + shock;
    const low = Math.min(open, close) - Math.abs(Math.cos(i * 0.7)) * 0.22;
    bars.push({
      periodStartMs: t,
      open,
      high,
      low,
      close,
      volume: 800 + ((i * 17 + (seed % 97)) % 4000),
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
