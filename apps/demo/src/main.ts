import {
  createChart,
  TIMEFRAMES,
  type LumenChart,
  type PriceScaleMode,
  type Timeframe,
} from "@lumen-chart/canvas";
import { scrambleTicks, type ScrambleKind } from "./data/scramble.ts";
import { hashSymbol, synthBars, synthTick } from "./data/synthetic.ts";
import {
  createTwelveDataHistory,
  createTwelveDataTicks,
  probeProxy,
} from "./data/twelve-data.ts";

const TIMEFRAME_LABELS: Timeframe[] = [...TIMEFRAMES];
const SCALE_MODES: PriceScaleMode[] = ["robust", "fit-all", "fit-body", "locked"];

let chart: LumenChart | null = null;
let stopTicks: (() => void) | null = null;
let synthTimer: ReturnType<typeof setInterval> | null = null;
let currentTf: Timeframe = "5m";
let currentSymbol = "AAPL";
let usingLive = false;
let feedError = false;
let loadGen = 0;
let symbolDebounce: ReturnType<typeof setTimeout> | null = null;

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
  const text = stickyNote ? `${stickyNote} · ${msg}` : msg;
  feedNote.textContent = text;
  feedNote.classList.toggle("hidden", !text);
}

function paintStatus(): void {
  if (!chart) return;
  const snap = chart.snapshot();
  if (!feedError) setConn(snap.connection);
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

function applySymbolInput(raw: string): string {
  const next = (raw.trim() || "AAPL").toUpperCase();
  symbolInput.value = next;
  return next;
}

async function loadSymbol(symbol: string, tf: Timeframe): Promise<void> {
  const gen = ++loadGen;
  currentSymbol = applySymbolInput(symbol);
  currentTf = tf;
  stopFeed();
  if (!chart) chart = mountChart();
  setConn("reconnecting");

  feedError = false;
  const probe = await probeProxy();
  if (gen !== loadGen) return;
  if (probe.hasKey) {
    usingLive = true;
    setFeedNote("");
    try {
      const bars = await createTwelveDataHistory().load(currentSymbol, tf);
      if (gen !== loadGen) return;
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
      if (gen !== loadGen) return;
      showVendorError(err);
      return;
    }
  }

  usingLive = false;
  setFeedNote("");
  // Keep 1m as canonical for intraday so timeframe switches aggregate in core.
  const canonical: Timeframe = tf === "1d" || tf === "4h" ? tf : "1m";
  const bars = synthBars(canonical === "1m" ? 2400 : 720, canonical, hashSymbol(currentSymbol));
  if (gen !== loadGen) return;
  chart.setHistory(bars, canonical);
  chart.setTimeframe(tf);
  startSynthetic();
  paintStatus();
}

function showVendorError(err: unknown): void {
  feedError = true;
  stopFeed();
  chart?.setHistory([], currentTf);
  ohlcEl.textContent = "OHLC —";
  hoverEl.textContent = "Pedigree — hover a candle";
  clipEl.classList.add("hidden");
  clipEl.textContent = "";
  setFeedNote(
    `Twelve Data failed (${String(err)}). No synthetic candles while a vendor key is bound.`,
  );
  setConn("error");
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

function requestSymbol(raw: string): void {
  if (symbolDebounce) {
    clearTimeout(symbolDebounce);
    symbolDebounce = null;
  }
  void loadSymbol(raw, currentTf);
}

symbolInput.addEventListener("change", () => {
  requestSymbol(symbolInput.value);
});
symbolInput.addEventListener("input", () => {
  if (symbolDebounce) clearTimeout(symbolDebounce);
  symbolDebounce = setTimeout(() => {
    symbolDebounce = null;
    void loadSymbol(symbolInput.value, currentTf);
  }, 400);
});
symbolInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    requestSymbol(symbolInput.value);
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
      if (usingLive) {
        void (async () => {
          try {
            const bars = await createTwelveDataHistory().load(currentSymbol, currentTf);
            live.mergeSnapshot(bars, currentTf);
            feedError = false;
            setConn("live");
            paintStatus();
          } catch (err) {
            feedError = true;
            setFeedNote(
              `Reconnect snapshot failed (${String(err)}). Not filling with fake candles.`,
            );
            setConn("error");
          }
        })();
        return;
      }
      window.setTimeout(() => {
        const native = live.engine.ingest.canonicalTimeframe;
        live.mergeSnapshot(synthBars(80, native, hashSymbol(currentSymbol)), native);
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
