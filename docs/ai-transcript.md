# Lumen — curated session transcript

This is the **important** portion of the Cursor session that hosted the public live demo and the follow-up fixes. Platform pings, CI emails, repeated “the app is live” notices, and other noise are omitted. No API keys appear here.

**Repo:** https://github.com/sush0677/lumen-chart  
**Live demo:** https://lumen-chart.apps.grok.bot  
**GitHub Pages (synthetic only):** https://sush0677.github.io/lumen-chart/

---

## Product (already on `main` before this session)

Build **Lumen**: a zero-dependency TypeScript charting core, Canvas adapter, and vanilla demo. History plus live ticks, portable math for a later Flutter port, pedigree overlay, and explainable auto-scale. No Lightweight Charts / uPlot / ECharts. Vendor keys never go in git or in `VITE_*` client env.

---

## 1. Public live demo with real Twelve Data

**Ask:** Publish a **public** live Lumen demo others can open with **real Twelve Data candles**. Include the same-origin proxy. Bind `TWELVE_DATA_API_KEY` as a **server** secret. Never put the key in git, Vite client env, or GitHub Pages. Pages stays synthetic. The shareable live link is the Cursor app URL.

**What shipped**

- Node host `apps/demo/server.mjs` plus hosted `/api/status`, `/api/td/time_series`, `/api/td/price`.
- Browser talks only to those same-origin routes (and `/api/quotes` when WebSocket is available).
- `TWELVE_DATA_API_KEY` is bound in Apps → App Secrets. The client bundle has no vendor host and no key.
- Signed-in Cursor viewers can receive vendor candles. Anonymous visitors get synthetic candles; vendor routes return 401 and **do not** call Twelve Data.
- Live URL: https://lumen-chart.apps.grok.bot (public; anyone with the link can open it).

---

## 2. Remove the leftover status banner

**Ask:** The chart showed “Static demo (GitHub Pages / no proxy): synthetic 1 Hz…”. That message is not required. Remove it.

**What shipped**

- `#feed-note` stays hidden unless there is a real error, scramble, or remount note.
- Live and synthetic loads no longer explain Pages vs proxy in the status row.

---

## 3. Is Twelve Data connected?

**Ask:** Test whether the API is connected and working.

**What we measured**

- Twelve Data itself answers AAPL (demo path): last cash close about **338.45**.
- Local Node proxy with a key: `/api/status` live, `/api/td/time_series` 200 with candles.
- This VM has no production secret. The **bound** key lives only on the published host.
- Unsigned hit to the live app: `/api/status` is `{ hasKey: false, signedIn: false, live: false }`. `/api/td/time_series` is **401** `sign in required`. No request goes to `api.twelvedata.com`.

---

## 4. Changing the symbol must change the chart

**Ask:** If we change the symbol, the chart does not change.

**Cause:** Synthetic bars used the same wave for every ticker (fixed seed). Unsigned visitors (including the public URL) always took that path.

**What shipped**

- `hashSymbol` seeds a distinct series per ticker.
- The input applies on Enter, blur, and a short debounce.
- AAPL / MSFT / TSLA / NVDA now draw different prices and shapes on synthetic. Signed-in vendor loads still fetch that symbol from Twelve Data.

---

## 5. Full feature pass

**Ask:** Test all of the features in the app.

**Synthetic demo (local):** load, symbol, timeframes, hover pedigree, pan/zoom/reset, robust clip-chip, scale modes, light/dark, true-time gaps, scramble, destroy/remount — all worked.

**Vendor path (local host with a key):** AAPL close **338.45** (real last print). A demo-only key rejects MSFT with HTTP 401.

**Public URL:** still synthetic for unsigned visitors (AAPL ~582, MSFT ~113 after the symbol fix). No GitHub Pages banner.

---

## 6. Twelve Data account shows no API calls

**Ask:** On https://twelvedata.com/account there are no API calls. Are we actually calling the API? Check the web.

**What we measured in a browser on https://lumen-chart.apps.grok.bot**

- Network: only `GET /api/status` → `hasKey: false`, `signedIn: false`, `live: false`.
- **No** `/api/td/time_series`, **no** `api.twelvedata.com`.
- Chart close **582.70** (synthetic), not real AAPL **~338**.
- https://twelvedata.com/account redirects to sign-in from this machine, so usage numbers cannot be read here. The live app’s own network log already shows the vendor is never reached for unsigned traffic.

The public URL does not spend the bound key unless the app sees a signed-in Cursor viewer.

---

## 7. Leftover UI bugs from the feature pass

**Ask:** Fix them.

**What shipped**

- A failed vendor load (wrong symbol / rejected key) **clears** the previous ticker instead of leaving old candles.
- Size-0 quote polls update the last bar; they no longer open a **V 0** ghost candle.
- The **Pedigree** heading is fully visible on a ~390px layout.

---

## How to run (short)

```bash
git clone https://github.com/sush0677/lumen-chart.git
cd lumen-chart
npm install
npm test
npm run demo          # Vite, http://localhost:5173
# or
npm run build && npm start   # Node host, http://localhost:4173
```

Put `TWELVE_DATA_API_KEY` in a gitignored `.env` for local live data. Never commit it. Never prefix `VITE_`.
