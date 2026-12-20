import { describe, expect, it } from 'vitest';
import { DAY, dayOf, dayStart, firstMissing, longMoves, pctMove, swing } from './market';

describe('market math', () => {
  it('days are UTC', () => {
    const t = Date.parse('2026-12-20T23:59:59Z');
    expect(dayOf(t)).toBe('2026-12-20');
    expect(dayStart(t)).toBe(Date.parse('2026-12-20T00:00:00Z'));
  });

  it('% move, null without a start', () => {
    expect(pctMove(100, 110)).toBe(10);
    expect(pctMove(200, 150)).toBe(-25);
    expect(pctMove(undefined, 1)).toBeNull();
    expect(pctMove(0, 1)).toBeNull();
  });

  it('7 / 30 / 90 day moves count back from the last close; too short a history is null', () => {
    const closes = Array.from({ length: 91 }, (_, i) => 100 + i); // the last (190) closed today at 00:00
    expect(longMoves(190, closes)).toEqual({ change7d: pctMove(183, 190), change30d: pctMove(160, 190), change90d: 90 });
    expect(longMoves(190, closes.slice(-31))).toEqual({ change7d: pctMove(183, 190), change30d: pctMove(160, 190), change90d: null });
  });

  it("a day's swing from its open", () => {
    expect(swing({ open: 100, high: 107.5, low: 96 })).toEqual({ upPct: 7.5, downPct: -4 });
    // never below the open / above it: a day that only fell has no rise
    expect(swing({ open: 100, high: 100, low: 90 })).toEqual({ upPct: 0, downPct: -10 });
    expect(swing({ open: 0, high: 1, low: 0 })).toBeNull();
  });

  it('the first day missing: after the last one, never more than maxDays back; the whole window when it starts later', () => {
    const today = Date.parse('2026-12-20T00:00:00Z');
    const have = (first: string, last: string) => ({ first, last });
    expect(firstMissing(null, today, 30)).toBe(today - 30 * DAY);
    expect(firstMissing(have('2026-11-01', '2026-12-18'), today, 30)).toBe(Date.parse('2026-12-19T00:00:00Z'));
    expect(firstMissing(have('2025-12-01', '2026-01-01'), today, 30)).toBe(today - 30 * DAY);
    expect(firstMissing(have('2026-11-20', '2026-12-19'), today, 30)).toBe(today);
    // 30 days kept, the window widened to 90: all 90 again
    expect(firstMissing(have('2026-11-20', '2026-12-19'), today, 90)).toBe(today - 90 * DAY);
  });
});
