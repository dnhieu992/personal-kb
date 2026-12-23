import { ConflictException } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DT_CHART_CANDLES, type DtAgentSignals } from '@pkb/contracts';
import { ExchangeError as BinanceError, type ExListedOrder, type ExOrder, type ExOrderList, type OrderStatus } from '../../src/isolated/daytrading/exchange';
import { BinanceBadRequest, type BinanceClient } from '../../src/isolated/daytrading/binance.client';
import { DtExchangeSellEntity } from '../../src/isolated/daytrading/dt-exchange-sell.entity';
import { DtNoteEntity } from '../../src/isolated/daytrading/dt-note.entity';
import { DtOrderEntity } from '../../src/isolated/daytrading/dt-order.entity';
import { DtRunEntity } from '../../src/isolated/daytrading/dt-run.entity';
import { DtSignalEntity } from '../../src/isolated/daytrading/dt-signal.entity';
import { DtSizeSetupEntity } from '../../src/isolated/daytrading/dt-size-setup.entity';
import { DtWatchlistEntity } from '../../src/isolated/daytrading/dt-watchlist.entity';
import { DtPriceDayEntity } from '../../src/isolated/daytrading/dt-price-day.entity';
import { MarketService } from '../../src/isolated/daytrading/market.service';
import { NotesService } from '../../src/isolated/daytrading/notes.service';
import { OrdersService } from '../../src/isolated/daytrading/orders.service';
import { SignalsService } from '../../src/isolated/daytrading/signals.service';
import { SizeSetupService } from '../../src/isolated/daytrading/size-setup.service';
import { WatchlistService } from '../../src/isolated/daytrading/watchlist.service';
import { freshDb, IT_URL } from './db';

const T = 1_800_000;
const START = Date.now() - 3_600_000;

/** Undoes migrations, newest first, down to and including `name`. */
async function undoThrough(ds: { query: (q: string) => Promise<unknown>; undoLastMigration: (o: { transaction: 'each' }) => Promise<void> }, name: string) {
  for (;;) {
    const [last] = (await ds.query('SELECT name FROM schema_migrations ORDER BY timestamp DESC, id DESC LIMIT 1')) as { name: string }[];
    await ds.undoLastMigration({ transaction: 'each' });
    if (!last || last.name === name) return;
  }
}

type FakeOrder = ExOrder & { clientId?: string; symbol: string; side?: 'BUY' | 'SELL'; time?: number; qty?: number };

/** A tiny in-memory spot exchange: limit buys rest until `fill`, the OCO until `hit`; `hand` places an order "on the exchange". */
class FakeExchange {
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

const market = {
  last: async () => [0, 1, 2].map((i) => ({ openTime: i * T, open: 100, high: 101, low: 99, close: 100, volume: 5, quoteVolume: 500, closeTime: (i + 1) * T - 1 })),
  range: async (_s: string, _i: string, from: number) => [{ openTime: from, open: 100, high: 105, low: 99, close: 104, volume: 9, quoteVolume: 900, closeTime: from + T - 1 }],
} as unknown as BinanceClient;

const agentSignals = (o: Partial<DtAgentSignals['signals'][number]> = {}): DtAgentSignals => ({
  overview: 'BTC holding the 4h range',
  model: 'test',
  signals: [
    {
      symbol: 'ETHUSDT',
      entry: 100,
      take_profit: 104,
      stop_loss: 98,
      confidence: 'medium',
      risk: 'medium',
      rationale: 'bounce at the 4h zone',
      analysis: { rvol: 1.4 },
      chart: [
        [2 * T, 100, 101, 99, 100, 5],
        [T, 100, 101, 99, 100, 5],
      ],
      validHours: 24,
      ...o,
    },
  ],
});

describe.skipIf(!IT_URL)('day trading v3 (signals, size setup, real orders against a fake exchange)', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let ex: FakeExchange;
  let signals: SignalsService;
  let sizes: SizeSetupService;
  let orders: OrdersService;

  beforeAll(async () => {
    db = await freshDb([DtRunEntity, DtSignalEntity, DtOrderEntity, DtSizeSetupEntity, DtExchangeSellEntity]);
  });
  afterAll(async () => db?.drop());

  beforeEach(async () => {
    await db.ds.query('DELETE FROM dt_order');
    await db.ds.query('DELETE FROM dt_exchange_sell');
    await db.ds.query('DELETE FROM dt_signal');
    await db.ds.query("DELETE FROM dt_size_setup WHERE symbol <> '*'");
    ex = new FakeExchange();
    signals = new SignalsService(db.ds, db.ds.getRepository(DtSignalEntity), db.ds.getRepository(DtRunEntity), market);
    sizes = new SizeSetupService(db.ds.getRepository(DtSizeSetupEntity));
    // hand orders are synced in from an hour ago: the app's own orders must never be taken for them
    orders = new OrdersService(db.ds, db.ds.getRepository(DtOrderEntity), signals, sizes, ex as never, START);
    await sizes.putGlobal({ row: { safe: 100, medium: 50, risk: 20, high_risk: 0 }, maxOpenUsdt: 120 });
  });

  it('stores agent signals with their run, net R:R, sorted chart and analysis; the list leaves the chart out', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    expect(s).toMatchObject({ source: 'agent', risk: 'medium', confidence: 'medium', chartCandles: 2, rr: expect.closeTo(1.727, 3) });
    const page = await signals.list({ limit: 20, filter: 'all' });
    expect(page.items.map((x) => x.id)).toEqual([s.id]);
    expect(page.items[0]).not.toHaveProperty('chart');
    const d = await signals.detail(s.id);
    expect(d.chart.map((c) => c[0])).toEqual([T, 2 * T]);
    expect(d.analysis).toEqual({ rvol: 1.4 });
    expect((await signals.latestRun())?.overview).toBe('BTC holding the 4h range');
  });

