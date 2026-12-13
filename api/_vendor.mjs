// cursor/identity.dev.js
var DEV_VIEWER = {
  sub: "user:dev",
  email: "dev@example.com",
  name: "Dev Viewer",
  teamId: 1,
  teamRole: "admin"
};

// cursor/identity.ts
var IDENTITY_HEADER = "x-cursor-identity-v2";
var DEFAULT_ISSUER = "https://api.cursor.com/apps/identity";
var DEV_ISSUER = "cursor:dev";
var PERSON_HEADER = "x-cursor-identity";
var IDENTITY_VERSION = 2;
var CLOCK_TOLERANCE_SECONDS = 60;
var FETCH_TIMEOUT_MS = 5e3;
var JWKS_REFETCH_COOLDOWN_MS = 6e4;
var DEV_VIEWER_TTL_MS = 3e5;
async function getIdentity(request) {
  const token = identityHeader(request, IDENTITY_HEADER);
  if (token !== void 0 && token !== "") {
    return verifyToken(token, "v2");
  }
  const personToken = identityHeader(request, PERSON_HEADER);
  if (personToken === void 0 || personToken === "") {
    return devViewer();
  }
  return verifyToken(personToken, "person");
}
async function verifyToken(token, source) {
  const appId = trimmed(typeof process === "undefined" ? void 0 : process.env.CURSOR_APP_ID);
  if (appId === "") {
    return { verified: false, reason: "app_id_unset" };
  }
  if (typeof token !== "string" || token === "") {
    return { verified: false, reason: "malformed_token" };
  }
  const issuer = (trimmed(typeof process === "undefined" ? void 0 : process.env.CURSOR_APP_IDENTITY_ISSUER) || DEFAULT_ISSUER).replace(/\/$/, "");
  const parsed = parseToken(token);
  if (parsed === void 0) {
    return { verified: false, reason: "malformed_token" };
  }
  let key;
  try {
    key = await keyFor(issuer, parsed.kid);
  } catch {
    return { verified: false, reason: "issuer_unreachable" };
  }
  if (key === void 0) {
    return { verified: false, reason: "unknown_key" };
  }
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, parsed.signature, parsed.signed);
  if (!valid) {
    return { verified: false, reason: "bad_signature" };
  }
  const { iss, aud, exp, nbf } = parsed.claims;
  if (iss !== issuer) {
    return { verified: false, reason: "wrong_issuer" };
  }
  if (!(aud === appId || Array.isArray(aud) && aud.includes(appId))) {
    return { verified: false, reason: "wrong_audience" };
  }
  const now = Date.now() / 1e3;
  if (typeof exp !== "number" || nbf !== void 0 && typeof nbf !== "number") {
    return { verified: false, reason: "invalid_claims" };
  }
  if (exp + CLOCK_TOLERANCE_SECONDS < now) {
    return { verified: false, reason: "expired" };
  }
  if (typeof nbf === "number" && nbf - CLOCK_TOLERANCE_SECONDS > now) {
    return { verified: false, reason: "invalid_claims" };
  }
  return identityFromClaims(token, parsed.claims, source);
}
function trimmed(value) {
  return typeof value === "string" ? value.trim() : "";
}
function devViewer() {
  if (typeof process === "undefined") {
    return { verified: false, reason: "missing_header" };
  }
  if (trimmed(process.env.CURSOR_APP_ID) !== "" || trimmed(process.env.VERCEL) !== "") {
    return { verified: false, reason: "missing_header" };
  }
  const value = DEV_VIEWER;
  if (value === null || value === void 0) {
    return { verified: false, reason: "missing_header" };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { verified: false, reason: "dev_viewer_invalid" };
  }
  const { sub, email, name, teamId, teamRole } = value;
  if (typeof sub !== "string" || sub === "" || typeof email !== "string" || name !== void 0 && typeof name !== "string") {
    return { verified: false, reason: "dev_viewer_invalid" };
  }
  const now = Date.now();
  const idpSub = sub.startsWith("user:") ? sub.slice("user:".length) : sub;
  const claims = {
    iss: DEV_ISSUER,
    sub,
    iat: Math.floor(now / 1e3),
    exp: Math.floor((now + DEV_VIEWER_TTL_MS) / 1e3),
    email,
    email_verified: email !== "",
    name: name ?? "",
    idp: { provider: "cursor", sub: idpSub },
    kind: "person",
    ver: IDENTITY_VERSION
  };
  const base = {
    verified: true,
    simulated: true,
    token: "",
    sub,
    kind: "person",
    userId: Number(/^user:(\d+)$/.exec(sub)?.[1] ?? 0),
    email,
    emailVerified: email !== "",
    name: name ?? "",
    idp: { provider: "cursor", sub: idpSub },
    stage: "production",
    expiresAt: new Date(now + DEV_VIEWER_TTL_MS),
    claims
  };
  if (teamId === void 0 && teamRole === void 0) {
    claims.app_visibility = "private";
    return { ...base, appVisibility: "private" };
  }
  if (typeof teamId === "number" && (teamRole === "admin" || teamRole === "member")) {
    claims.app_visibility = "team";
    claims.team_id = teamId;
    claims.team_role = teamRole;
    return { ...base, appVisibility: "team", teamId, teamRole };
  }
  return { verified: false, reason: "dev_viewer_invalid" };
}
function identityHeader(request, header) {
  if (typeof request !== "object" || request === null) {
    return void 0;
  }
  const headers = headersOf(request);
  if (hasGet(headers)) {
    const value2 = headers.get(header);
    return typeof value2 === "string" ? value2 : void 0;
  }
  let value = headers[header];
  if (value === void 0) {
    const key = Object.keys(headers).find((name) => name.toLowerCase() === header);
    value = key === void 0 ? void 0 : headers[key];
  }
  if (Array.isArray(value)) {
    value = value.join(", ");
  }
  return typeof value === "string" ? value : void 0;
}
function headersOf(request) {
  const nested = request.headers;
  if (typeof nested === "object" && nested !== null && !Array.isArray(nested)) {
    return nested;
  }
  return request;
}
function hasGet(headers) {
  return typeof headers.get === "function";
}
function parseToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return void 0;
  }
  const [headerPart, payloadPart, signaturePart] = parts;
  const header = decodeJson(headerPart);
  const claims = decodeJson(payloadPart);
  const signature = decodeBase64Url(signaturePart);
  if (header === void 0 || claims === void 0 || signature === void 0) {
    return void 0;
  }
  if (header.alg !== "RS256" || header.kid !== void 0 && typeof header.kid !== "string") {
    return void 0;
  }
  return {
    kid: header.kid,
    claims,
    signed: new TextEncoder().encode(headerPart + "." + payloadPart),
    signature
  };
}
function decodeJson(part) {
  const bytes = decodeBase64Url(part);
  if (bytes === void 0) {
    return void 0;
  }
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
  } catch {
    return void 0;
  }
}
function decodeBase64Url(part) {
  if (part === "" || !/^[A-Za-z0-9_-]+$/.test(part)) {
    return void 0;
  }
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - part.length % 4) % 4);
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return void 0;
  }
}
var keySets = /* @__PURE__ */ new Map();
var failedAt = /* @__PURE__ */ new Map();
async function keyFor(issuer, kid) {
  const cached = loadKeySet(issuer);
  let keySet = await cached;
  let key = pickKey(keySet, kid);
  if (key === void 0 && Date.now() - keySet.fetchedAt > JWKS_REFETCH_COOLDOWN_MS) {
    if (keySets.get(issuer) === cached) {
      keySets.delete(issuer);
    }
    keySet = await loadKeySet(issuer);
    key = pickKey(keySet, kid);
  }
  return key;
}
function pickKey(keySet, kid) {
  if (kid !== void 0) {
    return keySet.keys.get(kid);
  }
  return keySet.keys.size === 1 ? keySet.keys.values().next().value : void 0;
}
function loadKeySet(issuer) {
  let pending = keySets.get(issuer);
  if (pending === void 0) {
    const lastFailure = failedAt.get(issuer);
    if (lastFailure !== void 0 && Date.now() - lastFailure < JWKS_REFETCH_COOLDOWN_MS) {
      return Promise.reject(new Error("identity issuer fetch failed recently; not retrying yet"));
    }
    pending = fetchKeySet(issuer).catch((error) => {
      keySets.delete(issuer);
      failedAt.set(issuer, Date.now());
      throw error;
    });
    keySets.set(issuer, pending);
  }
  return pending;
}
async function fetchKeySet(issuer) {
  const jwks = await fetchJson(issuer + "/keys");
  if (!Array.isArray(jwks.keys)) {
    throw new Error("identity issuer JWKS has no keys");
  }
  const keys = /* @__PURE__ */ new Map();
  for (const candidate of jwks.keys) {
    const jwk = candidate;
    if (jwk.kty !== "RSA" || typeof jwk.kid !== "string" || typeof jwk.n !== "string" || typeof jwk.e !== "string" || jwk.alg !== void 0 && jwk.alg !== "RS256" || jwk.use !== void 0 && jwk.use !== "sig") {
      continue;
    }
    keys.set(
      jwk.kid,
      await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      )
    );
  }
  return { keys, fetchedAt: Date.now() };
}
async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error("identity issuer returned " + response.status + " for " + url);
    }
    const value = await response.json();
    if (typeof value !== "object" || value === null) {
      throw new Error("identity issuer returned a non-object document");
    }
    return value;
  } finally {
    clearTimeout(timer);
  }
}
function identityFromClaims(token, claims, source) {
  const {
    sub,
    exp,
    email,
    email_verified: emailVerified,
    name,
    idp,
    app_visibility: appVisibility
  } = claims;
  const stage = claims.stage === "preview" ? "preview" : "production";
  if (typeof sub !== "string" || typeof exp !== "number" || typeof email !== "string" || typeof emailVerified !== "boolean" || typeof name !== "string" || typeof idp !== "object" || idp === null || !("provider" in idp) || idp.provider !== "cursor" || !("sub" in idp) || typeof idp.sub !== "string") {
    return { verified: false, reason: "invalid_claims" };
  }
  const base = {
    verified: true,
    simulated: false,
    token,
    sub,
    email,
    emailVerified,
    name,
    idp: { provider: "cursor", sub: idp.sub },
    stage,
    expiresAt: new Date(exp * 1e3),
    claims
  };
  const personFormat = source === "person" || source === "forwarded" && claims.ver === void 0 && claims.kind === void 0;
  if (personFormat) {
    if (claims.kind !== void 0 && claims.kind !== "person") {
      return { verified: false, reason: "invalid_claims" };
    }
  } else if (claims.ver !== IDENTITY_VERSION) {
    return { verified: false, reason: "invalid_claims" };
  } else if (claims.kind === "key") {
    return keyIdentityFromClaims(base, claims);
  } else if (claims.kind !== "person") {
    return { verified: false, reason: "invalid_claims" };
  }
  const userId = /^user:(\d+)$/.exec(sub);
  if (userId === null) {
    return { verified: false, reason: "invalid_claims" };
  }
  const person = { ...base, kind: "person", userId: Number(userId[1]) };
  if (appVisibility === "private") {
    return { ...person, appVisibility };
  }
  const { team_id: teamId, team_role: teamRole } = claims;
  if (appVisibility === "team" && typeof teamId === "number" && (teamRole === "admin" || teamRole === "member")) {
    return { ...person, appVisibility, teamId, teamRole };
  }
  return { verified: false, reason: "invalid_claims" };
}
function keyIdentityFromClaims(base, claims) {
  const {
    owner_user_id: ownerUserId,
    owner_team_id: ownerTeamId,
    app_visibility: appVisibility,
    team_id: teamId,
    team_role: teamRole
  } = claims;
  const owner = typeof ownerUserId === "number" && ownerTeamId === void 0 ? { ownerUserId } : typeof ownerTeamId === "number" && ownerUserId === void 0 ? { ownerTeamId } : void 0;
  if (base.email !== "" || base.emailVerified !== false || owner === void 0) {
    return { verified: false, reason: "invalid_claims" };
  }
  const key = { ...base, email: "", emailVerified: false, kind: "key", ...owner };
  if (appVisibility === "team" && typeof teamId === "number" && teamRole === "service") {
    return { ...key, appVisibility, teamId, teamRole };
  }
  if ((appVisibility === "private" || appVisibility === "public") && teamId === void 0 && teamRole === void 0) {
    return { ...key, appVisibility };
  }
  return { verified: false, reason: "invalid_claims" };
}

