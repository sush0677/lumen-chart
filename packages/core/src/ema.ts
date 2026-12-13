/** Wilder's-style EMA over close. Null until the seed SMA is ready. */
export function emaSeries(closes: readonly number[], period: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: closes.length }, () => null);
  if (period <= 1 || closes.length === 0) {
    for (let i = 0; i < closes.length; i++) out[i] = closes[i]!;
    return out;
  }
  if (closes.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += closes[i]!;
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i++) {
    ema = closes[i]! * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}
