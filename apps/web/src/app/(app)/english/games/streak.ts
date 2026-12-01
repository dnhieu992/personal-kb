/**
 * Daily streak shared by every English game (pure functions, no I/O).
 *
 * A day counts when you finish at least one round in any game. Every 7th day in a row
 * earns a streak freeze (at most FREEZE_MAX); missing exactly one day spends a freeze
 * instead of breaking the streak. Frozen days keep the streak alive but do not add to it.
 * Dates are local calendar days in `YYYY-MM-DD` form.
 */

export const FREEZE_EVERY = 7;
export const FREEZE_MAX = 2;

export type DayState = 'played' | 'frozen' | 'missed' | 'today' | 'future';

export interface StreakInfo {
  /** Days in the current streak (0 = no streak). */
  days: number;
  playedToday: boolean;
  /** Streak is alive but needs a round today, or it breaks (or spends a freeze) tonight. */
  atRisk: boolean;
  /** Freezes left after any the current gap already needs. */
  freezes: number;
  /** Longest streak ever. */
  best: number;
  /** Monday → Sunday of the current week. */
  week: { date: string; state: DayState }[];
}

const DAY_MS = 864e5;
const toUtc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const dayDiff = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
export const addDays = (d: string, n: number) => new Date(toUtc(d) + n * DAY_MS).toISOString().slice(0, 10);
/** Today's local date as YYYY-MM-DD. */
export const localDay = (now = new Date()) => now.toLocaleDateString('sv');

const isDay = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

/** Played days from a stored history, or rebuilt from the old `{ last, days }` streak. */
export function daysPlayed(p: { history?: string[]; streak?: { last: string; days: number } }): string[] {
  if (Array.isArray(p.history) && p.history.length) return p.history.filter(isDay);
  const s = p.streak;
  if (!s || !isDay(s.last) || s.days < 1) return [];
  return Array.from({ length: Math.min(s.days, 400) }, (_, i) => addDays(s.last, -i)).reverse();
}

/** Adds a day to a history: sorted, unique, the last `keep` days only. */
export function addPlayedDay(history: string[], day: string, keep = 400): string[] {
  return [...new Set([...history.filter(isDay), day])].sort().slice(-keep);
}

export function computeStreak(played: string[], today: string): StreakInfo {
  const days = [...new Set(played.filter((d) => isDay(d) && d <= today))].sort();
  const frozen = new Set<string>();
  let streak = 0;
  let best = 0;
  let freezes = 0;
  let prev: string | null = null;

  for (const d of days) {
    const gap = prev ? dayDiff(prev, d) : 0;
    if (!prev) streak = 1;
    else if (gap === 1) streak++;
    else if (gap === 2 && freezes > 0) {
      freezes--;
      frozen.add(addDays(prev, 1));
      streak++;
    } else streak = 1;
    if (streak % FREEZE_EVERY === 0 && freezes < FREEZE_MAX) freezes++;
    best = Math.max(best, streak);
    prev = d;
  }

  // Where does the streak stand today?
  const gapToday = prev ? dayDiff(prev, today) : Infinity;
  let current = 0;
  let atRisk = false;
  if (gapToday === 0) current = streak;
  else if (gapToday === 1) {
    current = streak;
    atRisk = true;
  } else if (gapToday === 2 && freezes > 0) {
    // Yesterday was missed: a freeze covers it, today still has to be played.
    freezes--;
    frozen.add(addDays(prev!, 1));
    current = streak;
    atRisk = true;
  }

  const playedSet = new Set(days);
  const monday = addDays(today, -((new Date(toUtc(today)).getUTCDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    const state: DayState = playedSet.has(date)
      ? 'played'
      : frozen.has(date)
        ? 'frozen'
        : date === today
          ? 'today'
          : date > today
            ? 'future'
            : 'missed';
    return { date, state };
  });

  return { days: current, playedToday: gapToday === 0, atRisk, freezes, best, week };
}
