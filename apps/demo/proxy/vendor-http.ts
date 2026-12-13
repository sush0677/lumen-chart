/**
 * Web Request/Response Twelve Data routes for the Node host and hosted /api functions.
 * The browser never sees TWELVE_DATA_API_KEY. Do not import from client code.
 */

import { getIdentity } from "../../../cursor/identity.js";

const TD_REST = "https://api.twelvedata.com/time_series";
const TD_PRICE = "https://api.twelvedata.com/price";
const INTERVALS = new Set(["1min", "5min", "15min", "1h", "4h", "1day"]);
const TIMEZONES = new Set(["UTC", "Exchange"]);
const SYMBOL_RE = /^[A-Za-z0-9][A-Za-z0-9._=/-]{0,31}$/;

const buckets = new Map();

export function readApiKey() {
  const raw = process.env.TWELVE_DATA_API_KEY;
  return typeof raw === "string" ? raw.trim() : "";
}

export function resetRateLimitsForTests() {
  buckets.clear();
}

export { SYMBOL_RE };

function json(status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      ...extraHeaders,
    },
  });
}

function clientIp(request) {
  const xf = request.headers.get("x-forwarded-for");
  if (xf && xf.length) return xf.split(",")[0].trim();
  return "unknown";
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

async function signedInPerson(request) {
  try {
    const identity = await getIdentity(request);
    return identity.verified === true && identity.kind === "person";
  } catch {
    return false;
  }
}

async function vendorGet(upstream, key) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15_000);
  try {
    const r = await fetch(upstream, {
      method: "GET",
      signal: ac.signal,
      headers: { accept: "application/json" },
    });
    const text = scrub(await r.text(), key);
    return new Response(text, {
      status: r.status,
      headers: {
        "content-type": r.headers.get("content-type") || "application/json; charset=utf-8",
        "cache-control": "private, no-store",
      },
    });
  } catch (err) {
    const timeout = err && err.name === "AbortError";
    return json(502, { error: timeout ? "vendor timeout" : "vendor fetch failed" });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Handle /api/status, /api/td/time_series, /api/td/price.
 * Returns a Response if consumed, otherwise null.
 */
export async function handleVendorHttp(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method || "GET";

  if (path === "/api/status" && (method === "GET" || method === "HEAD")) {
    const signedIn = await signedInPerson(request);
    const canLive = signedIn && Boolean(readApiKey());
    return json(200, {
      hasKey: canLive,
      signedIn,
      vendor: "twelvedata",
      live: canLive,
    });
  }

  if (path === "/api/td/time_series") {
    if (method !== "GET") return json(405, { error: "method not allowed" });
    if (!(await signedInPerson(request))) return json(401, { error: "sign in required" });
    if (rateLimited(clientIp(request), 30, 60_000)) return json(429, { error: "rate limited" });
    const key = readApiKey();
    if (!key) return json(503, { error: "vendor key is not bound on this host" });

    const symbol = url.searchParams.get("symbol") || "";
    const interval = url.searchParams.get("interval") || "";
    const order = url.searchParams.get("order") || "asc";
    const timezone = url.searchParams.get("timezone") || "UTC";
    let outputsize = Number(url.searchParams.get("outputsize") || "5000");
    if (!SYMBOL_RE.test(symbol)) return json(400, { error: "invalid symbol" });
    if (!INTERVALS.has(interval)) return json(400, { error: "invalid interval" });
    if (order !== "asc" && order !== "desc") return json(400, { error: "invalid order" });
    if (!TIMEZONES.has(timezone)) return json(400, { error: "invalid timezone" });
    if (!Number.isFinite(outputsize) || outputsize < 1) outputsize = 100;
    outputsize = Math.min(5000, Math.floor(outputsize));

    const upstream = new URL(TD_REST);
    upstream.searchParams.set("symbol", symbol);
    upstream.searchParams.set("interval", interval);
    upstream.searchParams.set("outputsize", String(outputsize));
    upstream.searchParams.set("order", order);
    upstream.searchParams.set("timezone", timezone);
    upstream.searchParams.set("apikey", key);
    return vendorGet(upstream, key);
  }

  if (path === "/api/td/price") {
    if (method !== "GET") return json(405, { error: "method not allowed" });
    if (!(await signedInPerson(request))) return json(401, { error: "sign in required" });
    if (rateLimited(clientIp(request), 30, 60_000)) return json(429, { error: "rate limited" });
    const key = readApiKey();
    if (!key) return json(503, { error: "vendor key is not bound on this host" });
    const symbol = url.searchParams.get("symbol") || "";
    if (!SYMBOL_RE.test(symbol)) return json(400, { error: "invalid symbol" });
    const upstream = new URL(TD_PRICE);
    upstream.searchParams.set("symbol", symbol);
    upstream.searchParams.set("apikey", key);
    return vendorGet(upstream, key);
  }

  if (path === "/api/td" || path.startsWith("/api/td/") || path === "/api/quotes") {
    return json(404, { error: "not found" });
  }

  return null;
}
