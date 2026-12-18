import { DAY_MS } from './types';

/**
 * Plans are made for the UTC day: decided at 00:00 UTC (07:00 in Vietnam, right after the daily candle
 * closes) and valid for 24 hours. A run started later in the day still decides "as of" that midnight.
 */
export function decisionTime(now: number): number {
  return Math.floor(now / DAY_MS) * DAY_MS;
}

export function utcDateKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}
