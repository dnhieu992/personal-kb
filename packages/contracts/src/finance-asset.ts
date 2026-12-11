import { z } from 'zod';
import type { Holding } from './finance';

/**
 * Finance → asset ledger ("deposits"): the capital book in USDT, ported from market-analysis'
 * asset card without its trading buckets. Balances are never stored — every figure is summed from
 * the append-only ledger. DEPOSIT puts money into a category, WITHDRAW takes it out, TRANSFER moves
 * it between two (the total is unchanged).
 */

export const ASSET_TX_TYPES = ['DEPOSIT', 'WITHDRAW', 'TRANSFER'] as const;
export const AssetTxType = z.enum(ASSET_TX_TYPES);
export type AssetTxType = z.infer<typeof AssetTxType>;

/** The bucket coins are bought from: its balance minus what the portfolios spent is still cash. */
export const SPOT_CATEGORY_KEY = 'spot';

export const AssetCategoryInput = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_-]{0,29}$/, 'Key: lowercase letters, digits, - or _ (max 30)'),
  label: z.string().trim().min(1).max(60),
});
export type AssetCategoryInput = z.infer<typeof AssetCategoryInput>;

export const AssetCategory = z.object({
  id: z.string(),
  key: z.string(),
  label: z.string(),
  sortOrder: z.number(),
  balanceUsdt: z.number(),
});
export type AssetCategory = z.infer<typeof AssetCategory>;

export const AssetTransactionInput = z
  .object({
    type: AssetTxType,
    amountUsdt: z.number().finite().positive(),
    fromCategoryId: z.string().min(1).nullable().optional(),
    toCategoryId: z.string().min(1).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    occurredAt: z.string().datetime({ offset: true }).optional(),
  })
  .superRefine((v, ctx) => {
    const from = !!v.fromCategoryId;
    const to = !!v.toCategoryId;
    const bad = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (v.type === 'DEPOSIT' && (!to || from)) bad('Nạp: chọn danh mục nhận, không có danh mục nguồn');
    if (v.type === 'WITHDRAW' && (!from || to)) bad('Rút: chọn danh mục nguồn, không có danh mục nhận');
    if (v.type === 'TRANSFER' && (!from || !to)) bad('Chuyển: cần cả danh mục nguồn và nhận');
    if (v.type === 'TRANSFER' && from && v.fromCategoryId === v.toCategoryId) bad('Không thể chuyển vào chính danh mục đó');
  });
export type AssetTransactionInput = z.infer<typeof AssetTransactionInput>;

export const AssetTransaction = z.object({
  id: z.string(),
  type: AssetTxType,
  amountUsdt: z.number(),
  fromCategoryId: z.string().nullable(),
  toCategoryId: z.string().nullable(),
  note: z.string().nullable(),
  occurredAt: z.string(),
});
export type AssetTransaction = z.infer<typeof AssetTransaction>;

/** One coin still held across the portfolios — priced in the browser. */
export const AssetPosition = z.object({ coinId: z.string(), totalAmount: z.number(), totalCost: z.number() });
export type AssetPosition = z.infer<typeof AssetPosition>;

export const AssetSummary = z.object({
  categories: z.array(AssetCategory),
  /** Newest first. */
  transactions: z.array(AssetTransaction),
  totalDepositedUsdt: z.number(),
  totalWithdrawnUsdt: z.number(),
  /** Sum of every category balance (= deposits − withdrawals). */
  totalUsdt: z.number(),
  spotAllocationUsdt: z.number(),
  /** Cost basis of the coins still held — money that left the spot bucket for coins. */
  spentOnSpotUsdt: z.number(),
  /** Realized P/L of the portfolios: real USDT back in spot that the ledger never recorded. */
  realizedSpotPnlUsdt: z.number(),
  /** Every non-spot category: plain cash. */
  liquidUsdt: z.number(),
  /** Spendable cash = spot − spent + realized + every other category. */
  availableUsdt: z.number(),
  positions: z.array(AssetPosition),
});
export type AssetSummary = z.infer<typeof AssetSummary>;

