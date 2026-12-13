#!/usr/bin/env node
/**
 * Tiny Node host for the Lumen demo: static files + Twelve Data proxy.
 *
 * Cursor publish-app / any Node host: bind TWELVE_DATA_API_KEY in the
 * environment (never VITE_, never git). Then `npm run build && npm start`.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  attachQuotesUpgrade,
  handleTwelveHttp,
  loadDotEnv,
  readApiKey,
} from "./proxy/twelve-proxy.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
loadDotEnv(path.join(repoRoot, ".env"));

const dist = path.join(here, "dist");
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".png": "image/png",
  ".webp": "image/webp",
};

if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("apps/demo/dist is missing. Run npm run build (or npm run demo:build) first.");
  process.exit(1);
}

function safeFile(urlPath) {
  let raw;
  try {
    raw = decodeURIComponent((urlPath || "/").split("?")[0]);
  } catch {
    return null;
  }
  const rel = raw === "/" ? "index.html" : raw.replace(/^\/+/, "");
  const abs = path.normalize(path.join(dist, rel));
  const root = path.normalize(dist + path.sep);
  if (abs !== path.normalize(dist) && !abs.startsWith(root)) return null;
  return abs;
}

const server = http.createServer(async (req, res) => {
  try {
    if (await handleTwelveHttp(req, res)) return;
  } catch {
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "proxy error" }));
    }
    return;
  }

  const abs = safeFile(req.url);
  if (!abs) {
    res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
    res.end("bad path");
    return;
  }
  let file = abs;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    file = path.join(dist, "index.html");
  }
  const ext = path.extname(file);
  res.writeHead(200, {
    "content-type": MIME[ext] || "application/octet-stream",
    "cache-control": ext === ".html" ? "no-store" : "public, max-age=3600",
  });
  fs.createReadStream(file).pipe(res);
});

attachQuotesUpgrade(server);

server.listen(PORT, HOST, () => {
  const mode = readApiKey()
    ? "Twelve Data proxy enabled (key stays on the server)"
    : "no TWELVE_DATA_API_KEY bound — client will use labeled synthetic candles";
  console.log(`Lumen demo http://${HOST}:${PORT}  (${mode})`);
});
