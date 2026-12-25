import { ExchangeError as BinanceError, type ExListedOrder, type ExOrder, type ExOrderList, type OrderStatus } from '../../src/isolated/daytrading/exchange';

export type FakeOrder = ExOrder & { clientId?: string; symbol: string; side?: 'BUY' | 'SELL'; time?: number; qty?: number };

/** A tiny in-memory spot exchange: limit buys rest until `fill`, the OCO until `hit`; `hand` places an order "on the exchange". */
export class FakeExchange {
  testnet = true;
  name = 'binance' as const;
  orders = new Map<string, FakeOrder>();
  lists = new Map<string, ExOrderList & { qty: number; tp: number; stopLimit: number }>();
  coin = 0;
  next = 1;
  failBuy: BinanceError | null = null;
  calls: string[] = [];

  async filters() {
    return { tickSize: 0.01, stepSize: 0.0001, minQty: 0.0001, minNotional: 5 };
  }
  price = 100;
  async prices() {
    return { ETHUSDT: this.price };
  }
  async balances() {
    return { USDT: { free: 1000, locked: 0 }, ETH: { free: this.coin, locked: 0 } };
  }
  async limitBuy(symbol: string, qty: number, price: number, clientId: string) {
    this.calls.push(`buy ${qty}@${price}`);
    if (this.failBuy) throw this.failBuy;
    const o = { orderId: String(this.next++), status: 'NEW' as const, type: 'LIMIT', price, executedQty: 0, quoteQty: 0, updateTime: 1, clientId, symbol, qty, side: 'BUY' as const, time: Date.now() };
    this.orders.set(o.orderId, o);
    return o;
  }
  fill(orderId: string) {
    const o = this.orders.get(orderId)! as ExOrder & { qty: number };
    Object.assign(o, { status: 'FILLED', executedQty: o.qty, quoteQty: o.qty * o.price, updateTime: Date.now() });
    this.coin += o.qty - o.qty * 0.001; // fee in the coin
  }
  async order(_s: string, id: string) {
    const o = this.orders.get(id);
    if (!o) throw new BinanceError('unknown', 400, -2013, true);
    return { ...o };
  }
  async orderByClientId(_s: string, clientId: string) {
    const o = [...this.orders.values()].find((x) => x.clientId === clientId);
    if (!o) throw new BinanceError('unknown', 400, -2013, true);
    return { ...o };
  }
  async cancel(_s: string, id: string) {
    this.calls.push(`cancel ${id}`);
    const o = this.orders.get(id)!;
    if (o.status === 'NEW') o.status = 'CANCELED';
    return { ...o };
  }
  async ocoSell(symbol: string, qty: number, tp: number, stop: number, stopLimit: number) {
    this.calls.push(`oco ${qty} tp ${tp} stop ${stop}/${stopLimit}`);
    const leg = { executedQty: 0, quoteQty: 0, updateTime: 1, symbol, side: 'SELL' as const, time: Date.now(), qty };
    const a = { ...leg, orderId: String(this.next++), status: 'NEW' as const, type: 'LIMIT_MAKER', price: tp };
    const b = { ...leg, orderId: String(this.next++), status: 'NEW' as const, type: 'STOP_LOSS_LIMIT', price: stopLimit };
    this.orders.set(a.orderId, a);
    this.orders.set(b.orderId, b);
    const l = { orderListId: String(this.next++), listOrderStatus: 'EXECUTING' as const, orderIds: [a.orderId, b.orderId], qty, tp, stopLimit };
    this.lists.set(l.orderListId, l);
    return { orderListId: l.orderListId, listOrderStatus: l.listOrderStatus, orderIds: l.orderIds };
  }
  /** a lone TP (limit) or SL (stop-limit) sell, working until fillExit or a cancel */
  async limitSell(symbol: string, qty: number, price: number) {
    this.calls.push(`tp ${qty}@${price}`);
    return this.exit(symbol, qty, price, 'LIMIT');
  }
  async stopSell(symbol: string, qty: number, stop: number, limit: number) {
    this.calls.push(`sl ${qty} stop ${stop}/${limit}`);
    return this.exit(symbol, qty, limit, 'STOP_LOSS_LIMIT');
  }
  private exit(symbol: string, qty: number, price: number, type: string) {
    const o = { orderId: String(this.next++), status: 'NEW' as const, type, price, executedQty: 0, quoteQty: 0, updateTime: 1, symbol, side: 'SELL' as const, time: Date.now(), qty };
    this.orders.set(o.orderId, o);
    return { ...o };
  }
  fillExit(id: string) {
    const o = this.orders.get(id)! as FakeOrder & { qty: number };
    Object.assign(o, { status: 'FILLED', executedQty: o.qty, quoteQty: o.qty * o.price, updateTime: Date.now() });
    this.coin -= o.qty;
  }
  hit(listId: string, leg: 'tp' | 'sl') {
    const l = this.lists.get(listId)!;
    const [a, b] = l.orderIds.map((id) => this.orders.get(id)!);
    const won = leg === 'tp' ? a : b;
    Object.assign(won, { status: 'FILLED', executedQty: l.qty, quoteQty: l.qty * won.price, updateTime: Date.now() });
    (leg === 'tp' ? b : a).status = 'EXPIRED';
    l.listOrderStatus = 'ALL_DONE';
    this.coin -= l.qty;
  }
  async orderList(_s: string, id: string) {
    const l = this.lists.get(id)!;
    return { orderListId: l.orderListId, listOrderStatus: l.listOrderStatus, orderIds: l.orderIds };
  }
  async cancelOrderList(_s: string, id: string) {
    this.calls.push(`cancel oco ${id}`);
    const l = this.lists.get(id)!;
    l.listOrderStatus = 'ALL_DONE';
    for (const oid of l.orderIds) this.orders.get(oid)!.status = 'CANCELED';
  }
  async marketSell(symbol: string, qty: number) {
    this.calls.push(`sell ${qty}`);
    this.coin -= qty;
    const o = { orderId: String(this.next++), status: 'FILLED' as const, type: 'MARKET', price: 0, executedQty: qty, quoteQty: qty * 99, updateTime: Date.now(), symbol, side: 'SELL' as const, time: Date.now() };
    this.orders.set(o.orderId, o);
    return o;
  }
  async fees(_s: string, id: string) {
    const o = this.orders.get(id)!;
    return o.side === 'BUY' ? { base: o.executedQty * 0.001, quote: 0 } : { base: 0, quote: o.quoteQty * 0.001 };
  }
  /** An order placed on the exchange by hand (no client id); a filled buy brings the coins less the fee, a sale takes them. */
  hand(side: 'BUY' | 'SELL', qty: number, price: number, a: { status?: OrderStatus; type?: string; time?: number } = {}) {
    const status = a.status ?? 'FILLED';
    const executedQty = status === 'FILLED' ? qty : 0;
    const o: FakeOrder = { orderId: String(this.next++), status, type: a.type ?? 'LIMIT', price, executedQty, quoteQty: executedQty * price, updateTime: Date.now(), symbol: 'ETHUSDT', side, time: a.time ?? Date.now(), qty, clientId: '' };
    this.orders.set(o.orderId, o);
    this.coin += side === 'BUY' ? executedQty * 0.999 : -executedQty;
    return o.orderId;
  }
  /** Every order, ours included (the sync must tell them apart). */
  async recentOrders(): Promise<ExListedOrder[]> {
    return [...this.orders.values()].map((o) => ({ ...o, side: o.side ?? 'BUY', clientOrderId: o.clientId ?? '', origQty: o.qty ?? o.executedQty, origQuoteQty: 0, time: o.time ?? 0 }));
  }
}
