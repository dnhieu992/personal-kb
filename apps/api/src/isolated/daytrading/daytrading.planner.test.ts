import { describe, expect, it } from 'vitest';
import { candlesCsv, checkPlans, marketTools, PLAN_SCHEMA, plannerPrompt, PLANNER_SYSTEM, type PlanOutput } from './daytrading.planner';
import { netRR } from './domain/rules';
import type { Candle } from './domain/types';

const T = Date.UTC(2026, 11, 19, 8);
const c = (i: number, close: number): Candle => ({ openTime: T + i * 3_600_000, open: close - 1, high: close + 2, low: close - 3, close, volume: 5, quoteVolume: 7500.5, closeTime: T + (i + 1) * 3_600_000 - 1 });

describe('candlesCsv', () => {
  it('one line per candle with UTC open time', () => {
    expect(candlesCsv([c(0, 1500), c(1, 1510)])).toBe('open_time_utc,open,high,low,close,quote_volume\n2026-12-19 08:00,1499,1502,1497,1500,7501\n2026-12-19 09:00,1509,1512,1507,1510,7501');
  });
});

describe('marketTools', () => {
  const calls: unknown[][] = [];
  const binance = {
    last: async (...a: unknown[]) => (calls.push(['last', ...a]), [c(0, 1500)]),
    ticker24h: async (s: string) => ({ symbol: s, last: 1515.79, changePct: -1.2, high: 1550, low: 1490, quoteVolume: 5e8, bid: 1515.78, ask: 1515.8 }),
    depth: async (...a: unknown[]) => (calls.push(['depth', ...a]), { bids: [[1515.78, 2] as [number, number]], asks: [[1515.8, 1] as [number, number]] }),
  };
  const tools = Object.fromEntries(marketTools(binance as never, () => T).map((t) => [t.name, t]));

  it('offers candles, ticker and order book with strict schemas', () => {
    expect(Object.keys(tools).sort()).toEqual(['get_candles', 'get_order_book', 'get_ticker']);
    for (const t of Object.values(tools)) expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
  });

  it('get_candles fetches closed candles up to now, limit clamped to 10..300', async () => {
    const out = await tools.get_candles.run({ symbol: 'ethusdt', interval: '4h', limit: 5000 });
    expect(out).toContain('ETHUSDT 4h, 1 closed candles');
    expect(out).toContain('2026-12-19 08:00,1499');
    expect(calls.at(-1)).toEqual(['last', 'ETHUSDT', '4h', 300, T]);
    await tools.get_candles.run({ symbol: 'ETHUSDT', interval: '1d', limit: 1 });
    expect(calls.at(-1)).toEqual(['last', 'ETHUSDT', '1d', 10, T]);
  });

  it('refuses a bad symbol or interval with a readable error', async () => {
    await expect(tools.get_candles.run({ symbol: 'ETH', interval: '1h', limit: 50 })).rejects.toThrow(/USDT pair/);
    await expect(tools.get_candles.run({ symbol: 'ETHUSDT', interval: '3m', limit: 50 })).rejects.toThrow(/interval/);
  });

  it('get_ticker and get_order_book return the numbers as text', async () => {
    expect(await tools.get_ticker.run({ symbol: 'ETHUSDT' })).toContain('last 1515.79');
    const ob = await tools.get_order_book.run({ symbol: 'ETHUSDT', limit: 7 });
    expect(ob).toContain('1515.78 x 2');
    expect(calls.at(-1)).toEqual(['depth', 'ETHUSDT', 10]);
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
  const out = (plans: PlanOutput['plans']): PlanOutput => ({ overview: 'x', plans });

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

describe('prompt and schema', () => {
  it('the schema follows the strict-tool rules', () => {
    const check = (s: any): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
        Object.values(s.properties).forEach(check);
      }
      if (s.type === 'array') check(s.items);
    };
    check(PLAN_SCHEMA);
  });

  it('the system prompt defines every risk level and ties a forced plan to high_risk', () => {
    for (const r of ['"safe"', '"medium"', '"risk"', '"high_risk"']) expect(PLANNER_SYSTEM).toContain(r);
    expect(PLANNER_SYSTEM).toMatch(/no setup.*high_risk/is);
  });

  it('the prompt names the window, the coins, the fee, past results and the notebook', () => {
    const p = plannerPrompt({ now: T, symbols: ['ETHUSDT', 'LINKUSDT'], feePct: 0.1, stats: 'ALL: 3 plans', recent: ['2026-12-18 ETHUSDT entry 1 → tp +2R'], memory: 'Bài học A' });
    for (const s of ['2026-12-19 08:00 UTC', '2026-12-20 08:00 UTC', 'ETHUSDT, LINKUSDT', '0.1%', 'ALL: 3 plans', 'tp +2R', 'Bài học A']) expect(p).toContain(s);
  });
});
