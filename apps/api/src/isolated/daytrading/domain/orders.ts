import type { DtRisk, DtSizeRow } from '@pkb/contracts';

/**
 * Pure order math for real Binance spot orders: exchange rounding, the size cap by risk level, profit.
 * Every amount the exchange sees goes through here.
 */

const decimalsOf = (step: number) => Math.max(0, Math.min(12, Math.ceil(-Math.log10(step) - 1e-9)));

/** Rounds a price to the tick size (decimal-safe). `floor` keeps a stop or a buy conservative. */
export function roundToTick(price: number, tick: number, mode: 'nearest' | 'floor' | 'ceil' = 'nearest'): number {
  if (!(tick > 0)) return price;
  const steps = price / tick;
  const n = mode === 'floor' ? Math.floor(steps + 1e-9) : mode === 'ceil' ? Math.ceil(steps - 1e-9) : Math.round(steps);
  return Number((n * tick).toFixed(decimalsOf(tick)));
}

/** Quantities always round down to the lot step: never more than the money or the coins there are. */
export function floorToStep(qty: number, step: number): number {
  if (!(step > 0)) return qty;
  return Number((Math.floor(qty / step + 1e-9) * step).toFixed(decimalsOf(step)));
}

/** Plain decimal string for the exchange (no exponent). */
export function fmt(n: number): string {
  return n.toFixed(12).replace(/\.?0+$/, '');
}

/** Reward:risk of a long after `feePct` % on each side. */
export function netRR(entry: number, tp: number, sl: number, feePct: number): number {
  const f = feePct / 100;
  return (tp * (1 - f) - entry * (1 + f)) / (entry * (1 + f) - sl * (1 - f));
}

export interface SizeSetup {
  global: { row: DtSizeRow; maxOpenUsdt: number };
  coins: { symbol: string; row: DtSizeRow }[];
}

/** The coin's own row if it has one, the global row otherwise (a whole row, never mixed). */
export function capFor(setup: SizeSetup, symbol: string, risk: DtRisk): number {
  const row = setup.coins.find((c) => c.symbol === symbol)?.row ?? setup.global.row;
  return row[risk];
}

export type SizeCheck = { ok: true; sizeUsdt: number } | { ok: false; reason: string };

/**
 * The USDT an order may use: the requested amount (or the cap when none is asked for), never above the cap for the
 * signal's risk level, and keeping the coin's pending + open orders (`openUsdt` is for this coin only) within the
 * maximum, which applies to each coin on its own.
 */
export function checkSize(a: { requested?: number; cap: number; risk: DtRisk; symbol: string; openUsdt: number; maxOpenUsdt: number }): SizeCheck {
  if (a.cap <= 0) return { ok: false, reason: `Orders are off for ${a.risk} signals on ${a.symbol} (size setup is 0).` };
  const size = a.requested ?? a.cap;
  if (size > a.cap + 1e-9) return { ok: false, reason: `${size} USDT is above the ${a.cap} USDT cap for ${a.risk} signals on ${a.symbol}.` };
  if (a.openUsdt + size > a.maxOpenUsdt + 1e-9) {
    return { ok: false, reason: `${size} USDT would bring open orders on ${a.symbol} to ${a.openUsdt + size} USDT, above the ${a.maxOpenUsdt} USDT maximum per coin.` };
  }
  return { ok: true, sizeUsdt: size };
}

export interface Filters {
  tickSize: number;
  stepSize: number;
  minQty: number;
  minNotional: number;
}

export type BuyPlan = { ok: true; price: number; qty: number } | { ok: false; reason: string };

/** The limit buy the exchange accepts for `sizeUsdt` at `entry`: price on the tick, quantity down to the step. */
export function buyPlan(entry: number, sizeUsdt: number, f: Filters): BuyPlan {
  const price = roundToTick(entry, f.tickSize, 'floor');
  const qty = floorToStep(sizeUsdt / price, f.stepSize);
  if (qty < f.minQty || qty <= 0) return { ok: false, reason: `${sizeUsdt} USDT buys less than the minimum quantity (${f.minQty}).` };
  if (qty * price < f.minNotional) return { ok: false, reason: `${(qty * price).toFixed(2)} USDT is under the exchange minimum of ${f.minNotional} USDT.` };
  return { ok: true, price, qty };
}

/** The OCO that protects a filled buy: TP as a limit maker, SL as a stop-limit a little below the stop. */
export function exitPlan(tp: number, sl: number, f: Filters): { tp: number; stop: number; stopLimit: number } {
  const stop = roundToTick(sl, f.tickSize, 'floor');
  return { tp: roundToTick(tp, f.tickSize, 'ceil'), stop, stopLimit: roundToTick(stop * 0.995, f.tickSize, 'floor') };
}

/** The sell orders for a position's exits: TP (limit), SL (stop + its limit), either or both; null = not set. */
export interface ExitPlan {
  qty: number;
  tp: number | null;
  stop: number | null;
  stopLimit: number | null;
}
export type ExitCheck = ({ ok: true } & ExitPlan) | { ok: false; reason: string };

