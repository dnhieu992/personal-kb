import type { Filters } from './domain/orders';

/**
 * What the order flow needs from a spot exchange (Binance or BingX), in one shape: ids are strings (BingX's exceed
 * 2^53), statuses are Binance's names. The keys in env decide which exchange is used; nothing is ever retried.
 */

export type ExchangeName = 'binance' | 'bingx';

export type OrderStatus = 'NEW' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELED' | 'PENDING_CANCEL' | 'REJECTED' | 'EXPIRED' | 'EXPIRED_IN_MATCH';

export interface ExOrder {
  orderId: string;
  status: OrderStatus;
  /** the exchange's order type, e.g. LIMIT_MAKER / STOP_LOSS_LIMIT (Binance), LIMIT / TRIGGER_LIMIT (BingX) */
  type: string;
  price: number;
  executedQty: number;
  /** USDT spent or received so far */
  quoteQty: number;
  updateTime: number;
}

export interface ExOrderList {
  orderListId: string;
  /** EXECUTING while either leg works; ALL_DONE when one filled (or both cancelled) */
  listOrderStatus: 'EXECUTING' | 'ALL_DONE' | 'REJECT';
  orderIds: string[];
}

/** An order of any pair as the exchange lists it (to sync orders placed there by hand). */
export interface ExListedOrder extends ExOrder {
  /** Binance-style (ETHUSDT) */
  symbol: string;
  side: 'BUY' | 'SELL';
  /** '' when none was given */
  clientOrderId: string;
  origQty: number;
  /** USDT asked for by a market buy by amount (0 otherwise) */
  origQuoteQty: number;
  /** when it was placed */
  time: number;
}

export class ExchangeError extends Error {
  constructor(
    message: string,
    /** HTTP-like: 4xx = refused (nothing placed), 0 or 5xx = unknown outcome */
    readonly status: number,
    readonly code: number | null,
    /** the order is not (or no longer) on the exchange */
    readonly unknownOrder = false,
  ) {
    super(message);
  }
}

export const isUnknownOrder = (e: unknown) => e instanceof ExchangeError && e.unknownOrder;

/** An OCO leg that is the stop (Binance STOP_LOSS_LIMIT, BingX TRIGGER_* / TAKE_STOP_*); the other leg is the take profit. */
export const isStopLeg = (type: string) => /STOP|TRIGGER/i.test(type);

export interface TradeExchange {
  readonly name: ExchangeName;
  readonly testnet: boolean;
  /** symbols are Binance-style (ETHUSDT) everywhere in this app; each client converts */
  filters(symbol: string): Promise<Filters>;
  balances(): Promise<Record<string, { free: number; locked: number }>>;
  /** last traded price of every USDT pair (Binance-style symbols), in one public call */
  prices(): Promise<Record<string, number>>;
  limitBuy(symbol: string, qty: number, price: number, clientOrderId: string): Promise<ExOrder>;
  marketSell(symbol: string, qty: number): Promise<ExOrder>;
  /** a GTC limit sell (a take profit on its own) */
  limitSell(symbol: string, qty: number, price: number): Promise<ExOrder>;
  /** a stop-limit sell: once the price falls to `stop`, a limit sell at `limit` (a stop loss on its own) */
  stopSell(symbol: string, qty: number, stop: number, limit: number): Promise<ExOrder>;
  order(symbol: string, orderId: string): Promise<ExOrder>;
  /** the order sent with our id as its client order id (when the reply to the send was lost) */
  orderByClientId(symbol: string, clientOrderId: string): Promise<ExOrder>;
  cancel(symbol: string, orderId: string): Promise<ExOrder>;
  /** sell `qty` with a take profit (limit) above and a stop-limit below; one filling cancels the other */
  ocoSell(symbol: string, qty: number, tp: number, stop: number, stopLimit: number): Promise<ExOrderList>;
  orderList(symbol: string, orderListId: string): Promise<ExOrderList>;
  cancelOrderList(symbol: string, orderListId: string): Promise<void>;
  /** fees of an order's fills: in the coin (`base`), in USDT (`quote`); other assets (BNB) are left out */
  fees(symbol: string, orderId: string): Promise<{ base: number; quote: number }>;
  /**
   * Every USDT-pair order working now, and every one finished (filled, cancelled…) with its last update in
   * [from, to]. Only where the exchange lists orders of all pairs at once (BingX); without it nothing is synced in.
   */
  recentOrders?(from: number, to: number): Promise<ExListedOrder[]>;
}
