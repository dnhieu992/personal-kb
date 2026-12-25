import { DT_AUTO_MAX_BUYS_24H, DT_AUTO_MAX_LIVE } from '@pkb/contracts';

/** The limits Claude is held to on a coin it trades on its own. Pure: the service reads the numbers, this says yes or why not. */

export interface AutoMoney {
  budgetUsdt: number;
  usedUsdt: number;
  /** closed trades since the coin was switched on */
  realisedUsdt: number;
}

/** What it may still put in. Losses take from the budget, so the budget is also about the most it can lose; profits do not add. */
export const autoLeft = (m: AutoMoney): number => Math.max(0, Number((m.budgetUsdt + Math.min(0, m.realisedUsdt) - m.usedUsdt).toFixed(8)));

/** A limit may sit this % above the price now (it fills at once), and this % under it, no more: beyond that it is a slip. */
const MAX_ABOVE = 0.5;
const MAX_BELOW = 50;
/** A take profit must clear the fees of both sides. */
const MIN_TP = 0.5;

export function checkAutoBuy(
  b: { price: number; sizeUsdt: number; tp: number; sl: number | null },
  now: AutoMoney & { last: number | undefined; live: number; buys24h: number },
): string | null {
  const left = autoLeft(now);
  if (b.sizeUsdt > left + 1e-6) return `${b.sizeUsdt} USDT is more than what is left of the budget (${left.toFixed(2)} of ${now.budgetUsdt} USDT).`;
  if (now.live >= DT_AUTO_MAX_LIVE) return `There are ${now.live} buys waiting or held on it already (${DT_AUTO_MAX_LIVE} at most).`;
  if (now.buys24h >= DT_AUTO_MAX_BUYS_24H) return `It placed ${now.buys24h} buys on it in the last 24 hours (${DT_AUTO_MAX_BUYS_24H} at most).`;
  if (now.last === undefined) return 'No price on the exchange right now.';
  if (b.price > now.last * (1 + MAX_ABOVE / 100)) return `The buy at ${b.price} is above the price now (${now.last}).`;
  if (b.price < now.last * (1 - MAX_BELOW / 100)) return `The buy at ${b.price} is more than ${MAX_BELOW}% under the price now (${now.last}).`;
  if (b.tp < b.price * (1 + MIN_TP / 100)) return `The take profit ${b.tp} is not ${MIN_TP}% above the buy at ${b.price}: the fees would eat it.`;
  if (b.sl !== null && b.sl >= b.price) return `The stop loss ${b.sl} is not below the buy at ${b.price}.`;
  return null;
}
