import type { Timeframe } from "./types.ts";

export const TIMEFRAMES: readonly Timeframe[] = [
  "1m",
  "5m",
  "15m",
  "1h",
  "4h",
  "1d",
];

const MS: Record<Timeframe, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

export function timeframeMs(tf: Timeframe): number {
  return MS[tf];
}

export function periodStartMs(tsMs: number, tf: Timeframe): number {
  const step = MS[tf];
  return Math.floor(tsMs / step) * step;
}

export function isValidTimeframe(value: string): value is Timeframe {
  return value in MS;
}

/** Rank so we can decide whether to aggregate up from a finer store. */
export function timeframeRank(tf: Timeframe): number {
  return TIMEFRAMES.indexOf(tf);
}
