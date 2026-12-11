import { z } from 'zod';

/**
 * Finance — My Portfolio (crypto spot portfolios, ported from market-analysis /portfolio).
 * Holdings are never stored: they are replayed from the transaction ledger with
 * `computeHolding` (average-cost method), on the API and in the browser alike.
 */

export const TX_TYPES = ['buy', 'sell'] as const;
export const TxType = z.enum(TX_TYPES);
export type TxType = z.infer<typeof TxType>;

/** A partial transfer between portfolios is booked as a sell/buy pair whose notes start with this. */
export const TRANSFER_NOTE_PREFIX = '[transfer]';

/** Quantities are stored to 8 decimals; anything closer than this is equal. */
export const AMOUNT_EPSILON = 1e-8;

export const CoinId = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(20)
  .regex(/^[A-Z0-9]+$/, 'Coin symbol: letters and digits only (e.g. BTC)');

const Money = z.number().finite();

export const PortfolioInput = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).nullable().optional(),
  totalCapital: z.number().finite().min(0).nullable().optional(),
});
export type PortfolioInput = z.infer<typeof PortfolioInput>;

export const Portfolio = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  totalCapital: z.number().nullable(),
  createdAt: z.string(),
});
export type Portfolio = z.infer<typeof Portfolio>;

export const CoinTransaction = z.object({
  id: z.string(),
  portfolioId: z.string(),
  coinId: z.string(),
  type: TxType,
  price: z.number(),
  amount: z.number(),
  totalValue: z.number(),
  fee: z.number(),
  note: z.string().nullable(),
  images: z.array(z.string()),
  transactedAt: z.string(),
  createdAt: z.string(),
});
export type CoinTransaction = z.infer<typeof CoinTransaction>;

export const TransactionInput = z.object({
  coinId: CoinId,
  type: TxType,
  price: Money.positive(),
  amount: Money.positive(),
  fee: Money.min(0).default(0),
  note: z.string().trim().max(5000).nullable().optional(),
  images: z.array(z.string().max(1000)).max(20).default([]),
  /** ISO time; defaults to now. */
  transactedAt: z.string().datetime({ offset: true }).optional(),
});
export type TransactionInput = z.input<typeof TransactionInput>;
export type TransactionInputParsed = z.output<typeof TransactionInput>;

export const TransactionUpdate = z.object({
  type: TxType.optional(),
  price: Money.positive().optional(),
  amount: Money.positive().optional(),
  fee: Money.min(0).optional(),
  note: z.string().trim().max(5000).nullable().optional(),
  transactedAt: z.string().datetime({ offset: true }).optional(),
});
export type TransactionUpdate = z.infer<typeof TransactionUpdate>;

export const HoldingNoteInput = z.object({ note: z.string().trim().max(5000).nullable() });
export type HoldingNoteInput = z.infer<typeof HoldingNoteInput>;

export const TransferInput = z.object({
  coinId: CoinId,
  targetPortfolioId: z.string().min(1),
  /** Omit (or the whole holding) to move every transaction of the coin; less books a transfer pair at avg cost. */
  amount: Money.positive().optional(),
});
export type TransferInput = z.infer<typeof TransferInput>;

/** One coin position, replayed from its transactions. */
export const Holding = z.object({
  coinId: z.string(),
  totalAmount: z.number(),
  /** Remaining cost basis (what is still held, at average cost). */
  totalCost: z.number(),
  avgCost: z.number(),
  realizedPnl: z.number(),
  /** Money spent on every (non-transfer) buy — the ROI % denominator; sells never net it down. */
  grossInvested: z.number(),
  note: z.string().nullable(),
});
export type Holding = z.infer<typeof Holding>;

export const PortfolioSummary = Portfolio.extend({ holdings: z.array(Holding) });
export type PortfolioSummary = z.infer<typeof PortfolioSummary>;

export const PortfolioDetail = z.object({
  portfolio: Portfolio,
  holdings: z.array(Holding),
  /** Newest first. */
  transactions: z.array(CoinTransaction),
});
export type PortfolioDetail = z.infer<typeof PortfolioDetail>;

// ── Pure portfolio math (shared by API, import script and web) ──────────────────────────

type Tx = Pick<CoinTransaction, 'type' | 'amount' | 'totalValue' | 'price' | 'fee' | 'transactedAt'> & { note?: string | null };

export function isTransferTransaction(tx: { note?: string | null }): boolean {
  return Boolean(tx.note?.startsWith(TRANSFER_NOTE_PREFIX));
}

function chronological<T extends Pick<Tx, 'transactedAt'>>(txs: T[]): T[] {
  return [...txs].sort((a, b) => new Date(a.transactedAt).getTime() - new Date(b.transactedAt).getTime());
}

/**
 * Average-cost replay, oldest first: a buy adds amount and cost; a sell realizes
 * (price − avgCost) × amount and takes avgCost × amount off the cost basis. Fees are not in the basis.
 */
