import { DEFAULT_DT_PARAMS, DtParams } from '@pkb/contracts';
import { describe, expect, it } from 'vitest';
import { analyze, btcDowntrend, netRR, roundToTick, tpForNetRR } from './rules';
import { AT, breakoutH1, candle, downtrendHigherTf, HOUR, pullbackH1, uptrendHigherTf } from './test-candles';
import type { Snapshot } from './types';

const snap = (o: Partial<Snapshot> = {}): Snapshot => ({ symbol: 'ETHUSDT', ...uptrendHigherTf(), h1: pullbackH1(), quoteVolume24h: 5e7, tickSize: 0.01, ...o });
const P = (o: Partial<DtParams> = {}): DtParams => ({ ...DEFAULT_DT_PARAMS, ...o });
/** The strict rules alone (daily_limit off), as before the daily order existed. */
const STRICT = (o: Partial<DtParams> = {}): DtParams => ({ ...DEFAULT_DT_PARAMS, ...o, setups: { ...DEFAULT_DT_PARAMS.setups, daily_limit: false, ...o.setups } });

describe('analyze', () => {
  it('plans a pullback limit buy at support with SL below and TP above', () => {
    const d = analyze(snap(), false, P(), AT);
    expect(d).toMatchObject({ verdict: 'long', setup: 'pullback', reason: 'setup' });
    expect(d.sl!).toBeLessThan(d.entry!);
    expect(d.tp!).toBeGreaterThan(d.entry!);
    expect(d.entry!).toBeLessThan(d.indicators.close);
    expect(d.rr!).toBeGreaterThanOrEqual(1.8);
    expect(d.rr!).toBeCloseTo(netRR(d.entry!, d.tp!, d.sl!, 0.1), 3);
    // prices are on the tick grid
    for (const v of [d.entry!, d.sl!, d.tp!]) expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-6);
  });

  it('BTC in a downtrend blocks every coin', () => {
    expect(analyze(snap(), true, STRICT(), AT)).toMatchObject({ verdict: 'no_trade', reason: 'btc_downtrend' });
  });

  it('a coin below its daily EMA50 is no trade (trend)', () => {
    expect(analyze(snap(downtrendHigherTf()), false, STRICT(), AT).reason).toBe('trend');
  });

  it('thin volume is no trade (liquidity)', () => {
    expect(analyze(snap({ quoteVolume24h: 5_000_000 }), false, STRICT(), AT).reason).toBe('liquidity');
  });

  it('ATR% outside the band is no trade (volatility)', () => {
    expect(analyze(snap(), false, STRICT({ maxAtrPct: 0.5 }), AT).reason).toBe('volatility');
    expect(analyze(snap(), false, STRICT({ minAtrPct: 3 }), AT).reason).toBe('volatility');
  });

  it('reward:risk under the minimum after fees is no trade (rr)', () => {
    const d = analyze(snap({ h1: pullbackH1(9, 0.5, 1.1) }), false, STRICT(), AT);
    expect(d.reason).toBe('rr');
    expect(d.indicators.best_rr).toBeLessThan(1.8);
  });

  it('a setup switched off for this coin is not used', () => {
    expect(analyze(snap(), false, STRICT({ setups: { pullback: true, breakout_retest: false, daily_limit: false }, disabled: { ETHUSDT: ['pullback'] } }), AT).reason).toBe('disabled');
  });

  it('finds a breakout-retest entry at the broken level', () => {
    const d = analyze(snap({ h1: breakoutH1() }), false, P({ setups: { pullback: false, breakout_retest: true, daily_limit: false } }), AT);
    expect(d).toMatchObject({ verdict: 'long', setup: 'breakout_retest' });
    expect(d.entry!).toBeLessThan(d.indicators.close);
    expect(d.rr!).toBeGreaterThanOrEqual(1.8);
  });

  it('never looks at candles that close after the decision time', () => {
    const base = snap();
    const future = Array.from({ length: 30 }, (_, i) => candle(200 + i, { close: 500, high: 600, low: 1, volume: 1e6 }));
    const withFuture = { ...base, h1: [...base.h1, ...future] };
    expect(analyze(withFuture, false, P(), AT)).toEqual(analyze(base, false, P(), AT));
  });

  it('too little history is no trade (no_data)', () => {
    expect(analyze(snap({ h1: pullbackH1().slice(0, 30) }), false, P(), AT).reason).toBe('no_data');
  });
});

