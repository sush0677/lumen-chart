import { clonePedigree, emptyPedigree, type Bar, type Pedigree } from "./types.ts";

/**
 * Columnar OHLCV + pedigree, sorted by periodStartMs.
 * Live mutate is in-place on the last (or keyed) row. Arrays are not rebuilt per tick.
 */
export class SeriesStore {
  readonly periodStart: number[] = [];
  readonly open: number[] = [];
  readonly high: number[] = [];
  readonly low: number[] = [];
  readonly close: number[] = [];
  readonly volume: number[] = [];
  readonly pedigree: Pedigree[] = [];

  constructor(readonly cap = 8192) {}

  get length(): number {
    return this.periodStart.length;
  }

  clear(): void {
    this.periodStart.length = 0;
    this.open.length = 0;
    this.high.length = 0;
    this.low.length = 0;
    this.close.length = 0;
    this.volume.length = 0;
    this.pedigree.length = 0;
  }

  /** Binary search: index of key, or ~insertionPoint (bitwise not). */
  indexOfKey(periodStartMs: number): number {
    let lo = 0;
    let hi = this.periodStart.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = this.periodStart[mid]!;
      if (v === periodStartMs) return mid;
      if (v < periodStartMs) lo = mid + 1;
      else hi = mid - 1;
    }
    return ~lo;
  }

  get(i: number): Bar | null {
    if (i < 0 || i >= this.length) return null;
    return {
      periodStartMs: this.periodStart[i]!,
      open: this.open[i]!,
      high: this.high[i]!,
      low: this.low[i]!,
      close: this.close[i]!,
      volume: this.volume[i]!,
      pedigree: clonePedigree(this.pedigree[i]!),
    };
  }

  last(): Bar | null {
    return this.get(this.length - 1);
  }

  replaceAll(bars: readonly Bar[]): void {
    this.clear();
    for (const bar of bars) this.appendRaw(bar);
    this.enforceCap();
  }

  /**
   * Insert or replace by periodStartMs. Returns the index written.
   * Snapshot merge uses this; snapshot values win.
   */
  upsert(bar: Bar, pedigreeKind?: Pedigree["kind"]): number {
    const found = this.indexOfKey(bar.periodStartMs);
    if (found >= 0) {
      this.writeAt(found, bar, pedigreeKind);
      return found;
    }
    const insertAt = ~found;
    this.insertAt(insertAt, bar, pedigreeKind);
    this.enforceCap();
    return insertAt >= this.length ? this.length - 1 : insertAt;
  }

  append(bar: Bar): number {
    const lastKey = this.periodStart[this.length - 1];
    if (lastKey !== undefined && bar.periodStartMs <= lastKey) {
      return this.upsert(bar);
    }
    this.appendRaw(bar);
    this.enforceCap();
    return this.length - 1;
  }

  mutateAt(
    i: number,
    next: {
      high?: number;
      low?: number;
      close?: number;
      volume?: number;
      pedigree?: Partial<Pedigree>;
    },
  ): void {
    if (i < 0 || i >= this.length) return;
    if (next.high !== undefined) this.high[i] = next.high;
    if (next.low !== undefined) this.low[i] = next.low;
    if (next.close !== undefined) this.close[i] = next.close;
    if (next.volume !== undefined) this.volume[i] = next.volume;
    if (next.pedigree) {
      const p = this.pedigree[i]!;
      this.pedigree[i] = { ...p, ...next.pedigree };
    }
  }

  applyTickAt(
    i: number,
    price: number,
    size: number,
    pedigreePatch: Partial<Pedigree>,
  ): void {
    const high = this.high[i]!;
    const low = this.low[i]!;
    this.high[i] = price > high ? price : high;
    this.low[i] = price < low ? price : low;
    this.close[i] = price;
    this.volume[i] = this.volume[i]! + size;
    const p = this.pedigree[i]!;
    this.pedigree[i] = {
      kind: pedigreePatch.kind ?? p.kind,
      tickCount: p.tickCount + (pedigreePatch.tickCount ?? 1),
      dupCount: p.dupCount + (pedigreePatch.dupCount ?? 0),
      lateCount: p.lateCount + (pedigreePatch.lateCount ?? 0),
      droppedLate: p.droppedLate + (pedigreePatch.droppedLate ?? 0),
    };
  }

  sliceBars(from: number, to: number): Bar[] {
    const start = Math.max(0, from);
    const end = Math.min(this.length, to);
    const out: Bar[] = [];
    for (let i = start; i < end; i++) out.push(this.get(i)!);
    return out;
  }

  private appendRaw(bar: Bar): void {
    this.periodStart.push(bar.periodStartMs);
    this.open.push(bar.open);
    this.high.push(bar.high);
    this.low.push(bar.low);
    this.close.push(bar.close);
    this.volume.push(bar.volume);
    this.pedigree.push(clonePedigree(bar.pedigree ?? emptyPedigree()));
  }

  private insertAt(i: number, bar: Bar, kind?: Pedigree["kind"]): void {
    const pedigree = clonePedigree(bar.pedigree ?? emptyPedigree());
    if (kind) pedigree.kind = kind;
    this.periodStart.splice(i, 0, bar.periodStartMs);
    this.open.splice(i, 0, bar.open);
    this.high.splice(i, 0, bar.high);
    this.low.splice(i, 0, bar.low);
    this.close.splice(i, 0, bar.close);
    this.volume.splice(i, 0, bar.volume);
    this.pedigree.splice(i, 0, pedigree);
  }

  private writeAt(i: number, bar: Bar, kind?: Pedigree["kind"]): void {
    this.open[i] = bar.open;
    this.high[i] = bar.high;
    this.low[i] = bar.low;
    this.close[i] = bar.close;
    this.volume[i] = bar.volume;
    const pedigree = clonePedigree(bar.pedigree ?? this.pedigree[i]!);
    if (kind) pedigree.kind = kind;
    this.pedigree[i] = pedigree;
  }

  private enforceCap(): void {
    const extra = this.length - this.cap;
    if (extra <= 0) return;
    this.periodStart.splice(0, extra);
    this.open.splice(0, extra);
    this.high.splice(0, extra);
    this.low.splice(0, extra);
    this.close.splice(0, extra);
    this.volume.splice(0, extra);
    this.pedigree.splice(0, extra);
  }
}
