/**
 * Same-origin Twelve Data proxy. The browser never sees TWELVE_DATA_API_KEY.
 *
 * Used by the Vite dev plugin and the tiny Node host (Cursor publish-app / npm start).
 * Do not import this module from client code — it would leak the vendor host into the bundle.
 */

import fs from "node:fs";
import { WebSocket, WebSocketServer } from "ws";
import { getIdentity } from "../../../cursor/identity.ts";

const TD_REST = "https://api.twelvedata.com/time_series";
const TD_WS = "wss://ws.twelvedata.com/v1/quotes/price";
const INTERVALS = new Set(["1min", "5min", "15min", "1h", "4h", "1day"]);
const TIMEZONES = new Set(["UTC", "Exchange"]);
const ACTIONS = new Set(["subscribe", "unsubscribe", "heartbeat"]);
const SYMBOL_RE = /^[A-Za-z0-9][A-Za-z0-9._=/-]{0,31}$/;

const attached = new WeakSet();
const buckets = new Map();

export function readApiKey() {
  const raw = process.env.TWELVE_DATA_API_KEY;
  return typeof raw === "string" ? raw.trim() : "";
}

/** Load only TWELVE_DATA_API_KEY from a .env file. Never loads VITE_* names. */
export function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const text = fs.readFileSync(filePath, "utf8");
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    if (name !== "TWELVE_DATA_API_KEY") continue;
    if (Object.prototype.hasOwnProperty.call(process.env, name)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[name] = value;
  }
}

export function resetRateLimitsForTests() {
  buckets.clear();
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function clientIp(req) {
  const xf = req.headers?.["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function rateLimited(ip, max, windowMs) {
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || now - b.start > windowMs) {
    b = { start: now, n: 0 };
    buckets.set(ip, b);
  }
  b.n += 1;
  return b.n > max;
}

function scrub(text, key) {
  if (!key || !text.includes(key)) return text;
  return text.split(key).join("[redacted]");
}

function pathnameOf(req) {
  try {
    return new URL(req.url || "/", "http://lumen.local").pathname;
  } catch {
    return "";
  }
}

/** Paid vendor routes: only a verified Cursor person. Never logs identity. */
async function signedInPerson(req) {
  const identity = await getIdentity(req);
  return identity.verified === true && identity.kind === "person";
}

function sanitizeClientFrame(raw) {
  let msg;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    return null;
  }
  if (!msg || typeof msg !== "object") return null;
  const action = msg.action;
  if (!ACTIONS.has(action)) return null;
  if (action === "heartbeat") return JSON.stringify({ action: "heartbeat" });
  const symbols = msg.params?.symbols;
  if (typeof symbols !== "string") return null;
  const parts = symbols
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length || parts.length > 8) return null;
  if (!parts.every((s) => SYMBOL_RE.test(s))) return null;
  return JSON.stringify({ action, params: { symbols: parts.join(",") } });
}

/**
 * Handle /api/status and /api/td/time_series. Returns true if the request was consumed.
 */