/**
 * Plans TP and / or SL for a held position: TP rounded up to the tick, the stop down and its limit a little under it,
 * the quantity floored to the step; enough coins for an order there at the lower of the two. With `live`, also TP
 * above and the stop below the last price (the exchange refuses them otherwise). Neither set = nothing to place.
 */
export function planExits(a: { tp: number | null; sl: number | null; qty: number; coin: string; live?: { last: number | undefined } }, f: Filters): ExitCheck {
  const tp = a.tp === null ? null : roundToTick(a.tp, f.tickSize, 'ceil');
  const stop = a.sl === null ? null : roundToTick(a.sl, f.tickSize, 'floor');
  const stopLimit = stop === null ? null : roundToTick(stop * 0.995, f.tickSize, 'floor');
  const qty = floorToStep(a.qty, f.stepSize);
  if (tp === null && stop === null) return { ok: true, qty, tp, stop, stopLimit };
  if (tp !== null && stop !== null && !(stop < tp)) return { ok: false, reason: 'Stop loss must be below take profit.' };
  if (a.live) {
    const last = a.live.last;
    if (last === undefined) return { ok: false, reason: `No price for ${a.coin} on the exchange right now; try again.` };
    if (tp !== null && !(tp > last)) return { ok: false, reason: `Take profit ${fmt(tp)} must be above the price now (${fmt(last)}).` };
    if (stop !== null && !(stop < last)) return { ok: false, reason: `Stop loss ${fmt(stop)} must be below the price now (${fmt(last)}).` };
  }
  if (stopLimit !== null && !(stopLimit > 0)) return { ok: false, reason: 'Stop loss is too close to zero.' };
  const lowest = stopLimit ?? tp!;
  if (qty < f.minQty || qty <= 0 || qty * lowest < f.minNotional) {
    return { ok: false, reason: `${fmt(qty)} ${a.coin} is too little for a TP / SL order on the exchange (at least ${fmt(f.minQty)} ${a.coin} and ${fmt(f.minNotional)} USDT); close it at market instead.` };
  }
  return { ok: true, qty, tp, stop, stopLimit };
}

/** Coins left to sell after a buy: what was bought, less a fee charged in the coin, never above the free balance. */
export function sellableQty(bought: number, baseFee: number, free: number, step: number): number {
  return floorToStep(Math.min(bought - baseFee, free), step);
}

/**
 * Realised profit of a closed position in USDT: what the sale brought minus what the sold coins cost, each side less
 * fees paid in USDT. Fees paid in the coin are already out of the sold quantity.
 */
export function realisedPnl(a: { buyQuote: number; buyQty: number; soldQty: number; sellQuote: number; quoteFees: number }): number {
  if (a.buyQty <= 0) return 0;
  const cost = (a.buyQuote * a.soldQty) / a.buyQty;
  return Number((a.sellQuote - cost - a.quoteFees).toFixed(8));
}

/** What a position has bought and sold so far (sales add up: one market sale, an OCO leg, or hand sales in parts). */
export interface Position {
  buyQuote: number | null;
  buyQuoteFee: number | null;
  filledQty: number | null;
  /** coins the buy left to sell (bought less a fee in the coin) */
  sellQty: number | null;
  soldQty: number | null;
  sellQuote: number | null;
  sellQuoteFee: number | null;
}

const r12 = (n: number) => Number(n.toPrecision(15));

/**
 * Adds (part of) a sale to a position. It is done when `final` (the app sold it all, or an OCO leg filled) or when
 * what is left is too few to sell; then its profit counts the whole buy cost over the coins it could sell, so a buy
 * fee taken in the coin is a cost too.
 */
export function addSale(
  p: Position,
  sale: { qty: number; quote: number; fee: number },
  f: Pick<Filters, 'stepSize' | 'minQty'>,
  final: boolean,
): { soldQty: number; sellQuote: number; sellQuoteFee: number; exitPrice: number | null; done: boolean; pnlUsdt: number | null } {
  const soldQty = r12((p.soldQty ?? 0) + sale.qty);
  const sellQuote = r12((p.sellQuote ?? 0) + sale.quote);
  const sellQuoteFee = r12((p.sellQuoteFee ?? 0) + sale.fee);
  const exitPrice = soldQty > 0 ? Number((sellQuote / soldQty).toPrecision(12)) : null;
  const held = p.sellQty ?? p.filledQty ?? 0;
  const left = held - soldQty;
  const done = final || left <= 1e-12 || left < f.stepSize - 1e-12 || left < f.minQty - 1e-12;
  if (!done) return { soldQty, sellQuote, sellQuoteFee, exitPrice, done, pnlUsdt: null };
  const share = held > 0 ? Math.min(1, soldQty / held) : 0;
  const pnlUsdt = realisedPnl({ buyQuote: p.buyQuote ?? 0, buyQty: held, soldQty: Math.min(soldQty, held), sellQuote, quoteFees: (p.buyQuoteFee ?? 0) * share + sellQuoteFee });
  return { soldQty, sellQuote, sellQuoteFee, exitPrice, done, pnlUsdt };
}
