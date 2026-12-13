/** Unix milliseconds at the open of a bar's period. */
export type PeriodStartMs = number;

export type Timeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

export type PedigreeKind =
  | "historical"
  | "live"
  | "reconciled"
  | "gap"
  | "repaired";

export type PriceScaleMode = "fit-all" | "fit-body" | "robust" | "locked";

export type GapMode = "logical" | "true-time";

export type SeriesType = "candlestick" | "volume" | "ema";

export interface Pedigree {
  kind: PedigreeKind;
  tickCount: number;
  dupCount: number;
  lateCount: number;
  droppedLate: number;
}

export interface Bar {
  periodStartMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  pedigree: Pedigree;
}

export interface Tick {
  tsMs: number;
  price: number;
  size?: number;
}

export type Update = Tick | Bar;

export interface SeriesSpec {
  id: string;
  type: SeriesType;
  period?: number;
}

export interface TimeScaleOptions {
  barSpacing: number;
  rightOffset: number;
  gapMode: GapMode;
}

export interface PriceScaleOptions {
  mode: PriceScaleMode;
  /** Robust clip threshold in σ units of body typical-price. Default 4. */
  robustSigma?: number;
}

export interface ChartOptions {
  timeScale?: Partial<TimeScaleOptions>;
  priceScale?: Partial<PriceScaleOptions>;
  /** Max bars retained in the canonical store. Oldest dropped. */
  cap?: number;
  /** Late ticks older than this (ms) are dropped. Default 5000. */
  reorderWindowMs?: number;
}

export interface ClipReason {
  /** σ distance of the clipped extreme from the robust center. */
  sigma: number;
  /** Which wick was clipped. */
  side: "high" | "low";
  periodStartMs: number;
  value: number;
  /** Inclusive bound used after clipping. */
  clippedTo: number;
  message: string;
}

export interface UntrustedWindow {
  fromMs: number;
  toMs: number;
  active: boolean;
}

export type ConnectionState = "idle" | "live" | "reconnecting" | "merging";

export interface IngestStats {
  dupCount: number;
  droppedLate: number;
  lateCount: number;
  repairedCount: number;
  tickCount: number;
}

export interface VisibleRange {
  fromIndex: number;
  toIndex: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  chart: Rect;
  pricePane: Rect;
  volumePane: Rect;
  priceAxis: Rect;
  timeAxis: Rect;
  overlay: Rect;
}

export interface HitTestResult {
  barIndex: number | null;
  bar: Bar | null;
  price: number | null;
  inPriceAxis: boolean;
  inVolumePane: boolean;
}

export function isTick(u: Update): u is Tick {
  return "price" in u && !("open" in u);
}

export function isBar(u: Update): u is Bar {
  return "open" in u && "periodStartMs" in u;
}

export function emptyPedigree(kind: PedigreeKind = "historical"): Pedigree {
  return { kind, tickCount: 0, dupCount: 0, lateCount: 0, droppedLate: 0 };
}

export function clonePedigree(p: Pedigree): Pedigree {
  return { ...p };
}
