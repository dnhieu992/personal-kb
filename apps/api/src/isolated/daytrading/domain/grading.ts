import type { Candle, Grade } from './types';

/**
 * R multiple of a long closed at `exit`, after `feePct` % on each side. 1R is what the trade really loses at its
 * stop, fees included, so an SL hit is exactly −1R and a TP hit is exactly the plan's net R:R (`netRR`).
 */
export function rMultiple(entry: number, exit: number, sl: number, feePct: number): number {
  const f = feePct / 100;
  return (exit * (1 - f) - entry * (1 + f)) / (entry * (1 + f) - sl * (1 - f));
}

/**
 * Grades a limit buy against the candles of its validity window [validFrom, validTo):
 * filled when a low reaches the entry; then whichever of TP / SL is touched first. Cautious rules:
 * a candle touching both counts as SL; the fill candle can stop out but never takes profit
 * (we cannot tell whether its high came before the fill); untouched at the end → closed at the last close.
 */
export function gradePlan(
  p: { entry: number; tp: number; sl: number; validFrom: number; validTo: number },
  candles: Candle[],
  feePct: number,
): Grade {
  const window = candles.filter((c) => c.openTime >= p.validFrom && c.openTime < p.validTo).sort((a, b) => a.openTime - b.openTime);
  const fill = window.findIndex((c) => c.low <= p.entry);
  if (fill < 0) return { filled: false, filledAt: null, outcome: 'not_filled', exitPrice: null, r: null };
  const filledAt = window[fill].openTime;
  const done = (outcome: Grade['outcome'], exitPrice: number): Grade => ({ filled: true, filledAt, outcome, exitPrice, r: rMultiple(p.entry, exitPrice, p.sl, feePct) });
  if (window[fill].low <= p.sl) return done('sl', p.sl);
  for (let i = fill + 1; i < window.length; i++) {
    const c = window[i];
    if (c.low <= p.sl) return done('sl', p.sl);
    if (c.high >= p.tp) return done('tp', p.tp);
  }
  return done('expired', window[window.length - 1].close);
}
