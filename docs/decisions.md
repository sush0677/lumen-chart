# Lumen v1 — rejected in code

See the project decision log. Summary of what the implementation refused:

- No wrapping Lightweight Charts / uPlot / ECharts
- No WebGL, no React/Vue/Angular
- No `VITE_` prefix on `TWELVE_DATA_API_KEY`
- No Origin private repo
- Reorder window does not drop prints inside the forming bar
- GitHub Pages is not a safe place for a vendor API key. The public Pages
  site is a **synthetic 1 Hz** static build only and stays that way.
  Live Twelve Data is a same-origin Node/Vite proxy that reads
  `TWELVE_DATA_API_KEY` from the environment (`npm run demo` locally, or
  `npm start` / Cursor publish-app with the secret bound). Vendor routes
  require a signed-in Cursor viewer (`getIdentity`); anonymous traffic
  stays synthetic and never reaches Twelve Data. The client probes
  `/api/status` at runtime; it never gets a `VITE_` key. When the proxy
  reports a key for that viewer, the demo does **not** fall back to fake
  candles. `TWELVE_DATA_API_KEY` is never passed to `vite build` or the
  Pages workflow.

The longer write-up lives with the product plan.