  it('a run with nothing to buy stores only its overview and leaves the day\'s signals alone', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    const empty = await signals.submit({ overview: 'BTC under its 50-day average: standing aside', model: 'rules only', signals: [] });
    expect(empty).toMatchObject({ signals: [], replaced: 0, kept: [] });
    expect(await signals.latestRun()).toMatchObject({ id: empty.runId, overview: 'BTC under its 50-day average: standing aside', model: 'rules only' });
    expect((await signals.list({ limit: 20, filter: 'all' })).items.map((x) => x.id)).toEqual([s.id]);
  });

  it('a swing run keeps what its scan saw; its signals list with their swing plan, any other signal without', async () => {
    const rules = { breakout: 20, stopAtr: 3, atrN: 14, tpR: 3, trailLow: 10, gateMa: 50, fillDays: 3, maxHoldDays: null };
    const sizing = { riskPct: 1, maxPosPct: 20, maxPositions: 5 };
    const gate = { open: true, close: 61000, ma: 59000, gapPct: 3.4, maDays: 50 };
    const candidate = { symbol: 'SOLUSDT', entry: 100, stop_loss: 85, take_profit: 145, level: 97, atrPct: 5, stopPct: 15, sizePct: 6.7, rr: 2.96, strength: 31.2 };
    const scan = { system: 'swing-v1', day: '2026-12-21', gate, rules, sizing, slots: { used: 1, max: 5 }, breakouts: [{ symbol: 'SOLUSDT', state: 'sent' as const }], coins: [{ symbol: 'SOLUSDT', close: 100, toBreakoutPct: -3 }], toClose: [] };
    const old = (await signals.submit(agentSignals())).signals[0];
    const run = await signals.submit({
      ...agentSignals({ symbol: 'SOLUSDT', entry: 100, take_profit: 145, stop_loss: 85, analysis: { system: 'swing-v1', setup: 'breakout20', verdict: 'take', day: '2026-12-21', rules, sizing, gate, candidate } }),
      scan,
    });
    expect(run.signals[0].swing).toMatchObject({ verdict: 'take', candidate: { level: 97 } });
    expect((await signals.latestRun())?.scan).toEqual(scan);
    const rows = (await signals.list({ limit: 20, filter: 'all' })).items;
    expect(rows.map((x) => [x.id, x.swing?.candidate.sizePct ?? null])).toEqual([[run.signals[0].id, 6.7], [old.id, null]]);
    expect((await signals.detail(run.signals[0].id)).swing?.rules.trailLow).toBe(10);
    // a run without a scan stores none
    await signals.submit({ overview: 'o', model: 'm', signals: [] });
    expect((await signals.latestRun())?.scan).toBeNull();
  });

  it('a paper fill marks a setup held: the first time stands, and a graded setup refuses it', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    expect((await signals.fill(s.id, { filledAt: '2026-12-22T10:00:00.000Z' })).filledAt).toBe('2026-12-22T10:00:00.000Z');
    expect((await signals.fill(s.id, { filledAt: '2026-12-22T15:00:00.000Z' })).filledAt).toBe('2026-12-22T10:00:00.000Z');
    expect((await signals.list({ limit: 20, filter: 'all' })).items[0]).toMatchObject({ outcome: null, filledAt: '2026-12-22T10:00:00.000Z' });
    await db.ds.query('UPDATE dt_signal SET validTo = NOW(3) - INTERVAL 1 MINUTE');
    await signals.result(s.id, { outcome: 'sl', filledAt: '2026-12-22T10:00:00.000Z', exitPrice: 98, rMultiple: -1.1, chart: [] });
    await expect(signals.fill(s.id, { filledAt: '2026-12-22T11:00:00.000Z' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('one agent signal per coin per Vietnam day: a newer one replaces it, unless it has an order or a result', async () => {
    // times in Vietnam (UTC+7) on yesterday / today, so today's signal is still valid (24h) when the order goes in
    const H = 3_600_000;
    const vnToday = Math.floor((Date.now() + 7 * H) / (24 * H)) * 24 * H - 7 * H;
    const vn = (day: -1 | 0, h: number, m: number) => new Date(vnToday + day * 24 * H + h * H + m * 60_000);
    const first = (await signals.submit(agentSignals(), vn(-1, 10, 56))).signals[0];
    const second = await signals.submit(agentSignals({ entry: 99 }), vn(-1, 14, 57));
    expect(second).toMatchObject({ replaced: 1, kept: [] });
    let all = (await signals.list({ limit: 20, filter: 'all' })).items;
    expect(all.map((x) => [x.id, x.entry])).toEqual([[second.signals[0].id, 99]]);
    expect(all.some((x) => x.id === first.id)).toBe(false);

    // a new Vietnam day (00:30 today) keeps yesterday's
    const nextDay = await signals.submit(agentSignals({ entry: 98.5 }), vn(0, 0, 30));
    expect(nextDay.replaced).toBe(0);
    expect((await signals.list({ limit: 20, filter: 'all' })).items).toHaveLength(2);

    // an order on today's signal: a later one that day is dropped, other coins still go in
    await orders.place({ signalId: nextDay.signals[0].id, sizeUsdt: 50 });
    const later = await signals.submit(
      { ...agentSignals({ entry: 98.2 }), signals: [...agentSignals({ entry: 98.2 }).signals, { ...agentSignals().signals[0], symbol: 'SOLUSDT' }] },
      vn(0, 9, 0),
    );
    expect(later).toMatchObject({ replaced: 0, kept: ['ETHUSDT'] });
    expect(later.signals.map((x) => x.symbol)).toEqual(['SOLUSDT']);
    all = (await signals.list({ limit: 20, filter: 'all' })).items;
    expect(all.filter((x) => x.symbol === 'ETHUSDT').map((x) => x.entry).sort()).toEqual([98.5, 99]);
  });

  it('a result appends only newer candles; a manual setup gets public candles and no confidence', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    await db.ds.query('UPDATE dt_signal SET validTo = NOW(3) - INTERVAL 1 MINUTE');
    const r = await signals.result(s.id, { outcome: 'tp', filledAt: null, exitPrice: 104, rMultiple: 1.9, chart: [[2 * T, 1, 1, 1, 1, 1], [3 * T, 100, 105, 99, 104, 9]] });
    expect(r).toMatchObject({ outcome: 'tp', chartCandles: 3 });
    const m = await signals.manual({ symbol: 'ETHUSDT', entry: 100, take_profit: 110, stop_loss: 95, risk: 'safe', rationale: '', validHours: 12 });
    expect(m).toMatchObject({ source: 'manual', confidence: null, runId: null, chartCandles: 3 });
  });

  it('refuses a result while the signal is still valid, unless it filled: a held setup may stop out or reach its target early', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    await expect(signals.result(s.id, { outcome: 'not_filled', filledAt: null, exitPrice: null, rMultiple: null, chart: [] })).rejects.toBeInstanceOf(ConflictException);
    await expect(signals.result(s.id, { outcome: 'sl', filledAt: null, exitPrice: 98, rMultiple: -1.1, chart: [] })).rejects.toBeInstanceOf(ConflictException);
    await expect(signals.result(s.id, { outcome: 'not_filled', filledAt: new Date().toISOString(), exitPrice: null, rMultiple: null, chart: [] })).rejects.toBeInstanceOf(ConflictException);
    expect((await signals.detail(s.id)).outcome).toBeNull();
    const r = await signals.result(s.id, { outcome: 'sl', filledAt: new Date().toISOString(), exitPrice: 98, rMultiple: -1.1, chart: [] });
    expect(r).toMatchObject({ outcome: 'sl', rMultiple: -1.1 });
    // over on paper: no real order for it any more, though its validity still runs
    await expect(orders.place({ signalId: s.id })).rejects.toBeInstanceOf(ConflictException);
  });

  it('a coin row overrides the global row whole; removing it falls back', async () => {
    await sizes.putCoin('ETHUSDT', { safe: 10, medium: 0, risk: 0, high_risk: 0 });
    expect((await sizes.get()).coins).toEqual([{ symbol: 'ETHUSDT', row: { safe: 10, medium: 0, risk: 0, high_risk: 0 } }]);
    const { signals: [s] } = await signals.submit(agentSignals());
    await expect(orders.place({ signalId: s.id })).rejects.toThrow(/no default size for medium/);
    await sizes.removeCoin('ETHUSDT');
    await expect(orders.place({ signalId: s.id })).resolves.toMatchObject({ sizeUsdt: 50 });
    await expect(sizes.removeCoin('*')).rejects.toThrow();
  });

  it('the size setup is only the default: any size goes, with no cap and no maximum of open orders', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    // default 50 for medium; 60 is more, and a third order is past the old 120 maximum
    await expect(orders.place({ signalId: s.id, sizeUsdt: 60 })).resolves.toMatchObject({ sizeUsdt: 60, placedBy: 'user' });
    const all = await Promise.allSettled([orders.place({ signalId: s.id }), orders.place({ signalId: s.id }), orders.place({ signalId: s.id })]);
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(await orders.openUsdt()).toBeCloseTo(210, 0);
    expect(ex.calls.filter((c) => c.startsWith('buy'))).toEqual(['buy 0.6@100', 'buy 0.5@100', 'buy 0.5@100', 'buy 0.5@100']);
    // the agent stays within the default size
    await expect(orders.place({ signalId: s.id, sizeUsdt: 60 }, 'agent')).rejects.toThrow(/agent may not/);
    await expect(orders.place({ signalId: s.id }, 'agent')).resolves.toMatchObject({ sizeUsdt: 50, placedBy: 'agent' });
  });

  it('full flow: limit buy → fill → OCO for the coins left after the fee → TP closes it with profit, and draws the chart on', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    const o = await orders.place({ signalId: s.id });
    expect(o).toMatchObject({ status: 'pending', price: 100, qty: 0.5, exchangeOrderId: '1' });
    expect(await orders.sync()).toBe(0);
    // waiting to fill: on its signal (Signals → Ordering), not in the order history
    expect((await signals.list({ limit: 20, filter: 'ordering' })).items).toMatchObject([{ id: s.id, order: { id: o.id, status: 'pending', price: 100, filled: false } }]);
    expect((await orders.list({ limit: 20, status: 'all' })).items).toHaveLength(0);
    ex.fill('1');
    await orders.sync();
    expect((await signals.list({ limit: 20, filter: 'ordering' })).items).toHaveLength(0);
    expect((await signals.list({ limit: 20, filter: 'all' })).items[0].order).toMatchObject({ status: 'open', filled: true });
    expect((await orders.list({ limit: 20, status: 'open' })).items.map((x) => x.id)).toEqual([o.id]);
    // a range ending before the fill leaves it out; one from now on still has it (held now)
    expect((await orders.list({ limit: 20, status: 'all', to: new Date(Date.now() - 3_600_000).toISOString() })).items).toHaveLength(0);
    expect((await orders.list({ limit: 20, status: 'all', from: new Date().toISOString() })).items).toHaveLength(1);
    // one coin only (its chart marks its buys)
    expect((await orders.list({ limit: 20, status: 'all', symbol: s.symbol })).items.map((x) => x.id)).toEqual([o.id]);
    expect((await orders.list({ limit: 20, status: 'all', symbol: 'XRPUSDT' })).items).toHaveLength(0);
    expect(await orders.summary({})).toMatchObject({ realisedUsdt: 0, closed: 0, boughtUsdt: 50, open: [{ id: o.id, heldQty: 0.4995, costLeftUsdt: 50 }] });
    let row = await db.ds.getRepository(DtOrderEntity).findOneByOrFail({ id: o.id });
    expect(row).toMatchObject({ status: 'open', filledQty: 0.5, filledPrice: 100, sellQty: 0.4995 });
    expect(ex.calls).toContain('oco 0.4995 tp 104 stop 98/97.51');
    ex.hit(row.ocoListId!, 'tp');
    await orders.sync();
    row = await db.ds.getRepository(DtOrderEntity).findOneByOrFail({ id: o.id });
    expect(row).toMatchObject({ status: 'closed', closeReason: 'tp', exitPrice: 104, soldQty: 0.4995 });
    // 0.4995 × 104 = 51.948 for all the coins the 50 USDT buy left after its fee in the coin, less 0.051948 sell fee
    expect(row.pnlUsdt).toBeCloseTo(51.948 - 50 - 0.051948, 6);
    await new Promise((r) => setTimeout(r, 50));
    expect((await signals.detail(s.id)).chartCandles).toBe(3);
    expect((await orders.list({ limit: 20, status: 'closed' })).items).toHaveLength(1);
    expect((await orders.list({ limit: 20, status: 'open' })).items).toHaveLength(0);
    // sold now: in a range from an hour ago, not in one from a minute ahead
    expect(await orders.summary({ from: new Date(Date.now() - 3_600_000).toISOString() })).toMatchObject({ closed: 1, wins: 1, losses: 0, open: [], realisedUsdt: expect.closeTo(51.948 - 50 - 0.051948, 6) });
    expect((await orders.summary({ from: new Date(Date.now() + 60_000).toISOString() })).closed).toBe(0);
  });

  it('coins too few to sell (dust) stay out of the profit, held and closed; an open position from before is filled in by the sync', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    const { signals: [s] } = await signals.submit(agentSignals());
    const o = await orders.place({ signalId: s.id, sizeUsdt: 51 });
    ex.fill('1');
    await orders.sync();
    // 0.51 bought, 0.00051 fee in the coin: 0.5094 goes on sale (step 0.0001), 0.00009 stays in the wallet
    let row = await repo.findOneByOrFail({ id: o.id });
    expect(row).toMatchObject({ status: 'open', filledQty: 0.51, sellQty: 0.5094 });
    expect(row.dustQty).toBeCloseTo(0.00009, 10);
    const cost = (51 * 0.5094) / 0.50949;
    const held = async () => (await orders.list({ limit: 20, status: 'open' })).items[0];
    expect(await held()).toMatchObject({ heldQty: 0.5094, dustQty: expect.closeTo(0.00009, 10), costLeftUsdt: expect.closeTo(cost, 6) });
    expect((await orders.summary({})).open[0].costLeftUsdt).toBeCloseTo(cost, 6);

    // a position bought before dust was recorded counts the whole buy, until the next sync works its dust out
    await db.ds.query('UPDATE dt_order SET dustQty = NULL');
    expect((await held()).costLeftUsdt).toBe(51);
    await orders.sync();
    expect((await held()).costLeftUsdt).toBeCloseTo(cost, 6);

    row = await repo.findOneByOrFail({ id: o.id });
    ex.hit(row.ocoListId!, 'tp');
    await orders.sync();
    row = await repo.findOneByOrFail({ id: o.id });
    expect(row).toMatchObject({ status: 'closed', closeReason: 'tp', soldQty: 0.5094 });
    // the sale, less the cost of the coins sold (the coin fee is in it, the dust is not), less the sell fee
    expect(row.pnlUsdt).toBeCloseTo(0.5094 * 104 * 0.999 - cost, 6);
    expect(row.pnlUsdt!).toBeGreaterThan(0.5094 * 104 * 0.999 - 51);
  });

  it('limit buys from Setup: no signal, sized like the rest, listed as waiting, held without TP / SL once filled', async () => {
    // high risk has no default (0): a size must be given, and then any goes
    await expect(orders.limitBuy({ symbol: 'ETHUSDT', price: 95, risk: 'high_risk' })).rejects.toThrow(/no default size for high_risk/);
    const big = await orders.limitBuy({ symbol: 'ETHUSDT', price: 95, risk: 'high_risk', sizeUsdt: 500 });
    expect(big.sizeUsdt).toBeCloseTo(500, 0);
    await orders.close(big.id);
    const o = await orders.limitBuy({ symbol: 'ETHUSDT', price: 95.237, risk: 'safe', sizeUsdt: 40 });
    expect(o).toMatchObject({ status: 'pending', source: 'app', placedBy: 'user', signalId: null, risk: 'safe', price: 95.23, qty: 0.42, tp: null, sl: null, validTo: null });
    const b = await orders.limitBuy({ symbol: 'ETHUSDT', price: 90, risk: 'risk' });
    expect(b).toMatchObject({ sizeUsdt: 19.998, qty: 0.2222, price: 90 });
    expect((await orders.waiting()).map((x) => x.id)).toEqual([b.id, o.id]);
    expect((await signals.list({ limit: 20, filter: 'ordering' })).items).toHaveLength(0);
    expect((await orders.list({ limit: 20, status: 'all' })).items).toHaveLength(0);
    // never taken for a hand order by the exchange sync
    await orders.sync();
    expect(await db.ds.getRepository(DtOrderEntity).count()).toBe(3);
    expect(await orders.close(b.id)).toMatchObject({ status: 'closed', closeReason: 'cancelled' });
    ex.fill(o.exchangeOrderId!);
    await orders.sync();
    expect(await orders.waiting()).toEqual([]);
    expect((await orders.list({ limit: 20, status: 'open' })).items).toMatchObject([{ id: o.id, tp: null, sl: null, heldQty: 0.4195 }]);
    expect(ex.calls.some((c) => c.startsWith('oco') || c.startsWith('tp') || c.startsWith('sl'))).toBe(false);
    expect((await orders.status()).openBySymbol).toEqual({ ETHUSDT: expect.closeTo(40, 0) });
  });

  it('positions: DCA buys of a coin form one run, paged newest first', async () => {
    const a = await orders.limitBuy({ symbol: 'ETHUSDT', price: 100, risk: 'safe', sizeUsdt: 50 });
    const b = await orders.limitBuy({ symbol: 'ETHUSDT', price: 90, risk: 'safe', sizeUsdt: 45 });
    const c = await orders.limitBuy({ symbol: 'SOLUSDT', price: 10, risk: 'safe', sizeUsdt: 20 });
    for (const o of [a, b, c]) ex.fill(o.exchangeOrderId!);
    await orders.sync();
    const all = await orders.positions({ limit: 20, status: 'all' });
    expect(all.items.map((p) => [p.symbol, p.status, p.buys.length])).toEqual([
      ['SOLUSDT', 'open', 1],
      ['ETHUSDT', 'open', 2],
    ]);
    const eth = all.items[1];
    expect(eth).toMatchObject({ id: a.id, boughtUsdt: 95, avgPrice: 95, lastSaleAt: null });
    expect(eth.buys.map((x) => [x.orderId, x.source, x.price])).toEqual([
      [a.id, 'app', 100],
      [b.id, 'app', 90],
    ]);
    // paged by run id, newest first
    const first = await orders.positions({ limit: 1, status: 'all' });
    expect(first.items.map((p) => p.symbol)).toEqual(['SOLUSDT']);
    expect(first.nextCursor).toBe(c.id);
    const second = await orders.positions({ limit: 1, status: 'all', cursor: first.nextCursor! });
    expect(second).toMatchObject({ items: [{ id: a.id }], nextCursor: null });
    expect((await orders.positions({ limit: 20, status: 'closed' })).items).toEqual([]);
    // a range ending before the buys leaves them out
    expect((await orders.positions({ limit: 20, status: 'all', to: new Date(Date.now() - 3_600_000).toISOString() })).items).toEqual([]);
  });

  it('closing: a waiting buy is cancelled; a held position has its OCO cancelled and sells at market', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    const a = await orders.place({ signalId: s.id });
    expect(await orders.close(a.id)).toMatchObject({ status: 'closed', closeReason: 'cancelled' });
    const b = await orders.place({ signalId: s.id });
    ex.fill(b.exchangeOrderId!);
    await orders.sync();
    const closed = await orders.close(b.id);
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'manual', exitPrice: 99 });
    expect(ex.calls.slice(-2)).toEqual([expect.stringMatching(/^cancel oco/), 'sell 0.4995']);
    await expect(orders.close(b.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('a buy past the signal validity is cancelled as expired; an exchange refusal closes it as rejected', async () => {
    const { signals: [s] } = await signals.submit(agentSignals({ validHours: 1 }));
    const a = await orders.place({ signalId: s.id });
    await orders.sync(Date.now() + 2 * 3_600_000);
    expect((await db.ds.getRepository(DtOrderEntity).findOneByOrFail({ id: a.id })).closeReason).toBe('expired');
    ex.failBuy = new BinanceError('Binance 400 (-2010): insufficient balance', 400, -2010);
    await expect(orders.place({ signalId: s.id })).rejects.toThrow(/insufficient/);
    expect(await orders.openUsdt()).toBe(0);
  });

  it('hand orders: a buy placed on the exchange is followed without TP/SL; hand sales close it in parts; earlier orders stay out', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    ex.hand('BUY', 1, 90, { time: START - 60_000 }); // before the start: never synced, its coins are "old"
    ex.hand('BUY', 0.3, 95, { status: 'CANCELED' }); // cancelled unfilled: not worth a row
    ex.hand('SELL', 0.5, 100); // sells old coins: counted once, changes nothing
    const buy = ex.hand('BUY', 0.2, 100, { status: 'NEW' });
    expect(await orders.sync()).toBe(2);
    let row = await repo.findOneByOrFail({ exchangeOrderId: buy });
    expect(row).toMatchObject({ source: 'exchange', placedBy: null, status: 'pending', signalId: null, risk: null, tp: null, sl: null, validTo: null, price: 100, qty: 0.2, sizeUsdt: 20 });
    expect(await repo.count()).toBe(1);
    expect(await db.ds.getRepository(DtExchangeSellEntity).findBy({})).toMatchObject([{ qty: 0.5, appliedQty: 0 }]);
    expect(await orders.openUsdt()).toBe(0); // the size caps are for the app's own orders

    // an app order alongside, filled with its OCO: never taken for a hand order
    const { signals: [s] } = await signals.submit(agentSignals());
    const app = await orders.place({ signalId: s.id });
    ex.fill(app.exchangeOrderId!);
    ex.fill(buy);
    await orders.sync(Date.now() + 365 * 86_400_000); // no expiry for a hand buy, even much later
    row = await repo.findOneByOrFail({ id: row.id });
    expect(row).toMatchObject({ status: 'open', filledQty: 0.2, filledPrice: 100, sellQty: 0.1998, ocoListId: null });
    expect(ex.calls.filter((c) => c.startsWith('oco'))).toHaveLength(1); // the app order's only
    expect(await repo.count()).toBe(2);

    ex.hand('SELL', 0.1, 110, { type: 'MARKET' });
    await orders.sync();
    row = await repo.findOneByOrFail({ id: row.id });
    expect(row).toMatchObject({ status: 'open', soldQty: 0.1, exitPrice: 110, pnlUsdt: null });

    // the app order's TP fills: it closes as before, its leg is not a hand sale
    const appRow = await repo.findOneByOrFail({ id: app.id });
    ex.hit(appRow.ocoListId!, 'tp');
    // sells 1 ETH: 0.0998 closes the hand position, the rest were old coins
    ex.hand('SELL', 1, 120, { type: 'MARKET' });
    await orders.sync();
    row = await repo.findOneByOrFail({ id: row.id });
    expect(row).toMatchObject({ status: 'closed', closeReason: 'sold', soldQty: 0.1998, sellQuote: 22.976 });
    expect(row.pnlUsdt).toBeCloseTo(22.976 - 20 - 0.011 - 0.011976, 6);
    expect(await repo.findOneByOrFail({ id: app.id })).toMatchObject({ status: 'closed', closeReason: 'tp', soldQty: 0.4995 });
    expect((await db.ds.getRepository(DtExchangeSellEntity).findBy({})).map((x) => x.appliedQty).sort()).toEqual([0, 0.0998, 0.1]);

    // nothing counts twice
    expect(await orders.sync()).toBe(0);
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ soldQty: 0.1998, sellQuote: 22.976 });
    const listed = (await orders.list({ limit: 20, status: 'all' })).items;
    expect(listed.map((o) => o.source).sort()).toEqual(['app', 'exchange']);
  });

  it('a hand market buy filled at once is held straight away; closing it from the app sells what is left at market', async () => {
    const id = ex.hand('BUY', 0.2, 100, { type: 'MARKET' });
    ex.orders.get(id)!.price = 0; // a market order has no price: the average fill is used
    await orders.sync();
    const row = await db.ds.getRepository(DtOrderEntity).findOneByOrFail({ exchangeOrderId: id });
    expect(row).toMatchObject({ source: 'exchange', status: 'open', price: 100, filledPrice: 100, sellQty: 0.1998 });
    ex.hand('SELL', 0.05, 110, { type: 'MARKET' });
    await orders.sync();
    const closed = await orders.close(row.id);
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'manual', soldQty: 0.1998 });
    expect(ex.calls.at(-1)).toBe('sell 0.1498');
    // 0.05 × 110 + 0.1498 × 99 for the 20 USDT, less 0.1% fees on each sale
    expect(closed.pnlUsdt).toBeCloseTo(5.5 + 14.8302 - 20 - 0.0055 - 0.0148302, 6);
    expect(await orders.sync()).toBe(0); // the app's market sale is not a hand sale
  });

  it('TP / SL set from the app on a hand position: an OCO for what is held, moved, cancelled on the exchange, then hit', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    const id = ex.hand('BUY', 0.2, 100);
    await orders.sync();
    const row = await repo.findOneByOrFail({ exchangeOrderId: id });
    ex.hand('SELL', 0.05, 110, { type: 'MARKET' });
    await orders.sync();
    expect(await orders.prices(['ETHUSDT', 'XRPUSDT'])).toEqual({ ETHUSDT: 100 });
    expect((await orders.list({ limit: 20, status: 'open' })).items[0]).toMatchObject({ heldQty: 0.1498, costLeftUsdt: expect.closeTo(20 - (5.5 - 0.0055), 8) });

    await expect(orders.setExits(row.id, { tp: 99, sl: 90 })).rejects.toThrow(/above the price now/);
    await expect(orders.setExits(row.id, { tp: 110, sl: 100 })).rejects.toThrow(/below the price now/);
    let set = await orders.setExits(row.id, { tp: 110, sl: 95 });
    expect(set).toMatchObject({ status: 'open', tp: 110, sl: 95, error: null });
    expect(ex.calls.at(-1)).toBe('oco 0.1498 tp 110 stop 95/94.52');
    const first = (await repo.findOneByOrFail({ id: row.id })).ocoListId!;

    set = await orders.setExits(row.id, { tp: 112, sl: 96 });
    expect(ex.calls.slice(-2)).toEqual([`cancel oco ${first}`, 'oco 0.1498 tp 112 stop 96/95.52']);
    expect(await orders.sync()).toBe(0); // working: nothing to do, no second OCO
    expect(ex.calls.filter((c) => c.startsWith('oco'))).toHaveLength(2);

    // cancelled on the exchange: the position is followed by its hand sales again
    await ex.cancelOrderList('ETHUSDT', (await repo.findOneByOrFail({ id: row.id })).ocoListId!);
    await orders.sync();
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ status: 'open', tp: null, sl: null, ocoListId: null });

    await orders.setExits(row.id, { tp: 110, sl: 95 });
    ex.hit((await repo.findOneByOrFail({ id: row.id })).ocoListId!, 'tp');
    await orders.sync();
    const closed = await repo.findOneByOrFail({ id: row.id });
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'tp', soldQty: 0.1998 });
    expect(closed.pnlUsdt).toBeCloseTo(5.5 + 16.478 - 20 - 0.0055 - 0.016478, 6);
    expect(await orders.sync()).toBe(0); // its legs are not hand sales
    await expect(orders.setExits(row.id, { tp: 110, sl: 95 })).rejects.toBeInstanceOf(ConflictException);
  });

  it('TP and SL one at a time: TP alone is a limit sell, adding SL makes it an OCO, removing TP leaves a stop; the stop fills', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    const id = ex.hand('BUY', 0.2, 100);
    await orders.sync();
    const row = await repo.findOneByOrFail({ exchangeOrderId: id });

    expect(await orders.setExits(row.id, { tp: 110 })).toMatchObject({ tp: 110, sl: null });
    expect(ex.calls.at(-1)).toBe('tp 0.1998@110');
    const tpOrder = (await repo.findOneByOrFail({ id: row.id })).exitOrderId!;
    expect(await orders.sync()).toBe(0); // working
    // while it works, a hand sale of the coin is not this position's (its coins are on the order)
    ex.hand('SELL', 0.05, 120, { type: 'MARKET' });
    ex.coin += 0.05; // other coins of the account
    await orders.sync();
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ status: 'open', soldQty: null });

    expect(await orders.setExits(row.id, { sl: 95 })).toMatchObject({ tp: 110, sl: 95 });
    expect(ex.calls.slice(-2)).toEqual([`cancel ${tpOrder}`, 'oco 0.1998 tp 110 stop 95/94.52']);
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ exitOrderId: null, ocoListId: expect.any(String) });

    expect(await orders.setExits(row.id, { tp: null })).toMatchObject({ tp: null, sl: 95 });
    expect(ex.calls.at(-1)).toBe('sl 0.1998 stop 95/94.52');
    const slOrder = (await repo.findOneByOrFail({ id: row.id })).exitOrderId!;
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ ocoListId: null, exitOrderId: slOrder });

    ex.fillExit(slOrder);
    await orders.sync();
    const closed = await repo.findOneByOrFail({ id: row.id });
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'sl', soldQty: 0.1998 });
    expect(closed.pnlUsdt).toBeCloseTo(0.1998 * 94.52 * 0.999 - 20, 6);
    expect(await orders.sync()).toBe(0); // the stop's sale is not a hand sale
  });

  it('closing with a lone TP that sold part first: that part counts as TP, the rest sells at market; locked coins refuse', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    const id = ex.hand('BUY', 0.2, 100);
    await orders.sync();
    const row = await repo.findOneByOrFail({ exchangeOrderId: id });
    await orders.setExits(row.id, { tp: 110 });
    const tp = ex.orders.get((await repo.findOneByOrFail({ id: row.id })).exitOrderId!)!;
    Object.assign(tp, { status: 'PARTIALLY_FILLED', executedQty: 0.05, quoteQty: 5.5 });
    ex.coin -= 0.05;
    (ex as unknown as { cancel: (s: string, x: string) => Promise<unknown> }).cancel = async (_s, x) => {
      ex.calls.push(`cancel ${x}`);
      ex.orders.get(x)!.status = 'CANCELED';
      return {};
    };
    const closed = await orders.close(row.id);
    expect(closed).toMatchObject({ status: 'closed', closeReason: 'manual', soldQty: 0.1998 });
    expect(ex.calls.at(-1)).toBe('sell 0.1498');
    expect(closed.pnlUsdt).toBeCloseTo(5.5 + 0.1498 * 99 - 20 - 0.0055 - 0.1498 * 99 * 0.001, 6);

    // coins still locked by an order the app does not know: refused, the row stays open
    const id2 = ex.hand('BUY', 0.2, 100);
    await orders.sync();
    const row2 = await repo.findOneByOrFail({ exchangeOrderId: id2 });
    orders.freeWaitMs = 1;
    const locked = ex.coin;
    ex.coin = 0;
    ex.balances = async () => ({ USDT: { free: 1000, locked: 0 }, ETH: { free: 0, locked: locked } });
    await expect(orders.close(row2.id)).rejects.toThrow(/locked by an order on the exchange/);
    expect(await repo.findOneByOrFail({ id: row2.id })).toMatchObject({ status: 'open' });
  });

  it('a lone TP cancelled on the exchange is removed; SL alone, then none, cancels what works', async () => {
    const repo = db.ds.getRepository(DtOrderEntity);
    const id = ex.hand('BUY', 0.2, 100);
    await orders.sync();
    const row = await repo.findOneByOrFail({ exchangeOrderId: id });
    await orders.setExits(row.id, { tp: 110 });
    await ex.cancel('ETHUSDT', (await repo.findOneByOrFail({ id: row.id })).exitOrderId!);
    await orders.sync();
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ status: 'open', tp: null, exitOrderId: null });

    await orders.setExits(row.id, { sl: 95 });
    const stop = (await repo.findOneByOrFail({ id: row.id })).exitOrderId!;
    expect(await orders.setExits(row.id, { sl: null })).toMatchObject({ tp: null, sl: null });
    expect(ex.calls.at(-1)).toBe(`cancel ${stop}`);
    expect(await repo.findOneByOrFail({ id: row.id })).toMatchObject({ exitOrderId: null, ocoListId: null });
    await expect(orders.setExits(row.id, { tp: 99 })).rejects.toThrow(/above the price now/);
  });

  it('an expired signal cannot be ordered', async () => {
    const { signals: [s] } = await signals.submit(agentSignals());
    await db.ds.query('UPDATE dt_signal SET validTo = NOW(3) - INTERVAL 1 MINUTE');
    await expect(orders.place({ signalId: s.id })).rejects.toBeInstanceOf(ConflictException);
  });
});

