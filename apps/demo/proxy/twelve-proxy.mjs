/**
 * Same-origin Twelve Data proxy. The browser never sees TWELVE_DATA_API_KEY.
 *
 * Used by the Vite dev plugin and the tiny Node host (`npm start`).
 * Do not import this module from client code — it would leak the vendor host into the bundle.
 */

import fs from "node:fs";
import { WebSocket, WebSocketServer } from "ws";
import {
  handleVendorHttp,
  readApiKey,
  resetRateLimitsForTests,
  SYMBOL_RE,
} from "./vendor-http.mjs";
import { getIdentity } from "../../../cursor/identity.ts";

const TD_WS = "wss://ws.twelvedata.com/v1/quotes/price";
const ACTIONS = new Set(["subscribe", "unsubscribe", "heartbeat"]);

const attached = new WeakSet();
const wsBuckets = new Map();

export { handleVendorHttp, readApiKey, resetRateLimitsForTests };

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

function clientIp(req) {
  const xf = req.headers?.["x-forwarded-for"];
  if (typeof xf === "string" && xf.length) return xf.split(",")[0].trim();
  return req.socket?.remoteAddress || "unknown";
}

function rateLimited(ip, max, windowMs) {
  const now = Date.now();
  let b = wsBuckets.get(ip);
  if (!b || now - b.start > windowMs) {
    b = { start: now, n: 0 };
    wsBuckets.set(ip, b);
  }
  b.n += 1;
  return b.n > max;
}

function pathnameOf(req) {
  try {
    return new URL(req.url || "/", "http://lumen.local").pathname;
  } catch {
    return "";
  }
}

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

function nodeToWebRequest(req) {
  const host = req.headers.host || "127.0.0.1";
  const url = `http://${host}${req.url || "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value == null) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
  }
  return new Request(url, { method: req.method || "GET", headers });
}

async function webToNodeResponse(response, res) {
  const headers = { "cache-control": "private, no-store" };
  response.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const buf = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, headers);
  res.end(buf);
}

/**
 * Handle /api/status, /api/td/time_series, /api/td/price. Returns true if consumed.
 */
export async function handleTwelveHttp(req, res) {
  const response = await handleVendorHttp(nodeToWebRequest(req));
  if (!response) return false;
  await webToNodeResponse(response, res);
  return true;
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
