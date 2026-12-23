import { describe, expect, it } from 'vitest';
import { SR_DEFAULTS, srChannels, type SrBar } from './sr-channel';

/** A bar at price p with a small wick. */
const bar = (p: number): SrBar => ({ o: p, h: p + 0.5, l: p - 0.5, c: p });
/** A zigzag between lo and hi, `len` bars per leg, `legs` legs. */
function zigzag(lo: number, hi: number, len: number, legs: number): SrBar[] {
  const out: SrBar[] = [];
  for (let leg = 0; leg < legs; leg++)
    for (let k = 0; k < len; k++) {
      const t = k / len;
      out.push(bar(leg % 2 === 0 ? lo + (hi - lo) * t : hi - (hi - lo) * t));
    }
  return out;
}

describe('srChannels', () => {
  it('too few bars or no pivots: nothing', () => {
    expect(srChannels([])).toEqual([]);
    expect(srChannels(Array.from({ length: 15 }, (_, i) => bar(100 + i)))).toEqual([]);
    expect(srChannels(Array.from({ length: 100 }, (_, i) => bar(100 + i)))).toEqual([]);
  });

  it('a range market: resistance at the tops, support at the bottoms, judged by the last close', () => {
    const bars = [...zigzag(100, 120, 15, 12), ...Array.from({ length: 5 }, () => bar(110))];
    const ch = srChannels(bars);
    expect(ch.length).toBe(2);
    const res = ch.find((c) => c.kind === 'resistance')!;
    const sup = ch.find((c) => c.kind === 'support')!;
    expect(res.lo).toBeGreaterThan(110);
    expect(res.hi).toBeCloseTo(120.5, 0);
    expect(sup.hi).toBeLessThan(110);
    expect(sup.lo).toBeCloseTo(99.5, 0);
    // each holds several pivots (20 each) plus the bars that touched it
    for (const c of ch) expect(c.strength).toBeGreaterThan(60);
    expect(ch[0].strength).toBeGreaterThanOrEqual(ch[1].strength);
  });

  it('price inside a channel marks it inside; maxNumber caps the list', () => {
    const bars = [...zigzag(100, 120, 15, 12), { ...bar(120), c: 120.5 }];
    const ch = srChannels(bars);
    expect(ch.some((c) => c.kind === 'inside')).toBe(true);
    expect(srChannels(bars, { ...SR_DEFAULTS, maxNumber: 1 })).toHaveLength(1);
  });

  it('a minimum strength above what any channel holds leaves none', () => {
    const bars = zigzag(100, 120, 15, 12);
    expect(srChannels(bars, { ...SR_DEFAULTS, minStrength: 10 })).toEqual([]);
  });

  it('pivots older than the loopback are dropped', () => {
    // an old top at 200, then a long quiet range under it
    const bars = [...zigzag(150, 200, 15, 2), ...zigzag(100, 120, 15, 30)];
    const tops = (lb: number) => srChannels(bars, { ...SR_DEFAULTS, loopback: lb, minStrength: 1 }).filter((c) => c.hi > 150);
    expect(tops(290)).toEqual([]);
  });

  it('close/open uses candle bodies, not wicks', () => {
    const bars = zigzag(100, 120, 15, 12).map((b) => ({ ...b, h: b.h + 3, l: b.l - 3 }));
    const wick = srChannels(bars);
    const bodyCh = srChannels(bars, { ...SR_DEFAULTS, source: 'close-open' });
    expect(Math.max(...wick.map((c) => c.hi))).toBeGreaterThan(Math.max(...bodyCh.map((c) => c.hi)));
  });
});