describe.skipIf(!IT_URL)("the agent's data kept here: watchlist, notebook, journal", () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let signals: SignalsService;

  beforeAll(async () => {
    db = await freshDb([DtRunEntity, DtSignalEntity, DtWatchlistEntity, DtNoteEntity, DtSizeSetupEntity, DtPriceDayEntity]);
    signals = new SignalsService(db.ds, db.ds.getRepository(DtSignalEntity), db.ds.getRepository(DtRunEntity), market);
  });
  afterAll(async () => db?.drop());

  it('watchlist: add, switch off, add again switches it back on, remove', async () => {
    const w = new WatchlistService(db.ds.getRepository(DtWatchlistEntity));
    await w.add('LINKUSDT');
    await w.add('ETHUSDT');
    expect((await w.set('ETHUSDT', { enabled: false })).map((x) => [x.symbol, x.enabled, x.rating])).toEqual([['ETHUSDT', false, 0], ['LINKUSDT', true, 0]]);
    // stars: yours, 0 (not rated) to 5; switching a coin on or off keeps them
    expect((await w.set('LINKUSDT', { rating: 4 })).map((x) => [x.symbol, x.enabled, x.rating])).toEqual([['ETHUSDT', false, 0], ['LINKUSDT', true, 4]]);
    expect((await w.set('LINKUSDT', { enabled: false })).find((x) => x.symbol === 'LINKUSDT')).toMatchObject({ enabled: false, rating: 4 });
    expect((await w.add('LINKUSDT')).find((x) => x.symbol === 'LINKUSDT')).toMatchObject({ enabled: true, rating: 4 });
    await expect(w.set('SOLUSDT', { rating: 3 })).rejects.toThrow(/not on the watchlist/);
    expect((await w.add('ETHUSDT')).find((x) => x.symbol === 'ETHUSDT')?.enabled).toBe(true);
    expect((await w.remove('LINKUSDT')).map((x) => x.symbol)).toEqual(['ETHUSDT']);
    await expect(w.remove('LINKUSDT')).rejects.toThrow(/not on the watchlist/);
  });

  it("daily swings: each closed UTC day a coin of the list lacks (90 back at most), once; 24h / 7d / 30d stats", async () => {
    await db.ds.query('DELETE FROM dt_watchlist');
    const w = new WatchlistService(db.ds.getRepository(DtWatchlistEntity));
    await w.add('ETHUSDT');
    await w.add('BADUSDT');
    await new SizeSetupService(db.ds.getRepository(DtSizeSetupEntity)).putCoin('SOLUSDT', { safe: 1, medium: 0, risk: 0, high_risk: 0 });
    const DAY = 86_400_000;
    const bad = (s: string) => {
      if (s === 'BADUSDT') throw new Error('Binance 400 for BADUSDT');
    };
    const binance = {
      range: async (s: string, _i: string, from: number, to: number) => {
        bad(s);
        const out = [];
        for (let t = from; t < to; t += DAY) out.push({ openTime: t, open: 100, high: 105, low: 97, close: 101, volume: 1, quoteVolume: 1, closeTime: t + DAY - 1 });
        return out;
      },
      ticker24h: async (s: string) => (bad(s), { symbol: s, last: 110, changePct: 2.5 }),
      last: async (s: string, _i: string, n: number) => (bad(s), Array.from({ length: n }, (_, i) => ({ close: 100 + i }))),
    } as unknown as BinanceClient;
    const m = new MarketService(db.ds.getRepository(DtPriceDayEntity), db.ds.getRepository(DtWatchlistEntity), db.ds.getRepository(DtSizeSetupEntity), binance);
    const now = Date.parse('2026-12-20T00:00:30Z');
    expect(await m.symbols()).toEqual(['BADUSDT', 'ETHUSDT', 'SOLUSDT']);
    expect(await m.recordDays(now)).toBe(180); // ETH and SOL, 90 days each; BAD skipped
    expect(await m.recordDays(now)).toBe(0);
    expect(await m.recordDays(now + DAY)).toBe(2);
    const days = await m.priceDays({ symbol: 'ETHUSDT', days: 3 }, now + DAY);
    expect(days).toEqual([
      { symbol: 'ETHUSDT', day: '2026-12-20', open: 100, high: 105, low: 97, close: 101, upPct: 5, downPct: -3 },
      { symbol: 'ETHUSDT', day: '2026-12-19', open: 100, high: 105, low: 97, close: 101, upPct: 5, downPct: -3 },
      { symbol: 'ETHUSDT', day: '2026-12-18', open: 100, high: 105, low: 97, close: 101, upPct: 5, downPct: -3 },
    ]);
    expect((await m.priceDays({ days: 1 }, now + DAY)).map((d) => d.symbol)).toEqual(['ETHUSDT', 'SOLUSDT']);
    expect(await m.stats(now)).toEqual([
      { symbol: 'BADUSDT', change24h: null, change7d: null, change30d: null, change90d: null },
      { symbol: 'ETHUSDT', change24h: 2.5, change7d: Number((((110 - 183) / 183) * 100).toFixed(4)), change30d: Number((((110 - 160) / 160) * 100).toFixed(4)), change90d: 10 },
      { symbol: 'SOLUSDT', change24h: 2.5, change7d: Number((((110 - 183) / 183) * 100).toFixed(4)), change30d: Number((((110 - 160) / 160) * 100).toFixed(4)), change90d: 10 },
    ]);
  });

  it("a coin's chart: its last DT_CHART_CANDLES candles in the timeframe asked, the open one too; an unknown pair is a 404", async () => {
    const asked: unknown[] = [];
    const binance = {
      klines: async (s: string, i: string, o: { limit: number; withOpen: boolean }) => {
        asked.push([s, i, o]);
        if (s === 'BADUSDT') throw new BinanceBadRequest('Invalid symbol.');
        if (s === 'DOWNUSDT') throw new Error('Binance request failed');
        return [{ openTime: T, open: 1, high: 3, low: 0.5, close: 2, volume: 9, quoteVolume: 18, closeTime: 2 * T - 1 }];
      },
    } as unknown as BinanceClient;
    const m = new MarketService(db.ds.getRepository(DtPriceDayEntity), db.ds.getRepository(DtWatchlistEntity), db.ds.getRepository(DtSizeSetupEntity), binance);
    expect(await m.candles({ symbol: 'ETHUSDT', interval: '4h' })).toEqual([[T, 1, 3, 0.5, 2, 9]]);
    expect(asked).toEqual([['ETHUSDT', '4h', { limit: DT_CHART_CANDLES, withOpen: true }]]);
    await expect(m.candles({ symbol: 'BADUSDT', interval: '1d' })).rejects.toMatchObject({ status: 404 });
    await expect(m.candles({ symbol: 'DOWNUSDT', interval: '1d' })).rejects.toMatchObject({ status: 503 });
  });

  it('notebook: yours and lessons in order, edited and removed', async () => {
    const n = new NotesService(db.ds.getRepository(DtNoteEntity));
    const mine = await n.add({ text: 'no trades on Monday opens', evidence: '' }, 'you');
    await n.add({ text: 'volume miss loses', evidence: '7 of 9 SL' }, 'lesson');
    await n.update(mine.id, 'no trades in the first hour of Monday');
    expect((await n.list()).map((x) => [x.source, x.text, x.evidence])).toEqual([
      ['you', 'no trades in the first hour of Monday', ''],
      ['lesson', 'volume miss loses', '7 of 9 SL'],
    ]);
    await n.remove(mine.id);
    expect(await n.list()).toHaveLength(1);
  });

  it('the agent reads signals with their analysis: to_grade oldest first and paged, graded newest first', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await signals.submit(agentSignals({ symbol: ['ETHUSDT', 'SOLUSDT', 'XRPUSDT'][i], analysis: { misses: [`m${i}`] } }))).signals[0].id);
    await db.ds.query('UPDATE dt_signal SET validTo = NOW(3) - INTERVAL 1 MINUTE WHERE id IN (?, ?)', [ids[0], ids[1]]);
    const first = await signals.agentList({ state: 'to_grade', limit: 1 });
    expect(first.items.map((s) => s.id)).toEqual([ids[0]]);
    expect(first.items[0].analysis).toEqual({ misses: ['m0'] });
    expect(first.items[0]).not.toHaveProperty('chart');
    const second = await signals.agentList({ state: 'to_grade', limit: 1, cursor: first.nextCursor! });
    expect(second).toMatchObject({ items: [{ id: ids[1] }], nextCursor: null });
    await signals.result(ids[0], { outcome: 'tp', filledAt: new Date().toISOString(), exitPrice: 104, rMultiple: 1.7, chart: [] });
    expect((await signals.agentList({ state: 'to_grade', limit: 10 })).items.map((s) => s.id)).toEqual([ids[1]]);
    expect((await signals.agentList({ state: 'graded', limit: 10 })).items.map((s) => [s.id, s.outcome])).toEqual([[ids[0], 'tp']]);
    expect((await signals.agentList({ state: 'all', limit: 10 })).items.map((s) => s.id)).toEqual([...ids].reverse());
  });
});

