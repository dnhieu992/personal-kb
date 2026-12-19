import { createHmac } from 'node:crypto';
import type { Filters } from './domain/orders';
import { fmt } from './domain/orders';

/**
 * Signed Binance spot REST (orders, OCO, balances) with the keys from env. Nothing is retried: a failed write is
 * reported, never sent twice; the minute sync reads the exchange's own state and carries on from there.
 */

export interface TradeDeps {
  apiKey: string;
  apiSecret: string;
  baseUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
}

export class BinanceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
  ) {
    super(message);
  }
}

/** Binance's "unknown order" codes: the order is not (or no longer) on the exchange. */
export const UNKNOWN_ORDER = new Set([-2011, -2013]);

export type OrderStatus = 'NEW' | 'PARTIALLY_FILLED' | 'FILLED' | 'CANCELED' | 'PENDING_CANCEL' | 'REJECTED' | 'EXPIRED' | 'EXPIRED_IN_MATCH';

export interface ExOrder {
  orderId: number;
  status: OrderStatus;
  type: string;
  price: number;
  executedQty: number;
  /** USDT spent or received so far */
  quoteQty: number;
  updateTime: number;
}

export interface ExOrderList {
  orderListId: number;
  /** EXECUTING while either leg works; ALL_DONE when one filled (or both cancelled) */
  listOrderStatus: 'EXECUTING' | 'ALL_DONE' | 'REJECT';
  orderIds: number[];
}

type Params = Record<string, string | number | undefined>;

const toOrder = (o: Record<string, string | number>): ExOrder => ({
  orderId: Number(o.orderId),
  status: o.status as OrderStatus,
  type: String(o.type),
  price: Number(o.price),
  executedQty: Number(o.executedQty),
  quoteQty: Number(o.cummulativeQuoteQty),
  updateTime: Number(o.updateTime ?? o.transactTime ?? 0),
});

