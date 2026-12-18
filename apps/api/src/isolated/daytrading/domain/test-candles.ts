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

/** Decision time used by the rule fixtures: right after the 200th 1h candle from T0. */
export const AT = T0 + 200 * HOUR;

/** Daily and 4h uptrends that pass the trend filter at AT. */
export function uptrendHigherTf(at = AT) {
  return {
    d1: series(Array.from({ length: 120 }, (_, i) => 50 + i * 0.5), DAY, at - 120 * DAY, 2),
    h4: series(Array.from({ length: 120 }, (_, i) => 70 + i * 0.25), 4 * HOUR, at - 120 * 4 * HOUR, 1),
  };
}

/** Daily and 4h downtrends (BTC filter / trend filter fail). */
export function downtrendHigherTf(at = AT) {
  return {
    d1: series(Array.from({ length: 120 }, (_, i) => 110 - i * 0.5), DAY, at - 120 * DAY, 2),
    h4: series(Array.from({ length: 120 }, (_, i) => 100 - i * 0.25), 4 * HOUR, at - 120 * 4 * HOUR, 1),
  };
}

/** 1h: a choppy uptrend, a pullback of `pairs` down-zigzags (+up, −down), then a small bounce. */
export function pullbackH1(pairs = 9, up = 0.4, down = 1.2) {
  const closes: number[] = [];
  let p = 80;
  for (let i = 0; i < 196 - 2 * pairs; i++) closes.push((p += i % 2 ? -0.4 : 1.0));
  for (let i = 0; i < 2 * pairs; i++) closes.push((p += i % 2 ? up : -down));
  for (const x of [0.9, 0.4, 0.7, 0.3]) closes.push((p += x));
  return series(closes, HOUR, T0, 0.8);
}

/** 1h: a choppy uptrend, a range under a pivot high, a breakout on 3× volume, two candles above. */
export function breakoutH1() {
  const closes: number[] = [];
  let p = 80;
  for (let i = 0; i < 150; i++) closes.push((p += i % 2 ? -0.4 : 1.0));
  const top = p;
  for (let i = 0; i < 42; i++) closes.push(top - 2 + 2 * Math.abs(Math.sin(i / 3)) - 0.2);
  closes.push(top + 3);
  for (let i = 0; i < 2; i++) closes.push(top + 3 - 0.3 * (i + 1));
  const h1 = series(closes, HOUR, T0, 0.8);
  h1[192] = { ...h1[192], volume: 3000 };
  return h1;
}
