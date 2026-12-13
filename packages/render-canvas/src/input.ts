import type { ChartEngine } from "@lumen-chart/core";
import type { HostRegistry } from "./host.ts";

export interface InputHandle {
  /** True while a long-press crosshair is locked (touch). */
  crosshairLocked: boolean;
}

/**
 * Pointer + touch:
 *  - one-finger pan
 *  - pinch zoom
 *  - wheel zoom
 *  - y-axis drag zooms price
 *  - long-press crosshair that does not fight scroll (touch-action is none on canvas)
 *  - double-tap / double-click reset
 */
export function bindInput(
  canvas: HTMLCanvasElement,
  engine: ChartEngine,
  host: HostRegistry,
  onChange: () => void,
): InputHandle {
  const handle: InputHandle = { crosshairLocked: false };
  let pointerId: number | null = null;
  let lastX = 0;
  let lastY = 0;
  let draggingPrice = false;
  let panning = false;
  let lastTap = 0;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let pinchDist = 0;

  const clearLongPress = (): void => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  host.on(canvas, "pointerdown", (ev: Event) => {
    const e = ev as PointerEvent;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 2) {
      clearLongPress();
      pinchDist = distance(pointers);
      panning = false;
      return;
    }
    pointerId = e.pointerId;
    lastX = e.offsetX;
    lastY = e.offsetY;
    draggingPrice = engine.pointInPriceAxis(e.offsetX, e.offsetY);
    panning = !draggingPrice;
    const now = Date.now();
    if (now - lastTap < 280) {
      engine.resetView();
      onChange();
      lastTap = 0;
      return;
    }
    lastTap = now;
    if (e.pointerType === "touch") {
      longPressTimer = setTimeout(() => {
        handle.crosshairLocked = true;
        engine.setCrosshair(lastX, lastY);
        onChange();
      }, 420);
    } else {
      engine.setCrosshair(e.offsetX, e.offsetY);
      onChange();
    }
  });

  host.on(canvas, "pointermove", (ev: Event) => {
    const e = ev as PointerEvent;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    if (pointers.size === 2) {
      const d = distance(pointers);
      if (pinchDist > 0) {
        const factor = d / pinchDist;
        const xs = [...pointers.values()];
        const midX = (xs[0]!.x + xs[1]!.x) / 2;
        engine.zoom(factor, midX);
        onChange();
      }
      pinchDist = d;
      return;
    }
    if (pointerId !== e.pointerId && pointerId !== null) return;
    const dx = e.offsetX - lastX;
    const dy = e.offsetY - lastY;
    if (Math.hypot(dx, dy) > 6) clearLongPress();
    if (handle.crosshairLocked) {
      engine.setCrosshair(e.offsetX, e.offsetY);
      onChange();
      lastX = e.offsetX;
      lastY = e.offsetY;
      return;
    }
    if (draggingPrice && pointerId !== null) {
      const factor = dy > 0 ? 1.02 : 0.98;
      engine.zoomPrice(factor, lastY);
      onChange();
    } else if (panning && pointerId !== null) {
      engine.pan(dx);
      onChange();
    } else if (e.pointerType !== "touch") {
      engine.setCrosshair(e.offsetX, e.offsetY);
      onChange();
    }
    lastX = e.offsetX;
    lastY = e.offsetY;
  });

  const endPointer = (ev: Event): void => {
    const e = ev as PointerEvent;
    pointers.delete(e.pointerId);
    clearLongPress();
    if (pointerId === e.pointerId) {
      pointerId = null;
      draggingPrice = false;
      panning = false;
      if (!handle.crosshairLocked && e.pointerType === "touch") {
        engine.setCrosshair(null, null);
        onChange();
      }
    }
    if (pointers.size < 2) pinchDist = 0;
  };

  host.on(canvas, "pointerup", endPointer);
  host.on(canvas, "pointercancel", endPointer);
  host.on(canvas, "pointerleave", (ev: Event) => {
    const e = ev as PointerEvent;
    if (e.pointerType !== "touch" && !handle.crosshairLocked) {
      engine.setCrosshair(null, null);
      onChange();
    }
  });

  host.on(canvas, "wheel", (ev: Event) => {
    const e = ev as WheelEvent;
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    engine.zoom(factor, e.offsetX);
    onChange();
  }, { passive: false });

  host.on(canvas, "dblclick", () => {
    engine.resetView();
    handle.crosshairLocked = false;
    onChange();
  });

  host.on(canvas, "keydown", (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.key === "ArrowLeft") {
      engine.pan(40);
      onChange();
    } else if (e.key === "ArrowRight") {
      engine.pan(-40);
      onChange();
    } else if (e.key === "Escape") {
      handle.crosshairLocked = false;
      engine.setCrosshair(null, null);
      onChange();
    }
  });

  canvas.tabIndex = 0;
  canvas.style.touchAction = "none";
  canvas.style.outline = "none";

  return handle;
}

function distance(pointers: Map<number, { x: number; y: number }>): number {
  const pts = [...pointers.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
}
