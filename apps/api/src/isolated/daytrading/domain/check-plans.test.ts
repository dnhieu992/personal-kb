import type { DtAgentPlans } from '@pkb/contracts';
import { describe, expect, it } from 'vitest';
import { checkPlans, netRR, roundToTick } from './check-plans';

describe('netRR and roundToTick', () => {
  it('net R:R takes the fee off both legs', () => {
    expect(netRR(100, 110, 95, 0.1)).toBeCloseTo(9.79 / 5.195, 6);
  });

  it('rounds to the tick grid without float noise', () => {
    expect(roundToTick(3420.1234, 0.01)).toBe(3420.12);
    expect(roundToTick(0.000123456, 0.00000001)).toBe(0.00012346);
    expect(roundToTick(3420.129, 0.01, 'floor')).toBe(3420.12);
    expect(roundToTick(12.5, 0.5)).toBe(12.5);
  });
});

describe('checkPlans', () => {
  const quotes = new Map([
    ['ETHUSDT', { price: 1515.79, tickSize: 0.01 }],
    ['LINKUSDT', { price: 7.839, tickSize: 0.001 }],
    ['POLUSDT', { price: 0.05991, tickSize: 0.00001 }],
    ['SOLUSDT', { price: 120, tickSize: 0.01 }],
  ]);
  const plan = (symbol: string, entry: number, take_profit: number, stop_loss: number, confidence: 'low' | 'medium' | 'high' = 'medium', risk: 'safe' | 'medium' | 'risk' | 'high_risk' = 'risk') => ({
    symbol,
    entry,
    take_profit,
    stop_loss,
    confidence,
    risk,
    rationale: `lý do ${symbol}`,
  });
  const out = (plans: DtAgentPlans['plans']) => ({ plans });

  it('a sound plan becomes a long draft on the tick grid with its net R:R and confidence', () => {
    const [r] = checkPlans(out([plan('ethusdt', 1480.584, 1530.019, 1460.006, 'high', 'safe')]), ['ETHUSDT'], quotes, 0.1);
    expect(r.draft).toMatchObject({ symbol: 'ETHUSDT', verdict: 'long', setup: 'claude', reason: 'setup', entry: 1480.58, tp: 1530.01, sl: 1460, risk: 'safe' });
    expect(r.draft.rr).toBeCloseTo(netRR(1480.58, 1530.01, 1460, 0.1), 3);
    expect(r.draft.indicators).toMatchObject({ price: 1515.79, confidence: 3 });
    expect(r.draft.indicators.entry_gap_pct).toBeCloseTo(2.32, 2);
    expect(r.rationale).toBe('lý do ethusdt');
  });

  it('rejects a plan whose levels are out of order, above the price, or far away; a missing coin too', () => {
    const rs = checkPlans(
      out([plan('LINKUSDT', 7.7, 7.6, 7.5), plan('POLUSDT', 0.0610, 0.0630, 0.0600), plan('SOLUSDT', 70, 80, 60)]),
      ['ETHUSDT', 'LINKUSDT', 'POLUSDT', 'SOLUSDT'],
      quotes,
      0.1,
    );
    const by = Object.fromEntries(rs.map((r) => [r.draft.symbol, r]));
    for (const s of ['ETHUSDT', 'LINKUSDT', 'POLUSDT', 'SOLUSDT']) expect(by[s].draft).toMatchObject({ verdict: 'no_trade', reason: 'invalid', entry: null, risk: null });
    expect(by.ETHUSDT.rationale).toMatch(/không trả kế hoạch/);
    expect(by.LINKUSDT.rationale).toMatch(/SL < entry < TP/);
    expect(by.POLUSDT.rationale).toMatch(/cao hơn giá hiện tại/);
    expect(by.SOLUSDT.rationale).toMatch(/quá xa/);
  });

  it('an entry a hair above the price (it moved while Claude thought) is kept; coins outside the watchlist are ignored', () => {
    const rs = checkPlans(out([plan('ETHUSDT', 1520, 1560, 1500), plan('XRPUSDT', 1, 2, 0.5)]), ['ETHUSDT'], quotes, 0.1);
    expect(rs.map((r) => [r.draft.symbol, r.draft.verdict])).toEqual([['ETHUSDT', 'long']]);
  });

  it('a coin with no price is invalid, not a crash', () => {
    const [r] = checkPlans(out([plan('ADAUSDT', 1, 2, 0.5)]), ['ADAUSDT'], quotes, 0.1);
    expect(r.draft).toMatchObject({ verdict: 'no_trade', reason: 'invalid' });
  });
});
