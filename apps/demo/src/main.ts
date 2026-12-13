import {
  createChart,
  TIMEFRAMES,
  type LumenChart,
  type PriceScaleMode,
  type Timeframe,
} from "@lumen-chart/canvas";
import { scrambleTicks, type ScrambleKind } from "./data/scramble.ts";
import { synthBars, synthTick } from "./data/synthetic.ts";

const TIMEFRAME_LABELS: Timeframe[] = [...TIMEFRAMES];
const SCALE_MODES: PriceScaleMode[] = ["robust", "fit-all", "fit-body", "locked"];

let chart: LumenChart | null = null;
let stopTicks: (() => void) | null = null;
let synthTimer: ReturnType<typeof setInterval> | null = null;
let currentTf: Timeframe = "5m";
let currentSymbol = "AAPL";
let usingLive = false;

const host = document.querySelector<HTMLElement>("#chart")!;
const connEl = document.querySelector("#conn")!;
const feedNote = document.querySelector("#feed-note")!;
const clipEl = document.querySelector("#clip")!;
const hoverEl = document.querySelector("#hover")!;
const ohlcEl = document.querySelector("#ohlc")!;
const tfWrap = document.querySelector("#timeframes")!;
const scaleWrap = document.querySelector("#scales")!;
const symbolInput = document.querySelector<HTMLInputElement>("#symbol")!;
const themeBtn = document.querySelector("#theme")!;
const gapToggle = document.querySelector<HTMLInputElement>("#gap-mode")!;

function mountChart(): LumenChart {
  host.replaceChildren();
  const next = createChart(host, {
    timeScale: { barSpacing: 8, rightOffset: 12, gapMode: "logical" },
    priceScale: { mode: "robust" },
  });
  return next;
}

function setConn(state: string): void {
  connEl.textContent = state;
  connEl.className = `pill-state ${state}`;
}

let stickyNote: string | null = null;

function setFeedNote(msg: string): void {
  feedNote.textContent = stickyNote ? `${stickyNote} · ${msg}` : msg;
}

function paintStatus(): void {
  if (!chart) return;
  const snap = chart.snapshot();
  setConn(snap.connection);
  const bar = snap.hoverBar ?? snap.lastBar;
  if (bar) {
    ohlcEl.textContent = `O ${fmt(bar.open)}  H ${fmt(bar.high)}  L ${fmt(bar.low)}  C ${fmt(bar.close)}  V ${Math.round(bar.volume)}`;
  }
  hoverEl.textContent = snap.hoverText ?? "Pedigree — hover a candle";
  if (snap.clip) {
    clipEl.textContent = snap.clip.message;
    clipEl.classList.remove("hidden");
  } else {
    clipEl.classList.add("hidden");
  }
}

function fmt(n: number): string {
  return Math.abs(n) >= 1 ? n.toFixed(2) : n.toFixed(4);
}

function stopFeed(): void {
  stopTicks?.();
  stopTicks = null;
  if (synthTimer) {
    clearInterval(synthTimer);
    synthTimer = null;
  }
}

async function loadSymbol(symbol: string, tf: Timeframe): Promise<void> {
  currentSymbol = symbol.toUpperCase();
  currentTf = tf;
  stopFeed();
  if (!chart) chart = mountChart();
  setConn("reconnecting");

  // Compile-time: production/Pages builds force LUMEN_HAS_KEY false so this
  // branch is dropped. The local Vite proxy is the only Twelve Data path.
  if (import.meta.env.LUMEN_HAS_KEY) {
    usingLive = true;
    setFeedNote("Twelve Data via local proxy (browser never sees TWELVE_DATA_API_KEY).");
    try {
      const { createTwelveDataHistory, createTwelveDataTicks } = await import(
        "./data/twelve-data.ts"
      );
      const bars = await createTwelveDataHistory().load(currentSymbol, tf);
      chart.setHistory(bars, tf);
      chart.setTimeframe(tf);
      const ticks = scrambleTicks(createTwelveDataTicks());
      wireScramble(ticks);
      stopTicks = ticks.subscribe(currentSymbol, (tick) => {
        chart?.pushUpdate(tick);
        paintStatus();
      });
      setConn("live");
      paintStatus();
      return;
    } catch (err) {
      setFeedNote(`Twelve Data failed (${String(err)}). Falling back to synthetic.`);
    }
  } else {
    setFeedNote(
      import.meta.env.LUMEN_STATIC
        ? "Public demo: synthetic 1 Hz feed. No vendor API key on GitHub Pages."
        : "No TWELVE_DATA_API_KEY in the demo proxy. Synthetic 1 Hz feed — scramble still works.",
    );
  }

  usingLive = false;
  // Keep 1m as canonical for intraday so timeframe switches aggregate in core.
  const canonical: Timeframe = tf === "1d" || tf === "4h" ? tf : "1m";
  const bars = synthBars(canonical === "1m" ? 2400 : 720, canonical);
  chart.setHistory(bars, canonical);
  chart.setTimeframe(tf);
  startSynthetic();
  paintStatus();
}

