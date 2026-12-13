import { pointInRect } from "./layout.ts";
import type { Layout } from "./types.ts";
import type { SeriesStore } from "./store.ts";
import type { TimeMapping } from "./time-scale.ts";
import type { PriceMapping } from "./price-scale.ts";
import type { HitTestResult } from "./types.ts";

export function hitTest(args: {
  x: number;
  y: number;
  layout: Layout;
  store: SeriesStore;
  time: TimeMapping;
  price: PriceMapping;
}): HitTestResult {
  const { x, y, layout, store, time, price } = args;
  const inPriceAxis = pointInRect(x, y, layout.priceAxis);
  const inVolumePane = pointInRect(x, y, layout.volumePane);
  const inPlot =
    pointInRect(x, y, layout.pricePane) || inVolumePane || inPriceAxis;

  let barIndex: number | null = null;
  let bar = null;
  if (inPlot && store.length > 0) {
    const idx = Math.round(time.indexAtX(x));
    if (idx >= 0 && idx < store.length) {
      barIndex = idx;
      bar = store.get(idx);
    }
  }

  const priceValue =
    pointInRect(x, y, layout.pricePane) || inPriceAxis ? price.priceAtY(y) : null;

  return { barIndex, bar, price: priceValue, inPriceAxis, inVolumePane };
}