export async function handleTwelveHttp(req, res) {
  const url = new URL(req.url || "/", "http://lumen.local");
  const path = url.pathname;

  if (path === "/api/status" && (req.method === "GET" || req.method === "HEAD")) {
    const signedIn = await signedInPerson(req);
    const canLive = signedIn && Boolean(readApiKey());
    json(res, 200, {
      hasKey: canLive,
      signedIn,
      vendor: "twelvedata",
      live: canLive,
    });
    return true;
  }

  if (path === "/api/td/time_series") {
    if (req.method !== "GET") {
      json(res, 405, { error: "method not allowed" });
      return true;
    }
    if (!(await signedInPerson(req))) {
      json(res, 401, { error: "sign in required" });
      return true;
    }
    if (rateLimited(clientIp(req), 30, 60_000)) {
      json(res, 429, { error: "rate limited" });
      return true;
    }
    const key = readApiKey();
    if (!key) {
      json(res, 503, { error: "vendor key is not bound on this host" });
      return true;
    }
    const symbol = url.searchParams.get("symbol") || "";
    const interval = url.searchParams.get("interval") || "";
    const order = url.searchParams.get("order") || "asc";
    const timezone = url.searchParams.get("timezone") || "UTC";
    let outputsize = Number(url.searchParams.get("outputsize") || "5000");
    if (!SYMBOL_RE.test(symbol)) {
      json(res, 400, { error: "invalid symbol" });
      return true;
    }
    if (!INTERVALS.has(interval)) {
      json(res, 400, { error: "invalid interval" });
      return true;
    }
    if (order !== "asc" && order !== "desc") {
      json(res, 400, { error: "invalid order" });
      return true;
    }
    if (!TIMEZONES.has(timezone)) {
      json(res, 400, { error: "invalid timezone" });
      return true;
    }
    if (!Number.isFinite(outputsize) || outputsize < 1) outputsize = 100;
    outputsize = Math.min(5000, Math.floor(outputsize));

    const upstream = new URL(TD_REST);
    upstream.searchParams.set("symbol", symbol);
    upstream.searchParams.set("interval", interval);
    upstream.searchParams.set("outputsize", String(outputsize));
    upstream.searchParams.set("order", order);
    upstream.searchParams.set("timezone", timezone);
    upstream.searchParams.set("apikey", key);

    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 15_000);
      const r = await fetch(upstream, {
        method: "GET",
        signal: ac.signal,
        headers: { accept: "application/json" },
      });
      clearTimeout(timer);
      const text = scrub(await r.text(), key);
      res.writeHead(r.status, {
        "content-type": r.headers.get("content-type") || "application/json; charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(text);
    } catch (err) {
      const timeout = err && err.name === "AbortError";
      json(res, 502, { error: timeout ? "vendor timeout" : "vendor fetch failed" });
    }
    return true;
  }

  if (path === "/api/td" || path.startsWith("/api/td/") || path === "/api/quotes") {
    json(res, 404, { error: "not found" });
    return true;
  }

  return false;
}

export function attachQuotesUpgrade(httpServer) {
  if (attached.has(httpServer)) return;
  attached.add(httpServer);
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on("upgrade", (req, socket, head) => {
    if (pathnameOf(req) !== "/api/quotes") return;
    void (async () => {
      if (!(await signedInPerson(req))) {
        socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      const key = readApiKey();
      if (!key) {
        socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      if (rateLimited(clientIp(req), 8, 60_000)) {
        socket.write("HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n");
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (client) => {
        const upstream = new WebSocket(`${TD_WS}?apikey=${encodeURIComponent(key)}`);
        upstream.on("message", (data, isBinary) => {
          if (client.readyState === WebSocket.OPEN) client.send(data, { binary: isBinary });
        });
        client.on("message", (data) => {
          const frame = sanitizeClientFrame(data);
          if (frame && upstream.readyState === WebSocket.OPEN) upstream.send(frame);
        });
        const closeBoth = () => {
          try {
            client.close();
          } catch {
            /* ignore */
          }
          try {
            upstream.close();
          } catch {
            /* ignore */
          }
        };
        client.on("close", closeBoth);
        upstream.on("close", closeBoth);
        client.on("error", closeBoth);
        upstream.on("error", closeBoth);
      });
    })().catch(() => {
      try {
        socket.write("HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n");
      } catch {
        /* ignore */
      }
      socket.destroy();
    });
  });
}

/** Vite `configureServer` plugin: REST middleware + WS upgrade. */
export function twelveVitePlugin() {
  return {
    name: "lumen-twelve-proxy",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        try {
          if (await handleTwelveHttp(req, res)) return;
          next();
        } catch (err) {
          next(err);
        }
      });
      const attach = () => {
        if (server.httpServer) attachQuotesUpgrade(server.httpServer);
      };
      attach();
      return attach;
    },
  };
}
