import { aggregateBars, insertGapPlaceholders } from "./aggregate.ts";
import { BoundedHashSet, tickHash } from "./hash.ts";
import { SeriesStore } from "./store.ts";
import { periodStartMs, timeframeRank } from "./timeframe.ts";
import {
  emptyPedigree,
  isBar,
  isTick,
  type Bar,
  type ConnectionState,
  type IngestStats,
  type Timeframe,
  type Tick,
  type UntrustedWindow,
  type Update,
} from "./types.ts";

export interface IngestConfig {
  cap: number;
  reorderWindowMs: number;
  canonicalTimeframe: Timeframe;
}

const DEFAULTS: IngestConfig = {
  cap: 8192,
  reorderWindowMs: 5_000,
  canonicalTimeframe: "1m",
};

export class IngestEngine {
  readonly canonical: SeriesStore;
  readonly view: SeriesStore;
  readonly stats: IngestStats = {
    dupCount: 0,
    droppedLate: 0,
    lateCount: 0,
    repairedCount: 0,
    tickCount: 0,
  };
  readonly untrusted: UntrustedWindow = { fromMs: 0, toMs: 0, active: false };
  connection: ConnectionState = "idle";
  displayTimeframe: Timeframe;
  canonicalTimeframe: Timeframe;
  private readonly hashes = new BoundedHashSet(4096);
  private readonly reorderWindowMs: number;
  /** Clock used for reorder-window decisions. Tests inject a value. */
  nowMs: () => number = () => Date.now();

  constructor(displayTimeframe: Timeframe = "1m", config: Partial<IngestConfig> = {}) {
    const cap = config.cap ?? DEFAULTS.cap;
    this.canonical = new SeriesStore(cap);
    this.view = new SeriesStore(cap);
    this.displayTimeframe = displayTimeframe;
    this.canonicalTimeframe = config.canonicalTimeframe ?? DEFAULTS.canonicalTimeframe;
    this.reorderWindowMs = config.reorderWindowMs ?? DEFAULTS.reorderWindowMs;
  }

  setHistory(bars: readonly Bar[], timeframe: Timeframe = this.displayTimeframe): void {
    const filled = insertGapPlaceholders(bars, timeframe);
    this.canonicalTimeframe = timeframe;
    // A snapshot is native at `timeframe`. Do not keep a finer display TF —
    // we cannot manufacture 1m bars from 5m history.
    if (timeframeRank(this.displayTimeframe) < timeframeRank(timeframe)) {
      this.displayTimeframe = timeframe;
    }
    this.canonical.replaceAll(filled);
    this.hashes.clear();
    this.rebuildView();
    this.connection = bars.length ? "live" : "idle";
    this.untrusted.active = false;
  }

  setTimeframe(tf: Timeframe): void {
    this.displayTimeframe = tf;
    this.rebuildView();
  }

  /**
   * Live update. Ticks mutate the forming bar. Bars upsert by period start.
   * Returns whether the store changed.
   */
  pushUpdate(update: Update): boolean {
    if (isTick(update)) return this.pushTick(update);
    if (isBar(update)) return this.pushBar(update);
    return false;
  }

  pushTick(tick: Tick): boolean {
    const size = tick.size ?? 0;
    const hash = tickHash(tick.tsMs, tick.price, size);
    if (!this.hashes.add(hash)) {
      this.stats.dupCount += 1;
      this.bumpDupOnBar(tick.tsMs);
      return false;
    }
    this.stats.tickCount += 1;
    const now = this.nowMs();
    const age = now - tick.tsMs;
    const tf = this.canonicalTimeframe;
    const key = periodStartMs(tick.tsMs, tf);
    const lastKey = this.canonical.periodStart[this.canonical.length - 1];
    const inFormingOrFuture = lastKey === undefined || key >= lastKey;
    // Reorder window applies to ticks that belong to an earlier bar, not to
    // the forming bucket (a 1m bar is allowed to keep 50-second-old prints).
    if (!inFormingOrFuture && age > this.reorderWindowMs) {
      this.stats.droppedLate += 1;
      this.bumpDroppedLateOnForming();
      return false;
    }

    const found = this.canonical.indexOfKey(key);
    const late = !inFormingOrFuture && found >= 0;

    if (found >= 0) {
      this.canonical.applyTickAt(found, tick.price, size, {
        kind: late ? "repaired" : "live",
        tickCount: 1,
        lateCount: late ? 1 : 0,
      });
      if (late) {
        this.stats.lateCount += 1;
        this.stats.repairedCount += 1;
      }
      this.rebuildView();
      return true;
    }

    const last = this.canonical.last();
    // Quote-only prints (size 0) must not open a new zero-volume bar.
    if (size === 0) {
      if (!last) return false;
      this.canonical.applyTickAt(this.canonical.length - 1, tick.price, 0, {
        kind: "live",
        tickCount: 1,
      });
      this.rebuildView();
      return true;
    }

    if (last && key < last.periodStartMs) {
      if (age > this.reorderWindowMs) {
        this.stats.droppedLate += 1;
        return false;
      }
      this.canonical.upsert({
        periodStartMs: key,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: size,
        pedigree: {
          kind: "repaired",
          tickCount: 1,
          dupCount: 0,
          lateCount: 1,
          droppedLate: 0,
        },
      });
      this.stats.lateCount += 1;
      this.stats.repairedCount += 1;
      this.rebuildView();
      return true;
    }

    this.canonical.append({
      periodStartMs: key,
      open: tick.price,
      high: tick.price,
      low: tick.price,
      close: tick.price,
      volume: size,
      pedigree: {
        kind: "live",
        tickCount: 1,
        dupCount: 0,
        lateCount: 0,
        droppedLate: 0,
      },
    });
    this.rebuildView();
    return true;
  }