type CategoryRow = { id: string; key: string; label: string; sortOrder: number };

/** Balance per category from the ledger: + on the destination, − on the source. */
export function categoryBalances(txs: Pick<AssetTransaction, 'amountUsdt' | 'fromCategoryId' | 'toCategoryId'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of txs) {
    if (t.toCategoryId) out.set(t.toCategoryId, (out.get(t.toCategoryId) ?? 0) + t.amountUsdt);
    if (t.fromCategoryId) out.set(t.fromCategoryId, (out.get(t.fromCategoryId) ?? 0) - t.amountUsdt);
  }
  return out;
}

export function buildAssetSummary(categories: CategoryRow[], txs: AssetTransaction[], holdings: Holding[]): AssetSummary {
  const balances = categoryBalances(txs);
  const cats = [...categories]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
    .map((c) => ({ ...c, balanceUsdt: balances.get(c.id) ?? 0 }));
  const sum = (type: AssetTxType) => txs.filter((t) => t.type === type).reduce((s, t) => s + t.amountUsdt, 0);
  const held = holdings.filter((h) => h.totalAmount > 0);
  const spot = cats.find((c) => c.key === SPOT_CATEGORY_KEY)?.balanceUsdt ?? 0;
  const liquid = cats.filter((c) => c.key !== SPOT_CATEGORY_KEY).reduce((s, c) => s + c.balanceUsdt, 0);
  const spent = held.reduce((s, h) => s + h.totalCost, 0);
  const realized = holdings.reduce((s, h) => s + h.realizedPnl, 0);
  const byCoin = new Map<string, AssetPosition>();
  for (const h of held) {
    const cur = byCoin.get(h.coinId) ?? { coinId: h.coinId, totalAmount: 0, totalCost: 0 };
    cur.totalAmount += h.totalAmount;
    cur.totalCost += h.totalCost;
    byCoin.set(h.coinId, cur);
  }
  return {
    categories: cats,
    transactions: [...txs].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    totalDepositedUsdt: sum('DEPOSIT'),
    totalWithdrawnUsdt: sum('WITHDRAW'),
    totalUsdt: cats.reduce((s, c) => s + c.balanceUsdt, 0),
    spotAllocationUsdt: spot,
    spentOnSpotUsdt: spent,
    realizedSpotPnlUsdt: realized,
    liquidUsdt: liquid,
    availableUsdt: spot - spent + realized + liquid,
    positions: [...byCoin.values()],
  };
}

export type AllocationSlice = { name: string; value: number };

/**
 * What the book is worth now, split for the donut: BTC and ETH named, other coins folded into one
 * slice (named when only one), plus available USDT. Negative slices (overspent cash) are left out.
 * `currentValue` = coins at market + available.
 */
export function assetAllocation(summary: Pick<AssetSummary, 'positions' | 'availableUsdt'>, prices: Record<string, number>): { currentValue: number; slices: AllocationSlice[] } {
  const valued = summary.positions.map((p) => ({ coinId: p.coinId, value: prices[p.coinId] != null ? prices[p.coinId]! * p.totalAmount : p.totalCost }));
  const named = valued.filter((v) => v.coinId === 'BTC' || v.coinId === 'ETH');
  const rest = valued.filter((v) => v.coinId !== 'BTC' && v.coinId !== 'ETH');
  const slices: AllocationSlice[] = [
    { name: 'USDT', value: summary.availableUsdt },
    ...named.map((v) => ({ name: v.coinId, value: v.value })),
  ];
  if (rest.length === 1) slices.push({ name: rest[0]!.coinId, value: rest[0]!.value });
  else if (rest.length > 1) slices.push({ name: `Other coins (${rest.length})`, value: rest.reduce((s, v) => s + v.value, 0) });
  const currentValue = valued.reduce((s, v) => s + v.value, 0) + summary.availableUsdt;
  return { currentValue, slices: slices.filter((s) => s.value > 0).sort((a, b) => b.value - a.value) };
}
