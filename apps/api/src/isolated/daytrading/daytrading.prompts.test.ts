import { describe, expect, it } from 'vitest';
import { applyReview, filterLessons, LESSONS_SCHEMA, noTradeText, REVIEW_SCHEMA, reviewPrompt } from './daytrading.prompts';
import type { Draft } from './domain/types';

const long = (symbol: string): Draft => ({ symbol, verdict: 'long', setup: 'pullback', entry: 1, tp: 2, sl: 0.5, rr: 2, reason: 'setup', indicators: {} });
const none = (symbol: string): Draft => ({ symbol, verdict: 'no_trade', setup: null, entry: null, tp: null, sl: null, rr: null, reason: 'trend', indicators: {} });

describe('applyReview', () => {
  it('keeps decisions for candidates only; a missing candidate stays undecided', () => {
    const drafts = [long('ETHUSDT'), long('SOLUSDT'), none('ADAUSDT')];
    const m = applyReview(drafts, {
      overview: 'x',
      decisions: [
        { symbol: 'ethusdt', decision: 'skip', rationale: ' Unlock lớn hôm nay. ' },
        { symbol: 'XRPUSDT', decision: 'keep', rationale: 'không phải ứng viên' },
        { symbol: 'ADAUSDT', decision: 'keep', rationale: 'không phải ứng viên' },
      ],
    });
    expect(m.get('ETHUSDT')).toEqual({ decision: 'skip', rationale: 'Unlock lớn hôm nay.' });
    expect(m.has('SOLUSDT')).toBe(false);
    expect(m.has('XRPUSDT')).toBe(false);
    expect(m.has('ADAUSDT')).toBe(false);
  });
});

describe('filterLessons', () => {
  it('drops lessons and switch-offs whose journal sample is under 20 filled trades', () => {
    const counts: Record<string, number> = { 'coin SOLUSDT': 25, 'setup pullback': 5 };
    const r = filterLessons(
      {
        lessons: [
          { text: 'a', group: 'coin SOLUSDT', trades: 25 },
          { text: 'b', group: 'setup pullback', trades: 40 },
          { text: 'c', group: 'made up', trades: 99 },
        ],
        disable: [
          { symbol: 'solusdt', setup: 'breakout_retest', reason: 'x' },
          { symbol: 'ETHUSDT', setup: 'pullback', reason: 'y' },
        ],
      },
      (g) => counts[g] ?? null,
      (s, setup) => (s === 'SOLUSDT' && setup === 'breakout_retest' ? 21 : 3),
    );
    expect(r.lessons.map((l) => l.text)).toEqual(['a']);
    expect(r.disable.map((d) => d.symbol)).toEqual(['solusdt']);
  });
});

describe('prompts and schemas', () => {
  it('the review prompt lists candidates and the coins left out', () => {
    const p = reviewPrompt({ date: '2026-12-18', btcDowntrend: false, drafts: [long('ETHUSDT'), none('ADAUSDT')], stats: '', memory: '' });
    expect(p).toContain('ETHUSDT: pullback');
    expect(p).toContain('ADAUSDT: trend');
  });

  it('schemas follow the strict-tool rules (all keys required, no extra keys)', () => {
    const check = (s: any): void => {
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
        Object.values(s.properties).forEach(check);
      }
      if (s.type === 'array') check(s.items);
    };
    check(REVIEW_SCHEMA);
    check(LESSONS_SCHEMA);
  });

  it('every no-trade reason has Vietnamese text', () => {
    for (const r of ['btc_downtrend', 'trend', 'liquidity', 'volatility', 'no_setup', 'rr', 'disabled', 'no_data'] as const) expect(noTradeText(r, {}).length).toBeGreaterThan(10);
  });
});
