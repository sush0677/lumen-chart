import { emptyPedigree, type Bar, type Tick, type Timeframe } from "@lumen-chart/core";

const INTERVAL: Record<Timeframe, string> = {
  "1m": "1min",
  "5m": "5min",
  "15m": "15min",
  "1h": "1h",
  "4h": "4h",
  "1d": "1day",
};

export interface HistorySource {
  load(symbol: string, tf: Timeframe): Promise<Bar[]>;
}

export interface TickSource {
  subscribe(symbol: string, onTick: (tick: Tick) => void): () => void;
}

interface TdValue {
  datetime: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume?: string;
}

interface TdResponse {
  status?: string;
  message?: string;
  values?: TdValue[];
}

function parseTdDatetime(datetime: string): number {
  if (datetime.length <= 10) return Date.parse(`${datetime}T00:00:00Z`);
  const iso = datetime.includes("T") ? datetime : datetime.replace(" ", "T");
  const stamped = /Z$|[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`;
  const ms = Date.parse(stamped);
  return Number.isFinite(ms) ? ms : Date.parse(datetime);
}

export type ProxyStatus = {
  reachable: boolean;
  hasKey: boolean;
  signedIn: boolean;
};

/** Runtime probe. GitHub Pages has no proxy → unreachable. Never reads a vendor key. */
export async function probeProxy(): Promise<ProxyStatus> {
  try {
    const res = await fetch("/api/status", { cache: "no-store" });
    if (!res.ok) return { reachable: false, hasKey: false, signedIn: false };
    const json = (await res.json()) as { hasKey?: boolean; signedIn?: boolean };
    return {
      reachable: true,
      hasKey: Boolean(json.hasKey),
      signedIn: Boolean(json.signedIn),
    };
  } catch {
    return { reachable: false, hasKey: false, signedIn: false };
  }
}

export function createTwelveDataHistory(): HistorySource {
  return {
    async load(symbol, tf) {
      const interval = INTERVAL[tf];
      const qs = new URLSearchParams({
        symbol,
        interval,
        outputsize: "5000",
        order: "asc",
        timezone: tf === "1d" ? "Exchange" : "UTC",
      });
      const res = await fetch(`/api/td/time_series?${qs.toString()}`);
      if (!res.ok) throw new Error(`history HTTP ${res.status}`);
      const json = (await res.json()) as TdResponse;
      if (!json.values?.length) {
        throw new Error(json.message || json.status || "empty history");
      }
      return json.values.map((v) => {
        const open = Number(v.open);
        return {
          periodStartMs: parseTdDatetime(v.datetime),
          open,
          high: Number(v.high),
          low: Number(v.low),
          close: Number(v.close),
          volume: Number(v.volume ?? 0),
          pedigree: emptyPedigree("historical"),
        } satisfies Bar;
      });
    },
  };
}

export function createTwelveDataTicks(): TickSource {
  return {
    subscribe(symbol, onTick) {
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/api/quotes`);
      let lastVol = 0;
      let stopped = false;
      let pollTimer: number | null = null;
      const startPoll = () => {
        if (stopped || pollTimer != null) return;
        pollTimer = window.setInterval(() => {
          void (async () => {
            try {
              const res = await fetch(
                `/api/td/price?symbol=${encodeURIComponent(symbol)}`,
                { cache: "no-store" },
              );
              if (!res.ok) return;
              const json = (await res.json()) as { price?: number | string };
              const price = Number(json.price);
              if (!Number.isFinite(price)) return;
              onTick({ tsMs: Date.now(), price, size: 0 });
            } catch {
              /* ignore poll errors */
            }
          })();
        }, 1000);
      };
      const beat = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ action: "heartbeat" }));
        }
      }, 10_000);
      ws.addEventListener("open", () => {
        ws.send(JSON.stringify({ action: "subscribe", params: { symbols: symbol } }));
      });
      ws.addEventListener("error", () => startPoll());
      ws.addEventListener("close", () => {
        if (!stopped) startPoll();
      });
      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            event?: string;
            timestamp?: number;
            price?: number;
            day_volume?: number;
            symbol?: string;
          };
          if (msg.event !== "price" || typeof msg.price !== "number") return;
          const vol = Number(msg.day_volume ?? 0);
          const size = lastVol > 0 ? Math.max(0, vol - lastVol) : 0;
          lastVol = vol;
          const ts = (msg.timestamp ?? Date.now() / 1000) * 1000;
          onTick({ tsMs: ts, price: msg.price, size });
        } catch {
          /* ignore malformed frames */
        }
      });
      return () => {
        stopped = true;
        window.clearInterval(beat);
        if (pollTimer != null) window.clearInterval(pollTimer);
        try {
          ws.close();
        } catch {
          /* already closed */
        }
      };
    },
  };
}
