import { DEFAULT_DT_PARAMS } from '@pkb/contracts';
import { describe, expect, it } from 'vitest';
import { aggregate, backtest, GRID_SIZE, metrics, splitPoint, tune } from './backtest';
import type { History } from './backtest';
import { DAY, T0 } from './test-candles';
import type { Candle } from './types';

const M15 = 15 * 60_000;

/** Deterministic random walk with drift on 15m candles (LCG), aggregated up. */
function coin(days: number, seed: number, drift = 0.00004, vol = 0.004): History['coins'][string] {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296) - 0.5;
  const m15: Candle[] = [];
  let p = 100;
  for (let i = 0; i < days * 96; i++) {
    const open = p;
    p = p * (1 + drift + vol * rnd());
    const high = Math.max(open, p) * (1 + Math.abs(rnd()) * vol);
    const low = Math.min(open, p) * (1 - Math.abs(rnd()) * vol);
    const volume = 20_000 + 10_000 * (rnd() + 0.5);
    m15.push({ openTime: T0 + i * M15, open, high, low, close: p, volume, quoteVolume: volume * p, closeTime: T0 + (i + 1) * M15 - 1 });
  }
  return { m15, h1: aggregate(m15, 4), h4: aggregate(m15, 16), d1: aggregate(m15, 96), tickSize: 0.0001 };
}

function history(days = 120): History {
  const btc = coin(days, 1, 0.00005);
  return { btc: { d1: btc.d1, h4: btc.h4 }, coins: { ETHUSDT: coin(days, 7), SOLUSDT: coin(days, 13, 0.00006, 0.006) } };
}

const P = { ...DEFAULT_DT_PARAMS, minQuoteVolume: 0 };

describe('metrics', () => {
  it('fill rate, win rate, expectancy, streak and drawdown in R', () => {
    const g = (outcome: 'tp' | 'sl' | 'not_filled', r: number | null) => ({ outcome, r });
    const m = metrics([g('tp', 2), g('sl', -1), g('sl', -1), g('not_filled', null), g('tp', 2)]);
    expect(m).toEqual({ plans: 5, filled: 4, fillRate: 0.8, wins: 2, winRate: 0.5, expectancyR: 0.5, totalR: 2, maxLosingStreak: 2, maxDrawdownR: 2 });
  });

  it('empty input is all zeros', () => {
    expect(metrics([])).toMatchObject({ plans: 0, filled: 0, winRate: 0, expectancyR: 0 });
  });
});

describe('aggregate', () => {
  it('merges n candles into one (open first, close last, extremes, summed volume)', () => {
    const h = history(60).coins.ETHUSDT;
    const first = h.h1[0];
    const parts = h.m15.slice(0, 4);
    expect(first.open).toBe(parts[0].open);
    expect(first.close).toBe(parts[3].close);
    expect(first.high).toBe(Math.max(...parts.map((c) => c.high)));
    expect(first.volume).toBeCloseTo(parts.reduce((s, c) => s + c.volume, 0), 6);
    expect(first.closeTime).toBe(parts[3].closeTime);
  });
});

describe('backtest', () => {
  const h = history();
  const from = T0 + 60 * DAY;
  const to = T0 + 110 * DAY;

  it('one decision per coin per UTC day, each long graded within its day', () => {
    const r = backtest(h, P, from, to);
    expect(r.overall.plans).toBe(r.trades.filter((t) => t.draft.verdict === 'long').length);
    const days = new Set(r.trades.map((t) => t.day));
    expect(days.size).toBe(50);
    for (const t of r.trades) expect((t.day - T0) % DAY).toBe(0);
  });

  it('decisions never depend on candles after their day', () => {
    const cut = T0 + 90 * DAY;
    const mutated: History = JSON.parse(JSON.stringify(h));
    for (const c of Object.values(mutated.coins)) {
      for (const tf of ['m15', 'h1', 'h4', 'd1'] as const) for (const k of c[tf]) if (k.openTime >= cut) Object.assign(k, { high: k.high * 3, low: k.low / 3, close: k.close * 2 });
    }
    const a = backtest(h, P, from, cut).trades;
    const b = backtest(mutated, P, from, cut).trades;
    expect(b).toEqual(a);
  });
});

describe('tune', () => {
  it('splits 70/30 on a UTC day boundary', () => {
    const s = splitPoint(T0, T0 + 100 * DAY);
    expect(s).toBe(T0 + 70 * DAY);
    expect(splitPoint(T0, T0 + 101 * DAY)).toBe(T0 + 70 * DAY);
  });

  it('proposes nothing when the validation part has fewer than 30 filled trades', () => {
    const h = history(90);
    expect(tune(h, P, T0 + 60 * DAY, T0 + 90 * DAY)).toBeNull();
  });

  it('the grid covers minRR × rsiMin × slMaxAtr × setup toggles', () => {
    expect(GRID_SIZE).toBe(3 * 3 * 3 * 3);
  });
});
