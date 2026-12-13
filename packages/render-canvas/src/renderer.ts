import type { DrawCommand } from "@lumen-chart/core";

const PEDIGREE_STRIP: Record<string, string> = {
  historical: "#3a4654",
  live: "#3dd68c",
  reconciled: "#e8c872",
  gap: "#1a222c",
  repaired: "#c084fc",
};

export function paint(ctx: CanvasRenderingContext2D, commands: readonly DrawCommand[], dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  for (const cmd of commands) {
    switch (cmd.kind) {
      case "clear":
        ctx.globalAlpha = 1;
        ctx.fillStyle = cmd.color;
        ctx.fillRect(0, 0, ctx.canvas.width / dpr, ctx.canvas.height / dpr);
        break;
      case "rect":
        ctx.globalAlpha = cmd.alpha ?? 1;
        if (cmd.fill) {
          ctx.fillStyle = cmd.fill;
          ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h);
        }
        if (cmd.stroke) {
          ctx.strokeStyle = cmd.stroke;
          ctx.strokeRect(cmd.x, cmd.y, cmd.w, cmd.h);
        }
        ctx.globalAlpha = 1;
        break;
      case "line":
        ctx.globalAlpha = 1;
        ctx.strokeStyle = cmd.color;
        ctx.lineWidth = cmd.width;
        ctx.setLineDash(cmd.dash ?? []);
        ctx.beginPath();
        ctx.moveTo(cmd.x1, cmd.y1);
        ctx.lineTo(cmd.x2, cmd.y2);
        ctx.stroke();
        ctx.setLineDash([]);
        break;
      case "polyline":
        if (cmd.points.length < 2) break;
        ctx.strokeStyle = cmd.color;
        ctx.lineWidth = cmd.width;
        ctx.beginPath();
        ctx.moveTo(cmd.points[0]!.x, cmd.points[0]!.y);
        for (let i = 1; i < cmd.points.length; i++) {
          ctx.lineTo(cmd.points[i]!.x, cmd.points[i]!.y);
        }
        ctx.stroke();
        break;
      case "candle":
        drawCandle(ctx, cmd);
        break;
      case "volume":
        drawVolume(ctx, cmd);
        break;
      case "text":
        ctx.fillStyle = cmd.color;
        ctx.font = `${cmd.size ?? 11}px ui-sans-serif, system-ui, sans-serif`;
        ctx.textAlign = cmd.align ?? "left";
        ctx.textBaseline = cmd.baseline ?? "alphabetic";
        ctx.fillText(cmd.text, cmd.x, cmd.y);
        break;
      case "band":
        ctx.globalAlpha = cmd.alpha;
        ctx.fillStyle = cmd.color;
        ctx.fillRect(cmd.x, cmd.y, cmd.w, cmd.h);
        ctx.globalAlpha = 1;
        break;
      case "tick-mark":
        ctx.fillStyle = cmd.color;
        ctx.beginPath();
        ctx.moveTo(cmd.x, cmd.y);
        ctx.lineTo(cmd.x + 8, cmd.y - 5);
        ctx.lineTo(cmd.x + 8, cmd.y + 5);
        ctx.closePath();
        ctx.fill();
        ctx.font = "10px ui-sans-serif, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(cmd.label, cmd.x + 10, cmd.y);
        break;
    }
  }
}

function drawCandle(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<DrawCommand, { kind: "candle" }>,
): void {
  const color = cmd.up ? "#3dd68c" : "#f07178";
  const x = cmd.x;
  const w = cmd.width;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, cmd.yHigh);
  ctx.lineTo(x, cmd.yLow);
  ctx.stroke();
  const top = Math.min(cmd.yOpen, cmd.yClose);
  const h = Math.max(1, Math.abs(cmd.yClose - cmd.yOpen));
  ctx.fillRect(x - w / 2, top, w, h);
  const strip = PEDIGREE_STRIP[cmd.pedigree] ?? color;
  ctx.fillStyle = strip;
  ctx.globalAlpha = 0.9;
  ctx.fillRect(x - w / 2, Math.max(cmd.yHigh, cmd.yLow) + 1, w, 2);
  ctx.globalAlpha = 1;
}

function drawVolume(
  ctx: CanvasRenderingContext2D,
  cmd: Extract<DrawCommand, { kind: "volume" }>,
): void {
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = cmd.up ? "#3dd68c" : "#f07178";
  ctx.fillRect(cmd.x - cmd.width / 2, cmd.y, cmd.width, cmd.h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = PEDIGREE_STRIP[cmd.pedigree] ?? "#3a4654";
  ctx.fillRect(cmd.x - cmd.width / 2, cmd.y + cmd.h - 2, cmd.width, 2);
}