describe.skipIf(!IT_URL)('day trading v3 migration', () => {
  it("removes a coin's earlier agent signals of the same Vietnam day, unless they have an order or a result", async () => {
    const db = await freshDb([]);
    try {
      await undoThrough(db.ds, 'DtOneSignalPerDay1765900000000');
      const sig = (n: string, symbol: string, at: string, outcome: string | null = null, source = 'agent') =>
        db.ds.query(
          'INSERT INTO dt_signal (id, source, symbol, entry, tp, sl, rr, risk, rationale, analysis, chart, chartCandles, validFrom, validTo, outcome, createdAt) ' +
            "VALUES (?, ?, ?, 100, 104, 98, 1.5, 'risk', '', JSON_OBJECT(), JSON_ARRAY(), 0, ?, ?, ?, ?)",
          [`01900000-0000-7000-8000-0000000000${n}`, source, symbol, at, at, outcome, at],
        );
      await sig('b1', 'ETHUSDT', '2026-12-19 03:56:00'); // 10:56 VN: replaced by b2
      await sig('b2', 'ETHUSDT', '2026-12-19 07:57:00');
      await sig('b3', 'ETHUSDT', '2026-12-18 16:30:00'); // 23:30 VN on the 18th: another day
      await sig('c1', 'LINKUSDT', '2026-12-19 03:56:00'); // has an order: kept
      await sig('c2', 'LINKUSDT', '2026-12-19 07:57:00');
      await sig('d1', 'POLUSDT', '2026-12-19 03:56:00', 'tp'); // has a result: kept
      await sig('d2', 'POLUSDT', '2026-12-19 07:57:00');
      await sig('e1', 'SOLUSDT', '2026-12-19 03:56:00', null, 'manual'); // made by hand: kept
      await sig('e2', 'SOLUSDT', '2026-12-19 07:57:00');
      await db.ds.query(
        "INSERT INTO dt_order (id, signalId, symbol, status, risk, sizeUsdt, price, qty, tp, sl, validTo, createdAt) VALUES ('01900000-0000-7000-8000-0000000000f1', '01900000-0000-7000-8000-0000000000c1', 'LINKUSDT', 'pending', 'risk', 10, 1, 10, 2, 0.5, NOW(3), NOW(3))",
      );
      await db.ds.runMigrations({ transaction: 'each' });
      const left = (await db.ds.query('SELECT id FROM dt_signal ORDER BY id')).map((r: { id: string }) => r.id.slice(-2));
      expect(left).toEqual(['b2', 'b3', 'c1', 'c2', 'd1', 'd2', 'e1', 'e2']);
    } finally {
      await db.drop();
    }
  });

  it('clears results written before a signal ended (an old grader bug), keeps the rest', async () => {
    const db = await freshDb([]);
    try {
      await undoThrough(db.ds, 'ResetPrematureGrades1765700000000');
      const sig = (id: string, graded: string, symbol: string) =>
        db.ds.query(
          'INSERT INTO dt_signal (id, source, symbol, entry, tp, sl, rr, risk, rationale, analysis, chart, chartCandles, validFrom, validTo, outcome, gradedAt, createdAt) ' +
            `VALUES (?, 'agent', '${symbol}', 100, 104, 98, 1.5, 'risk', '', JSON_OBJECT(), JSON_ARRAY(), 0, NOW(3) - INTERVAL 2 DAY, NOW(3) - INTERVAL 1 DAY, 'not_filled', ${graded}, NOW(3))`,
          [id],
        );
      await sig('01900000-0000-7000-8000-0000000000a1', 'NOW(3) - INTERVAL 30 HOUR', 'ETHUSDT'); // graded while still valid
      await sig('01900000-0000-7000-8000-0000000000a2', 'NOW(3)', 'SOLUSDT'); // graded after it ended
      await db.ds.runMigrations({ transaction: 'each' });
      expect(await db.ds.query('SELECT id, outcome, gradedAt IS NULL AS ungraded FROM dt_signal ORDER BY id')).toEqual([
        { id: '01900000-0000-7000-8000-0000000000a1', outcome: null, ungraded: '1' },
        { id: '01900000-0000-7000-8000-0000000000a2', outcome: 'not_filled', ungraded: '0' },
      ]);
    } finally {
      await db.drop();
    }
  });

  it('copies the newest v2 notebook into dt_note as one lesson', async () => {
    const db = await freshDb([]);
    try {
      await undoThrough(db.ds, 'DtWatchlistNotes1765600000000');
      await db.ds.query(
        "INSERT INTO dt_memory (id, body, createdAt) VALUES ('01900000-0000-7000-8000-00000000000a', 'old', NOW(3) - INTERVAL 1 DAY), " +
          "('01900000-0000-7000-8000-00000000000b', 'newest notebook', NOW(3))",
      );
      await db.ds.runMigrations({ transaction: 'each' });
      expect(await db.ds.query('SELECT id, text, evidence, source FROM dt_note')).toEqual([
        { id: '01900000-0000-7000-8000-00000000000b', text: 'newest notebook', evidence: '', source: 'lesson' },
      ]);
    } finally {
      await db.drop();
    }
  });

  it("copies the agent's long plans (confidence 1–3 → low/medium/high) into dt_signal and starts sizes at 0", async () => {
    const db = await freshDb([]);
    try {
      await undoThrough(db.ds, 'DayTradingV31765500000000');
      await db.ds.query("INSERT INTO dt_run (id, date, status, createdAt) VALUES ('r1', '2026-12-19', 'done', NOW(3))");
      const plan = (id: string, setup: string, verdict: string, conf: number, risk: string | null, symbol: string) =>
        db.ds.query(
          'INSERT INTO dt_plan (id, runId, symbol, verdict, setup, entry, tp, sl, rr, reason, indicators, rationale, paramsVersion, risk, validFrom, validTo) ' +
            "VALUES (?, 'r1', ?, ?, ?, 100, 104, 98, 1.7, 'setup', ?, 'why', 1, ?, NOW(3), NOW(3) + INTERVAL 1 DAY)",
          [id, symbol, verdict, setup, JSON.stringify({ confidence: conf }), risk],
        );
      await plan('01900000-0000-7000-8000-000000000001', 'claude', 'long', 3, 'safe', 'ETHUSDT');
      await plan('01900000-0000-7000-8000-000000000002', 'claude', 'long', 1, null, 'SOLUSDT');
      await plan('01900000-0000-7000-8000-000000000003', 'pullback', 'long', 2, null, 'XRPUSDT');
      await db.ds.runMigrations({ transaction: 'each' });
      const rows = (await db.ds.query('SELECT id, source, risk, confidence, chartCandles FROM dt_signal ORDER BY id')) as Record<string, unknown>[];
      expect(rows).toEqual([
        { id: '01900000-0000-7000-8000-000000000001', source: 'agent', risk: 'safe', confidence: 'high', chartCandles: 0 },
        { id: '01900000-0000-7000-8000-000000000002', source: 'agent', risk: 'high_risk', confidence: 'low', chartCandles: 0 },
      ]);
      expect(await db.ds.query('SELECT symbol, safe, maxOpenUsdt FROM dt_size_setup')).toEqual([{ symbol: '*', safe: '0.00', maxOpenUsdt: '0.00' }]);
    } finally {
      await db.drop();
    }
  });
});