export function computeHolding(txs: Tx[]): Omit<Holding, 'coinId' | 'note'> {
  let totalAmount = 0;
  let totalCost = 0;
  let avgCost = 0;
  let realizedPnl = 0;
  let grossInvested = 0;
  for (const t of chronological(txs)) {
    if (t.type === 'buy') {
      if (!isTransferTransaction(t)) grossInvested += t.totalValue;
      totalAmount += t.amount;
      totalCost += t.totalValue;
      avgCost = totalAmount > 0 ? totalCost / totalAmount : 0;
    } else {
      realizedPnl += (t.price - avgCost) * t.amount;
      totalCost -= avgCost * t.amount;
      totalAmount -= t.amount;
    }
  }
  if (Math.abs(totalAmount) < AMOUNT_EPSILON) totalAmount = 0;
  return { totalAmount, totalCost, avgCost, realizedPnl, grossInvested };
}

/** Holdings per coin of one portfolio's ledger (any order in, sorted by coin out). */
export function computeHoldings<T extends Tx & { coinId: string }>(txs: T[], notes: Record<string, string | null> = {}): Holding[] {
  const byCoin = new Map<string, T[]>();
  for (const t of txs) byCoin.set(t.coinId, [...(byCoin.get(t.coinId) ?? []), t]);
  return [...byCoin.entries()]
    .map(([coinId, list]) => ({ coinId, ...computeHolding(list), note: notes[coinId] ?? null }))
    .sort((a, b) => a.coinId.localeCompare(b.coinId));
}

/** One buy → sell-to-zero round trip of a coin. `endAt` null = still open. Newest first from `buildCycles`. */
export type Cycle = {
  startAt: string;
  endAt: string | null;
  avgBuyPrice: number;
  avgSellPrice: number | null;
  totalBuyAmount: number;
  totalSellAmount: number;
  investedUsdt: number;
  pnl: number | null;
};

export function buildCycles(txs: Tx[]): Cycle[] {
  const cycles: Cycle[] = [];
  let amount = 0;
  let startAt: string | null = null;
  let buyAmount = 0, buyValue = 0, buyFee = 0, sellAmount = 0, sellValue = 0, sellFee = 0;
  const snapshot = (endAt: string | null): Cycle => ({
    startAt: startAt!,
    endAt,
    avgBuyPrice: buyAmount > 0 ? buyValue / buyAmount : 0,
    avgSellPrice: sellAmount > 0 ? sellValue / sellAmount : null,
    totalBuyAmount: buyAmount,
    totalSellAmount: sellAmount,
    investedUsdt: buyValue,
    pnl: endAt ? sellValue - buyValue - buyFee - sellFee : null,
  });
  for (const t of chronological(txs)) {
    if (startAt === null && t.type === 'buy') startAt = t.transactedAt;
    if (t.type === 'buy') {
      amount += t.amount;
      buyAmount += t.amount;
      buyValue += t.totalValue;
      buyFee += t.fee;
    } else {
      amount -= t.amount;
      sellAmount += t.amount;
      sellValue += t.totalValue;
      sellFee += t.fee;
    }
    if (startAt !== null && amount <= AMOUNT_EPSILON) {
      cycles.push(snapshot(t.transactedAt));
      amount = 0;
      startAt = null;
      buyAmount = buyValue = buyFee = sellAmount = sellValue = sellFee = 0;
    }
  }
  if (startAt !== null && amount > AMOUNT_EPSILON) cycles.push(snapshot(null));
  return cycles.reverse();
}

/**
 * The transactions of the current, still-open cycle (oldest first) — everything after the
 * last time the held amount fell to zero. Empty when the position is closed.
 */
export function currentCycleTransactions<T extends Tx>(txs: T[]): T[] {
  const sorted = chronological(txs);
  let amount = 0;
  let started = false;
  let cycleStart = 0;
  sorted.forEach((t, i) => {
    if (!started && t.type === 'buy') started = true;
    amount += t.type === 'buy' ? t.amount : -t.amount;
    if (started && amount <= AMOUNT_EPSILON) {
      amount = 0;
      started = false;
      cycleStart = i + 1;
    }
  });
  return started && amount > AMOUNT_EPSILON ? sorted.slice(cycleStart) : [];
}

/** One coin across every portfolio (Finance overview). `portfolioId` = the first portfolio holding it, for links. */
export type CoinPosition = {
  coinId: string;
  portfolioId: string;
  totalAmount: number;
  totalCost: number;
  grossInvested: number;
  realizedPnl: number;
};

export function aggregateByCoin(portfolios: { id: string; holdings: Holding[] }[]): CoinPosition[] {
  const map = new Map<string, CoinPosition>();
  for (const p of portfolios) {
    for (const h of p.holdings) {
      const cur = map.get(h.coinId);
      if (cur) {
        cur.totalAmount += h.totalAmount;
        cur.totalCost += h.totalCost;
        cur.grossInvested += h.grossInvested;
        cur.realizedPnl += h.realizedPnl;
      } else {
        map.set(h.coinId, {
          coinId: h.coinId,
          portfolioId: p.id,
          totalAmount: h.totalAmount,
          totalCost: h.totalCost,
          grossInvested: h.grossInvested,
          realizedPnl: h.realizedPnl,
        });
      }
    }
  }
  return [...map.values()];
}
