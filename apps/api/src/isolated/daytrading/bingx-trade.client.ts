import { createHmac } from 'node:crypto';
import type { Filters } from './domain/orders';
import { fmt } from './domain/orders';
import { ExchangeError, type ExListedOrder, type ExOrder, type ExOrderList, type OrderStatus, type TradeExchange } from './exchange';
import type { TradeDeps } from './binance-trade.client';

/**
 * Signed BingX spot REST (keys BINGX_API_KEY / BINGX_API_SECRET; BINGX_TRADE_URL https://open-api-vst.bingx.com for
 * simulated trading). Every parameter plus `timestamp` is sorted by key and joined as k=v&…; the HMAC-SHA256 of that
 * string (hex) is the signature, appended to the query (GET) or the form body (POST); the key goes in X-BX-APIKEY.
 * Answers are `{code, msg, data}` with code 0 on success. Order ids are larger than 2^53: they are read as strings.
 * Symbols are ETH-USDT there, ETHUSDT here. Nothing is retried.
 */

/** "Order does not exist" (BingX may also answer 100400 when cancelling an order already filled or cancelled). */
const NO_ORDER = 100404;
const BUSY = new Set([100500]);

type Params = Record<string, string | number | undefined>;
type Raw = Record<string, unknown>;

/** BingX pair name: ETHUSDT → ETH-USDT. */
export const bingxSymbol = (symbol: string) => symbol.replace(/USDT$/, '-USDT');
/** Client order ids allow letters, digits and _ (1–40): our UUID without its dashes. */
export const bingxClientId = (id: string) => id.replace(/-/g, '');
/** JSON with every integer of 16+ digits kept as a string (BingX order ids overflow a JS number). */
export const parseBig = (text: string): unknown => JSON.parse(text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"$2"'));

const STATUS: Record<string, OrderStatus> = {
  PENDING: 'NEW',
  NEW: 'NEW',
  PARTIALLY_FILLED: 'PARTIALLY_FILLED',
  FILLED: 'FILLED',
  CANCELED: 'CANCELED',
  CANCELLED: 'CANCELED',
  FAILED: 'REJECTED',
};

const toOrder = (o: Raw): ExOrder => ({
  orderId: String(o.orderId),
  status: STATUS[String(o.status)] ?? 'NEW',
  type: String(o.type ?? ''),
  price: Number(o.price ?? 0),
  executedQty: Number(o.executedQty ?? 0),
  quoteQty: Number(o.cummulativeQuoteQty ?? 0),
  updateTime: Number(o.updateTime ?? o.transactTime ?? o.time ?? 0),
});

/** Pages of order history read per sync at most (100 orders each). */
const MAX_PAGES = 20;

/** A listed order of a USDT pair (others are left out: the app trades against USDT only). */
const toListed = (o: Raw): ExListedOrder | null => {
  const pair = String(o.symbol ?? '');
  if (!pair.endsWith('-USDT')) return null;
  return {
    ...toOrder(o),
    symbol: pair.replace('-USDT', 'USDT'),
    side: String(o.side) === 'SELL' ? 'SELL' : 'BUY',
    clientOrderId: String(o.clientOrderId ?? o.origClientOrderId ?? ''),
    origQty: Number(o.origQty ?? 0),
    origQuoteQty: Number(o.origQuoteOrderQty ?? 0),
    time: Number(o.time ?? 0),
  };
};

export class BingxTradeClient implements TradeExchange {
  readonly name = 'bingx' as const;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly deps: TradeDeps) {
    this.fetchFn = deps.fetch ?? fetch;
    this.now = deps.now ?? Date.now;
  }

  get testnet(): boolean {
    return this.deps.baseUrl.includes('vst');
  }

  private async call<T>(method: 'GET' | 'POST', path: string, params: Params, signed = true, cancelling = false): Promise<T> {
    const all: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) if (v !== undefined) all[k] = String(v);
    if (signed) {
      all.recvWindow = '5000';
      all.timestamp = String(this.now());
    }
    let q = Object.keys(all)
      .sort()
      .map((k) => `${k}=${all[k]}`)
      .join('&');
    if (signed) q += `&signature=${createHmac('sha256', this.deps.apiSecret).update(q).digest('hex')}`;
    const headers: Record<string, string> = { 'X-BX-APIKEY': this.deps.apiKey };
    let res: Response;
    try {
      res =
        method === 'GET'
          ? await this.fetchFn(`${this.deps.baseUrl}${path}?${q}`, { method, headers })
          : await this.fetchFn(`${this.deps.baseUrl}${path}`, { method, headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: q });
    } catch (e) {
      throw new ExchangeError(`BingX unreachable (${e instanceof Error ? e.message : String(e)})`, 0, null);
    }
    const text = await res.text();
    type Envelope = { code?: number; msg?: string; data?: unknown };
    let body: Envelope | null;
    try {
      body = parseBig(text) as Envelope;
    } catch {
      body = null; // not JSON
    }
    const code = typeof body?.code === 'number' ? body.code : null;
    if (!res.ok || code !== 0) {
      const status = !res.ok ? res.status : code !== null && BUSY.has(code) ? 503 : 400;
      const unknown = code === NO_ORDER || (cancelling && code === 100400);
      throw new ExchangeError(`BingX ${res.status}${code !== null ? ` (${code})` : ''}: ${body?.msg || text.slice(0, 300)}`, status, code, unknown);
    }
    return body!.data as T;
  }

  /** Price tick, quantity step, minimum quantity and minimum order value of a pair. */
  async filters(symbol: string): Promise<Filters> {
    const d = await this.call<{ symbols: Raw[] }>('GET', '/openApi/spot/v1/common/symbols', { symbol: bingxSymbol(symbol) }, false);
    const s = d.symbols?.find((x) => x.symbol === bingxSymbol(symbol));
    if (!s) throw new ExchangeError(`BingX does not list ${bingxSymbol(symbol)}`, 400, null);
    return { tickSize: Number(s.tickSize ?? 0), stepSize: Number(s.stepSize ?? 0), minQty: Number(s.minQty ?? 0), minNotional: Number(s.minNotional ?? 0) };
  }

  async prices(): Promise<Record<string, number>> {
    const d = await this.call<{ symbol: string; price: string }[]>('GET', '/openApi/spot/v2/ticker/price', {}, false);
    const out: Record<string, number> = {};
    for (const t of d ?? []) if (t.symbol.endsWith('-USDT') && Number(t.price) > 0) out[t.symbol.replace('-USDT', 'USDT')] = Number(t.price);
    return out;
  }

  async balances(): Promise<Record<string, { free: number; locked: number }>> {
    const d = await this.call<{ balances: { asset: string; free: string; locked: string }[] }>('GET', '/openApi/spot/v1/account/balance', {});
    return Object.fromEntries((d.balances ?? []).map((b) => [b.asset, { free: Number(b.free), locked: Number(b.locked) }]));
  }

  async limitBuy(symbol: string, qty: number, price: number, clientOrderId: string): Promise<ExOrder> {
    return toOrder(
      await this.call<Raw>('POST', '/openApi/spot/v1/trade/order', {
        symbol: bingxSymbol(symbol),
        side: 'BUY',
        type: 'LIMIT',
        timeInForce: 'GTC',
        quantity: fmt(qty),
        price: fmt(price),
        newClientOrderId: bingxClientId(clientOrderId),
      }),
    );
  }

  async marketSell(symbol: string, qty: number): Promise<ExOrder> {
    const sent = toOrder(await this.call<Raw>('POST', '/openApi/spot/v1/trade/order', { symbol: bingxSymbol(symbol), side: 'SELL', type: 'MARKET', quantity: fmt(qty) }));
    // the reply may come before the fill is booked: read the order back for what was sold
    return sent.status === 'FILLED' && sent.executedQty > 0 ? sent : this.order(symbol, sent.orderId);
  }

  async limitSell(symbol: string, qty: number, price: number): Promise<ExOrder> {
    return toOrder(
      await this.call<Raw>('POST', '/openApi/spot/v1/trade/order', { symbol: bingxSymbol(symbol), side: 'SELL', type: 'LIMIT', timeInForce: 'GTC', quantity: fmt(qty), price: fmt(price) }),
    );
  }

  /** BingX's stop-loss order type for spot (as ccxt places it): TAKE_STOP_LIMIT with stopPrice and price. */
  async stopSell(symbol: string, qty: number, stop: number, limit: number): Promise<ExOrder> {
    return toOrder(
      await this.call<Raw>('POST', '/openApi/spot/v1/trade/order', {
        symbol: bingxSymbol(symbol),
        side: 'SELL',
        type: 'TAKE_STOP_LIMIT',
        quantity: fmt(qty),
        stopPrice: fmt(stop),
        price: fmt(limit),
      }),
    );
  }

  async order(symbol: string, orderId: string): Promise<ExOrder> {
    return toOrder(await this.call<Raw>('GET', '/openApi/spot/v1/trade/query', { symbol: bingxSymbol(symbol), orderId }));
  }

  async orderByClientId(symbol: string, clientOrderId: string): Promise<ExOrder> {
    return toOrder(await this.call<Raw>('GET', '/openApi/spot/v1/trade/query', { symbol: bingxSymbol(symbol), clientOrderId: bingxClientId(clientOrderId) }));
  }

  async cancel(symbol: string, orderId: string): Promise<ExOrder> {
    return toOrder(await this.call<Raw>('POST', '/openApi/spot/v1/trade/cancel', { symbol: bingxSymbol(symbol), orderId }, true, true));
  }

  async ocoSell(symbol: string, qty: number, tp: number, stop: number, stopLimit: number): Promise<ExOrderList> {
    const d = await this.call<Raw & { orders?: Raw[] }>('POST', '/openApi/spot/v1/oco/order', {
      symbol: bingxSymbol(symbol),
      side: 'SELL',
      quantity: fmt(qty),
      limitPrice: fmt(tp),
      triggerPrice: fmt(stop),
      orderPrice: fmt(stopLimit),
    });
    return { orderListId: String(d.orderListId), listOrderStatus: 'EXECUTING', orderIds: (d.orders ?? []).map((o) => String(o.orderId)) };
  }

  /** The list and its legs; its status is read from the legs (one filled, or none working = ALL_DONE). */
  async orderList(symbol: string, orderListId: string): Promise<ExOrderList> {
    const d = await this.call<Raw & { orders?: Raw[] }>('GET', '/openApi/spot/v1/oco/orderList', { orderListId });
    const orderIds = (d.orders ?? []).map((o) => String(o.orderId));
    const legs = await Promise.all(orderIds.map((id) => this.order(symbol, id)));
    const done = legs.some((l) => l.status === 'FILLED') || legs.every((l) => l.status !== 'NEW' && l.status !== 'PARTIALLY_FILLED');
    return { orderListId, listOrderStatus: done ? 'ALL_DONE' : 'EXECUTING', orderIds };
  }

  async cancelOrderList(symbol: string, orderListId: string): Promise<void> {
    const d = await this.call<Raw & { orders?: Raw[] }>('GET', '/openApi/spot/v1/oco/orderList', { orderListId });
    const leg = d.orders?.[0]?.orderId;
    if (leg === undefined) throw new ExchangeError(`BingX OCO ${orderListId} has no legs`, 400, null, true);
    await this.call('POST', '/openApi/spot/v1/oco/cancel', { orderId: String(leg) }, true, true);
  }

  /** Open orders, then history pages (filtered by last update on BingX) newest first; both without a symbol = every pair. */
  async recentOrders(from: number, to: number): Promise<ExListedOrder[]> {
    const open = await this.call<{ orders?: Raw[] }>('GET', '/openApi/spot/v1/trade/openOrders', {});
    const all = [...(open.orders ?? [])];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const d = await this.call<{ orders?: Raw[] }>('GET', '/openApi/spot/v1/trade/historyOrders', { startTime: from, endTime: to, pageIndex: page, pageSize: 100 });
      all.push(...(d.orders ?? []));
      if ((d.orders?.length ?? 0) < 100) break;
    }
    const seen = new Set<string>();
    const out: ExListedOrder[] = [];
    for (const raw of all) {
      const o = toListed(raw);
      if (!o || seen.has(o.orderId)) continue;
      seen.add(o.orderId);
      out.push(o);
    }
    return out;
  }

  async fees(symbol: string, orderId: string): Promise<{ base: number; quote: number }> {
    const d = await this.call<{ fills?: { commission: string; commissionAsset: string }[] }>('GET', '/openApi/spot/v1/trade/myTrades', { symbol: bingxSymbol(symbol), orderId });
    const baseAsset = symbol.replace(/USDT$/, '');
    let base = 0;
    let quote = 0;
    for (const t of d.fills ?? []) {
      const fee = Math.abs(Number(t.commission));
      if (t.commissionAsset === baseAsset) base += fee;
      else if (t.commissionAsset === 'USDT') quote += fee;
    }
    return { base, quote };
  }
}
