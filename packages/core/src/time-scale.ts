import { timeframeMs } from "./timeframe.ts";
import type { GapMode, Rect, TimeScaleOptions, Timeframe } from "./types.ts";

export interface TimeScaleState {
  barSpacing: number;
  rightOffset: number;
  gapMode: GapMode;
  /** Leftmost logical index (can be fractional). */
  scrollOffset: number;
}

export function defaultTimeScale(): TimeScaleState {
  return { barSpacing: 8, rightOffset: 12, gapMode: "logical", scrollOffset: 0 };
}

export function applyTimeScaleOptions(
  state: TimeScaleState,
  options: Partial<TimeScaleOptions>,
): TimeScaleState {
  return {
    ...state,
    barSpacing: clampSpacing(options.barSpacing ?? state.barSpacing),
    rightOffset: options.rightOffset ?? state.rightOffset,
    gapMode: options.gapMode ?? state.gapMode,
  };
}

export function clampSpacing(spacing: number): number {
  return Math.min(64, Math.max(2, spacing));
}

export interface TimeMapping {
  /** Canvas x of logical index (index 0 = first bar in the store). */
  xAtIndex: (index: number) => number;
  indexAtX: (x: number) => number;
  /** Unix ms at a logical index, interpolating in true-time mode. */
  timeAtIndex: (index: number) => number | null;
}

export function createTimeMapping(args: {
  pane: Rect;
  barCount: number;
  periodStarts: readonly number[];
  tf: Timeframe;
  state: TimeScaleState;
}): TimeMapping {
  const { pane, barCount, periodStarts, tf, state } = args;
  const spacing = state.barSpacing;
  const rightPx = state.rightOffset * spacing;
  const innerWidth = Math.max(1, pane.width - rightPx);
  const first = state.scrollOffset;

  const xAtIndex = (index: number): number => {
    if (state.gapMode === "true-time" && periodStarts.length > 1) {
      return trueTimeX(index, periodStarts, tf, pane, first, spacing, rightPx);
    }
    return pane.x + (index - first) * spacing;
  };

  const indexAtX = (x: number): number => {
    if (state.gapMode === "true-time" && periodStarts.length > 1) {
      return trueTimeIndex(x, periodStarts, tf, pane, first, spacing, rightPx);
    }
    return first + (x - pane.x) / spacing;
  };

  const timeAtIndex = (index: number): number | null => {
    if (barCount === 0) return null;
    const i = Math.round(index);
    if (i >= 0 && i < periodStarts.length) return periodStarts[i]!;
    if (i < 0 && periodStarts[0] !== undefined) {
      return periodStarts[0]! + i * timeframeMs(tf);
    }
    const last = periodStarts[periodStarts.length - 1];
    if (last === undefined) return null;
    return last + (i - (periodStarts.length - 1)) * timeframeMs(tf);
  };

  void innerWidth;
  return { xAtIndex, indexAtX, timeAtIndex };
}

function trueTimeX(
  index: number,
  starts: readonly number[],
  tf: Timeframe,
  pane: Rect,
  first: number,
  spacing: number,
  rightPx: number,
): number {
  const step = timeframeMs(tf);
  const t0 = starts[0] ?? 0;
  const t =
    index >= 0 && index < starts.length
      ? starts[Math.max(0, Math.min(starts.length - 1, Math.round(index)))]!
      : t0 + index * step;
  const firstT =
    first >= 0 && first < starts.length
      ? lerpTime(starts, first)
      : t0 + first * step;
  const pxPerMs = spacing / step;
  const width = Math.max(1, pane.width - rightPx);
  void width;
  return pane.x + (t - firstT) * pxPerMs;
}

function trueTimeIndex(
  x: number,
  starts: readonly number[],
  tf: Timeframe,
  pane: Rect,
  first: number,
  spacing: number,
  rightPx: number,
): number {
  const step = timeframeMs(tf);
  const t0 = starts[0] ?? 0;
  const firstT =
    first >= 0 && first < starts.length
      ? lerpTime(starts, first)
      : t0 + first * step;
  const pxPerMs = spacing / step;
  const t = firstT + (x - pane.x) / pxPerMs;
  void rightPx;
  let lo = 0;
  let hi = starts.length - 1;
  if (t <= (starts[0] ?? t)) return 0;
  if (t >= (starts[hi] ?? t)) return hi + (t - (starts[hi] ?? t)) / step;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = starts[mid]!;
    if (v === t) return mid;
    if (v < t) lo = mid + 1;
    else hi = mid - 1;
  }
  const a = starts[hi]!;
  const b = starts[lo]!;
  if (b === a) return hi;
  return hi + (t - a) / (b - a);
}

function lerpTime(starts: readonly number[], index: number): number {
  const i = Math.floor(index);
  const f = index - i;
  const a = starts[i] ?? starts[0]!;
  const b = starts[i + 1] ?? a;
  return a + (b - a) * f;
}

export function visibleLogicalRange(
  paneWidth: number,
  state: TimeScaleState,
): { from: number; to: number } {
  const barsOnScreen = paneWidth / state.barSpacing;
  const from = state.scrollOffset;
  const to = from + barsOnScreen - state.rightOffset;
  return { from, to };
}

/** Keep the latest bar on the right with `rightOffset` whitespace. */
export function scrollToLatest(barCount: number, state: TimeScaleState, paneWidth: number): number {
  const barsOnScreen = paneWidth / state.barSpacing;
  return barCount - (barsOnScreen - state.rightOffset);
}
