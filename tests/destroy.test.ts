import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createEngine } from "@lumen-chart/core";
import { HostRegistry } from "@lumen-chart/canvas";
import { sequence } from "./helpers.ts";

describe("destroy()", () => {
  it("engine destroy clears stores and rejects further use", () => {
    const eng = createEngine();
    eng.setHistory(sequence("1m", 10));
    assert.equal(eng.ingest.view.length, 10);
    eng.destroy();
    assert.equal(eng.isDestroyed, true);
    assert.equal(eng.ingest.canonical.length, 0);
    assert.throws(() => eng.pushUpdate({ tsMs: 1, price: 1 }), /already called/);
  });

  it("HostRegistry drops every listener, timer, and observer", () => {
    const host = new HostRegistry();
    const target = new EventTarget();
    let fires = 0;
    host.on(target, "ping", () => {
      fires += 1;
    });
    let intervals = 0;
    host.interval(() => {
      intervals += 1;
    }, 10_000);
    let disconnected = false;
    host.observer({
      disconnect() {
        disconnected = true;
      },
    });
    assert.ok(host.handles >= 3);
    target.dispatchEvent(new Event("ping"));
    assert.equal(fires, 1);
    host.destroy();
    assert.equal(host.handles, 0);
    assert.equal(host.destroyed, true);
    target.dispatchEvent(new Event("ping"));
    assert.equal(fires, 1);
    assert.equal(disconnected, true);
  });
});
