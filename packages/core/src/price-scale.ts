import type { ClipReason, PriceScaleMode, Rect } from "./types.ts";

export interface PriceRange {
  min: number;
  max: number;
}

export interface PriceScaleState {
  mode: PriceScaleMode;
  robustSigma: number;
  locked: PriceRange | null;
  /** Extra prices the user asked to include after a clip. */
  includeValues: number[];
  lastClip: ClipReason | null;
}

export function defaultPriceScale(mode: PriceScaleMode = "robust"): PriceScaleState {
  return { mode, robustSigma: 4, locked: null, includeValues: [], lastClip: null };
}

export interface PriceMapping {
  yAtPrice: (price: number) => number;
  priceAtY: (y: number) => number;
  range: PriceRange;
  clip?: ClipReason | null;
}

export function computePriceRange(args: {
  highs: readonly number[];
  lows: readonly number[];
  opens: readonly number[];
  closes: readonly number[];
  from: number;
  to: number;
  state: PriceScaleState;
}): { range: PriceRange; clip: ClipReason | null } {
  const { highs, lows, opens, closes, state } = args;
  const from = Math.max(0, Math.floor(args.from));
  const to = Math.min(highs.length, Math.ceil(args.to));
  if (to <= from) {
    return { range: { min: 0, max: 1 }, clip: null };
  }

  if (state.mode === "locked" && state.locked) {
    return { range: padRange(state.locked), clip: null };
  }

  let min = Infinity;
  let max = -Infinity;
  const bodies: number[] = [];
  let extremeHigh = { value: -Infinity, i: from };
  let extremeLow = { value: Infinity, i: from };

  for (let i = from; i < to; i++) {
    const o = opens[i]!;
    const h = highs[i]!;
    const l = lows[i]!;
    const c = closes[i]!;
    const bodyLo = Math.min(o, c);
    const bodyHi = Math.max(o, c);
    bodies.push((o + h + l + c) / 4);
    if (h > extremeHigh.value) extremeHigh = { value: h, i };
    if (l < extremeLow.value) extremeLow = { value: l, i };
    if (state.mode === "fit-body") {
      min = Math.min(min, bodyLo);
      max = Math.max(max, bodyHi);
    } else {
      min = Math.min(min, l);
      max = Math.max(max, h);
    }
  }

  for (const v of state.includeValues) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }

  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) {
    const mid = Number.isFinite(min) ? min : 0;
    return { range: { min: mid - 1, max: mid + 1 }, clip: null };
  }

  if (state.mode !== "robust") {
    return { range: padRange({ min, max }), clip: null };
  }

  const { median, mad } = medianMad(bodies);
  const sigma = mad * 1.4826 || (max - min) / 8;
  const k = state.robustSigma;
  const hiBound = median + k * sigma;
  const loBound = median - k * sigma;

  let clip: ClipReason | null = null;
  let usedMin = min;
  let usedMax = max;

  if (max > hiBound && extremeHigh.value > hiBound) {
    usedMax = hiBound;
    const s = sigma === 0 ? k : (extremeHigh.value - median) / sigma;
    clip = {
      sigma: s,
      side: "high",
      periodStartMs: 0,
      value: extremeHigh.value,
      clippedTo: hiBound,
      message: "",
    };
  }
  if (min < loBound && extremeLow.value < loBound) {
    usedMin = loBound;
    const s = sigma === 0 ? k : (median - extremeLow.value) / sigma;
    if (!clip || s > clip.sigma) {
      clip = {
        sigma: s,
        side: "low",
        periodStartMs: 0,
        value: extremeLow.value,
        clippedTo: loBound,
        message: "",
      };
    }
  }

  if (clip) {
    clip.message = formatClipMessage(clip);
  }

  return { range: padRange({ min: usedMin, max: usedMax }), clip };
}

export function attachClipTime(clip: ClipReason | null, periodStarts: readonly number[], from: number, to: number, highs: readonly number[], lows: readonly number[]): ClipReason | null {
  if (!clip) return null;
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(periodStarts.length, Math.ceil(to));
  let bestI = start;
  if (clip.side === "high") {
    let v = -Infinity;
    for (let i = start; i < end; i++) {
      if (highs[i]! >= v) {
        v = highs[i]!;
        bestI = i;
      }
    }
  } else {
    let v = Infinity;
    for (let i = start; i < end; i++) {
      if (lows[i]! <= v) {
        v = lows[i]!;
        bestI = i;
      }
    }
  }
  const periodStartMs = periodStarts[bestI] ?? clip.periodStartMs;
  const next = { ...clip, periodStartMs, message: "" };
  next.message = formatClipMessage(next);
  return next;
}

export function formatClipMessage(clip: ClipReason): string {
  const clock = formatClock(clip.periodStartMs);
  const sigma = clip.sigma.toFixed(1);
  return `clipped ${sigma}σ wick at ${clock}, tap to include`;
}

function formatClock(ms: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function createPriceMapping(pane: Rect, range: PriceRange): Omit<PriceMapping, "clip"> {
  const span = range.max - range.min || 1;
  return {
    yAtPrice: (price: number) => pane.y + ((range.max - price) / span) * pane.height,
    priceAtY: (y: number) => range.max - ((y - pane.y) / pane.height) * span,
    range,
  };
}

function padRange(range: PriceRange, pad = 0.04): PriceRange {
  const span = range.max - range.min || 1;
  const extra = span * pad;
  return { min: range.min - extra, max: range.max + extra };
}

function medianMad(values: number[]): { median: number; mad: number } {
  if (values.length === 0) return { median: 0, mad: 0 };
  const sorted = values.slice().sort((a, b) => a - b);
  const median = quantile(sorted, 0.5);
  const devs = sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b);
  const mad = quantile(devs, 0.5);
  return { median, mad };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! * (hi - pos) + sorted[hi]! * (pos - lo);
}