  pushBar(bar: Bar): boolean {
    const existing = this.canonical.indexOfKey(bar.periodStartMs);
    if (existing >= 0) {
      const prev = this.canonical.get(existing)!;
      const same =
        prev.open === bar.open &&
        prev.high === bar.high &&
        prev.low === bar.low &&
        prev.close === bar.close &&
        prev.volume === bar.volume;
      if (same) {
        this.stats.dupCount += 1;
        this.canonical.mutateAt(existing, {
          pedigree: { dupCount: prev.pedigree.dupCount + 1 },
        });
        this.rebuildView();
        return false;
      }
      // Live last-write-wins when not in a snapshot merge.
      this.canonical.upsert({
        ...bar,
        pedigree: { ...bar.pedigree, kind: "live" },
      });
      this.rebuildView();
      return true;
    }
    this.canonical.upsert({
      ...bar,
      pedigree: bar.pedigree ?? emptyPedigree("live"),
    });
    this.rebuildView();
    return true;
  }

  beginReconnect(fromMs?: number): void {
    const last = this.canonical.last();
    const to = this.nowMs();
    const from = fromMs ?? last?.periodStartMs ?? to;
    this.untrusted.fromMs = from;
    this.untrusted.toMs = to;
    this.untrusted.active = true;
    this.connection = "reconnecting";
  }

  /**
   * Snapshot merge: keys in the overlap become `reconciled`. Snapshot values win.
   * Clears the untrusted band when done.
   */
  mergeSnapshot(bars: readonly Bar[], timeframe: Timeframe = this.canonicalTimeframe): void {
    this.connection = "merging";
    if (timeframeRank(timeframe) !== timeframeRank(this.canonicalTimeframe)) {
      // Snapshot at a different resolution: replace canonical if finer or equal; else skip.
      if (timeframeRank(timeframe) <= timeframeRank(this.canonicalTimeframe)) {
        this.canonicalTimeframe = timeframe;
      }
    }
    const overlapFrom = this.untrusted.active
      ? this.untrusted.fromMs
      : (this.canonical.last()?.periodStartMs ?? 0);
    for (const bar of bars) {
      const found = this.canonical.indexOfKey(bar.periodStartMs);
      const inOverlap = bar.periodStartMs >= overlapFrom;
      if (found >= 0 && inOverlap) {
        this.canonical.upsert(
          {
            ...bar,
            pedigree: {
              ...bar.pedigree,
              kind: "reconciled",
              tickCount: Math.max(bar.pedigree.tickCount, 1),
            },
          },
          "reconciled",
        );
      } else {
        this.canonical.upsert({
          ...bar,
          pedigree: {
            ...bar.pedigree,
            kind: found >= 0 ? "reconciled" : bar.pedigree.kind,
          },
        });
      }
    }
    this.rebuildView();
    this.untrusted.active = false;
    this.connection = "live";
  }

  rebuildView(): void {
    if (timeframeRank(this.displayTimeframe) < timeframeRank(this.canonicalTimeframe)) {
      this.displayTimeframe = this.canonicalTimeframe;
    }
    const src = this.canonical.sliceBars(0, this.canonical.length);
    const aggregated = aggregateBars(src, this.canonicalTimeframe, this.displayTimeframe);
    this.view.replaceAll(aggregated);
  }

  private bumpDupOnBar(tsMs: number): void {
    const key = periodStartMs(tsMs, this.canonicalTimeframe);
    const i = this.canonical.indexOfKey(key);
    if (i >= 0) {
      const p = this.canonical.pedigree[i]!;
      this.canonical.mutateAt(i, { pedigree: { dupCount: p.dupCount + 1 } });
      this.rebuildView();
    }
  }

  private bumpDroppedLateOnForming(): void {
    const i = this.canonical.length - 1;
    if (i < 0) return;
    const p = this.canonical.pedigree[i]!;
    this.canonical.mutateAt(i, { pedigree: { droppedLate: p.droppedLate + 1 } });
  }
}
