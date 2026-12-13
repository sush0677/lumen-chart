import { emaSeries } from "./ema.ts";
import { timeframeMs } from "./timeframe.ts";
import type { Layout } from "./types.ts";
import type { SeriesStore } from "./store.ts";
import type { TimeMapping } from "./time-scale.ts";
import type { PriceMapping } from "./price-scale.ts";
import type {
  ClipReason,
  PedigreeKind,
  SeriesSpec,
  UntrustedWindow,
} from "./types.ts";

export type DrawCommand =
  | { kind: "clear"; color: string }
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; alpha?: number }
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash?: number[] }
  | { kind: "polyline"; points: { x: number; y: number }[]; color: string; width: number }
  | {
      kind: "candle";
      x: number;
      width: number;
      yOpen: number;
      yHigh: number;
      yLow: number;
      yClose: number;
      up: boolean;
      pedigree: PedigreeKind;
    }
  | { kind: "volume"; x: number; width: number; y: number; h: number; up: boolean; pedigree: PedigreeKind }
  | { kind: "text"; x: number; y: number; text: string; color: string; align?: "left" | "right" | "center"; baseline?: "top" | "middle" | "alphabetic" | "bottom"; size?: number }
  | { kind: "band"; x: number; w: number; y: number; h: number; color: string; alpha: number }
  | { kind: "tick-mark"; y: number; x: number; w: number; color: string; label: string };

export interface Palette {
  background: string;
  grid: string;
  text: string;
  textMuted: string;
  up: string;
  down: string;
  lastPrice: string;
  crosshair: string;
  untrusted: string;
  clip: string;
  ema: string;
  pedigree: Record<PedigreeKind, string>;
}

export const DARK_PALETTE: Palette = {
  background: "#0b0f14",
  grid: "#1b2430",
  text: "#d7e0ea",
  textMuted: "#7d8b99",
  up: "#3dd68c",
  down: "#f07178",
  lastPrice: "#e8c872",
  crosshair: "#9aa8b5",
  untrusted: "#e8c872",
  clip: "#ffb020",
  ema: "#6cb6ff",
  pedigree: {
    historical: "#3a4654",
    live: "#3dd68c",
    reconciled: "#e8c872",
    gap: "#1a222c",
    repaired: "#c084fc",
  },
};

export const LIGHT_PALETTE: Palette = {
  background: "#f4f1ea",
  grid: "#e2ddd2",
  text: "#1c232b",
  textMuted: "#66707a",
  up: "#1a9f63",
  down: "#d23a45",
  lastPrice: "#9a6b12",
  crosshair: "#5c6770",
  untrusted: "#c4922a",
  clip: "#c56b00",
  ema: "#1d6fd8",
  pedigree: {
    historical: "#c9c2b6",
    live: "#1a9f63",
    reconciled: "#c4922a",
    gap: "#ddd6c8",
    repaired: "#8b5cf6",
  },
};

export interface Crosshair {
  x: number;
  y: number;
}

export interface BuildArgs {
  width: number;
  height: number;
  layout: Layout;
  store: SeriesStore;
  series: SeriesSpec[];
  time: TimeMapping;
  price: PriceMapping;
  volumeRange: { min: number; max: number };
  visibleFrom: number;
  visibleTo: number;
  untrusted: UntrustedWindow;
  clip: ClipReason | null;
  crosshair: Crosshair | null;
  palette: Palette;
  gapModeLogical: boolean;
}