export class BinanceTradeClient {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly deps: TradeDeps) {
    this.fetchFn = deps.fetch ?? fetch;
    this.now = deps.now ?? Date.now;
  }

  get testnet(): boolean {
    return this.deps.baseUrl.includes('testnet');
  }

  private async call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Params, signed = true): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, String(v));
    if (signed) {
      q.set('recvWindow', '5000');
      q.set('timestamp', String(this.now()));
      q.set('signature', createHmac('sha256', this.deps.apiSecret).update(q.toString()).digest('hex'));
    }
    let res: Response;
    try {
      res = await this.fetchFn(`${this.deps.baseUrl}${path}?${q}`, { method, headers: { 'X-MBX-APIKEY': this.deps.apiKey } });
    } catch (e) {
      throw new BinanceError(`Binance unreachable (${e instanceof Error ? e.message : String(e)})`, 0, null);
    }
    const text = await res.text();
    if (!res.ok) {
      let code: number | null = null;
      let msg = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as { code?: number; msg?: string };
        code = j.code ?? null;
        msg = j.msg ?? msg;
      } catch {
        // not JSON
      }
      throw new BinanceError(`Binance ${res.status}${code !== null ? ` (${code})` : ''}: ${msg}`, res.status, code);
    }
    return JSON.parse(text) as T;
  }

  /** Price tick, lot step, minimum quantity and minimum order value of a pair. */
  async filters(symbol: string): Promise<Filters> {
    const info = await this.call<{ symbols: { symbol: string; filters: Record<string, string>[] }[] }>('GET', '/api/v3/exchangeInfo', { symbol }, false);
    const s = info.symbols.find((x) => x.symbol === symbol);
    if (!s) throw new BinanceError(`Binance does not list ${symbol}`, 400, null);
    const f = (type: string) => s.filters.find((x) => x.filterType === type) ?? {};
    return {
      tickSize: Number(f('PRICE_FILTER').tickSize ?? 0),
      stepSize: Number(f('LOT_SIZE').stepSize ?? 0),
      minQty: Number(f('LOT_SIZE').minQty ?? 0),
      minNotional: Number(f('NOTIONAL').minNotional ?? f('MIN_NOTIONAL').minNotional ?? 0),
    };
  }

  /** Free and locked balance of each asset (only those with any). */
  async balances(): Promise<Record<string, { free: number; locked: number }>> {
    const a = await this.call<{ balances: { asset: string; free: string; locked: string }[] }>('GET', '/api/v3/account', { omitZeroBalances: 'true' });
    return Object.fromEntries(a.balances.map((b) => [b.asset, { free: Number(b.free), locked: Number(b.locked) }]));
  }

  async limitBuy(symbol: string, qty: number, price: number, clientOrderId: string): Promise<ExOrder> {
    const o = await this.call<Record<string, string | number>>('POST', '/api/v3/order', {
      symbol,
      side: 'BUY',
      type: 'LIMIT',
      timeInForce: 'GTC',
      quantity: fmt(qty),
      price: fmt(price),
      newClientOrderId: clientOrderId,
      newOrderRespType: 'RESULT',
    });
    return toOrder(o);
  }

  async marketSell(symbol: string, qty: number): Promise<ExOrder> {
    return toOrder(await this.call('POST', '/api/v3/order', { symbol, side: 'SELL', type: 'MARKET', quantity: fmt(qty), newOrderRespType: 'RESULT' }));
  }

  async order(symbol: string, orderId: number): Promise<ExOrder> {
    return toOrder(await this.call('GET', '/api/v3/order', { symbol, orderId }));
  }

  /** The order sent with our id as its client order id (when the reply to the send was lost). */
  async orderByClientId(symbol: string, clientOrderId: string): Promise<ExOrder> {
    return toOrder(await this.call('GET', '/api/v3/order', { symbol, origClientOrderId: clientOrderId }));
  }

  async cancel(symbol: string, orderId: number): Promise<ExOrder> {
    return toOrder(await this.call('DELETE', '/api/v3/order', { symbol, orderId }));
  }

  /** Sell `qty` with a take profit (limit maker) above and a stop-limit below; one filling cancels the other. */
  async ocoSell(symbol: string, qty: number, tp: number, stop: number, stopLimit: number): Promise<ExOrderList> {
    const r = await this.call<{ orderListId: number; listOrderStatus: ExOrderList['listOrderStatus']; orders: { orderId: number }[] }>('POST', '/api/v3/orderList/oco', {
      symbol,
      side: 'SELL',
      quantity: fmt(qty),
      aboveType: 'LIMIT_MAKER',
      abovePrice: fmt(tp),
      belowType: 'STOP_LOSS_LIMIT',
      belowStopPrice: fmt(stop),
      belowPrice: fmt(stopLimit),
      belowTimeInForce: 'GTC',
    });
    return { orderListId: r.orderListId, listOrderStatus: r.listOrderStatus, orderIds: r.orders.map((o) => o.orderId) };
  }

  async orderList(orderListId: number): Promise<ExOrderList> {
    const r = await this.call<{ orderListId: number; listOrderStatus: ExOrderList['listOrderStatus']; orders: { orderId: number }[] }>('GET', '/api/v3/orderList', { orderListId });
    return { orderListId: r.orderListId, listOrderStatus: r.listOrderStatus, orderIds: r.orders.map((o) => o.orderId) };
  }

  async cancelOrderList(symbol: string, orderListId: number): Promise<void> {
    await this.call('DELETE', '/api/v3/orderList', { symbol, orderListId });
  }

  /** Fees of an order's fills: in the coin (`base`), in USDT (`quote`); fees in other assets (BNB) are left out. */
  async fees(symbol: string, orderId: number): Promise<{ base: number; quote: number }> {
    const trades = await this.call<{ commission: string; commissionAsset: string }[]>('GET', '/api/v3/myTrades', { symbol, orderId });
    const baseAsset = symbol.replace(/USDT$/, '');
    let base = 0;
    let quote = 0;
    for (const t of trades) {
      if (t.commissionAsset === baseAsset) base += Number(t.commission);
      else if (t.commissionAsset === 'USDT') quote += Number(t.commission);
    }
    return { base, quote };
  }
}