describe('analyze: daily limit order', () => {
  const blocked: [string, Snapshot, boolean, Partial<DtParams>][] = [
    ['btc_downtrend', snap(), true, {}],
    ['trend', snap(downtrendHigherTf()), false, {}],
    ['liquidity', snap({ quoteVolume24h: 5_000_000 }), false, {}],
    ['volatility', snap(), false, { maxAtrPct: 0.5 }],
    ['rr', snap({ h1: pullbackH1(9, 0.5, 1.1) }), false, {}],
  ];

  it.each(blocked)('a coin blocked by %s still gets a limit buy below price, tagged with the waived filter', (reason, s, btcDown, o) => {
    const d = analyze(s, btcDown, P(o), AT);
    expect(d).toMatchObject({ verdict: 'long', setup: 'daily_limit', reason });
    const atr = d.indicators.atr_1h;
    expect(d.entry!).toBeLessThan(d.indicators.close);
    expect(d.indicators.close - d.entry!).toBeGreaterThanOrEqual(0.25 * atr - 0.01);
    expect(d.indicators.close - d.entry!).toBeLessThanOrEqual(DEFAULT_DT_PARAMS.dailyMaxAtr * atr + 0.01);
    expect(d.sl!).toBeLessThan(d.entry!);
    expect(d.entry! - d.sl!).toBeLessThanOrEqual(DEFAULT_DT_PARAMS.slMaxAtr * atr + 0.02);
    expect(d.tp!).toBeGreaterThan(d.entry!);
    expect(d.rr!).toBeCloseTo(netRR(d.entry!, d.tp!, d.sl!, 0.1), 3);
    expect(d.rr!).toBeGreaterThanOrEqual(DEFAULT_DT_PARAMS.minRR - 0.05);
    for (const v of [d.entry!, d.sl!, d.tp!]) expect(Math.abs(v * 100 - Math.round(v * 100))).toBeLessThan(1e-6);
  });

  it('a coin that passes the strict rules keeps its strict setup', () => {
    expect(analyze(snap(), false, P(), AT)).toMatchObject({ verdict: 'long', setup: 'pullback', reason: 'setup' });
  });

  it('switched off globally or for the coin: back to no trade', () => {
    expect(analyze(snap(), true, STRICT(), AT)).toMatchObject({ verdict: 'no_trade', reason: 'btc_downtrend' });
    expect(analyze(snap(), true, P({ disabled: { ETHUSDT: ['daily_limit'] } }), AT)).toMatchObject({ verdict: 'no_trade', reason: 'btc_downtrend' });
  });

  it('only daily_limit on: every coin gets one (reason disabled)', () => {
    const d = analyze(snap(), false, P({ setups: { pullback: false, breakout_retest: false, daily_limit: true } }), AT);
    expect(d).toMatchObject({ verdict: 'long', setup: 'daily_limit', reason: 'disabled' });
  });

  it('no data stays no trade', () => {
    expect(analyze(snap({ h1: pullbackH1().slice(0, 30) }), true, P(), AT)).toMatchObject({ verdict: 'no_trade', reason: 'no_data' });
  });
});

describe('btcDowntrend', () => {
  it('true only when both the daily and the 4h point down', () => {
    expect(btcDowntrend(downtrendHigherTf(), AT)).toBe(true);
    expect(btcDowntrend(uptrendHigherTf(), AT)).toBe(false);
    expect(btcDowntrend({ d1: downtrendHigherTf().d1, h4: uptrendHigherTf().h4 }, AT)).toBe(false);
  });
});

describe('price helpers', () => {
  it('net R:R after fees', () => {
    expect(netRR(100, 110, 95, 0.1)).toBeCloseTo(9.79 / 5.195, 6);
  });

  it('tpForNetRR inverts netRR', () => {
    expect(netRR(100, tpForNetRR(100, 95, 2, 0.1), 95, 0.1)).toBeCloseTo(2, 10);
  });

  it('rounds to the tick grid', () => {
    expect(roundToTick(3420.1234, 0.01)).toBe(3420.12);
    expect(roundToTick(0.000123456, 0.00000001)).toBe(0.00012346);
    expect(roundToTick(3420.129, 0.01, 'floor')).toBe(3420.12);
    expect(roundToTick(12.5, 0.5)).toBe(12.5);
  });

  it('HOUR fixture sanity', () => expect(HOUR).toBe(3_600_000));
});