export function buildDrawCommands(args: BuildArgs): DrawCommand[] {
  const cmds: DrawCommand[] = [];
  const {
    layout,
    store,
    series,
    time,
    price,
    volumeRange,
    visibleFrom,
    visibleTo,
    untrusted,
    clip,
    crosshair,
    palette,
  } = args;

  cmds.push({ kind: "clear", color: palette.background });
  cmds.push({
    kind: "rect",
    x: layout.chart.x,
    y: layout.chart.y,
    w: layout.chart.width,
    h: layout.chart.height,
    fill: palette.background,
  });

  drawGrid(cmds, layout, price, palette);

  const from = Math.max(0, Math.floor(visibleFrom) - 2);
  const to = Math.min(store.length, Math.ceil(visibleTo) + 2);
  const candleW = Math.max(1, (time.xAtIndex(from + 1) - time.xAtIndex(from)) * 0.72);

  if (untrusted.active && store.length) {
    const x1 = time.xAtIndex(indexForTime(store, untrusted.fromMs));
    const x2 = time.xAtIndex(indexForTime(store, untrusted.toMs));
    const x = Math.min(x1, x2);
    const w = Math.max(2, Math.abs(x2 - x1));
    cmds.push({
      kind: "band",
      x,
      w,
      y: layout.pricePane.y,
      h: layout.pricePane.height + layout.volumePane.height,
      color: palette.untrusted,
      alpha: 0.12,
    });
  }

  const showCandles = series.some((s) => s.type === "candlestick");
  const showVolume = series.some((s) => s.type === "volume");
  const emaSpec = series.find((s) => s.type === "ema");

  if (showCandles) {
    for (let i = from; i < to; i++) {
      const x = time.xAtIndex(i);
      const o = store.open[i]!;
      const h = store.high[i]!;
      const l = store.low[i]!;
      const c = store.close[i]!;
      const pedigree = store.pedigree[i]!.kind;
      if (pedigree === "gap") {
        cmds.push({
          kind: "line",
          x1: x,
          y1: layout.pricePane.y,
          x2: x,
          y2: layout.pricePane.y + layout.pricePane.height,
          color: palette.pedigree.gap,
          width: 1,
          dash: [2, 3],
        });
        continue;
      }
      cmds.push({
        kind: "candle",
        x,
        width: candleW,
        yOpen: price.yAtPrice(o),
        yHigh: price.yAtPrice(h),
        yLow: price.yAtPrice(l),
        yClose: price.yAtPrice(c),
        up: c >= o,
        pedigree,
      });
    }
  }

  if (emaSpec) {
    const period = emaSpec.period ?? 20;
    const ema = emaSeries(store.close, period);
    const points: { x: number; y: number }[] = [];
    for (let i = from; i < to; i++) {
      const v = ema[i];
      if (v == null) continue;
      points.push({ x: time.xAtIndex(i), y: price.yAtPrice(v) });
    }
    if (points.length > 1) {
      cmds.push({ kind: "polyline", points, color: palette.ema, width: 1.25 });
    }
  }

  if (showVolume) {
    const span = volumeRange.max - volumeRange.min || 1;
    const pane = layout.volumePane;
    for (let i = from; i < to; i++) {
      const vol = store.volume[i]!;
      const h = (vol / span) * (pane.height - 4);
      const x = time.xAtIndex(i);
      const up = store.close[i]! >= store.open[i]!;
      cmds.push({
        kind: "volume",
        x,
        width: candleW,
        y: pane.y + pane.height - h,
        h,
        up,
        pedigree: store.pedigree[i]!.kind,
      });
    }
  }

  const last = store.last();
  if (last && last.pedigree.kind !== "gap") {
    const y = price.yAtPrice(last.close);
    cmds.push({
      kind: "line",
      x1: layout.pricePane.x,
      y1: y,
      x2: layout.pricePane.x + layout.pricePane.width,
      y2: y,
      color: palette.lastPrice,
      width: 1,
      dash: [4, 4],
    });
    cmds.push({
      kind: "text",
      x: layout.priceAxis.x + 6,
      y,
      text: formatPrice(last.close),
      color: palette.lastPrice,
      align: "left",
      baseline: "middle",
      size: 11,
    });
  }

  drawPriceLabels(cmds, layout, price, palette);
  drawTimeLabels(cmds, layout, time, store, palette, from, to);

  if (clip) {
    const y = price.yAtPrice(clip.clippedTo);
    cmds.push({
      kind: "tick-mark",
      y,
      x: layout.priceAxis.x,
      w: layout.priceAxis.width,
      color: palette.clip,
      label: `${clip.sigma.toFixed(1)}σ`,
    });
  }

  if (crosshair) {
    cmds.push({
      kind: "line",
      x1: crosshair.x,
      y1: layout.pricePane.y,
      x2: crosshair.x,
      y2: layout.timeAxis.y,
      color: palette.crosshair,
      width: 1,
      dash: [3, 3],
    });
    cmds.push({
      kind: "line",
      x1: layout.pricePane.x,
      y1: crosshair.y,
      x2: layout.pricePane.x + layout.pricePane.width,
      y2: crosshair.y,
      color: palette.crosshair,
      width: 1,
      dash: [3, 3],
    });
  }

  void args.gapModeLogical;
  void timeframeMs;
  return cmds;
}

