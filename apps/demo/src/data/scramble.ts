import type { Tick } from "@lumen-chart/core";
import type { TickSource } from "./twelve-data.ts";

export type ScrambleKind = "drop" | "duplicate" | "delay" | "gap" | "off";

export function scrambleTicks(inner: TickSource): TickSource & { setMode: (kind: ScrambleKind) => void; mode: () => ScrambleKind } {
  let mode: ScrambleKind = "off";
  let gapUntil = 0;
  return {
    setMode(kind) {
      mode = kind;
      if (kind === "gap") gapUntil = Date.now() + 30_000;
    },
    mode: () => mode,
    subscribe(symbol, onTick) {
      return inner.subscribe(symbol, (tick) => {
        if (mode === "drop" && Math.random() < 0.55) return;
        if (mode === "gap" && Date.now() < gapUntil) return;
        if (mode === "duplicate") {
          onTick(tick);
          onTick({ ...tick });
          return;
        }
        if (mode === "delay") {
          const late: Tick = { ...tick, tsMs: tick.tsMs };
          window.setTimeout(() => onTick(late), 6_200);
          return;
        }
        onTick(tick);
      });
    },
  };
}
