# Lumen v1 — rejected in code

See the project decision log. Summary of what the implementation refused:

- No wrapping Lightweight Charts / uPlot / ECharts
- No WebGL, no React/Vue/Angular
- No `VITE_` prefix on `TWELVE_DATA_API_KEY`
- No Origin private repo
- Reorder window does not drop prints inside the forming bar
- GitHub Pages is not a safe place for a vendor API key. The public Pages
  site is a **synthetic 1 Hz** static build only. Live Twelve Data stays on
  the local Vite proxy (`npm run demo`). `TWELVE_DATA_API_KEY` is never
  passed to `vite build` or the Pages workflow.

The longer write-up lives with the product plan.
