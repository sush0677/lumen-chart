import { clampSpacing, scrollToLatest, type TimeScaleState } from "./time-scale.ts";

export interface Viewport {
  time: TimeScaleState;
  /** When true, follow the latest bar. Disabled on user pan. */
  follow: boolean;
}

export function defaultViewport(time: TimeScaleState): Viewport {
  return { time, follow: true };
}

export function panTime(vp: Viewport, deltaBars: number): Viewport {
  return {
    follow: false,
    time: { ...vp.time, scrollOffset: vp.time.scrollOffset + deltaBars },
  };
}

export function zoomTime(vp: Viewport, factor: number, anchorIndex: number): Viewport {
  const prev = vp.time.barSpacing;
  const next = clampSpacing(prev * factor);
  if (next === prev) return vp;
  const ratio = next / prev;
  // Keep the anchor index under the same x by adjusting scrollOffset.
  const scrollOffset = anchorIndex - (anchorIndex - vp.time.scrollOffset) * (prev / next);
  void ratio;
  return {
    follow: vp.follow,
    time: { ...vp.time, barSpacing: next, scrollOffset },
  };
}

export function resetTime(vp: Viewport, barCount: number, paneWidth: number): Viewport {
  const time = { ...vp.time, barSpacing: 8 };
  time.scrollOffset = scrollToLatest(barCount, time, paneWidth);
  return { time, follow: true };
}

export function maybeFollow(vp: Viewport, barCount: number, paneWidth: number): Viewport {
  if (!vp.follow) return vp;
  return {
    ...vp,
    time: { ...vp.time, scrollOffset: scrollToLatest(barCount, vp.time, paneWidth) },
  };
}
