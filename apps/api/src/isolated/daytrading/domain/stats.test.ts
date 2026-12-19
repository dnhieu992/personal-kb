import { describe, expect, it } from 'vitest';
import { journal, journalText } from './stats';
import { decisionTime, utcDateKey } from './time';

const row = (symbol: string, setup: 'pullback' | 'breakout_retest', outcome: 'tp' | 'sl' | 'not_filled', r: number | null, claude: 'keep' | 'skip' | null, v = 1, btc = false) => ({
  symbol,
  setup,
  outcome,
  rMultiple: r,
  claudeDecision: claude,
  paramsVersion: v,
  indicators: {},
  btcDowntrend: btc,
  risk: null as string | null,
});

describe('journal', () => {
  const rows = [
    row('ETHUSDT', 'pullback', 'tp', 2, 'keep'),
    row('ETHUSDT', 'pullback', 'sl', -1, 'skip'),
    row('SOLUSDT', 'breakout_retest', 'sl', -1, null, 2),
    row('SOLUSDT', 'breakout_retest', 'not_filled', null, 'keep', 2),
  ];

  it('groups graded plans by coin, setup, Claude decision and params version', () => {
    const j = journal(rows);
    expect(j.overall).toMatchObject({ plans: 4, filled: 3, totalR: 0 });
    expect(j.bySymbol.ETHUSDT).toMatchObject({ filled: 2, totalR: 1 });
    expect(j.bySetup.breakout_retest).toMatchObject({ plans: 2, filled: 1 });
    expect(j.byClaude.keep).toMatchObject({ plans: 2, filled: 1, totalR: 2 });
    expect(j.byClaude.skip).toMatchObject({ filled: 1, totalR: -1 });
    expect(j.byClaude.none).toMatchObject({ plans: 1 });
    expect(j.byParamsVersion['2']).toMatchObject({ plans: 2 });
  });

  it('groups Claude plans by risk level; plans without one are left out of that view', () => {
    const j = journal([{ ...rows[0], risk: 'safe' }, { ...rows[1], risk: 'high_risk' }, { ...rows[2], risk: 'high_risk' }, rows[3]]);
    expect(j.byRisk.safe).toMatchObject({ filled: 1, totalR: 2 });
    expect(j.byRisk.high_risk).toMatchObject({ filled: 2, totalR: -2 });
    expect(Object.keys(j.byRisk).sort()).toEqual(['high_risk', 'safe']);
    expect(journalText(j)).toMatch(/risk high_risk: plans 2/);
  });

  it('renders a compact text block with counts for prompts', () => {
    const t = journalText(journal(rows));
    expect(t).toContain('ETHUSDT');
    expect(t).toContain('pullback');
    expect(t).toMatch(/filled 3/);
  });
});

describe('time', () => {
  it('decision time is the latest 00:00 UTC at or before now', () => {
    expect(decisionTime(Date.UTC(2026, 11, 18, 5, 30))).toBe(Date.UTC(2026, 11, 18));
    expect(decisionTime(Date.UTC(2026, 11, 17, 23, 59))).toBe(Date.UTC(2026, 11, 17));
    expect(utcDateKey(Date.UTC(2026, 11, 18))).toBe('2026-12-18');
  });
});
