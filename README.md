# Lumen

A **zero-dependency** TypeScript charting core with a Canvas 2D adapter. History plus ~1 Hz live ticks, reconnect hygiene you can *see*, and two features TradingView still handles poorly: a **pedigree overlay** and **explainable auto-scale**.

No Lightweight Charts. No uPlot. No ECharts. No React. The math lives in `packages/core` so a later Flutter `CustomPainter` can consume the same draw commands.

Session log (important asks only): [`docs/ai-transcript.md`](docs/ai-transcript.md).

## Live demo

**Public app:** https://lumen-chart.apps.grok.bot  

Anyone with the link can open it. Unsigned visitors see synthetic candles. Signed-in Cursor viewers can get real Twelve Data through the same-origin proxy (`apps/demo/server.mjs` / hosted `/api/*`). Anonymous traffic never calls the vendor. The browser talks only to `/api/status`, `/api/td/time_series`, `/api/td/price`, and `/api/quotes`. The vendor key stays on the server (Apps → App Secrets), never in this repo.

**GitHub Pages (synthetic-only):** https://sush0677.github.io/lumen-chart/

Static build of `apps/demo`. Synthetic **1 Hz** ticks, pedigree overlay, scramble harness, and explainable scale. No `TWELVE_DATA_API_KEY` in the client, this repo, or the Pages deploy. Pages cannot hold a vendor secret; do not add one to the Pages workflow. Do not treat the Pages URL as the live vendor demo.

**Demo video:** [docs/media/lumen-demo.mp4](docs/media/lumen-demo.mp4)

## 30-second embed

```html
<div id="chart" style="height:480px"></div>
<script type="module">
  import { createChart } from "./packages/render-canvas/src/index.ts";
  const chart = createChart(document.getElementById("chart"));
  chart.setSeries({ id: "price", type: "candlestick" });
  chart.setHistory(bars);
  chart.pushUpdate({ tsMs: Date.now(), price: 101.2, size: 10 });
  chart.setTimeframe("5m");
  chart.resize();
  chart.destroy(); // required
</script>
```

IIFE (after `npm run build:iife -w @lumen-chart/demo`):

```html
<script src="./packages/render-canvas/dist/lumen-chart.iife.js"></script>
<script>
  const chart = Lumen.createChart(document.getElementById("chart"));
</script>
```

## Public API

| Method | What it does |
|---|---|
| `createChart(el, options)` | Mount canvas, ResizeObserver, pointer/touch, rAF coalesce |
| `setSeries(spec)` | `candlestick` / `volume` / `ema` |
| `setHistory(bars)` | Snapshot. Replaces the store. Inserts gap placeholders |
| `pushUpdate(tick \| bar)` | Live mutate. Duplicate / late / next-bucket rules below |
| `setTimeframe("1m"\|"5m"\|"15m"\|"1h"\|"4h"\|"1d")` | Aggregate from the canonical store |
| `setPriceScaleMode("robust"\|"fit-all"\|"fit-body"\|"locked")` | Explainable scale |
| `setGapMode("logical"\|"true-time")` | Logical index (default) or real-time holes |
| `resize()` | Also hooked to ResizeObserver |
| `beginReconnect` / `mergeSnapshot` | Untrusted band, then snapshot-wins reconcile |
| `includeClipped()` | Tap the clip chip: keep that wick in frame |
| `destroy()` | Drops every listener, rAF, timer, observer. **Tested.** |

`packages/core` has **no** `document`, `window`, or canvas. Node tests run the engine and the draw-command list without a browser.

## Ingest rules

Bars are keyed by `periodStartMs`. The forming bar is the last key for the active timeframe.

| Event | Rule |
|---|---|
| Tick in current bucket | Mutate OHLC, add volume, pedigree `live` |
| Tick in next bucket | Seal previous, append new forming bar |
| Tick older than now, inside 5s reorder window, **earlier bar** | Apply, `lateCount++`, pedigree `repaired` |
| Tick older than window, earlier bar | Drop, `droppedLate++` |
| Duplicate (`ts + price + size` hash) | Drop, `dupCount++` |
| Same ts, different value | Live last-write-wins; **snapshot wins** on merge → `reconciled` |
| Missing bucket in history | Gap placeholder (thin break, not a zero candle) |
| Reconnect | Untrusted band until `mergeSnapshot`; overlap marked `reconciled` |
| Timeframe switch | Aggregate in core. Demo re-fetches only when talking to Twelve Data |

Multiple ticks in one frame coalesce to **one** `requestAnimationFrame` paint.

## Why the two features

**Pedigree overlay.** Every feed lies a little: duplicates, late prints, reconnect holes. TradingView hides that. Lumen stores provenance on every bar (`historical | live | reconciled | gap | repaired`) and paints it. Hover reads like `47 ticks, 2 duplicates dropped, 1 late tick resequenced`. After a reconnect, a translucent band marks the untrusted window until snapshot merge finishes. The scramble buttons in the demo (drop / duplicate / delay / gap / reconnect) are how you grade this without waiting for a real outage.

