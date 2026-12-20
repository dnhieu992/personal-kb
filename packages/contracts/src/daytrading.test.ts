import { describe, expect, it } from 'vitest';
import { AgentTokenInput } from './agent';
import { DtAgentSignalQuery, DtAgentSignals, DtManualSignal, DtNoteInput, DtWatchAdd, DtOrderQuery, DtPageQuery, DtSignalResult, DtSizeRow, DtSymbol, DtSetExits, DtSignalQuery, DtRange, DtPricesQuery, unrealisedPnl } from './daytrading';

const signal = { symbol: 'ethusdt', entry: 100, take_profit: 104, stop_loss: 98, confidence: 'medium', risk: 'safe', rationale: 'x' };

describe('day trading contracts', () => {
  it('symbols are Binance spot USDT pairs, upper-cased', () => {
    expect(DtSymbol.parse(' ethusdt ')).toBe('ETHUSDT');
    expect(DtSymbol.safeParse('ETHBTC').success).toBe(false);
  });

  it('an agent signal is a long (SL < entry < TP) with a risk level; chart, analysis and validity default', () => {
    const p = DtAgentSignals.parse({ overview: 'o', model: 'm', signals: [signal] });
    expect(p.signals[0]).toMatchObject({ symbol: 'ETHUSDT', chart: [], analysis: {}, validHours: 24 });
    expect(DtAgentSignals.safeParse({ overview: 'o', model: 'm', signals: [{ ...signal, stop_loss: 101 }] }).success).toBe(false);
    expect(DtAgentSignals.safeParse({ overview: 'o', model: 'm', signals: [{ ...signal, risk: undefined }] }).success).toBe(false);
    expect(DtAgentSignals.safeParse({ overview: 'o', model: 'm', signals: [{ ...signal, chart: [[1, 2, 3]] }] }).success).toBe(false);
  });

  it('a result names its outcome; a manual setup needs a risk level and a long shape', () => {
    expect(DtSignalResult.parse({ outcome: 'tp' })).toMatchObject({ filledAt: null, chart: [] });
    expect(DtSignalResult.safeParse({ outcome: 'won' }).success).toBe(false);
    expect(DtManualSignal.safeParse({ symbol: 'SOLUSDT', entry: 10, take_profit: 12, stop_loss: 9 }).success).toBe(false);
    expect(DtManualSignal.parse({ symbol: 'SOLUSDT', entry: 10, take_profit: 12, stop_loss: 9, risk: 'risk' }).rationale).toBe('');
  });

  it('a size row has a non-negative USDT cap per risk level', () => {
    expect(DtSizeRow.safeParse({ safe: 100, medium: 50, risk: 20, high_risk: 0 }).success).toBe(true);
    expect(DtSizeRow.safeParse({ safe: -1, medium: 50, risk: 20, high_risk: 0 }).success).toBe(false);
    expect(DtSizeRow.safeParse({ safe: 100, medium: 50, risk: 20 }).success).toBe(false);
  });

  it('pages default to 20 rows, cap at 100, and take a UUID cursor; orders filter on open / closed / all', () => {
    expect(DtPageQuery.parse({})).toEqual({ limit: 20 });
    expect(DtPageQuery.parse({ limit: '50' }).limit).toBe(50);
    expect(DtPageQuery.safeParse({ limit: 500 }).success).toBe(false);
    expect(DtPageQuery.safeParse({ cursor: 'x; DROP TABLE' }).success).toBe(false);
    expect(DtOrderQuery.parse({}).status).toBe('all');
    expect(DtOrderQuery.safeParse({ status: 'pending' }).success).toBe(false);
  });

  it('agent token scopes are de-duplicated and must be known', () => {
    expect(AgentTokenInput.parse({ name: 'studio', scopes: ['daytrading:read', 'daytrading:read'] }).scopes).toEqual(['daytrading:read']);
    expect(AgentTokenInput.safeParse({ name: 'studio', scopes: ['admin'] }).success).toBe(false);
  });

  it('watchlist symbols are normalised like every symbol', () => {
    expect(DtWatchAdd.parse({ symbol: ' ethusdt ' }).symbol).toBe('ETHUSDT');
    expect(DtWatchAdd.safeParse({ symbol: 'ETH' }).success).toBe(false);
  });

  it('a note needs text; evidence defaults to empty', () => {
    expect(DtNoteInput.parse({ text: ' wait for volume ' })).toEqual({ text: 'wait for volume', evidence: '' });
    expect(DtNoteInput.safeParse({ text: '  ' }).success).toBe(false);
  });

  it('the agent signal query defaults to all and knows to_grade / graded', () => {
    expect(DtAgentSignalQuery.parse({}).state).toBe('all');
    expect(DtAgentSignalQuery.parse({ state: 'to_grade', limit: '100' })).toMatchObject({ state: 'to_grade', limit: 100 });
    expect(DtAgentSignalQuery.safeParse({ state: 'open' }).success).toBe(false);
  });

  it('a range: either end optional, from before to', () => {
    expect(DtRange.parse({})).toEqual({});
    expect(DtRange.parse({ from: '2026-12-19T00:00:00.000Z' })).toEqual({ from: '2026-12-19T00:00:00.000Z' });
    expect(DtRange.safeParse({ from: '2026-12-20T00:00:00Z', to: '2026-12-19T00:00:00Z' }).success).toBe(false);
    expect(DtRange.safeParse({ from: 'yesterday' }).success).toBe(false);
    expect(DtOrderQuery.parse({ status: 'open', from: '2026-12-19T00:00:00+07:00' })).toMatchObject({ status: 'open', limit: 20 });
  });

  it('signals filter: all by default, or ordering', () => {
    expect(DtSignalQuery.parse({}).filter).toBe('all');
    expect(DtSignalQuery.parse({ filter: 'ordering' }).filter).toBe('ordering');
    expect(DtSignalQuery.safeParse({ filter: 'open' }).success).toBe(false);
  });

  it('TP / SL: either or both (null removes one); both need the stop below the take profit', () => {
    expect(DtSetExits.parse({ tp: 3, sl: 2 })).toEqual({ tp: 3, sl: 2 });
    expect(DtSetExits.parse({ tp: 3 })).toEqual({ tp: 3 });
    expect(DtSetExits.parse({ sl: null })).toEqual({ sl: null });
    expect(DtSetExits.safeParse({}).success).toBe(false);
    expect(DtSetExits.safeParse({ tp: 2, sl: 3 }).success).toBe(false);
    expect(DtSetExits.safeParse({ tp: 3, sl: 0 }).success).toBe(false);
  });

  it('prices are asked for a comma list of pairs, deduplicated and upper-cased', () => {
    expect(DtPricesQuery.parse({ symbols: 'nearusdt, ETHUSDT,NEARUSDT' }).symbols).toEqual(['NEARUSDT', 'ETHUSDT']);
    expect(DtPricesQuery.safeParse({ symbols: '' }).success).toBe(false);
    expect(DtPricesQuery.safeParse({ symbols: 'ETHBTC' }).success).toBe(false);
  });

  it('unrealised P&L: held coins at the price less a 0.1% sale fee, less the cost still to earn back', () => {
    // 10.471 NEAR held, 24.99957 USDT spent: at 2.5 → 26.1775 × 0.999 − 24.99957
    expect(unrealisedPnl({ heldQty: 10.471, costLeftUsdt: 24.99957 }, 2.5)).toBeCloseTo(26.1775 * 0.999 - 24.99957, 8);
    // half already sold for 15: the cost left is 25 − 15
    expect(unrealisedPnl({ heldQty: 5, costLeftUsdt: 10 }, 2)).toBeCloseTo(10 * 0.999 - 10, 8);
    expect(unrealisedPnl({ heldQty: null, costLeftUsdt: null }, 2)).toBeNull();
    expect(unrealisedPnl({ heldQty: 1, costLeftUsdt: 1 }, 0)).toBeNull();
  });
});
