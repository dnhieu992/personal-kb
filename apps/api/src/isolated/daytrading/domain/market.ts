/**
 * Pure market math for the coin list: % moves over 7 / 30 days and a day's swing from its open.
 */

export const DAY = 86_400_000;

/** The UTC day of a time, YYYY-MM-DD. */
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** 00:00 UTC of the day `ms` falls in. */
export const dayStart = (ms: number) => Math.floor(ms / DAY) * DAY;

const round = (v: number) => Number(v.toFixed(4));

/** % from `from` to `to`; null without a usable `from`. */
export function pctMove(from: number | undefined, to: number): number | null {
  if (from === undefined || !(from > 0) || !Number.isFinite(to)) return null;
  return round(((to - from) / from) * 100);
}

/**
 * % moves of the price now against the daily close `n` days before today's open, for 7, 30 and 90 days. `closes` are
 * closed daily candles, oldest first, the last one closing at today's 00:00 UTC; too few of them = null.
 */
export function longMoves(last: number, closes: number[]): { change7d: number | null; change30d: number | null; change90d: number | null } {
  const back = (n: number) => closes[closes.length - 1 - n];
  return { change7d: pctMove(back(7), last), change30d: pctMove(back(30), last), change90d: pctMove(back(90), last) };
}

/** How far a day went from its open: up to its high and down to its low, in % (up ≥ 0, down ≤ 0). */
export function swing(c: { open: number; high: number; low: number }): { upPct: number; downPct: number } | null {
  if (!(c.open > 0)) return null;
  return { upPct: Math.max(0, round(((c.high - c.open) / c.open) * 100)), downPct: Math.min(0, round(((c.low - c.open) / c.open) * 100)) };
}

/**
 * The first day to record for a coin, at most `maxDays` back from today: the day after its last one, or the whole
 * window again when what it has starts later than that (none yet, or the window was widened).
 */
export function firstMissing(have: { first: string; last: string } | null, today: number, maxDays: number): number {
  const floor = today - maxDays * DAY;
  if (!have || Date.parse(`${have.first}T00:00:00Z`) > floor) return floor;
  return Math.max(floor, Date.parse(`${have.last}T00:00:00Z`) + DAY);
}
