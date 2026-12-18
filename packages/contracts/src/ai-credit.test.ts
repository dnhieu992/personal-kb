import { describe, expect, it } from 'vitest';
import { DEFAULT_DT_PARAMS, DtParams, DtSymbol } from './daytrading';
import { addUsage, priceUsd, summarizeSpend, ZERO_USAGE } from './ai-credit';

const u = (o: Partial<typeof ZERO_USAGE>) => ({ ...ZERO_USAGE, ...o });

describe('priceUsd', () => {
  it('prices every token kind and web searches for Opus 5.5', () => {
    const cost = priceUsd('claude-opus-5-5', u({ inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000, webSearchRequests: 1000 }));
    expect(cost).toBeCloseTo(4 + 20 + 0.2 + 5 + 10, 6);
  });

  it('uses the long-prompt card for Haiku 5.5 over 100k prompt tokens', () => {
    expect(priceUsd('claude-haiku-5-5', u({ inputTokens: 100_000 }))).toBeCloseTo(0.01, 6);
    expect(priceUsd('claude-haiku-5-5', u({ inputTokens: 100_001 }))).toBeCloseTo(0.0500005, 6);
  });

  it('matches suffixed ids and returns null for unknown models', () => {
    expect(priceUsd('claude-sonnet-5-5-20261201', u({ outputTokens: 1_000_000 }))).toBeCloseTo(10, 6);
    expect(priceUsd('claude-sonnet-5', u({ outputTokens: 1_000_000 }))).toBeCloseTo(10, 6);
    expect(priceUsd('gpt-9', u({ inputTokens: 5 }))).toBeNull();
  });

  it('adds usage field by field', () => {
    expect(addUsage(u({ inputTokens: 1, webSearchRequests: 2 }), u({ inputTokens: 3, outputTokens: 4 }))).toEqual(u({ inputTokens: 4, outputTokens: 4, webSearchRequests: 2 }));
  });
});

describe('summarizeSpend', () => {
  it('splits today / 7 / 30 days in the app time zone and projects a month', () => {
    const now = new Date('2026-12-18T10:00:00Z'); // 17:00 in Ho Chi Minh
    const s = summarizeSpend(
      [
        { costUsd: 1, createdAt: '2026-12-17T18:00:00Z' }, // 01:00 on the 18th in HCM → today
        { costUsd: 2, createdAt: '2026-12-15T10:00:00Z' },
        { costUsd: 4, createdAt: '2026-11-30T10:00:00Z' },
        { costUsd: 8, createdAt: '2026-10-01T10:00:00Z' },
      ],
      now,
      'Asia/Ho_Chi_Minh',
    );
    expect(s).toEqual({ todayUsd: 1, last7Usd: 3, last30Usd: 7, monthlyEstimateUsd: (3 / 7) * 30 });
  });
});

describe('day trading contracts', () => {
  it('accepts only USDT pairs and normalises case', () => {
    expect(DtSymbol.parse(' ethusdt ')).toBe('ETHUSDT');
    expect(DtSymbol.safeParse('ETHBTC').success).toBe(false);
  });

  it('default params satisfy their own schema', () => {
    expect(DtParams.parse(DEFAULT_DT_PARAMS)).toEqual(DEFAULT_DT_PARAMS);
  });
});
