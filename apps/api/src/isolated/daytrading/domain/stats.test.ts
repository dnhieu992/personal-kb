import { describe, expect, it } from 'vitest';
import { metrics } from './metrics';
import { confidenceLabel, journal, journalText, type JournalRow } from './stats';
import { decisionTime, utcDateKey } from './time';

const row = (symbol: string, setup: string, outcome: 'tp' | 'sl' | 'not_filled', r: number | null, risk: string | null = null, confidence: string | null = null): JournalRow => ({
  symbol,
  setup,
  outcome,
  rMultiple: r,
  risk,
  confidence,
});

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

describe('journal', () => {
  const rows = [
    row('ETHUSDT', 'claude', 'tp', 2, 'safe', 'high'),
    row('ETHUSDT', 'claude', 'sl', -1, 'high_risk', 'low'),
    row('SOLUSDT', 'pullback', 'sl', -1),
    row('SOLUSDT', 'claude', 'not_filled', null, 'high_risk', 'low'),
  ];

  it('groups graded plans by coin, setup, risk and confidence; old rule plans have no risk or confidence', () => {
    const j = journal(rows);
    expect(j.overall).toMatchObject({ plans: 4, filled: 3, totalR: 0 });
    expect(j.bySymbol.ETHUSDT).toMatchObject({ filled: 2, totalR: 1 });
    expect(j.bySetup.claude).toMatchObject({ plans: 3, filled: 2 });
    expect(j.byRisk.safe).toMatchObject({ filled: 1, totalR: 2 });
    expect(j.byRisk.high_risk).toMatchObject({ plans: 2, filled: 1, totalR: -1 });
    expect(Object.keys(j.byRisk).sort()).toEqual(['high_risk', 'safe']);
    expect(j.byConfidence.low).toMatchObject({ plans: 2 });
  });

  it('renders a compact text block for prompts', () => {
    const t = journalText(journal(rows));
    expect(t).toMatch(/^ALL: plans 4, filled 3/);
    expect(t).toMatch(/risk high_risk: plans 2/);
    expect(t).toMatch(/confidence high: plans 1/);
  });

  it('maps the stored confidence number to its label', () => {
    expect([confidenceLabel(1), confidenceLabel(2), confidenceLabel(3), confidenceLabel(undefined)]).toEqual(['low', 'medium', 'high', null]);
  });
});

describe('time', () => {
  it('decision time is the latest 00:00 UTC at or before now', () => {
    expect(decisionTime(Date.UTC(2026, 11, 18, 5, 30))).toBe(Date.UTC(2026, 11, 18));
    expect(decisionTime(Date.UTC(2026, 11, 17, 23, 59))).toBe(Date.UTC(2026, 11, 17));
    expect(utcDateKey(Date.UTC(2026, 11, 18))).toBe('2026-12-18');
  });
});
