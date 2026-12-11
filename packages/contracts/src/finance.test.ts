import { describe, expect, it } from 'vitest';
import { buildCycles, computeHolding, computeHoldings, currentCycleTransactions } from './finance';

let n = 0;
const tx = (type: 'buy' | 'sell', amount: number, price: number, coinId = 'BTC') => ({
  coinId,
  type,
  amount,
  price,
  totalValue: amount * price,
  fee: 0,
  transactedAt: new Date(Date.UTC(2026, 0, 1, 0, n++)).toISOString(),
});

describe('computeHolding', () => {
  it('averages buys and realizes sells at average cost', () => {
    const h = computeHolding([tx('buy', 1, 100), tx('buy', 1, 200), tx('sell', 1, 300)]);
    expect(h.totalAmount).toBe(1);
    expect(h.avgCost).toBe(150);
    expect(h.totalCost).toBe(150);
    expect(h.realizedPnl).toBe(150);
  });

  it('replays oldest first whatever the input order', () => {
    const list = [tx('buy', 2, 10), tx('sell', 1, 20)];
    expect(computeHolding([...list].reverse())).toEqual(computeHolding(list));
  });

  it('groups by coin', () => {
    const hs = computeHoldings([tx('buy', 1, 5, 'ETH'), tx('buy', 2, 1, 'ADA')], { ADA: 'hold' });
    expect(hs.map((h) => h.coinId)).toEqual(['ADA', 'ETH']);
    expect(hs[0]!.note).toBe('hold');
  });
});

describe('cycles', () => {
  const closed = [tx('buy', 1, 10), tx('sell', 1, 15)];
  const open = [tx('buy', 2, 20), tx('sell', 1, 25), tx('buy', 1, 30)];

  it('splits a ledger into round trips, newest first', () => {
    const cycles = buildCycles([...closed, ...open]);
    expect(cycles).toHaveLength(2);
    expect(cycles[0]!.endAt).toBeNull();
    expect(cycles[1]!.pnl).toBe(5);
  });

  it('keeps only the open cycle', () => {
    expect(currentCycleTransactions([...open, ...closed])).toEqual(open);
  });

  it('is empty once the position is closed', () => {
    expect(currentCycleTransactions(closed)).toEqual([]);
  });
});
