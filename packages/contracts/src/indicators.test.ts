import { describe, expect, it } from 'vitest';
import { type IndBar, movingAverage, rsi, rsiDivergences, rsiStudy, RSI_DEFAULTS, volumeStudy, utBotStudy } from './indicators';

const bar = (c: number, v = 100, o = c): IndBar => ({ o, h: Math.max(o, c) + 0.5, l: Math.min(o, c) - 0.5, c, v });

describe('movingAverage', () => {
  it('sma, wma, ema and smma over a series with leading nulls', () => {
    const xs = [null, 1, 2, 3, 4, 5];
    expect(movingAverage(xs, 3, 'sma')).toEqual([null, null, null, 2, 3, 4]);
    // wma(3) of 1,2,3 = (1+4+9)/6
    expect(movingAverage(xs, 3, 'wma')[3]).toBeCloseTo(14 / 6);
    const ema = movingAverage(xs, 3, 'ema');
    expect(ema[3]).toBe(2);
    expect(ema[4]).toBeCloseTo(0.5 * 4 + 0.5 * 2);
    const smma = movingAverage(xs, 3, 'smma');
    expect(smma[4]).toBeCloseTo((2 * 2 + 4) / 3);
  });
  it('is all null with too few values', () => {
    expect(movingAverage([1, 2], 3, 'sma')).toEqual([null, null]);
  });
});

describe('rsi', () => {
  it('is 100 when the price only rises, 0 when it only falls, 50 when it zigzags evenly', () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up, 14)[13]).toBeNull();
    expect(rsi(up, 14)[14]).toBe(100);
    expect(rsi([...up].reverse(), 14)[20]).toBe(0);
    const zig = Array.from({ length: 30 }, (_, i) => (i % 2 ? 101 : 100));
    expect(rsi(zig, 14)[29]).toBeGreaterThan(45);
    expect(rsi(zig, 14)[29]).toBeLessThan(55);
  });
});

describe('rsiStudy', () => {
  it('adds Bollinger Bands around the SMA of the RSI', () => {
    const bars = Array.from({ length: 60 }, (_, i) => bar(100 + 5 * Math.sin(i / 3)));
    const s = rsiStudy(bars, { ...RSI_DEFAULTS, maType: 'sma-bb' });
    const i = 59;
    expect(s.ma[i]).not.toBeNull();
    expect(s.upper[i]! - s.ma[i]!).toBeCloseTo(s.ma[i]! - s.lower[i]!);
    expect(s.upper[i]!).toBeGreaterThan(s.ma[i]!);
    expect(s.divergences).toEqual([]);
    expect(rsiStudy(bars, { ...RSI_DEFAULTS, maType: 'none' }).ma.every((v) => v == null)).toBe(true);
  });
});

describe('rsiDivergences', () => {
  it('finds a bullish divergence: price lower low, RSI higher low', () => {
    const n = 40;
    const bars = Array.from({ length: n }, () => bar(100));
    bars[10] = { ...bars[10], l: 90 };
    bars[25] = { ...bars[25], l: 85 };
    const r: (number | null)[] = Array.from({ length: n }, () => 50);
    r[10] = 20;
    r[25] = 30;
    expect(rsiDivergences(bars, r)).toEqual([{ idx: 25, from: 10, kind: 'bull' }]);
  });
  it('finds a bearish divergence and ignores pivots too far apart', () => {
    const n = 100;
    const bars = Array.from({ length: n }, () => bar(100));
    bars[10] = { ...bars[10], h: 110 };
    bars[20] = { ...bars[20], h: 115 };
    bars[90] = { ...bars[90], h: 120 };
    const r: (number | null)[] = Array.from({ length: n }, () => 50);
    r[10] = 80;
    r[20] = 70;
    r[90] = 60; // 70 bars after the last pivot: out of range
    expect(rsiDivergences(bars, r)).toEqual([{ idx: 20, from: 10, kind: 'bear' }]);
  });
});

describe('volumeStudy', () => {
  it('levels each bar against the average volume', () => {
    const bars = [bar(1, 100), bar(1, 100), bar(1, 100), bar(2, 150, 1), bar(1, 260, 2), bar(1, 500)];
    const s = volumeStudy(bars, { length: 3, maType: 'sma' });
    expect(s.avg.slice(0, 3)).toEqual([null, null, 100]);
    expect(s.level).toEqual([0, 0, 1, 1, 1, 1]); // the average counts the bar itself
    expect(s.up[3]).toBe(true);
    expect(s.up[4]).toBe(false);
    const big = volumeStudy([bar(1, 10), bar(1, 10), bar(1, 100)], { length: 2, maType: 'sma' });
    expect(big.level[2]).toBe(1);
    expect(volumeStudy([bar(1, 10), bar(1, 10), bar(1, 10), bar(1, 100)], { length: 3, maType: 'sma' }).level[3]).toBe(2);
  });
});

describe('UT Bot', () => {
  const bar = (c: number): IndBar => ({ o: c, h: c + 1, l: c - 1, c, v: 1 });

  it('trails the close by key × ATR, only with the trend, and flips on a close through it', () => {
    const s = utBotStudy([10, 11, 12, 11, 7, 8, 7, 12].map(bar), { key: 2, atrLength: 1 });
    // ATR 1 bar = the true range: 2, 2, 2, 2, 5, 2, 2, 6
    expect(s.stop).toEqual([6, 7, 8, 8, 17, 12, 11, 0]);
    expect(s.up).toEqual([true, true, true, true, false, false, false, true]);
    expect(s.signals).toEqual([{ idx: 4, side: 'sell' }, { idx: 7, side: 'buy' }]);
  });

  it('has no stop and no signal before the ATR is known', () => {
    const s = utBotStudy([10, 11, 12, 5].map(bar), { key: 1, atrLength: 3 });
    expect(s.stop.slice(0, 2)).toEqual([null, null]);
    expect(s.stop[2]).toBe(10);
    expect(s.signals).toEqual([{ idx: 3, side: 'sell' }]);
    expect(utBotStudy([], { key: 3, atrLength: 10 })).toEqual({ stop: [], up: [], signals: [] });
  });
});