function startSynthetic(): void {
  const ticks = scrambleTicks({
    subscribe(_symbol, onTick) {
      synthTimer = setInterval(() => {
        const last = chart?.snapshot().lastBar;
        if (!last) return;
        onTick(synthTick(last));
      }, 1000);
      return () => {
        if (synthTimer) clearInterval(synthTimer);
        synthTimer = null;
      };
    },
  });
  wireScramble(ticks);
  stopTicks = ticks.subscribe(currentSymbol, (tick) => {
    chart?.pushUpdate(tick);
    paintStatus();
  });
  setConn("live");
}

let scrambleApi: ReturnType<typeof scrambleTicks> | null = null;
function wireScramble(src: ReturnType<typeof scrambleTicks>): void {
  scrambleApi = src;
}

function renderPills(): void {
  tfWrap.replaceChildren();
  for (const tf of TIMEFRAME_LABELS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = tf;
    b.className = tf === currentTf ? "active" : "";
    b.addEventListener("click", () => {
      currentTf = tf;
      renderPills();
      void loadSymbol(currentSymbol, tf);
    });
    tfWrap.append(b);
  }
  scaleWrap.replaceChildren();
  for (const mode of SCALE_MODES) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = mode;
    b.dataset.mode = mode;
    b.addEventListener("click", () => {
      chart?.setPriceScaleMode(mode);
      scaleWrap.querySelectorAll("button").forEach((el) => {
        el.classList.toggle("active", el === b);
      });
      paintStatus();
    });
    if (mode === "robust") b.classList.add("active");
    scaleWrap.append(b);
  }
}

clipEl.addEventListener("click", () => {
  chart?.includeClipped();
  paintStatus();
});
clipEl.addEventListener("keydown", (e) => {
  if ((e as KeyboardEvent).key === "Enter") chart?.includeClipped();
});

symbolInput.addEventListener("change", () => {
  void loadSymbol(symbolInput.value.trim() || "AAPL", currentTf);
});
symbolInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    void loadSymbol(symbolInput.value.trim() || "AAPL", currentTf);
  }
});

themeBtn.addEventListener("click", () => {
  const light = document.documentElement.getAttribute("data-theme") !== "light";
  document.documentElement.setAttribute("data-theme", light ? "light" : "dark");
  themeBtn.textContent = light ? "Dark" : "Light";
  chart?.setTheme(light ? "light" : "dark");
});

gapToggle.addEventListener("change", () => {
  chart?.setGapMode(gapToggle.checked ? "true-time" : "logical");
});

document.querySelectorAll<HTMLButtonElement>("[data-scramble]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const kind = btn.dataset.scramble as ScrambleKind | "reconnect";
    if (kind === "reconnect") {
      const live = chart;
      if (!live) return;
      live.beginReconnect();
      setConn("reconnecting");
      window.setTimeout(() => {
        const native = live.engine.ingest.canonicalTimeframe;
        live.mergeSnapshot(synthBars(80, native), native);
        setConn("live");
        paintStatus();
      }, 700);
      return;
    }
    scrambleApi?.setMode(kind);
    setFeedNote(`Scramble: ${kind}${usingLive ? " on live ticks" : " on synthetic ticks"}`);
  });
});

document.querySelector("#remount")!.addEventListener("click", () => {
  const before = chart?.listenerCount() ?? -1;
  stopFeed();
  chart?.destroy();
  const after = chart?.listenerCount() ?? -1;
  stickyNote = `destroy() dropped host handles ${before} → ${after}. Remounted.`;
  chart = mountChart();
  setFeedNote("");
  void loadSymbol(currentSymbol, currentTf);
  window.setTimeout(() => {
    stickyNote = null;
  }, 8000);
});

window.addEventListener("mousemove", () => paintStatus());
window.setInterval(paintStatus, 250);

chart = mountChart();
renderPills();
void loadSymbol(currentSymbol, currentTf);
