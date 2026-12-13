import type { Layout, Rect } from "./types.ts";

export function layoutPanes(width: number, height: number): Layout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const axisW = Math.min(72, Math.max(48, w * 0.08));
  const timeH = Math.min(28, Math.max(22, h * 0.06));
  const innerW = w - axisW;
  const innerH = h - timeH;
  const volH = Math.max(36, innerH * 0.22);
  const priceH = innerH - volH;

  const chart: Rect = { x: 0, y: 0, width: w, height: h };
  const pricePane: Rect = { x: 0, y: 0, width: innerW, height: priceH };
  const volumePane: Rect = { x: 0, y: priceH, width: innerW, height: volH };
  const priceAxis: Rect = { x: innerW, y: 0, width: axisW, height: priceH };
  const timeAxis: Rect = { x: 0, y: innerH, width: innerW, height: timeH };
  const overlay: Rect = { x: 0, y: 0, width: innerW, height: innerH };
  return { chart, pricePane, volumePane, priceAxis, timeAxis, overlay };
}

export function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;
}
