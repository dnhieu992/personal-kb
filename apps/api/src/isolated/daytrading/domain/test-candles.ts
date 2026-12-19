import type { Candle } from './types';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const T0 = Date.UTC(2026, 0, 1);

/** One candle of `intervalMs` starting at T0 + i × interval. Test helper only. */
export function candle(i: number, o: Partial<Candle> = {}, intervalMs = HOUR, start = T0): Candle {
  const close = o.close ?? 100;
  const openTime = start + i * intervalMs;
  return {
    openTime,
    open: o.open ?? close,
    high: o.high ?? close,
    low: o.low ?? close,
    close,
    volume: o.volume ?? 1000,
    quoteVolume: o.quoteVolume ?? (o.volume ?? 1000) * close,
    closeTime: openTime + intervalMs - 1,
  };
}

/** A series from closing prices: each candle spans ±range/2 around a straight line from its open to its close. */
export function series(closes: number[], intervalMs: number, start = T0, range = 1, volume = 1000): Candle[] {
  return closes.map((c, i) => {
    const open = i ? closes[i - 1] : c;
    return candle(i, { open, close: c, high: Math.max(open, c) + range / 2, low: Math.min(open, c) - range / 2, volume }, intervalMs, start);
  });
}
