import { describe, expect, it } from 'vitest';
import { atr, ema, nearestAbove, nearestBelow, pivots, rsi, vwapSince } from './indicators';
import { candle } from './test-candles';

describe('indicators', () => {
  it('ema is NaN until the period, seeded with the SMA', () => {
    const e = ema([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
    expect(Number.isNaN(e[0])).toBe(true);
    expect(Number.isNaN(e[1])).toBe(true);
    expect(e[2]).toBe(2);
    expect(e[9]).toBeCloseTo(9, 10);
  });

  it('rsi is 100 on a rising series and about 50 on alternating moves', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up).at(-1)).toBe(100);
    const alt = Array.from({ length: 30 }, (_, i) => (i % 2 ? 101 : 100));
    const r = rsi(alt, 14)[28];
    expect(r).toBeGreaterThan(45);
    expect(r).toBeLessThan(55);
  });

  it('atr of constant-range candles without gaps is that range', () => {
    const cs = Array.from({ length: 30 }, (_, i) => candle(i, { open: 100, high: 101, low: 99, close: 100 }));
    expect(atr(cs).at(-1)).toBeCloseTo(2, 10);
  });

  it('vwap weights the typical price by volume from a start time', () => {
    const cs = [
      candle(0, { high: 10, low: 10, close: 10, volume: 5 }),
      candle(1, { high: 10, low: 10, close: 10, volume: 1 }),
      candle(2, { high: 20, low: 20, close: 20, volume: 3 }),
    ];
    expect(vwapSince(cs, cs[1].openTime)).toBe(17.5);
  });

  it('pivots find the bottom of a V and the top of a hill', () => {
    const lows = [10, 9, 8, 7, 6, 7, 8, 9, 10].map((p, i) => candle(i, { high: p + 1, low: p, close: p }));
    expect(pivots(lows).lows).toEqual([{ i: 4, price: 6 }]);
    const highs = [5, 6, 7, 8, 9, 8, 7, 6, 5].map((p, i) => candle(i, { high: p, low: p - 1, close: p }));
    expect(pivots(highs).highs).toEqual([{ i: 4, price: 9 }]);
  });

  it('nearest levels below / above a price', () => {
    expect(nearestBelow([90, 95, 105], 100)).toBe(95);
    expect(nearestAbove([90, 95, 105], 100)).toBe(105);
    expect(nearestBelow([105], 100)).toBeNull();
  });
});
