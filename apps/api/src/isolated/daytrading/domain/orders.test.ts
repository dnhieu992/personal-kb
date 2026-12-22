import { describe, expect, it } from 'vitest';
import { addSale, buyPlan, checkSize, defaultSizeFor, exitPlan, floorToStep, planExits, fmt, netRR, realisedPnl, roundToTick, sellableQty, dustQty, tradedCost } from './orders';

const row = (safe: number, medium: number, risk: number, high_risk: number) => ({ safe, medium, risk, high_risk });
const setup = { global: { row: row(100, 60, 30, 0), maxOpenUsdt: 300 }, coins: [{ symbol: 'ETHUSDT', row: row(150, 100, 50, 10) }] };
const F = { tickSize: 0.01, stepSize: 0.0001, minQty: 0.0001, minNotional: 5 };

describe('order math', () => {
  it('rounds prices to the tick and quantities down to the step, decimal-safe', () => {
    expect(roundToTick(1541.237, 0.01)).toBe(1541.24);
    expect(roundToTick(1541.237, 0.01, 'floor')).toBe(1541.23);
    expect(roundToTick(0.060051, 0.00001, 'ceil')).toBe(0.06006);
    expect(floorToStep(0.064879, 0.0001)).toBe(0.0648);
    expect(floorToStep(12.999999999, 1)).toBe(13);
    expect(fmt(0.0648)).toBe('0.0648');
    expect(fmt(1e-7)).toBe('0.0000001');
  });

  it("uses the coin's own row when it has one, the global row otherwise", () => {
    expect(defaultSizeFor(setup, 'ETHUSDT', 'medium')).toBe(100);
    expect(defaultSizeFor(setup, 'SOLUSDT', 'medium')).toBe(60);
    expect(defaultSizeFor(setup, 'SOLUSDT', 'high_risk')).toBe(0);
  });

  it('takes the size asked for, any amount; the setup only gives the default', () => {
    const base = { risk: 'medium' as const, symbol: 'SOLUSDT' };
    expect(checkSize({ ...base, defaultSize: 60 })).toEqual({ ok: true, sizeUsdt: 60 });
    expect(checkSize({ ...base, defaultSize: 60, requested: 25 })).toEqual({ ok: true, sizeUsdt: 25 });
    expect(checkSize({ ...base, defaultSize: 60, requested: 500 })).toEqual({ ok: true, sizeUsdt: 500 });
    expect(checkSize({ ...base, defaultSize: 0, requested: 40 })).toEqual({ ok: true, sizeUsdt: 40 });
    expect(checkSize({ ...base, defaultSize: 0 })).toMatchObject({ ok: false, reason: expect.stringContaining('no default size') });
    // the agent stays within the default size
    expect(checkSize({ ...base, defaultSize: 60, requested: 61, byAgent: true })).toMatchObject({ ok: false, reason: expect.stringContaining('agent may not') });
    expect(checkSize({ ...base, defaultSize: 60, requested: 40, byAgent: true })).toEqual({ ok: true, sizeUsdt: 40 });
    expect(checkSize({ ...base, defaultSize: 0, requested: 40, byAgent: true })).toMatchObject({ ok: false });
  });

  it('plans a buy the exchange accepts, and refuses one under its minimums', () => {
    expect(buyPlan(1541.237, 100, F)).toEqual({ ok: true, price: 1541.23, qty: 0.0648 });
    expect(buyPlan(1541, 4, F)).toMatchObject({ ok: false, reason: expect.stringContaining('minimum') });
  });

  it('protects a fill with TP above (rounded up) and a stop-limit just under the stop', () => {
    expect(exitPlan(1608.004, 1509.006, F)).toEqual({ tp: 1608.01, stop: 1509, stopLimit: 1501.45 });
  });

  it('sells what was bought less a fee in the coin, never more than is free', () => {
    expect(sellableQty(0.0648, 0.0000648, 1, 0.0001)).toBe(0.0647);
    expect(sellableQty(0.0648, 0, 0.05, 0.0001)).toBe(0.05);
  });

  it('dust is what a buy left that is too few to sell: under one step, after a fee in the coin; a bigger gap is not dust', () => {
    // 0.067 BNB bought, 0.000067 fee in BNB, lot step 0.001: 0.066 goes on sale, 0.000933 stays in the wallet
    expect(dustQty(0.067, 0.000067, 0.066, 0.001)).toBeCloseTo(0.000933, 12);
    expect(dustQty(0.0648, 0.0000648, 0.0647, 0.0001)).toBeCloseTo(0.0000352, 12);
    expect(dustQty(0.2, 0.0002, 0.1998, 0.0001)).toBe(0);
    // coins missing from the wallet (sold or moved elsewhere) are not dust
    expect(dustQty(0.0648, 0, 0.05, 0.0001)).toBe(0);
    expect(dustQty(0.066, 0, 0.067, 0.001)).toBe(0);
  });

  it('the cost of the coins a position can sell leaves out the share of its dust', () => {
    const bnb = { buyQuote: 29.87999, filledQty: 0.067, sellQty: 0.066, dustQty: 0.000933 };
    expect(tradedCost(bnb)).toBeCloseTo((29.87999 * 0.066) / 0.066933, 10);
    expect(tradedCost({ ...bnb, dustQty: null })).toBe(29.87999);
    expect(tradedCost({ ...bnb, dustQty: 0 })).toBe(29.87999);
    expect(tradedCost({ buyQuote: 20, filledQty: 0.2, sellQty: null })).toBe(20);
  });

  it('profit is sale minus cost of the sold coins minus USDT fees; net R:R includes fees', () => {
    expect(realisedPnl({ buyQuote: 100, buyQty: 1, soldQty: 1, sellQuote: 104, quoteFees: 0.2 })).toBe(3.8);
    expect(realisedPnl({ buyQuote: 100, buyQty: 1, soldQty: 0.5, sellQuote: 49, quoteFees: 0 })).toBe(-1);
    expect(netRR(100, 104, 98, 0.1)).toBeCloseTo(1.727, 3);
  });
});

