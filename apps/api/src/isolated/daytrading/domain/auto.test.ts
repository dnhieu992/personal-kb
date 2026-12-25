import { describe, expect, it } from 'vitest';
import { autoLeft, checkAutoBuy } from './auto';

describe('the limits of auto trade', () => {
  it('losses take from the budget, profits do not add to it', () => {
    expect(autoLeft({ budgetUsdt: 100, usedUsdt: 30, realisedUsdt: 0 })).toBe(70);
    expect(autoLeft({ budgetUsdt: 100, usedUsdt: 30, realisedUsdt: -20 })).toBe(50);
    expect(autoLeft({ budgetUsdt: 100, usedUsdt: 30, realisedUsdt: 50 })).toBe(70);
    expect(autoLeft({ budgetUsdt: 100, usedUsdt: 90, realisedUsdt: -20 })).toBe(0);
  });

  const now = { budgetUsdt: 100, usedUsdt: 60, realisedUsdt: 0, last: 100, live: 1, buys24h: 1 };
  const buy = { price: 95, sizeUsdt: 40, tp: 105, sl: null };
  it('lets a buy inside the limits through', () => {
    expect(checkAutoBuy(buy, now)).toBeNull();
    expect(checkAutoBuy({ ...buy, price: 100.4, sl: 90 }, now)).toBeNull();
  });
  it.each([
    ['over the budget', { ...buy, sizeUsdt: 41 }, now, /left of the budget/],
    ['too many live', buy, { ...now, live: 5 }, /waiting or held/],
    ['too many in a day', buy, { ...now, buys24h: 6 }, /last 24 hours/],
    ['no price', buy, { ...now, last: undefined }, /No price/],
    ['above the market', { ...buy, price: 101 }, now, /above the price now/],
    ['a slipped digit', { ...buy, price: 9.5 }, now, /under the price now/],
    ['a take profit the fees eat', { ...buy, tp: 95.2 }, now, /fees/],
    ['a stop above the buy', { ...buy, sl: 96 }, now, /stop loss/],
  ])('refuses %s', (_n, b, n, why) => expect(checkAutoBuy(b, n)).toMatch(why));
});
