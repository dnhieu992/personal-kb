import { describe, expect, it } from 'vitest';
import { AssetTransactionInput, assetAllocation, buildAssetSummary } from './finance-asset';

const cats = [
  { id: 's', key: 'spot', label: 'Spot', sortOrder: 0 },
  { id: 'w', key: 'wallet', label: 'Wallet', sortOrder: 1 },
];
const tx = (type: 'DEPOSIT' | 'WITHDRAW' | 'TRANSFER', amountUsdt: number, from: string | null, to: string | null, day: number) => ({
  id: `${type}${day}`,
  type,
  amountUsdt,
  fromCategoryId: from,
  toCategoryId: to,
  note: null,
  occurredAt: new Date(Date.UTC(2026, 0, day)).toISOString(),
});
const holding = (coinId: string, totalAmount: number, totalCost: number, realizedPnl = 0) => ({
  coinId, totalAmount, totalCost, avgCost: totalAmount ? totalCost / totalAmount : 0, realizedPnl, grossInvested: totalCost, note: null,
});

describe('buildAssetSummary', () => {
  const s = buildAssetSummary(
    cats,
    [tx('DEPOSIT', 1000, null, 's', 1), tx('TRANSFER', 200, 's', 'w', 2), tx('WITHDRAW', 50, 'w', null, 3)],
    [holding('BTC', 0.01, 500), holding('SOL', 0, 0, 30)],
  );

  it('sums balances from the ledger', () => {
    expect(s.categories.map((c) => c.balanceUsdt)).toEqual([800, 150]);
    expect(s.totalUsdt).toBe(950);
    expect(s.totalDepositedUsdt - s.totalWithdrawnUsdt).toBe(950);
  });

  it('available = spot − spent on coins + realized + other buckets', () => {
    expect(s.spentOnSpotUsdt).toBe(500);
    expect(s.realizedSpotPnlUsdt).toBe(30);
    expect(s.availableUsdt).toBe(800 - 500 + 30 + 150);
  });

  it('lists newest first and only coins still held', () => {
    expect(s.transactions[0]!.type).toBe('WITHDRAW');
    expect(s.positions.map((p) => p.coinId)).toEqual(['BTC']);
  });
});

describe('assetAllocation', () => {
  it('values coins at market, folds the rest, drops negative cash', () => {
    const r = assetAllocation(
      { availableUsdt: -5, positions: [{ coinId: 'BTC', totalAmount: 1, totalCost: 10 }, { coinId: 'A', totalAmount: 2, totalCost: 2 }, { coinId: 'B', totalAmount: 1, totalCost: 3 }] },
      { BTC: 20, A: 1 },
    );
    expect(r.currentValue).toBe(20 + 2 + 3 - 5);
    expect(r.slices).toEqual([{ name: 'BTC', value: 20 }, { name: 'Other coins (2)', value: 5 }]);
  });
});

describe('AssetTransactionInput', () => {
  it('needs the right categories per type', () => {
    expect(AssetTransactionInput.safeParse({ type: 'DEPOSIT', amountUsdt: 1, toCategoryId: 's' }).success).toBe(true);
    expect(AssetTransactionInput.safeParse({ type: 'DEPOSIT', amountUsdt: 1, fromCategoryId: 's' }).success).toBe(false);
    expect(AssetTransactionInput.safeParse({ type: 'TRANSFER', amountUsdt: 1, fromCategoryId: 's', toCategoryId: 's' }).success).toBe(false);
  });
});