describe('addSale', () => {
  const f = { stepSize: 0.0001, minQty: 0.0001 };
  // bought 0.2 for 20 USDT, 0.0002 fee taken in the coin: 0.1998 left to sell
  const pos = { buyQuote: 20, buyQuoteFee: 0, filledQty: 0.2, sellQty: 0.1998, soldQty: null, sellQuote: null, sellQuoteFee: null };

  it('a part sale adds up and leaves the position open, no profit yet', () => {
    expect(addSale(pos, { qty: 0.1, quote: 11, fee: 0.011 }, f, false)).toEqual({
      soldQty: 0.1,
      sellQuote: 11,
      sellQuoteFee: 0.011,
      exitPrice: 110,
      done: false,
      pnlUsdt: null,
    });
  });

  it('the last part closes it; the profit counts the whole buy (the coin fee is a cost) and every fee', () => {
    const r = addSale({ ...pos, soldQty: 0.1, sellQuote: 11, sellQuoteFee: 0.011 }, { qty: 0.0998, quote: 11.976, fee: 0.011976 }, f, false);
    expect(r).toMatchObject({ soldQty: 0.1998, sellQuote: 22.976, done: true });
    expect(r.pnlUsdt).toBeCloseTo(22.976 - 20 - 0.022976, 8);
    expect(r.exitPrice).toBeCloseTo(22.976 / 0.1998, 8);
  });

  it('closes when what is left is under a step; `final` closes it whatever is left', () => {
    expect(addSale(pos, { qty: 0.19975, quote: 20, fee: 0 }, f, false).done).toBe(true);
    const r = addSale(pos, { qty: 0.1, quote: 11, fee: 0 }, f, true);
    expect(r.done).toBe(true);
    expect(r.pnlUsdt).toBeCloseTo(11 - 10.01001, 5);
  });
});

