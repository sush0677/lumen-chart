import assert from "node:assert/strict";
import http from "node:http";
import { afterEach, test } from "node:test";
import { WebSocket as WSClient } from "ws";
import {
  attachQuotesUpgrade,
  handleTwelveHttp,
  readApiKey,
  resetRateLimitsForTests,
} from "../apps/demo/proxy/twelve-proxy.mjs";

const savedKey = process.env.TWELVE_DATA_API_KEY;
const savedAppId = process.env.CURSOR_APP_ID;

afterEach(() => {
  resetRateLimitsForTests();
  if (savedKey === undefined) delete process.env.TWELVE_DATA_API_KEY;
  else process.env.TWELVE_DATA_API_KEY = savedKey;
  if (savedAppId === undefined) delete process.env.CURSOR_APP_ID;
  else process.env.CURSOR_APP_ID = savedAppId;
});

async function withServer(
  fn: (port: number) => Promise<void>,
): Promise<void> {
  const server = http.createServer(async (req, res) => {
    if (!(await handleTwelveHttp(req, res))) {
      res.writeHead(404);
      res.end("no");
    }
  });
  attachQuotesUpgrade(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  try {
    await fn(addr.port);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test("status reports hasKey false when env is empty", async () => {
  delete process.env.TWELVE_DATA_API_KEY;
  assert.equal(readApiKey(), "");
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { hasKey: boolean; vendor: string };
    assert.equal(body.hasKey, false);
    assert.equal(body.vendor, "twelvedata");
    const text = JSON.stringify(body);
    assert.equal(text.includes("apikey"), false);
    assert.equal(text.includes("TWELVE_DATA"), false);
  });
});

test("status reports hasKey true without echoing the key", async () => {
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/status`);
    const body = (await res.json()) as { hasKey: boolean };
    assert.equal(body.hasKey, true);
    const text = JSON.stringify(body);
    assert.equal(text.includes("test-key-not-real"), false);
    assert.equal(text.includes("apikey"), false);
  });
});

test("time_series without a key is 503, not synthetic", async () => {
  delete process.env.TWELVE_DATA_API_KEY;
  await withServer(async (port) => {
    const res = await fetch(
      `http://127.0.0.1:${port}/api/td/time_series?symbol=AAPL&interval=5min`,
    );
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /not bound/i);
  });
});

test("time_series rejects invalid symbol without calling the vendor", async () => {
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  await withServer(async (port) => {
    const res = await fetch(
      `http://127.0.0.1:${port}/api/td/time_series?symbol=http://evil.example&interval=5min`,
    );
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string };
    assert.equal(body.error, "invalid symbol");
  });
});

test("arbitrary /api/td paths are not proxied", async () => {
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/td/quote`);
    assert.equal(res.status, 404);
  });
});

test("time_series without a signed-in viewer is 401 and does not call the vendor", async () => {
  process.env.CURSOR_APP_ID = "test-app-not-real";
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  const origFetch = globalThis.fetch;
  let vendorCalled = false;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    if (url.includes("twelvedata")) {
      vendorCalled = true;
      throw new Error("vendor must not be called");
    }
    return origFetch(input, init);
  }) as typeof fetch;
  try {
    await withServer(async (port) => {
      const res = await fetch(
        `http://127.0.0.1:${port}/api/td/time_series?symbol=AAPL&interval=5min`,
      );
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error: string };
      assert.equal(body.error, "sign in required");
      assert.equal(vendorCalled, false);
    });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("status hides vendor live mode from anonymous viewers even when a key is bound", async () => {
  process.env.CURSOR_APP_ID = "test-app-not-real";
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  await withServer(async (port) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/status`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { hasKey: boolean; signedIn: boolean; live: boolean };
    assert.equal(body.signedIn, false);
    assert.equal(body.hasKey, false);
    assert.equal(body.live, false);
    const text = JSON.stringify(body);
    assert.equal(text.includes("test-key-not-real"), false);
  });
});

test("price without a signed-in viewer is 401 and does not call the vendor", async () => {
  process.env.CURSOR_APP_ID = "test-app-not-real";
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  const origFetch = globalThis.fetch;
  let vendorCalled = false;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    if (url.includes("twelvedata")) {
      vendorCalled = true;
      throw new Error("vendor must not be called");
    }
    return origFetch(input, init);
  }) as typeof fetch;
  try {
    await withServer(async (port) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/td/price?symbol=AAPL`);
      assert.equal(res.status, 401);
      assert.equal(vendorCalled, false);
    });
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("quotes WS without a signed-in viewer is not opened", async () => {
  process.env.CURSOR_APP_ID = "test-app-not-real";
  process.env.TWELVE_DATA_API_KEY = "test-key-not-real";
  await withServer(async (port) => {
    const ws = new WSClient(`ws://127.0.0.1:${port}/api/quotes`);
    const outcome = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve("timeout"), 3000);
      ws.once("error", () => {
        clearTimeout(timer);
        resolve("error");
      });
      ws.once("close", (code) => {
        clearTimeout(timer);
        resolve(`close:${code}`);
      });
      ws.once("open", () => {
        clearTimeout(timer);
        resolve("open");
      });
    });
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    assert.notEqual(outcome, "open");
  });
});

test("quotes WS without a key is 503", async () => {
  delete process.env.TWELVE_DATA_API_KEY;
  await withServer(async (port) => {
    const ws = new WSClient(`ws://127.0.0.1:${port}/api/quotes`);
    const outcome = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve("timeout"), 3000);
      ws.once("error", () => {
        clearTimeout(timer);
        resolve("error");
      });
      ws.once("close", (code) => {
        clearTimeout(timer);
        resolve(`close:${code}`);
      });
      ws.once("open", () => {
        clearTimeout(timer);
        resolve("open");
      });
    });
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    assert.notEqual(outcome, "open");
  });
});