**Explainable auto-scale.** Auto-scale *should* clip a wild wick — otherwise one print ruins the pane — but you deserve to know. Robust mode clips around a 4σ typical-price band, draws a tick on the scale, and a one-line reason: `clipped 4.2σ wick at 14:32, tap to include`. Modes: `fit-all`, `fit-body` (ignore wicks), `robust`, `locked`.

## What we refused

- Drawing tools, alerts, watchlists, DOM/order book
- Indicator kitchen sink (EMA + volume only, to prove series composition)
- Multi-symbol compare / second price scale
- WebGL (Canvas 2D maps to Flutter `CustomPainter`; WebGL does not)
- React / Vue / Angular wrappers
- Weekend-skip as the **only** time mode (logical index is default; true-time gaps are a toggle)
- Wrapping Lightweight Charts, uPlot, or ECharts
- Putting the vendor API key in the client bundle

## How to run the demo

### Local, real Twelve Data

```bash
git clone https://github.com/sush0677/lumen-chart.git
cd lumen-chart
cp .env.example .env
# put TWELVE_DATA_API_KEY in .env — never commit it, never prefix VITE_
npm install
npm test
npm run demo
```

Open http://localhost:5173

The Vite server proxy reads `TWELVE_DATA_API_KEY` and injects it into Twelve Data REST (`/api/td/time_series`) and WebSocket (`/api/quotes`). The browser never sees the key.

Without a key the demo still runs: synthetic 1 Hz ticks, labeled as such. GitHub Pages is that same synthetic feed.

### Hosted, real Twelve Data (Cursor / Node)

GitHub Pages cannot bind the secret. Use the tiny Node host:

```bash
npm run build    # packages + apps/demo/dist (base /)
npm start        # serves dist + proxy on PORT (default 4173)
```

Bind **`TWELVE_DATA_API_KEY`** on the host (Cursor: [Apps → App Secrets](https://cursor.com/dashboard/apps/security/secrets)). Never put the value in git, `VITE_*`, chat, or the Pages workflow. Local `npm start` / `npm run demo` read `.env` at process start — restart after you change it. A Cursor-bound secret is injected by the host; add it in the dashboard, never in this repo.

The client probes `/api/status`. `hasKey` is true only for a **signed-in Cursor viewer** when the secret is bound: that viewer gets vendor history + quotes and will **not** paint synthetic candles (a vendor error clears the chart and shows `error`, not fake bars). Anonymous visitors get synthetic candles with no status banner; `/api/td/time_series` and `/api/quotes` return 401 and never call Twelve Data.

```bash
npm run demo:build          # static apps/demo/dist
npm run assert:static-demo  # fail if a vendor key/host leaked into dist
```

Pages CI sets `LUMEN_BASE=/lumen-chart/` and an empty `TWELVE_DATA_API_KEY`.

```bash
npm run assert:no-dom   # core stays portable
npm run typecheck
npm run build
npm run build:iife -w @lumen-chart/demo
```

### `destroy()` test

`tests/destroy.test.ts` and `tests/canvas-destroy.test.ts` assert:

- `ChartEngine.destroy()` clears stores and throws on further use
- `HostRegistry.destroy()` removes listeners, intervals, observers (`handles === 0`)
- `createChart(el).destroy()` reports `listenerCount() === 0`

The demo **destroy() + remount** button prints the handle count before and after.

## Data hygiene (honest limits)

- Series live in the store. The canvas is a view. No `data-*` blobs.
- `.env` is gitignored. Only `TWELVE_DATA_API_KEY` is used. Never `VITE_TWELVE_DATA_API_KEY`.
- A **client-side key cannot be fully protected.** Anyone who can intercept the browser can see whatever the page is allowed to send. The proxy keeps the Twelve Data key off the JS bundle and off WebSocket URLs in DevTools.
- GitHub Pages is synthetic-only. `vite build` does not inline the key. `.github/workflows/pages.yml` forces an empty `TWELVE_DATA_API_KEY`. Do not add that secret to the Pages job. Do not enable a Twelve Data proxy on Pages.
- Hosted live demo: bind `TWELVE_DATA_API_KEY` in the Cursor dashboard (or the Node host env). Do not paste the value into chat, issues, or the repo. Only signed-in Cursor viewers trigger vendor calls; the public URL still works unsigned (synthetic).
- GitHub Actions unit tests do **not** need the secret. If you add a live smoke job later, set `TWELVE_DATA_API_KEY` as a repository secret — not on Pages.

## Layout

```
packages/core/           pure TypeScript engine
packages/render-canvas/  Canvas 2D, pointer/touch, rAF, destroy()
apps/demo/               vanilla HTML + TS; Vite plugin + Node host (`server.mjs`)
tests/                   Node tests (ingest, dupes, reorder, reconnect, scale)
```

MIT. Copyright 2026 sushant patil.
