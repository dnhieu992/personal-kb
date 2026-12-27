import { describe, expect, it } from 'vitest';
import { AgentTokenInput } from './agent';
import { DtAnalysisInput, DtAgentSignalQuery, DtAgentSignals, DtManualSignal, DtNoteInput, DtWatchAdd, DtWatchSet, DtCandleQuery, DtOrderQuery, DtPageQuery, DtSignalResult, DtSizeRow, DtSymbol, DtSetExits, DtSignalQuery, DtRange, DtPricesQuery, unrealisedPnl, DtSignalFill, swingOf, swingDay, signalStage, trailLevel } from './daytrading';

const signal = { symbol: 'ethusdt', entry: 100, take_profit: 104, stop_loss: 98, confidence: 'medium', risk: 'safe', rationale: 'x' };

describe('day trading contracts', () => {
  it("a coin's chart: one of its timeframes, D1 unless said", () => {
    expect(DtCandleQuery.parse({ symbol: 'solusdt' })).toEqual({ symbol: 'SOLUSDT', interval: '1d' });
    for (const interval of ['1w', '1d', '4h', '1h', '30m', '15m', '5m']) expect(DtCandleQuery.parse({ symbol: 'SOLUSDT', interval }).interval).toBe(interval);
    expect(DtCandleQuery.safeParse({ symbol: 'SOLUSDT', interval: '1M' }).success).toBe(false);
    expect(DtCandleQuery.safeParse({ interval: '1h' }).success).toBe(false);
  });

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
    // a run with nothing to buy is only its overview
    expect(DtAgentSignals.parse({ overview: 'BTC under its average: standing aside', model: 'm', signals: [] }).signals).toEqual([]);
    expect(DtAgentSignals.safeParse({ overview: '', model: 'm', signals: [] }).success).toBe(false);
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
    // a coin of the list is switched on or off, or rated 0 (not rated) to 5 stars
    expect(DtWatchSet.parse({ enabled: false })).toEqual({ enabled: false });
    expect(DtWatchSet.parse({ rating: 5 })).toEqual({ rating: 5 });
    expect(DtWatchSet.safeParse({ rating: 6 }).success).toBe(false);
    expect(DtWatchSet.safeParse({ rating: 2.5 }).success).toBe(false);
    expect(DtWatchSet.safeParse({}).success).toBe(false);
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

  // ---- the Swing Trader on the page ----
  const rules = { breakout: 20, stopAtr: 3, atrN: 14, tpR: 3, trailLow: 10, gateMa: 50, fillDays: 3, maxHoldDays: null };
  const sizing = { riskPct: 1, maxPosPct: 20, maxPositions: 5 };
  const gate = { open: false, close: 45047.5, ma: 59005.8, gapPct: -23.7, maDays: 50 };
  const scan = { system: 'swing-v1', day: '2026-12-21', gate, rules, sizing, slots: { used: 0, max: 5 }, breakouts: [], coins: [{ symbol: 'ETHUSDT', close: 2100, toBreakoutPct: 16 }], toClose: [] };
  const candidate = { symbol: 'SOLUSDT', entry: 100, stop_loss: 85, take_profit: 145, level: 97, atrPct: 5, stopPct: 15, sizePct: 6.7, rr: 2.96, strength: 31.2 };

  it('a run may carry what the swing scan saw; without it the run is still taken', () => {
    const p = DtAgentSignals.parse({ overview: 'o', model: 'm', signals: [], scan });
    expect(p.scan?.gate.open).toBe(false);
    expect(p.scan?.coins[0]).toEqual({ symbol: 'ETHUSDT', close: 2100, toBreakoutPct: 16 });
    expect(DtAgentSignals.parse({ overview: 'o', model: 'm', signals: [] }).scan).toBeUndefined();
    expect(DtAgentSignals.safeParse({ overview: 'o', model: 'm', signals: [], scan: { ...scan, gate: { open: 'no' } } }).success).toBe(false);
  });

  it('the day in one word: gate shut, no breakout, no room, or setups', () => {
    const open = { ...gate, open: true, gapPct: 3.1 };
    expect(swingDay({ ...scan })).toBe('gate_shut');
    expect(swingDay({ ...scan, gate: open })).toBe('no_breakout');
    expect(swingDay({ ...scan, gate: open, breakouts: [{ symbol: 'SOLUSDT', state: 'no_slot' }, { symbol: 'ETHUSDT', state: 'running' }] })).toBe('no_room');
    expect(swingDay({ ...scan, gate: open, breakouts: [{ symbol: 'ETHUSDT', state: 'running' }] })).toBe('no_breakout');
    expect(swingDay({ ...scan, gate: open, breakouts: [{ symbol: 'SOLUSDT', state: 'sent' }, { symbol: 'ADAUSDT', state: 'no_slot' }] })).toBe('setups');
  });

  it('a swing signal is read from its analysis; any other analysis is not one', () => {
    const a = { system: 'swing-v1', setup: 'breakout20', verdict: 'take', day: '2026-12-21', rules, sizing, gate: { ...gate, open: true }, candidate };
    expect(swingOf(a)).toMatchObject({ verdict: 'take', candidate: { level: 97, sizePct: 6.7 }, rules: { trailLow: 10 } });
    expect(swingOf({ trend: 'up', checklist: { passed: 4 } })).toBeNull();
    expect(swingOf({ ...a, system: 'daytrade' })).toBeNull();
    expect(swingOf({ ...a, candidate: { symbol: 'SOLUSDT' } })).toBeNull();
    expect(swingOf(undefined)).toBeNull();
  });

  it('where a signal stands: a swing setup waits, is held, then ends; an old one is live until its validity is over', () => {
    const now = Date.parse('2026-12-23T00:00:00Z');
    const s = { outcome: null, filledAt: null, validTo: '2026-12-25T00:00:00.000Z' };
    expect(signalStage(s, true, now)).toBe('waiting');
    expect(signalStage({ ...s, filledAt: '2026-12-22T10:00:00.000Z' }, true, now)).toBe('holding');
    expect(signalStage({ ...s, validTo: '2026-12-22T00:00:00.000Z' }, true, now)).toBe('checking');
    expect(signalStage({ ...s, outcome: 'expired', filledAt: '2026-12-22T10:00:00.000Z' }, true, now)).toBe('rule_exit');
    expect(signalStage({ ...s, outcome: 'tp' }, true, now)).toBe('tp');
    expect(signalStage(s, false, now)).toBe('live');
    expect(signalStage({ ...s, validTo: '2026-12-22T00:00:00.000Z' }, false, now)).toBe('ended');
    expect(signalStage({ ...s, outcome: 'expired' }, false, now)).toBe('expired');
  });

  it('the trail is the lowest low of the last closed days, only when those days are all there and fresh', () => {
    const now = Date.parse('2026-12-23T08:00:00Z');
    const day = (d: string, low: number) => ({ symbol: 'SOLUSDT', day: d, open: 10, high: 12, low, close: 11, upPct: 20, downPct: -10 });
    const days = [day('2026-12-22', 9.5), day('2026-12-21', 9.1), day('2026-12-20', 9.8)];
    expect(trailLevel(days, 3, now)).toBe(9.1);
    expect(trailLevel(days, 2, now)).toBe(9.1);
    expect(trailLevel(days, 4, now)).toBeNull();
    expect(trailLevel([day('2026-12-22', 9.5), day('2026-12-20', 9.1), day('2026-12-19', 9.8)], 3, now)).toBeNull();
    expect(trailLevel(days, 3, Date.parse('2026-12-26T08:00:00Z'))).toBeNull();
    expect(trailLevel(days, null, now)).toBeNull();
  });

  it('a paper fill is a time', () => {
    expect(DtSignalFill.parse({ filledAt: '2026-12-22T10:00:00.000Z' }).filledAt).toBe('2026-12-22T10:00:00.000Z');
    expect(DtSignalFill.safeParse({ filledAt: 'yesterday' }).success).toBe(false);
  });
});

describe('DtAnalysisInput', () => {
  const img = '/api/uploads/images/aW1hZ2VzL2EucG5n';
  it('takes text, images, or both, and trims the text', () => {
    expect(DtAnalysisInput.parse({ text: '  BTC yếu\n- chờ 48k  ' })).toEqual({ text: 'BTC yếu\n- chờ 48k', images: [] });
    expect(DtAnalysisInput.parse({ text: '', images: [img] }).images).toEqual([img]);
  });
  it('refuses an empty one', () => {
    expect(DtAnalysisInput.safeParse({ text: '  ' }).success).toBe(false);
  });
  it('takes only images uploaded here, never another address', () => {
    for (const bad of ['https://evil.example/a.png', 'javascript:alert(1)', '/api/uploads/images/../x', '/api/auth/logout'])
      expect(DtAnalysisInput.safeParse({ text: 'a', images: [bad] }).success).toBe(false);
  });
});