describe('addSale with dust', () => {
  // 0.067 BNB for 29.87999 USDT, the fee taken in BNB; the exit can sell 0.066, and 0.000933 BNB stays in the wallet
  const bnb = { buyQuote: 29.87999, buyQuoteFee: 0, filledQty: 0.067, sellQty: 0.066, dustQty: 0.000933, soldQty: null, sellQuote: null, sellQuoteFee: null };
  const f = { stepSize: 0.001, minQty: 0.001 };

  it('the profit counts the cost of the coins sold: the dust still in the wallet is no loss, the coin fee still is', () => {
    const r = addSale(bnb, { qty: 0.066, quote: 0.066 * 455.52, fee: 0.03006 }, f, true);
    const cost = (29.87999 * 0.066) / 0.066933;
    expect(r.pnlUsdt).toBeCloseTo(0.066 * 455.52 - cost - 0.03006, 8);
    expect(r.pnlUsdt).toBeGreaterThan(0.5);
    // sold where it was bought: the loss is the two fees (the buy's in the coin), not the dust
    const flat = addSale(bnb, { qty: 0.066, quote: 0.066 * 445.97, fee: 0.02943 }, f, true);
    expect(flat.pnlUsdt).toBeCloseTo(-0.02943 - 0.000067 * 445.97, 2);
  });

  it('a row from before dust was recorded keeps the old count (the whole buy cost)', () => {
    const r = addSale({ ...bnb, dustQty: null }, { qty: 0.066, quote: 0.066 * 455.52, fee: 0.03006 }, f, true);
    expect(r.pnlUsdt).toBeCloseTo(0.066 * 455.52 - 29.87999 - 0.03006, 8);
  });
});

describe('planExits', () => {
  const live = { last: 1600 };
  const base = { tp: 1700, sl: 1500, qty: 0.12345, coin: 'ETH', live };
  it('plans TP, SL or both for the coins held, floored to the step', () => {
    expect(planExits(base, F)).toEqual({ ok: true, qty: 0.1234, tp: 1700, stop: 1500, stopLimit: 1492.5 });
    expect(planExits({ ...base, sl: null }, F)).toEqual({ ok: true, qty: 0.1234, tp: 1700, stop: null, stopLimit: null });
    expect(planExits({ ...base, tp: null }, F)).toEqual({ ok: true, qty: 0.1234, tp: null, stop: 1500, stopLimit: 1492.5 });
    expect(planExits({ ...base, tp: null, sl: null }, F)).toMatchObject({ ok: true, tp: null, stop: null });
  });
  it('live: TP above and the stop below the price now, and a price at all; without live only the order itself is checked', () => {
    expect(planExits({ ...base, tp: 1600 }, F)).toMatchObject({ ok: false, reason: expect.stringContaining('above the price now') });
    expect(planExits({ ...base, tp: null, sl: 1600 }, F)).toMatchObject({ ok: false, reason: expect.stringContaining('below the price now') });
    expect(planExits({ ...base, live: { last: undefined } }, F)).toMatchObject({ ok: false, reason: expect.stringContaining('No price') });
    expect(planExits({ ...base, tp: 1600, live: undefined }, F)).toMatchObject({ ok: true, tp: 1600 });
  });
  it('needs the stop below TP and enough coins at the lower price', () => {
    expect(planExits({ ...base, sl: 1800 }, F)).toMatchObject({ ok: false, reason: 'Stop loss must be below take profit.' });
    expect(planExits({ ...base, qty: 0.001 }, F)).toMatchObject({ ok: false, reason: expect.stringContaining('too little') });
    // 0.0031 × 1700 clears 5 USDT as a lone TP, not with a stop-limit at 1492.5 under it
    expect(planExits({ ...base, qty: 0.0031, sl: null }, F)).toMatchObject({ ok: true });
    expect(planExits({ ...base, qty: 0.0031 }, F)).toMatchObject({ ok: false });
  });
});
