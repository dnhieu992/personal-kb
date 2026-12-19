import type { DtMetrics } from '@pkb/contracts';

/** Trading metrics in R over graded plans, in time order. A win is a filled trade with r > 0. */
export function metrics(grades: { outcome: string; r: number | null }[]): DtMetrics {
  const filled = grades.filter((g) => g.outcome !== 'not_filled' && g.r !== null);
  const wins = filled.filter((g) => (g.r ?? 0) > 0).length;
  let totalR = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  let streak = 0;
  let maxLosingStreak = 0;
  for (const g of filled) {
    totalR += g.r!;
    peak = Math.max(peak, totalR);
    maxDrawdownR = Math.max(maxDrawdownR, peak - totalR);
    streak = g.r! > 0 ? 0 : streak + 1;
    maxLosingStreak = Math.max(maxLosingStreak, streak);
  }
  const r = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    plans: grades.length,
    filled: filled.length,
    fillRate: grades.length ? r(filled.length / grades.length) : 0,
    wins,
    winRate: filled.length ? r(wins / filled.length) : 0,
    expectancyR: filled.length ? r(totalR / filled.length) : 0,
    totalR: r(totalR),
    maxLosingStreak,
    maxDrawdownR: r(maxDrawdownR),
  };
}
