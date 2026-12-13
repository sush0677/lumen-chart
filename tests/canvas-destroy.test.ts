import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createChart } from "@lumen-chart/canvas";

class FakeCtx {
  canvas = { width: 1, height: 1 };
  setTransform(): void {}
  fillRect(): void {}
  strokeRect(): void {}
  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  stroke(): void {}
  fill(): void {}
  closePath(): void {}
  fillText(): void {}
  setLineDash(): void {}
  lineCap = "butt";
  lineJoin = "miter";
  lineWidth = 1;
  globalAlpha = 1;
  fillStyle = "";
  strokeStyle = "";
  font = "";
  textAlign = "left";
  textBaseline = "alphabetic";
}

class FakeCanvas {
  style: Record<string, string> = {};
  width = 0;
  height = 0;
  tabIndex = 0;
  listeners = new Map<string, Set<EventListener>>();
  getContext(): FakeCtx {
    return new FakeCtx();
  }
  setPointerCapture(): void {}
  addEventListener(type: string, fn: EventListener): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, fn: EventListener): void {
    this.listeners.get(type)?.delete(fn);
  }
  getBoundingClientRect() {
    return { width: 800, height: 400, top: 0, left: 0, right: 800, bottom: 400 };
  }
  remove(): void {}
  setAttribute(): void {}
}

class FakeEl {
  style: Record<string, string> = {};
  clientWidth = 800;
  clientHeight = 400;
  children: FakeCanvas[] = [];
  ownerDocument: { createElement: (t: string) => FakeCanvas; defaultView: typeof globalThis };
  constructor(view: typeof globalThis) {
    this.ownerDocument = {
      createElement: () => new FakeCanvas(),
      defaultView: view,
    };
  }
  appendChild(c: FakeCanvas): void {
    this.children.push(c);
  }
  getBoundingClientRect() {
    return { width: 800, height: 400, top: 0, left: 0, right: 800, bottom: 400 };
  }
}

describe("createChart destroy()", () => {
  const g = globalThis as typeof globalThis & {
    ResizeObserver?: new (cb: () => void) => { observe: () => void; disconnect: () => void };
    requestAnimationFrame?: (cb: FrameRequestCallback) => number;
    cancelAnimationFrame?: (id: number) => void;
  };
  const originals = {
    ro: g.ResizeObserver,
    raf: g.requestAnimationFrame,
    caf: g.cancelAnimationFrame,
  };

  before(() => {
    g.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    };
    g.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0) as unknown as number;
    g.cancelAnimationFrame = (id) => clearTimeout(id);
  });

  after(() => {
    g.ResizeObserver = originals.ro;
    g.requestAnimationFrame = originals.raf;
    g.cancelAnimationFrame = originals.caf;
  });

  it("drops every host handle so listenerCount is 0", async () => {
    const el = new FakeEl(g) as unknown as HTMLElement;
    const chart = createChart(el, {});
    assert.ok(chart.listenerCount() > 0, "expected listeners while live");
    chart.destroy();
    assert.equal(chart.listenerCount(), 0);
    assert.throws(() => chart.pushUpdate({ tsMs: 1, price: 1 }), /already called/);
  });
});
