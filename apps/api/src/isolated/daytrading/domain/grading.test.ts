import { describe, expect, it } from 'vitest';
import { gradePlan, rMultiple } from './grading';
import { netRR } from './check-plans';
import { candle, HOUR } from './test-candles';

const MIN = 60_000;
const plan = { entry: 100, tp: 110, sl: 95, validFrom: candle(0, {}, MIN).openTime, validTo: candle(10, {}, MIN).openTime };
const m = (i: number, high: number, low: number, close = (high + low) / 2) => candle(i, { high, low, close, open: close }, MIN);

describe('gradePlan', () => {
  it('not filled when price never reaches the entry', () => {
    expect(gradePlan(plan, [m(0, 105, 101), m(1, 106, 102)], 0.1)).toMatchObject({ outcome: 'not_filled', r: null, filledAt: null });
  });

  it('take profit after the fill', () => {
    const g = gradePlan(plan, [m(0, 103, 99.5), m(1, 111, 104)], 0.1);
    expect(g.outcome).toBe('tp');
    expect(g.exitPrice).toBe(110);
    expect(g.r).toBeCloseTo(netRR(100, 110, 95, 0.1), 10); // a TP hit earns exactly the planned net R:R
    expect(g.filledAt).toBe(m(0, 0, 0).openTime);
  });

  it('stop loss after the fill', () => {
    const g = gradePlan(plan, [m(0, 103, 99.5), m(1, 101, 94)], 0.1);
    expect(g.outcome).toBe('sl');
    expect(g.r).toBeCloseTo(-1, 10); // 1R = what an SL hit really loses, fees included
  });

  it('a candle touching both TP and SL counts as SL', () => {
    expect(gradePlan(plan, [m(0, 103, 99.5), m(1, 112, 94)], 0.1).outcome).toBe('sl');
  });

  it('the fill candle touching SL counts as SL', () => {
    expect(gradePlan(plan, [m(0, 103, 94)], 0.1).outcome).toBe('sl');
  });

  it('expires at the last close when neither level is touched', () => {
    const g = gradePlan(plan, [m(0, 103, 99.5), m(1, 104, 101, 102)], 0.1);
    expect(g).toMatchObject({ outcome: 'expired', exitPrice: 102 });
    expect(g.r).toBeCloseTo(rMultiple(100, 102, 95, 0.1), 10);
  });

  it('ignores candles outside the validity window', () => {
    const before = candle(-1, { high: 120, low: 90, close: 100 }, MIN);
    const after = candle(10, { high: 120, low: 90, close: 100 }, MIN);
    expect(gradePlan(plan, [before, m(0, 105, 101), after], 0.1).outcome).toBe('not_filled');
  });

  it('does not credit a TP inside the fill candle (order unknown) and expires instead', () => {
    const h = { ...plan, validTo: plan.validFrom + 24 * HOUR };
    const g = gradePlan(h, [candle(0, { high: 111, low: 99, close: 105 }, HOUR, plan.validFrom)], 0.1);
    expect(g).toMatchObject({ outcome: 'expired', exitPrice: 105 });
  });
});
