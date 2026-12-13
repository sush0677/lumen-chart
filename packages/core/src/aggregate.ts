import { periodStartMs, timeframeMs, timeframeRank } from "./timeframe.ts";
import type { Bar, Pedigree, PedigreeKind, Timeframe } from "./types.ts";
import { emptyPedigree } from "./types.ts";

const KIND_RANK: Record<PedigreeKind, number> = {
  gap: 0,
  historical: 1,
  repaired: 2,
  reconciled: 3,
  live: 4,
};

function mergeKind(a: PedigreeKind, b: PedigreeKind): PedigreeKind {
  return KIND_RANK[a] >= KIND_RANK[b] ? a : b;
}

function mergePedigree(into: Pedigree, add: Pedigree): void {
  into.kind = mergeKind(into.kind, add.kind);
  into.tickCount += add.tickCount;
  into.dupCount += add.dupCount;
  into.lateCount += add.lateCount;
  into.droppedLate += add.droppedLate;
}

/**
 * Aggregate canonical bars into a coarser timeframe.
 * Does not download; callers must pass a store that is fine enough.
 */
export function aggregateBars(
  bars: readonly Bar[],
  fromTf: Timeframe,
  toTf: Timeframe,
): Bar[] {
  if (timeframeRank(toTf) < timeframeRank(fromTf)) {
    throw new Error(`Cannot aggregate ${fromTf} down to ${toTf}`);
  }
  if (fromTf === toTf) return bars.map((b) => ({ ...b, pedigree: { ...b.pedigree } }));

  const step = timeframeMs(toTf);
  const out: Bar[] = [];
  let bucket: Bar | null = null;

  for (const bar of bars) {
    if (bar.pedigree.kind === "gap" && (!bucket || bucket.pedigree.kind === "gap")) {
      const key = periodStartMs(bar.periodStartMs, toTf);
      if (!bucket || bucket.periodStartMs !== key) {
        if (bucket) out.push(bucket);
        bucket = {
          periodStartMs: key,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: 0,
          pedigree: { ...emptyPedigree("gap"), ...bar.pedigree, kind: "gap" },
        };
      }
      continue;
    }
    const key = periodStartMs(bar.periodStartMs, toTf);
    if (!bucket || bucket.periodStartMs !== key) {
      if (bucket) out.push(bucket);
      bucket = {
        periodStartMs: key,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        pedigree: { ...bar.pedigree },
      };
    } else {
      bucket.high = Math.max(bucket.high, bar.high);
      bucket.low = Math.min(bucket.low, bar.low);
      bucket.close = bar.close;
      bucket.volume += bar.volume;
      mergePedigree(bucket.pedigree, bar.pedigree);
    }
  }
  if (bucket) out.push(bucket);
  void step;
  return out;
}

export function insertGapPlaceholders(
  bars: readonly Bar[],
  tf: Timeframe,
  maxPerHole = 12,
): Bar[] {
  if (bars.length === 0) return [];
  const step = timeframeMs(tf);
  const out: Bar[] = [];
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    if (i > 0) {
      const prev = bars[i - 1]!;
      const hole = (bar.periodStartMs - prev.periodStartMs) / step;
      if (hole > 1) {
        const missing = Math.floor(hole) - 1;
        const fill = Math.min(missing, maxPerHole);
        for (let g = 1; g <= fill; g++) {
          const ts = prev.periodStartMs + g * step;
          out.push({
            periodStartMs: ts,
            open: prev.close,
            high: prev.close,
            low: prev.close,
            close: prev.close,
            volume: 0,
            pedigree: emptyPedigree("gap"),
          });
        }
      }
    }
    out.push({ ...bar, pedigree: { ...bar.pedigree } });
  }
  return out;
}
