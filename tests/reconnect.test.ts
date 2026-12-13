import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IngestEngine, periodStartMs } from "@lumen-chart/core";
import { bar } from "./helpers.ts";

describe("reconnect merge", () => {
  it("marks the overlap as reconciled and snapshot values win", () => {
    const eng = new IngestEngine("1m");
    const t0 = periodStartMs(1_700_000_000_000, "1m");
    const t1 = t0 + 60_000;
    eng.nowMs = () => t1 + 1_000;
    eng.setHistory(
      [bar(t0, [10, 11, 9, 10], 1, "live"), bar(t1, [10, 12, 10, 11], 1, "live")],
      "1m",
    );
    eng.beginReconnect(t0);
    assert.equal(eng.untrusted.active, true);
    assert.equal(eng.connection, "reconnecting");

    eng.mergeSnapshot(
      [bar(t0, [10, 10.2, 9.8, 10.1], 8, "historical"), bar(t1, [10.1, 10.3, 10, 10.2], 9, "historical")],
      "1m",
    );

    assert.equal(eng.untrusted.active, false);
    assert.equal(eng.connection, "live");
    assert.equal(eng.canonical.close[0], 10.1);
    assert.equal(eng.canonical.pedigree[0]?.kind, "reconciled");
    assert.equal(eng.canonical.pedigree[1]?.kind, "reconciled");
    assert.equal(eng.canonical.volume[0], 8);
  });
});
