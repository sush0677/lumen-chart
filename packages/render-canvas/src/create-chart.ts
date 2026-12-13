import {
  createEngine,
  type Bar,
  type ChartOptions,
  type ChartEngine,
  type EngineSnapshot,
  type GapMode,
  type PriceScaleMode,
  type SeriesSpec,
  type Timeframe,
  type Update,
} from "@lumen-chart/core";
import { HostRegistry } from "./host.ts";
import { bindInput } from "./input.ts";
import { paint } from "./renderer.ts";

export interface LumenChart {
  setSeries(spec: SeriesSpec | SeriesSpec[]): void;
  setHistory(bars: readonly Bar[], timeframe?: Timeframe): void;
  pushUpdate(update: Update): void;
  setTimeframe(tf: Timeframe): void;
  resize(): void;
  setPriceScaleMode(mode: PriceScaleMode): void;
  setGapMode(mode: GapMode): void;
  setTheme(theme: "dark" | "light"): void;
  includeClipped(): void;
  beginReconnect(fromMs?: number): void;
  mergeSnapshot(bars: readonly Bar[], timeframe?: Timeframe): void;
  resetView(): void;
  snapshot(): EngineSnapshot;
  engine: ChartEngine;
  /** Listener/timer/observer handles still held. Tests assert 0 after destroy(). */
  listenerCount(): number;
  destroy(): void;
}

export function createChart(container: HTMLElement, options: ChartOptions = {}): LumenChart {
  if (typeof container === "undefined" || !container) {
    throw new Error("createChart(container) needs a DOM element");
  }

  const host = new HostRegistry();
  const engine = createEngine(options);

  const canvas = container.ownerDocument.createElement("canvas");
  canvas.setAttribute("data-lumen", "chart");
  canvas.style.display = "block";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.cursor = "crosshair";
  container.appendChild(canvas);
  host.add(() => {
    canvas.remove();
  });

  let rafId = 0;
  let dirty = true;
  let running = true;

  const schedule = (): void => {
    dirty = true;
  };

  const loop = (): void => {
    if (!running) return;
    rafId = requestAnimationFrame(loop);
    if (!dirty) return;
    dirty = false;
    const dpr = container.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const rect = container.getBoundingClientRect();
    const cssW = Math.max(1, rect.width || container.clientWidth || 800);
    const cssH = Math.max(1, rect.height || container.clientHeight || 480);
    const pxW = Math.floor(cssW * dpr);
    const pxH = Math.floor(cssH * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
      engine.resize(cssW, cssH);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    paint(ctx, engine.getDrawCommands(), dpr);
  };

  rafId = requestAnimationFrame(loop);
  host.add(() => {
    running = false;
    cancelAnimationFrame(rafId);
  });

  const resize = (): void => {
    engine.resize(
      Math.max(1, container.clientWidth || container.getBoundingClientRect().width),
      Math.max(1, container.clientHeight || container.getBoundingClientRect().height),
    );
    schedule();
  };

  const View = container.ownerDocument.defaultView;
  if (View && "ResizeObserver" in View) {
    const ro = new View.ResizeObserver(() => resize());
    ro.observe(container);
    host.observer(ro);
  } else if (View) {
    host.on(View, "resize", resize);
  }

  bindInput(canvas, engine, host, schedule);
  resize();

  const api: LumenChart = {
    engine,
    setSeries(spec) {
      engine.setSeries(spec);
      schedule();
    },
    setHistory(bars, timeframe) {
      engine.setHistory(bars, timeframe);
      schedule();
    },
    pushUpdate(update) {
      engine.pushUpdate(update);
      schedule();
    },
    setTimeframe(tf) {
      engine.setTimeframe(tf);
      schedule();
    },
    resize,
    setPriceScaleMode(mode) {
      engine.setPriceScaleMode(mode);
      schedule();
    },
    setGapMode(mode) {
      engine.setGapMode(mode);
      schedule();
    },
    setTheme(theme) {
      engine.setTheme(theme);
      schedule();
    },
    includeClipped() {
      engine.includeClipped();
      schedule();
    },
    beginReconnect(fromMs) {
      engine.beginReconnect(fromMs);
      schedule();
    },
    mergeSnapshot(bars, timeframe) {
      engine.mergeSnapshot(bars, timeframe);
      schedule();
    },
    resetView() {
      engine.resetView();
      schedule();
    },
    snapshot: () => engine.snapshot(),
    listenerCount: () => host.handles,
    destroy() {
      host.destroy();
      engine.destroy();
    },
  };

  return api;
}
