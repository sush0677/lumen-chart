import { buildDrawCommands, DARK_PALETTE, LIGHT_PALETTE, pedigreeHoverText, type DrawCommand, type Palette } from "./commands.ts";
import { hitTest } from "./hit-test.ts";
import { IngestEngine } from "./ingest.ts";
import { layoutPanes, pointInRect } from "./layout.ts";
import {
  attachClipTime,
  computePriceRange,
  createPriceMapping,
  defaultPriceScale,
  type PriceScaleState,
} from "./price-scale.ts";
import {
  applyTimeScaleOptions,
  createTimeMapping,
  defaultTimeScale,
  visibleLogicalRange,
} from "./time-scale.ts";
import type {
  Bar,
  ChartOptions,
  ClipReason,
  ConnectionState,
  GapMode,
  HitTestResult,
  IngestStats,
  Layout,
  PriceScaleMode,
  SeriesSpec,
  Timeframe,
  UntrustedWindow,
  Update,
} from "./types.ts";
import { maybeFollow, panTime, resetTime, zoomTime, type Viewport } from "./viewport.ts";

export interface EngineSnapshot {
  timeframe: Timeframe;
  connection: ConnectionState;
  stats: IngestStats;
  untrusted: UntrustedWindow;
  clip: ClipReason | null;
  hoverText: string | null;
  hoverBar: Bar | null;
  lastBar: Bar | null;
  barCount: number;
  priceMode: PriceScaleMode;
  gapMode: GapMode;
  follow: boolean;
}

export class ChartEngine {
  readonly ingest: IngestEngine;
  private series: SeriesSpec[] = [
    { id: "price", type: "candlestick" },
    { id: "volume", type: "volume" },
    { id: "ema", type: "ema", period: 20 },
  ];
  private width = 800;
  private height = 480;
  private viewport: Viewport;
  private price: PriceScaleState;
  private palette: Palette = DARK_PALETTE;
  private crosshair: { x: number; y: number } | null = null;
  private hoverText: string | null = null;
  private hoverBar: Bar | null = null;
  private destroyed = false;
  private lastClip: ClipReason | null = null;
  private dirty = true;
  private cachedCommands: DrawCommand[] = [];

  constructor(options: ChartOptions = {}) {
    this.ingest = new IngestEngine("1m", {
      cap: options.cap,
      reorderWindowMs: options.reorderWindowMs,
    });
    const time = applyTimeScaleOptions(defaultTimeScale(), options.timeScale ?? {});
    this.viewport = { time, follow: true };
    this.price = defaultPriceScale(options.priceScale?.mode ?? "robust");
    if (options.priceScale?.robustSigma) this.price.robustSigma = options.priceScale.robustSigma;
  }

  setSeries(spec: SeriesSpec | SeriesSpec[]): void {
    this.assertLive();
    const list = Array.isArray(spec) ? spec : [spec];
    const byId = new Map(this.series.map((s) => [s.id, s]));
    for (const s of list) byId.set(s.id, s);
    this.series = [...byId.values()];
    this.markDirty();
  }

  setHistory(bars: readonly Bar[], timeframe?: Timeframe): void {
    this.assertLive();
    this.ingest.setHistory(bars, timeframe ?? this.ingest.displayTimeframe);
    this.viewport.follow = true;
    this.markDirty();
  }

  pushUpdate(update: Update): void {
    this.assertLive();
    if (this.ingest.pushUpdate(update)) this.markDirty();
  }

  setTimeframe(tf: Timeframe): void {
    this.assertLive();
    this.ingest.setTimeframe(tf);
    this.viewport.follow = true;
    this.markDirty();
  }

  resize(width: number, height: number): void {
    this.assertLive();
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.markDirty();
  }

  setPriceScaleMode(mode: PriceScaleMode): void {
    this.assertLive();
    this.price.mode = mode;
    if (mode !== "locked") this.price.locked = null;
    if (mode === "locked" && !this.price.locked) {
      const { range } = this.currentPriceRange();
      this.price.locked = range;
    }
    this.price.includeValues = [];
    this.markDirty();
  }

  setGapMode(mode: GapMode): void {
    this.assertLive();
    this.viewport.time.gapMode = mode;
    this.markDirty();
  }

  setTheme(theme: "dark" | "light"): void {
    this.palette = theme === "light" ? LIGHT_PALETTE : DARK_PALETTE;
    this.markDirty();
  }

  includeClipped(): void {
    this.assertLive();
    if (this.lastClip) {
      this.price.includeValues.push(this.lastClip.value);
      this.price.mode = "fit-all";
    }
    this.markDirty();
  }

  beginReconnect(fromMs?: number): void {
    this.assertLive();
    this.ingest.beginReconnect(fromMs);
    this.markDirty();
  }

  mergeSnapshot(bars: readonly Bar[], timeframe?: Timeframe): void {
    this.assertLive();
    this.ingest.mergeSnapshot(bars, timeframe);
    this.markDirty();
  }

  pan(deltaPx: number): void {
    this.assertLive();
    const bars = deltaPx / this.viewport.time.barSpacing;
    this.viewport = panTime(this.viewport, -bars);
    this.markDirty();
  }

  zoom(factor: number, anchorX: number): void {
    this.assertLive();
    const layout = layoutPanes(this.width, this.height);
    const mapping = this.timeMapping(layout);
    const anchor = mapping.indexAtX(anchorX);
    this.viewport = zoomTime(this.viewport, factor, anchor);
    this.markDirty();
  }

