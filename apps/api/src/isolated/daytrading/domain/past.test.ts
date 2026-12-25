import { describe, expect, it } from 'vitest';
import { pastRuns, type PastTrade } from './past';

const day = (d: number) => new Date(Date.UTC(2026, 9, d));
let n = 0;
const tr = (side: 'BUY' | 'SELL', d: number, qty: number, price: number, symbol = 'ETHUSDT'): PastTrade => ({ exchangeOrderId: String(1000 + n++), symbol, side, qty, quote: qty * price, at: day(d) });

describe('positions rebuilt from old exchange orders', () => {
  it('groups DCA buys sold together, with the fees estimated', () => {
    const [run, ...rest] = pastRuns([tr('BUY', 1, 1, 100), tr('BUY', 3, 1, 80), tr('SELL', 9, 1.998, 95)]);
    expect(rest).toHaveLength(0);
    expect(run).toMatchObject({ symbol: 'ETHUSDT', status: 'closed', firstBuyAt: day(1).toISOString(), lastSaleAt: day(9).toISOString(), boughtUsdt: 180, avgPrice: 90, heldQty: null });
    expect(run.buys.map((b) => [b.source, b.price])).toEqual([['exchange', 100], ['exchange', 80]]);
    // 1.998 × 95 less 0.1% − 180
    expect(run.realisedUsdt).toBeCloseTo(1.998 * 95 * 0.999 - 180, 6);
  });

  it('starts a new position once everything was sold, newest first', () => {
    const runs = pastRuns([tr('BUY', 1, 1, 100), tr('SELL', 2, 0.999, 110), tr('BUY', 5, 1, 90), tr('SELL', 6, 0.999, 80)]);
    expect(runs.map((r) => r.firstBuyAt)).toEqual([day(5).toISOString(), day(1).toISOString()]);
  });

  it('leaves out sales of coins bought before the history starts, and keeps an unsold buy open', () => {
    const runs = pastRuns([tr('SELL', 1, 5, 100), tr('BUY', 2, 2, 100), tr('SELL', 3, 1, 120)]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'open', lastSaleAt: null, soldQty: 1 });
    expect(runs[0].heldQty).toBeCloseTo(0.998, 9);
  });

  it('counts a leftover too small to sell as closed', () => {
    // the BNB lot step leaves under 1 USDT in the wallet
    const [run] = pastRuns([tr('BUY', 1, 0.0469, 640, 'BNBUSDT'), tr('SELL', 2, 0.046, 660, 'BNBUSDT')]);
    expect(run.status).toBe('closed');
  });

  it('keeps coins apart and does not depend on the order given', () => {
    const list = [tr('SELL', 4, 0.999, 110), tr('BUY', 1, 1, 100), tr('BUY', 2, 1, 50, 'SOLUSDT')];
    expect(pastRuns(list).map((r) => [r.symbol, r.status])).toEqual([['SOLUSDT', 'open'], ['ETHUSDT', 'closed']]);
  });
});
