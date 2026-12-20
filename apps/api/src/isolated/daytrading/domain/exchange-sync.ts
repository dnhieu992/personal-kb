/**
 * Pure rules for syncing orders placed on the exchange by hand: which listed orders to take, the row a hand buy
 * becomes, and how a hand sale is shared out over the positions held (oldest first). Coins held from before the
 * sync's start are never tracked, so whatever part of a sale they cover is simply left out.
 */

export interface Listed {
  orderId: string;
  side: 'BUY' | 'SELL';
  status: string;
  clientOrderId: string;
  price: number;
  origQty: number;
  origQuoteQty: number;
  executedQty: number;
  quoteQty: number;
  time: number;
}

const WORKING = new Set(['NEW', 'PARTIALLY_FILLED', 'PENDING_CANCEL']);
export const isWorking = (status: string) => WORKING.has(status);

export type Action = 'track-buy' | 'apply-sell' | 'skip';

/**
 * What to do with a listed order: placed before `from`, or by this app (its exchange id or client id is ours),
 * it is skipped. A buy is tracked while working or once anything filled (a buy cancelled unfilled is not worth a
 * row). A sale counts once finished with something sold; a working one waits for the next sync.
 */
export function classify(o: Listed, from: number, ours: { exchangeIds: Set<string>; clientIds: Set<string> }): Action {
  if (o.time < from) return 'skip';
  if (ours.exchangeIds.has(o.orderId) || (o.clientOrderId !== '' && ours.clientIds.has(o.clientOrderId))) return 'skip';
  if (o.side === 'BUY') return isWorking(o.status) || o.executedQty > 0 ? 'track-buy' : 'skip';
  return !isWorking(o.status) && o.executedQty > 0 ? 'apply-sell' : 'skip';
}

/** Limit price, quantity and USDT of a hand buy; a market buy has no price: what it filled at, or 0 until it fills. */
export function buyShape(o: Listed): { price: number; qty: number; sizeUsdt: number } {
  const avg = o.executedQty > 0 ? o.quoteQty / o.executedQty : 0;
  const price = o.price > 0 ? o.price : Number(avg.toPrecision(12));
  const qty = o.origQty > 0 ? o.origQty : o.executedQty;
  const size = o.origQuoteQty > 0 ? o.origQuoteQty : price * qty || o.quoteQty;
  return { price, qty, sizeUsdt: Number(size.toFixed(8)) };
}

export interface Holding {
  id: string;
  /** coins still held by this position */
  left: number;
}

/** Shares `qty` sold over the holdings, oldest first; what is left over sold coins held from before (not tracked). */
export function allocateSale(holdings: Holding[], qty: number): { parts: { id: string; qty: number }[]; untracked: number } {
  const parts: { id: string; qty: number }[] = [];
  let rest = qty;
  for (const h of holdings) {
    if (rest <= 1e-12) break;
    if (h.left <= 1e-12) continue;
    const take = Math.min(h.left, rest);
    parts.push({ id: h.id, qty: take });
    rest -= take;
  }
  return { parts, untracked: rest > 1e-12 ? rest : 0 };
}