function drawGrid(cmds: DrawCommand[], layout: Layout, price: PriceMapping, palette: Palette): void {
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = layout.pricePane.y + t * layout.pricePane.height;
    cmds.push({
      kind: "line",
      x1: layout.pricePane.x,
      y1: y,
      x2: layout.pricePane.x + layout.pricePane.width,
      y2: y,
      color: palette.grid,
      width: 1,
    });
  }
  cmds.push({
    kind: "line",
    x1: layout.volumePane.x,
    y1: layout.volumePane.y,
    x2: layout.volumePane.x + layout.volumePane.width,
    y2: layout.volumePane.y,
    color: palette.grid,
    width: 1,
  });
  void price;
}

function drawPriceLabels(
  cmds: DrawCommand[],
  layout: Layout,
  price: PriceMapping,
  palette: Palette,
): void {
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const y = layout.pricePane.y + t * layout.pricePane.height;
    const p = price.priceAtY(y);
    cmds.push({
      kind: "text",
      x: layout.priceAxis.x + 6,
      y,
      text: formatPrice(p),
      color: palette.textMuted,
      align: "left",
      baseline: "middle",
      size: 10,
    });
  }
}

function drawTimeLabels(
  cmds: DrawCommand[],
  layout: Layout,
  time: TimeMapping,
  store: SeriesStore,
  palette: Palette,
  from: number,
  to: number,
): void {
  const step = Math.max(1, Math.round((to - from) / 6));
  for (let i = from; i < to; i += step) {
    const ts = store.periodStart[i];
    if (ts === undefined) continue;
    const x = time.xAtIndex(i);
    cmds.push({
      kind: "text",
      x,
      y: layout.timeAxis.y + 8,
      text: formatStamp(ts),
      color: palette.textMuted,
      align: "center",
      baseline: "top",
      size: 10,
    });
  }
}

function indexForTime(store: SeriesStore, ms: number): number {
  const found = store.indexOfKey(ms);
  if (found >= 0) return found;
  const insert = ~found;
  return Math.max(0, Math.min(store.length - 1, insert));
}

export function formatPrice(p: number): string {
  const abs = Math.abs(p);
  if (abs >= 1000) return p.toFixed(2);
  if (abs >= 1) return p.toFixed(3);
  return p.toFixed(5);
}

function formatStamp(ms: number): string {
  const d = new Date(ms);
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  if (hh === "00" && mm === "00") return `${mo}-${day}`;
  return `${hh}:${mm}`;
}

export function pedigreeHoverText(bar: {
  pedigree: { tickCount: number; dupCount: number; lateCount: number; droppedLate: number; kind: string };
}): string {
  const p = bar.pedigree;
  const bits = [`${p.tickCount} tick${p.tickCount === 1 ? "" : "s"}`];
  if (p.dupCount) bits.push(`${p.dupCount} duplicate${p.dupCount === 1 ? "" : "s"} dropped`);
  if (p.lateCount) bits.push(`${p.lateCount} late tick${p.lateCount === 1 ? "" : "s"} resequenced`);
  if (p.droppedLate) bits.push(`${p.droppedLate} late dropped`);
  bits.push(`pedigree ${p.kind}`);
  return bits.join(", ");
}