// apps/demo/proxy/vendor-http.ts
var TD_REST = "https://api.twelvedata.com/time_series";
var TD_PRICE = "https://api.twelvedata.com/price";
var INTERVALS = /* @__PURE__ */ new Set(["1min", "5min", "15min", "1h", "4h", "1day"]);
var TIMEZONES = /* @__PURE__ */ new Set(["UTC", "Exchange"]);
var SYMBOL_RE = /^[A-Za-z0-9][A-Za-z0-9._=/-]{0,31}$/;
var buckets = /* @__PURE__ */ new Map();
function readApiKey() {
  const raw = process.env.TWELVE_DATA_API_KEY;
  return typeof raw === "string" ? raw.trim() : "";
}
function resetRateLimitsForTests() {
  buckets.clear();
}
function json(status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
      ...extraHeaders
    }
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
  const timer = setTimeout(() => ac.abort(), 15e3);
  try {
    const r = await fetch(upstream, {
      method: "GET",
      signal: ac.signal,
      headers: { accept: "application/json" }
    });
    const text = scrub(await r.text(), key);
    return new Response(text, {
      status: r.status,
      headers: {
        "content-type": r.headers.get("content-type") || "application/json; charset=utf-8",
        "cache-control": "private, no-store"
      }
    });
  } catch (err) {
    const timeout = err && err.name === "AbortError";
    return json(502, { error: timeout ? "vendor timeout" : "vendor fetch failed" });
  } finally {
    clearTimeout(timer);
  }
}
async function handleVendorHttp(request) {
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
      live: canLive
    });
  }
  if (path === "/api/td/time_series") {
    if (method !== "GET") return json(405, { error: "method not allowed" });
    if (!await signedInPerson(request)) return json(401, { error: "sign in required" });
    if (rateLimited(clientIp(request), 30, 6e4)) return json(429, { error: "rate limited" });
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
    outputsize = Math.min(5e3, Math.floor(outputsize));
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
    if (!await signedInPerson(request)) return json(401, { error: "sign in required" });
    if (rateLimited(clientIp(request), 30, 6e4)) return json(429, { error: "rate limited" });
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
export {
  SYMBOL_RE,
  handleVendorHttp,
  readApiKey,
  resetRateLimitsForTests
};