  zoomPrice(factor: number, anchorY: number): void {
    this.assertLive();
    const layout = layoutPanes(this.width, this.height);
    const { range } = this.currentPriceRange();
    const mapping = createPriceMapping(layout.pricePane, range);
    const anchor = mapping.priceAtY(anchorY);
    const mid = (range.min + range.max) / 2;
    const span = (range.max - range.min) * factor;
    const newMid = anchor + (mid - anchor) * factor;
    this.price.mode = "locked";
    this.price.locked = { min: newMid - span / 2, max: newMid + span / 2 };
    this.markDirty();
  }

  resetView(): void {
    this.assertLive();
    const layout = layoutPanes(this.width, this.height);
    this.viewport = resetTime(this.viewport, this.ingest.view.length, layout.pricePane.width);
    this.price.mode = "robust";
    this.price.locked = null;
    this.price.includeValues = [];
    this.markDirty();
  }

  setCrosshair(x: number | null, y: number | null): void {
    this.assertLive();
    if (x == null || y == null) {
      this.crosshair = null;
      this.hoverText = null;
      this.hoverBar = null;
      this.markDirty();
      return;
    }
    this.crosshair = { x, y };
    const hit = this.hitTest(x, y);
    this.hoverBar = hit.bar;
    this.hoverText = hit.bar ? pedigreeHoverText(hit.bar) : null;
    this.markDirty();
  }

  hitTest(x: number, y: number): HitTestResult {
    const layout = layoutPanes(this.width, this.height);
    const time = this.timeMapping(layout);
    const { range } = this.currentPriceRange();
    const price = createPriceMapping(layout.pricePane, range);
    return hitTest({
      x,
      y,
      layout,
      store: this.ingest.view,
      time,
      price,
    });
  }

  pointInPriceAxis(x: number, y: number): boolean {
    const layout = layoutPanes(this.width, this.height);
    return pointInRect(x, y, layout.priceAxis);
  }

  getDrawCommands(): DrawCommand[] {
    this.assertLive();
    if (!this.dirty) return this.cachedCommands;
    const layout = this.layout();
    const store = this.ingest.view;
    this.viewport = maybeFollow(this.viewport, store.length, layout.pricePane.width);
    const vis = visibleLogicalRange(layout.pricePane.width, this.viewport.time);
    const time = this.timeMapping(layout);
    const { range, clip } = this.currentPriceRange();
    this.lastClip = clip;
    const price = createPriceMapping(layout.pricePane, range);
    let volMax = 1;
    const from = Math.max(0, Math.floor(vis.from) - 2);
    const to = Math.min(store.length, Math.ceil(vis.to) + 2);
    for (let i = from; i < to; i++) volMax = Math.max(volMax, store.volume[i] ?? 0);

    this.cachedCommands = buildDrawCommands({
      width: this.width,
      height: this.height,
      layout,
      store,
      series: this.series,
      time,
      price: { ...price, clip },
      volumeRange: { min: 0, max: volMax },
      visibleFrom: vis.from,
      visibleTo: vis.to,
      untrusted: this.ingest.untrusted,
      clip,
      crosshair: this.crosshair,
      palette: this.palette,
      gapModeLogical: this.viewport.time.gapMode === "logical",
    });
    this.dirty = false;
    return this.cachedCommands;
  }

  snapshot(): EngineSnapshot {
    return {
      timeframe: this.ingest.displayTimeframe,
      connection: this.ingest.connection,
      stats: { ...this.ingest.stats },
      untrusted: { ...this.ingest.untrusted },
      clip: this.lastClip,
      hoverText: this.hoverText,
      hoverBar: this.hoverBar,
      lastBar: this.ingest.view.last(),
      barCount: this.ingest.view.length,
      priceMode: this.price.mode,
      gapMode: this.viewport.time.gapMode,
      follow: this.viewport.follow,
    };
  }

  layout(): Layout {
    return layoutPanes(this.width, this.height);
  }

  markDirty(): void {
    this.dirty = true;
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  destroy(): void {
    this.destroyed = true;
    this.crosshair = null;
    this.cachedCommands = [];
    this.ingest.canonical.clear();
    this.ingest.view.clear();
  }

  private timeMapping(layout: Layout) {
    return createTimeMapping({
      pane: layout.pricePane,
      barCount: this.ingest.view.length,
      periodStarts: this.ingest.view.periodStart,
      tf: this.ingest.displayTimeframe,
      state: this.viewport.time,
    });
  }

  private currentPriceRange() {
    const store = this.ingest.view;
    const layout = layoutPanes(this.width, this.height);
    const vis = visibleLogicalRange(layout.pricePane.width, this.viewport.time);
    const computed = computePriceRange({
      highs: store.high,
      lows: store.low,
      opens: store.open,
      closes: store.close,
      from: vis.from,
      to: vis.to,
      state: this.price,
    });
    const clip = attachClipTime(
      computed.clip,
      store.periodStart,
      vis.from,
      vis.to,
      store.high,
      store.low,
    );
    this.lastClip = clip;
    this.price.lastClip = clip;
    return { range: computed.range, clip };
  }

  private assertLive(): void {
    if (this.destroyed) throw new Error("ChartEngine.destroy() already called");
  }
}

export function createEngine(options?: ChartOptions): ChartEngine {
  return new ChartEngine(options);
}
