import type { DtCandle } from "@pkb/contracts";
import { formatPx } from "../../api";

/**
 * What the coin chart shows and how much of it, for the width it has. A phone gets what Binance's app does there:
 * fewer, wider candles and fewer words on them.
 */

/** Bars in view when a wide chart opens. */
const OPEN_BARS = 120;
/** On a phone: px a bar gets when the chart opens, and the least it may get to keep an older buy in view too. */
const PHONE_BAR = 8;
const PHONE_BAR_MIN = 4;
/** Marks on a wide chart above which only the opened-from order's keeps its price. */
const MAX_PRICED_MARKS = 12;

/** A phone's chart (Tailwind's `sm` and up is not). */
export const isNarrow = (width: number) => width < 640;

/** The bars in view when the chart opens: the last ones, and the buy it was opened from (`focusIdx`). */
export function openRange({ count, width, focusIdx }: { count: number; width: number; focusIdx?: number }) {
  const last = count - 1;
  if (!isNarrow(width)) {
    const from = Math.min(last - OPEN_BARS, focusIdx == null ? Infinity : focusIdx - 20);
    return { from: Math.max(-2, from), to: last + 4 };
  }
  const bars = Math.floor(width / PHONE_BAR);
  const to = last + 3;
  const from = Math.min(to - bars, focusIdx == null ? Infinity : focusIdx - 8);
  if (to - from <= width / PHONE_BAR_MIN) return { from: Math.max(-2, from), to };
  // too long ago to show with today: the buy and what came after it, the rest is a swipe away
  const start = Math.max(-2, focusIdx! - Math.floor(bars / 3));
  return { from: start, to: start + bars };
}

export interface Extreme {
  idx: number;
  price: number;
}

/** The highest high and the lowest low among the bars in view (a logical range, may run past both ends). */
export function extremes(candles: DtCandle[], from: number, to: number): { high: Extreme; low: Extreme } | null {
  const a = Math.max(0, Math.ceil(from));
  const b = Math.min(candles.length - 1, Math.floor(to));
  if (a > b) return null;
  let high = a;
  let low = a;
  for (let i = a + 1; i <= b; i++) {
    if (candles[i][2] > candles[high][2]) high = i;
    if (candles[i][3] < candles[low][3]) low = i;
  }
  return { high: { idx: high, price: candles[high][2] }, low: { idx: low, price: candles[low][3] } };
}

/** The price now, and its move in this timeframe: from the close before (the bar's open when it is the only one). */
export function lastMove(candles: DtCandle[]): { price: number; pct: number; up: boolean } | null {
  const last = candles[candles.length - 1];
  if (!last) return null;
  const base = candles[candles.length - 2]?.[4] ?? last[1];
  const pct = ((last[4] - base) / base) * 100;
  return { price: last[4], pct, up: pct >= 0 };
}

/** A buy's or sale's text on the chart: its price only where there is room for it. */
export function markText(m: { tag: string; price: number; focus: boolean; marks: number; narrow: boolean }): string {
  return m.focus || (!m.narrow && m.marks <= MAX_PRICED_MARKS) ? `${m.tag} ${formatPx(m.price)}` : m.tag;
}
