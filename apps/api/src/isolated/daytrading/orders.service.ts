import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtExchangeStatus, DtOrder, DtOrderQuery, DtLimitBuy, DtOrdersSummary, DtPlaceOrder, DtPosition, DtPrices, DtRange, DtRisk, DtSetExits, Page } from '@pkb/contracts';
import { DataSource, In, IsNull, LessThan, LessThanOrEqual, MoreThanOrEqual, Not, Repository, type EntityManager, type FindOptionsWhere } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { ExchangeError, type ExListedOrder, type ExOrder, isStopLeg, isUnknownOrder, type TradeExchange } from './exchange';
import { allocateSale, buyShape, classify, isWorking } from './domain/exchange-sync';
import { groupRuns } from './domain/positions';
import { summarise } from './domain/report';
import { addSale, buyPlan, checkSize, defaultSizeFor, dustQty, type ExitPlan, type Filters, floorToStep, planExits, sellableQty } from './domain/orders';
import { DtExchangeSellEntity } from './dt-exchange-sell.entity';
import { held as heldOf, toOrder } from './dt-mappers';
import { DtOrderEntity } from './dt-order.entity';
import { page } from './paging';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';

export const DT_TRADE = Symbol('DT_TRADE');
/** ms: orders placed on the exchange by hand from then on are synced in; null = off */
export const DT_IMPORT_FROM = Symbol('DT_IMPORT_FROM');

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LIVE = ['pending', 'open'] as const;
const ORDER_STATUS = { open: 'open' as const, closed: 'closed' as const };
const AGENT_STATUS = { open: In([...LIVE]), closed: 'closed' as const };
const base = (symbol: string) => symbol.replace(/USDT$/, '');
const MINUTE = 60_000;
const DAY = 86_400_000;
const fmtQty = (n: number) => Number(n.toPrecision(10)).toString();
/** last prices are read from the exchange at most this often, whoever asks */
const PRICE_TTL = 2_000;
const addId = (ids: string | null, id: string) => (ids ? (ids.split(',').includes(id) ? ids : `${ids},${id}`) : id);
type CloseReason = NonNullable<DtOrderEntity['closeReason']>;

/**
 * Real spot orders on the exchange set in env (BingX or Binance). A limit buy for a signal (size capped by its risk level), then, once filled, an OCO with
 * the signal's TP and SL; a minute sync follows the exchange. The same sync takes in the orders placed on the exchange
 * by hand since DT_IMPORT_FROM: a hand buy becomes a row (source 'exchange') that is followed like ours but never
 * given an expiry, nor TP/SL unless you set them (setExits); hand sales close such positions, oldest first. Every write runs one at a time (sync,
 * place, close), so a size check, a fill and a close never interleave.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger('DaytradingOrders');
  private chain: Promise<unknown> = Promise.resolve();
  private readonly filterCache = new Map<string, Filters>();
  /** end of the last window of exchange orders read for hand orders (null until the first read) */
  private scannedTo: number | null = null;
  /** ms between balance reads while coins freed by a cancel still show as locked */
  freeWaitMs = 750;
  private priceCache: { at: number; map: Promise<Record<string, number>> } | null = null;

  constructor(
    private readonly db: DataSource,
    @InjectRepository(DtOrderEntity) private readonly orders: Repository<DtOrderEntity>,
    private readonly signals: SignalsService,
    private readonly sizes: SizeSetupService,
    @Inject(DT_TRADE) private readonly ex: TradeExchange | null,
    @Optional() @Inject(DT_IMPORT_FROM) private readonly importFrom: number | null = null,
  ) {}

  get configured(): boolean {
    return !!this.ex;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private client(): TradeExchange {
    if (!this.ex) throw new ServiceUnavailableException('The exchange is not connected: set BINGX_API_KEY and BINGX_API_SECRET (or the BINANCE_ ones) on the server.');
    return this.ex;
  }

  private async filters(symbol: string): Promise<Filters> {
    const hit = this.filterCache.get(symbol);
    if (hit) return hit;
    const f = await this.client().filters(symbol);
    this.filterCache.set(symbol, f);
    return f;
  }

  /**
   * Newest first. positionsOnly (the page's order history): bought ones only, a buy waiting to fill (or one that never
   * did) is shown on its signal instead; otherwise (the agent) every order, open = waiting or held.
   */
  async list(q: DtOrderQuery, positionsOnly = true): Promise<Page<DtOrder>> {
    if (positionsOnly) {
      const qb = this.held(q).orderBy('o.id', 'DESC').take(q.limit + 1);
      if (q.status !== 'all') qb.andWhere('o.status = :status', { status: ORDER_STATUS[q.status] });
      if (q.symbol) qb.andWhere('o.symbol = :symbol', { symbol: q.symbol });
      if (q.cursor) qb.andWhere('o.id < :cursor', { cursor: q.cursor });
      return page(await qb.getMany(), q.limit, toOrder);
    }
    const where: FindOptionsWhere<DtOrderEntity> = {
      ...(q.status !== 'all' ? { status: AGENT_STATUS[q.status] } : {}),
      ...(q.symbol ? { symbol: q.symbol } : {}),
      ...(q.cursor ? { id: LessThan(q.cursor) } : {}),
    };
    return page(await this.orders.find({ where, order: { id: 'DESC' }, take: q.limit + 1 }), q.limit, toOrder);
  }

  /** Positions (bought) held at some point in the range: bought by `to`, and still open or sold after `from`. */
  private held(r: DtRange) {
    const qb = this.orders.createQueryBuilder('o').where('o.filledAt IS NOT NULL');
    if (r.to) qb.andWhere('o.filledAt <= :to', { to: new Date(r.to) });
    if (r.from) qb.andWhere('(o.closedAt IS NULL OR o.closedAt >= :from)', { from: new Date(r.from) });
    return qb;
  }

  /**
   * DCA runs (Order history → Positions), newest first, paged by run id: each coin's buys grouped from a buy while the
   * coin was not held until all of them are sold (see groupRuns). A run is in the range if it was held at some point
   * in it. Computed over every filled order (a personal account: hundreds of rows).
   */
  async positions(q: DtOrderQuery, now = Date.now()): Promise<Page<DtPosition>> {
    const from = q.from ? Date.parse(q.from) : -Infinity;
    const to = q.to ? Date.parse(q.to) : now;
    const runs = (await this.runs()).filter(
      (r) =>
        Date.parse(r.firstBuyAt) <= to &&
        (r.lastSaleAt === null || Date.parse(r.lastSaleAt) >= from) &&
        (q.status === 'all' || r.status === q.status) &&
        (!q.cursor || r.id < q.cursor),
    );
    return page(runs.slice(0, q.limit + 1), q.limit, (r) => r);
  }

  /** Every DCA run over every filled order, newest first. */
  async runs(): Promise<DtPosition[]> {
    const rows = await this.orders.find({ where: { filledAt: Not(IsNull()) } });
    return groupRuns(rows.map((o) => ({ ...o, ...heldOf(o), filledAt: o.filledAt!, filledQty: o.filledQty ?? 0, filledPrice: o.filledPrice ?? o.price })));
  }

  /** The Order history report over a range (see summarise). */
  async summary(r: DtRange, now = Date.now()): Promise<DtOrdersSummary> {
    const rows = await this.held(r).getMany();
    return summarise(
      rows.map((o) => ({ ...o, ...toOrder(o), closedAt: o.closedAt })),
      r.from ? Date.parse(r.from) : 0,
      r.to ? Date.parse(r.to) : now,
    );
  }

  /** USDT in the app's pending and open orders, per coin. */
  async openBySymbol(): Promise<Record<string, number>> {
    const rows = (await this.orders
      .createQueryBuilder('o')
      .select('o.symbol', 'symbol')
      .addSelect('SUM(o.sizeUsdt)', 'n')
      .where('o.status IN (:...s)', { s: LIVE })
      .andWhere("o.source = 'app'")
      .groupBy('o.symbol')
      .getRawMany()) as { symbol: string; n: string }[];
    return Object.fromEntries(rows.map((r) => [r.symbol, Number(r.n)]));
  }

  /** USDT in the app's pending and open orders: on one coin, or on all of them. */
  async openUsdt(symbol?: string): Promise<number> {
    const by = await this.openBySymbol();
    return symbol ? (by[symbol] ?? 0) : Object.values(by).reduce((a, n) => a + n, 0);
  }

  async status(): Promise<DtExchangeStatus> {
    const openBySymbol = await this.openBySymbol();
    const open = { openUsdt: Object.values(openBySymbol).reduce((a, n) => a + n, 0), openBySymbol };
    if (!this.ex) return { configured: false, exchange: null, testnet: false, ok: false, usdtFree: null, usdtLocked: null, ...open, error: null };
    try {
      const b = await this.ex.balances();
      return { configured: true, exchange: this.ex.name, testnet: this.ex.testnet, ok: true, usdtFree: b.USDT?.free ?? 0, usdtLocked: b.USDT?.locked ?? 0, ...open, error: null };
    } catch (e) {
      return { configured: true, exchange: this.ex.name, testnet: this.ex.testnet, ok: false, usdtFree: null, usdtLocked: null, ...open, error: msg(e) };
    }
  }

  /** Every pair's last price, read once per PRICE_TTL however many pages ask (a failed read is not kept). */
  private lastPrices(now = Date.now()): Promise<Record<string, number>> {
    if (this.priceCache && now - this.priceCache.at < PRICE_TTL) return this.priceCache.map;
    const map = this.client().prices();
    const entry = { at: now, map };
    this.priceCache = entry;
    map.catch(() => {
      if (this.priceCache === entry) this.priceCache = null;
    });
    return map;
  }

  /** Last prices of some pairs (for the unrealised P&L of open positions); {} with no exchange connected. */
  async prices(symbols: string[]): Promise<DtPrices> {
    if (!this.ex) return {};
    let all: Record<string, number>;
    try {
      all = await this.lastPrices();
    } catch (e) {
      throw new ServiceUnavailableException(`Could not read prices: ${msg(e)}`);
    }
    return Object.fromEntries(symbols.filter((s) => all[s] !== undefined).map((s) => [s, all[s]]));
  }

  /**
   * A limit buy for a signal: the size asked for, or the default size for its risk level. From the page any size goes;
   * the agent may not go above the default size.
   */
  place(dto: DtPlaceOrder, by: 'user' | 'agent' = 'user'): Promise<DtOrder> {
    return this.exclusive(async () => {
      this.client();
      const signal = await this.signals.forOrder(dto.signalId);
      return this.placeBuy({ signalId: signal.id, symbol: signal.symbol, risk: signal.risk, entry: signal.entry, sizeUsdt: dto.sizeUsdt, tp: signal.tp, sl: signal.sl, validTo: new Date(signal.validTo), byAgent: by === 'agent' });
    });
  }

  /** A limit buy placed by hand from Setup: no signal, no expiry (GTC); its TP / SL, when given, go on once it fills. */
  limitBuy(dto: DtLimitBuy): Promise<DtOrder> {
    return this.exclusive(() => this.placeBuy({ signalId: null, symbol: dto.symbol, risk: dto.risk, entry: dto.price, sizeUsdt: dto.sizeUsdt, tp: dto.tp ?? null, sl: dto.sl ?? null, validTo: null }));
  }

  /** Limit buys waiting to fill that no signal shows: placed from Setup, or by hand on the exchange. Newest first. */
  async waiting(): Promise<DtOrder[]> {
    const rows = await this.orders.find({ where: { status: 'pending', signalId: IsNull() }, order: { id: 'DESC' }, take: 100 });
    return rows.map(toOrder);
  }

  // ---- auto trade (Claude's own orders: placed by the agent, on no signal) ----

  /** Claude's own orders of a coin, or of all, newest first. */
  autoOrders(where: { symbol?: string; status?: 'live' | 'closed'; take?: number } = {}): Promise<DtOrderEntity[]> {
    return this.orders.find({
      where: { placedBy: 'agent', signalId: IsNull(), ...(where.symbol ? { symbol: where.symbol } : {}), ...(where.status ? { status: where.status === 'closed' ? 'closed' : In([...LIVE]) } : {}) },
      order: { id: 'DESC' },
      ...(where.take ? { take: where.take } : {}),
    });
  }

  /** A limit buy Claude decided on; `check` runs right before it, with nothing else placing or closing meanwhile. */
  autoBuy(b: { symbol: string; price: number; sizeUsdt: number; tp: number; sl: number | null; risk: DtRisk; validTo: Date }, check: () => Promise<void>): Promise<DtOrder> {
    return this.exclusive(async () => {
      await check();
      return this.placeBuy({ signalId: null, symbol: b.symbol, risk: b.risk, entry: b.price, sizeUsdt: b.sizeUsdt, tp: b.tp, sl: b.sl, validTo: b.validTo, auto: true });
    });
  }

  /** Cancels a waiting buy; whatever part had filled is kept and gets its TP / SL (close() would sell it). */
  cancelWaiting(id: string): Promise<DtOrder> {
    return this.exclusive(async () => {
      const o = await this.orders.findOneBy({ id });
      if (!o) throw new NotFoundException('Order not found.');
      if (o.status !== 'pending') throw new ConflictException(`This buy is not waiting any more (${o.status}).`);
      await this.dropWaiting(this.client(), o);
      return toOrder(await this.orders.findOneByOrFail({ id }));
    });
  }

  /** Cancels every waiting buy of Claude on a coin (switched off); returns what could not be cancelled. */
  cancelAutoWaiting(symbol: string): Promise<string[]> {
    return this.exclusive(async () => {
      const errors: string[] = [];
      for (const o of (await this.autoOrders({ symbol, status: 'live' })).filter((x) => x.status === 'pending')) {
        try {
          await this.dropWaiting(this.client(), o);
        } catch (e) {
          errors.push(`${o.symbol} @ ${o.price}: ${msg(e)}`);
        }
      }
      return errors;
    });
  }

  private async dropWaiting(ex: TradeExchange, o: DtOrderEntity) {
    const buy = await this.cancelBuy(ex, o);
    if (buy && isWorking(buy.status)) throw new BadRequestException('The exchange has not cancelled it yet; try again in a moment.');
    if (!buy || !(buy.executedQty > 0)) return this.finish(o, { closeReason: 'cancelled' });
    await this.recordFill(ex, o, buy);
    await this.protect(ex, o);
  }

  private async placeBuy(b: { signalId: string | null; symbol: string; risk: DtRisk; entry: number; sizeUsdt?: number; tp: number | null; sl: number | null; validTo: Date | null; byAgent?: boolean; auto?: boolean }): Promise<DtOrder> {
    const ex = this.client();
    const f = await this.filters(b.symbol);
    const id = newId();
    // The size setup only gives the default size: any size asked for goes.
    const row = await this.db.transaction(async (m) => {
      const setup = await this.sizes.get();
      const size = checkSize({ requested: b.sizeUsdt, defaultSize: defaultSizeFor(setup, b.symbol, b.risk), risk: b.risk, symbol: b.symbol, byAgent: b.byAgent });
      if (!size.ok) throw new BadRequestException(size.reason);
      const plan = buyPlan(b.entry, size.sizeUsdt, f);
      if (!plan.ok) throw new BadRequestException(plan.reason);
      const o: DtOrderEntity = {
        id,
        source: 'app',
        placedBy: b.byAgent || b.auto ? 'agent' : 'user',
        signalId: b.signalId,
        symbol: b.symbol,
        status: 'pending',
        risk: b.risk,
        sizeUsdt: Number((plan.qty * plan.price).toFixed(8)),
        price: plan.price,
        qty: plan.qty,
        tp: b.tp,
        sl: b.sl,
        filledQty: null,
        filledPrice: null,
        buyQuote: null,
        buyQuoteFee: null,
        filledAt: null,
        sellQty: null,
        dustQty: null,
        soldQty: null,
        sellQuote: null,
        sellQuoteFee: null,
        ocoListId: null,
        exitOrderId: null,
        exitPrice: null,
        closedAt: null,
        closeReason: null,
        pnlUsdt: null,
        exchangeOrderId: null,
        exitOrderIds: null,
        error: null,
        validTo: b.validTo,
        createdAt: new Date(),
      };
      await m.insert(DtOrderEntity, o);
      return o;
    });
    try {
      const sent = await ex.limitBuy(row.symbol, row.qty, row.price, row.id);
      await this.orders.update({ id }, { exchangeOrderId: String(sent.orderId) });
      this.logger.log(`placed ${row.symbol} buy ${row.qty} @ ${row.price} (${row.sizeUsdt} USDT, ${row.risk})`);
    } catch (e) {
      if (e instanceof ExchangeError && e.status >= 400 && e.status < 500) {
        await this.orders.update({ id }, { status: 'closed', closeReason: 'rejected', closedAt: new Date(), error: e.message });
        throw new BadRequestException(e.message);
      }
      // No answer: the order may or may not be on the book; the sync looks it up by its client id.
      await this.orders.update({ id }, { error: `Sent, no answer yet (${msg(e)}); checking on the next sync.` });
    }
    return toOrder((await this.orders.findOneByOrFail({ id }))!);
  }

  async one(id: string): Promise<DtOrder> {
    const o = await this.orders.findOneBy({ id });
    if (!o) throw new NotFoundException('Order not found.');
    return toOrder(o);
  }

  /** Cancels a waiting buy, or sells a held position at market (its OCO cancelled first). */
  close(id: string): Promise<DtOrder> {
    return this.exclusive(async () => {
      const ex = this.client();
      const o = await this.orders.findOneBy({ id });
      if (!o) throw new NotFoundException('Order not found.');
      if (o.status === 'closed') throw new ConflictException('This order is already closed.');
      try {
        if (o.status === 'pending') {
          const buy = await this.cancelBuy(ex, o);
          if (buy && buy.executedQty > 0) {
            await this.recordFill(ex, o, buy);
            await this.sellAtMarket(ex, o);
          } else {
            await this.finish(o, { closeReason: 'cancelled' });
          }
        } else {
          const hit = await this.cancelExits(ex, o);
          // a TP / SL that sold (part of) it before the cancel counts first; the rest sells at market
          const done = hit ? await this.addExitFill(ex, o, hit) : false;
          if (!done) await this.sellAtMarket(ex, o);
        }
      } catch (e) {
        await this.orders.update({ id }, { error: msg(e) });
        throw new BadRequestException(`Could not close: ${msg(e)}`);
      }
      return toOrder((await this.orders.findOneByOrFail({ id }))!);
    });
  }

  /**
   * Sets, moves or removes TP and / or SL of a held position (ours or one from the exchange); what the request leaves
   * out stays. The exit working now is cancelled, then the new one placed for the coins still held: TP alone a limit
   * sell, SL alone a stop-limit sell, both one OCO. If the new one is refused, the row keeps its old TP / SL and the
   * next sync puts them back.
   */
  setExits(id: string, dto: DtSetExits): Promise<DtOrder> {
    return this.exclusive(async () => {
      const ex = this.client();
      const o = await this.orders.findOneBy({ id });
      if (!o) throw new NotFoundException('Order not found.');
      if (o.status === 'closed') throw new ConflictException('This order is already closed.');
      if (o.status !== 'open') throw new BadRequestException('TP / SL can be set once the buy has filled.');
      const f = await this.filters(o.symbol);
      const next = { tp: dto.tp === undefined ? o.tp : dto.tp, sl: dto.sl === undefined ? o.sl : dto.sl };
      const held = (o.sellQty ?? o.filledQty ?? 0) - (o.soldQty ?? 0);
      const coin = base(o.symbol);
      // checked before the exit working now is touched (its coins counted as still held)
      const first = planExits({ ...next, qty: held, coin, live: { last: (await this.lastPrices())[o.symbol] } }, f);
      if (!first.ok) throw new BadRequestException(first.reason);
      const hit = await this.cancelExits(ex, o);
      if (hit) {
        // sold in full before the cancel = closed; only in part = the rest is still held and gets the new exits
        if (await this.addExitFill(ex, o, hit)) throw new ConflictException('The TP / SL there filled before it could be changed: the position is closed.');
        Object.assign(o, { ocoListId: null, exitOrderId: null });
        await this.orders.update({ id }, { ocoListId: null, exitOrderId: null });
      }
      const left = (o.sellQty ?? o.filledQty ?? 0) - (o.soldQty ?? 0);
      if (next.tp === null && next.sl === null) {
        await this.orders.update({ id }, { tp: null, sl: null, error: null });
        this.logger.log(`TP/SL removed ${o.symbol} ${o.id}`);
        return toOrder((await this.orders.findOneByOrFail({ id }))!);
      }
      const free = (await ex.balances())[coin]?.free ?? 0;
      const p = planExits({ ...next, qty: Math.min(left, free), coin, live: { last: (await this.lastPrices())[o.symbol] } }, f);
      try {
        if (!p.ok) throw new Error(p.reason);
        const placed = await this.placeExits(ex, o, p);
        await this.orders.update({ id }, { tp: p.tp, sl: p.stop, ...placed, error: null });
        this.logger.log(`TP/SL set ${o.symbol} ${o.id}: ${p.qty} TP ${p.tp ?? '-'} SL ${p.stop ?? '-'}`);
      } catch (e) {
        await this.orders.update({ id }, { error: `Could not set TP / SL: ${msg(e)}` });
        throw new BadRequestException(`Could not set TP / SL: ${msg(e)}`);
      }
      return toOrder((await this.orders.findOneByOrFail({ id }))!);
    });
  }

  /** Every minute: follows each live order on the exchange (fills, expiry, TP / SL). */
  sync(now = Date.now()): Promise<number> {
    if (!this.ex) return Promise.resolve(0);
    const ex = this.ex;
    return this.exclusive(async () => {
      const live = await this.orders.find({ where: { status: In([...LIVE]) }, order: { id: 'ASC' } });
      let changed = 0;
      for (const o of live) {
        try {
          const before = o.status;
          if (o.status === 'pending') await this.syncPending(ex, o, now);
          else await this.syncOpen(ex, o);
          if (o.status !== before) changed++;
        } catch (e) {
          this.logger.warn(`sync ${o.symbol} ${o.id}: ${msg(e)}`);
          await this.orders.update({ id: o.id }, { error: msg(e) });
        }
      }
      try {
        changed += await this.syncHandOrders(ex, now);
      } catch (e) {
        this.logger.warn(`hand orders: ${msg(e)}`);
      }
      return changed;
    });
  }

  // ---- steps ----

  private async lookup(ex: TradeExchange, o: DtOrderEntity): Promise<ExOrder | null> {
    try {
      return o.exchangeOrderId ? await ex.order(o.symbol, o.exchangeOrderId) : await ex.orderByClientId(o.symbol, o.id);
    } catch (e) {
      if (isUnknownOrder(e)) return null;
      throw e;
    }
  }

  private async syncPending(ex: TradeExchange, o: DtOrderEntity, now: number) {
    let buy = await this.lookup(ex, o);
    if (!buy) return this.finish(o, { closeReason: 'rejected', error: 'The exchange has no such order.' });
    if (!o.exchangeOrderId) await this.orders.update({ id: o.id }, { exchangeOrderId: String(buy.orderId), error: null });
    o.exchangeOrderId = String(buy.orderId);
    const expired = o.validTo !== null && now >= o.validTo.getTime();
    const working = buy.status === 'NEW' || buy.status === 'PARTIALLY_FILLED';
    if (working && expired) buy = (await this.cancelBuy(ex, o)) ?? buy;
    if (buy.status === 'FILLED' || (!(buy.status === 'NEW' || buy.status === 'PARTIALLY_FILLED') && buy.executedQty > 0)) {
      await this.recordFill(ex, o, buy);
      // a hand buy has no TP/SL until they are set (its sales are read from the exchange meanwhile)
      return this.protect(ex, o);
    }
    if (buy.status === 'CANCELED' || buy.status === 'EXPIRED' || buy.status === 'EXPIRED_IN_MATCH') {
      return this.finish(o, { closeReason: expired ? 'expired' : 'cancelled' });
    }
    if (buy.status === 'REJECTED') return this.finish(o, { closeReason: 'rejected', error: 'Rejected by the exchange.' });
  }

  private async syncOpen(ex: TradeExchange, o: DtOrderEntity) {
    if (o.dustQty === null) await this.recordDust(ex, o).catch((e: Error) => this.logger.warn(`dust of ${o.symbol} ${o.id} not worked out: ${e.message}`));
    // protect() leaves alone a position without TP/SL (one from the exchange until they are set)
    if (o.ocoListId === null && o.exitOrderId === null) return this.protect(ex, o);
    if (o.exitOrderId !== null) {
      const leg = await ex.order(o.symbol, o.exitOrderId);
      if (isWorking(leg.status)) return;
      if (leg.executedQty > 0) return this.finishWithSale(ex, o, leg, isStopLeg(leg.type) ? 'sl' : 'tp');
      // cancelled on the exchange: that TP / SL is gone, the position goes on without it
      const gone = isStopLeg(leg.type) ? { sl: null } : { tp: null };
      Object.assign(o, { exitOrderId: null, ...gone });
      await this.orders.update({ id: o.id }, { exitOrderId: null, ...gone, error: null });
      this.logger.log(`${isStopLeg(leg.type) ? 'SL' : 'TP'} of ${o.symbol} ${o.id} cancelled on the exchange; removed`);
      return;
    }
    const list = await ex.orderList(o.symbol, o.ocoListId!);
    if (list.listOrderStatus !== 'ALL_DONE') return;
    const legs = await Promise.all(list.orderIds.map((id) => ex.order(o.symbol, id)));
    const hit = legs.find((l) => l.executedQty > 0);
    if (!hit && o.source === 'exchange') {
      // cancelled on the exchange: back to a position followed by its hand sales
      Object.assign(o, { ocoListId: null, tp: null, sl: null });
      await this.orders.update({ id: o.id }, { ocoListId: null, tp: null, sl: null, error: null });
      this.logger.log(`TP/SL of ${o.symbol} ${o.id} cancelled on the exchange; following its hand sales again`);
      return;
    }
    if (!hit) return this.finish(o, { closeReason: 'manual', error: 'TP / SL were cancelled outside the app; the coins are still in the account.' });
    await this.finishWithSale(ex, o, hit, isStopLeg(hit.type) ? 'sl' : 'tp');
  }

  private async cancelBuy(ex: TradeExchange, o: DtOrderEntity): Promise<ExOrder | null> {
    if (!o.exchangeOrderId) {
      const found = await this.lookup(ex, o);
      if (!found) return null;
      o.exchangeOrderId = String(found.orderId);
    }
    await this.ignoreUnknown(() => ex.cancel(o.symbol, o.exchangeOrderId!));
    return this.lookup(ex, o);
  }

  private async recordFill(ex: TradeExchange, o: DtOrderEntity, buy: ExOrder) {
    const fees = await ex.fees(o.symbol, buy.orderId);
    const free = (await ex.balances())[base(o.symbol)]?.free ?? 0;
    const f = await this.filters(o.symbol);
    const sellQty = sellableQty(buy.executedQty, fees.base, free, f.stepSize);
    Object.assign(o, {
      status: 'open',
      filledQty: buy.executedQty,
      buyQuote: buy.quoteQty,
      buyQuoteFee: fees.quote,
      filledPrice: Number((buy.quoteQty / buy.executedQty).toPrecision(12)),
      filledAt: new Date(buy.updateTime || Date.now()),
      sellQty,
      dustQty: dustQty(buy.executedQty, fees.base, sellQty, f.stepSize),
      error: null,
    });
    // a market buy (placed by hand) has no price until it fills
    if (!(o.price > 0)) Object.assign(o, { price: o.filledPrice, sizeUsdt: Number(buy.quoteQty.toFixed(8)) });
    await this.orders.update({ id: o.id }, {
      price: o.price,
      sizeUsdt: o.sizeUsdt,
      status: o.status,
      filledQty: o.filledQty,
      buyQuote: o.buyQuote,
      buyQuoteFee: o.buyQuoteFee,
      filledPrice: o.filledPrice,
      filledAt: o.filledAt,
      sellQty: o.sellQty,
      dustQty: o.dustQty,
      error: null,
    });
  }

  /**
   * A position bought before dust was recorded: works it out from the buy's fees, once (0 when the buy order cannot
   * be read any more), so its profit stops counting the dust in the wallet as a loss.
   */
  private async recordDust(ex: TradeExchange, o: DtOrderEntity) {
    let dust = 0;
    if (o.exchangeOrderId && o.filledQty !== null && o.sellQty !== null) {
      const fees = await ex.fees(o.symbol, o.exchangeOrderId);
      dust = dustQty(o.filledQty, fees.base, o.sellQty, (await this.filters(o.symbol)).stepSize);
    }
    o.dustQty = dust;
    await this.orders.update({ id: o.id }, { dustQty: dust });
    if (dust > 0) this.logger.log(`${o.symbol} ${o.id}: ${dust} too few to sell, left out of its profit`);
  }

  /** Puts the row's TP / SL on the exchange for the coins held; one that cannot go on is flagged for a manual close. */
  private async protect(ex: TradeExchange, o: DtOrderEntity) {
    if (o.tp === null && o.sl === null) return;
    const f = await this.filters(o.symbol);
    const p = planExits({ tp: o.tp, sl: o.sl, qty: (o.sellQty ?? 0) - (o.soldQty ?? 0), coin: base(o.symbol) }, f);
    if (!p.ok) {
      await this.orders.update({ id: o.id }, { error: p.reason });
      return;
    }
    const placed = await this.placeExits(ex, o, p);
    Object.assign(o, placed);
    await this.orders.update({ id: o.id }, { ...placed, error: null });
  }

  /** TP and SL: one OCO; TP alone: a limit sell; SL alone: a stop-limit sell. Their ids join exitOrderIds. */
  private async placeExits(ex: TradeExchange, o: DtOrderEntity, p: ExitPlan): Promise<Pick<DtOrderEntity, 'ocoListId' | 'exitOrderId' | 'exitOrderIds'>> {
    if (p.tp !== null && p.stop !== null) {
      const list = await ex.ocoSell(o.symbol, p.qty, p.tp, p.stop, p.stopLimit!);
      return { ocoListId: list.orderListId, exitOrderId: null, exitOrderIds: list.orderIds.reduce(addId, o.exitOrderIds) };
    }
    const one = p.tp !== null ? await ex.limitSell(o.symbol, p.qty, p.tp) : await ex.stopSell(o.symbol, p.qty, p.stop!, p.stopLimit!);
    return { ocoListId: null, exitOrderId: one.orderId, exitOrderIds: addId(o.exitOrderIds, one.orderId) };
  }

  /**
   * Cancels the exit working now (OCO or a lone TP / SL order). Returns the leg that had already sold, if one did (the
   * position is then left as it is for the caller to close); otherwise the row has no exit on the exchange any more.
   */
  private async cancelExits(ex: TradeExchange, o: DtOrderEntity): Promise<ExOrder | null> {
    let legs: ExOrder[];
    if (o.ocoListId !== null) {
      await this.ignoreUnknown(() => ex.cancelOrderList(o.symbol, o.ocoListId!));
      const list = await ex.orderList(o.symbol, o.ocoListId);
      legs = await Promise.all(list.orderIds.map((x) => ex.order(o.symbol, x)));
    } else if (o.exitOrderId !== null) {
      await this.ignoreUnknown(() => ex.cancel(o.symbol, o.exitOrderId!));
      legs = [await ex.order(o.symbol, o.exitOrderId)];
    } else {
      return null;
    }
    const hit = legs.find((l) => l.executedQty > 0) ?? null;
    if (!hit) {
      Object.assign(o, { ocoListId: null, exitOrderId: null });
      await this.orders.update({ id: o.id }, { ocoListId: null, exitOrderId: null });
    }
    return hit;
  }

  /** A cancelled TP / SL that had sold some or all: added as a sale; true when that closed the position. */
  private async addExitFill(ex: TradeExchange, o: DtOrderEntity, leg: ExOrder): Promise<boolean> {
    const fees = await ex.fees(o.symbol, leg.orderId);
    const f = await this.filters(o.symbol);
    const r = addSale(o, { qty: leg.executedQty, quote: leg.quoteQty, fee: fees.quote }, f, false);
    const patch = { soldQty: r.soldQty, sellQuote: r.sellQuote, sellQuoteFee: r.sellQuoteFee, exitPrice: r.exitPrice, exitOrderIds: addId(o.exitOrderIds, leg.orderId) };
    if (r.done) {
      await this.finish(o, { ...patch, closeReason: isStopLeg(leg.type) ? 'sl' : 'tp', pnlUsdt: r.pnlUsdt, closedAt: new Date(leg.updateTime || Date.now()) });
      return true;
    }
    Object.assign(o, patch);
    await this.orders.update({ id: o.id }, patch);
    return false;
  }

  /**
   * Sells what is still held at market. Coins just freed by a cancel may show as locked for a moment: it waits a
   * little for them, and refuses (rather than closing the row) while they are still locked.
   */
  private async sellAtMarket(ex: TradeExchange, o: DtOrderEntity) {
    const f = await this.filters(o.symbol);
    const coin = base(o.symbol);
    const want = (o.sellQty ?? 0) - (o.soldQty ?? 0);
    let bal = (await ex.balances())[coin] ?? { free: 0, locked: 0 };
    for (let i = 0; i < 4 && bal.free < want - f.stepSize && bal.locked > 0; i++) {
      await new Promise((r) => setTimeout(r, this.freeWaitMs));
      bal = (await ex.balances())[coin] ?? { free: 0, locked: 0 };
    }
    const qty = floorToStep(Math.min(want, bal.free), f.stepSize);
    if (qty < f.minQty || qty <= 0) {
      if (bal.locked > 0) throw new Error(`${fmtQty(bal.locked)} ${coin} is locked by an order on the exchange; cancel that order there, then close again.`);
      return this.finish(o, { closeReason: 'manual', error: 'Nothing left to sell.' });
    }
    const sale = await ex.marketSell(o.symbol, qty);
    await this.finishWithSale(ex, o, sale, 'manual');
  }

  private async finishWithSale(ex: TradeExchange, o: DtOrderEntity, sale: ExOrder, reason: 'tp' | 'sl' | 'manual') {
    const sellFees = await ex.fees(o.symbol, sale.orderId);
    const f = await this.filters(o.symbol);
    const r = addSale(o, { qty: sale.executedQty, quote: sale.quoteQty, fee: sellFees.quote }, f, true);
    await this.finish(o, {
      closeReason: reason,
      soldQty: r.soldQty,
      sellQuote: r.sellQuote,
      sellQuoteFee: r.sellQuoteFee,
      exitOrderIds: addId(o.exitOrderIds, sale.orderId),
      exitPrice: r.exitPrice,
      pnlUsdt: r.pnlUsdt,
      closedAt: new Date(sale.updateTime || Date.now()),
    });
  }

  private async finish(o: DtOrderEntity, patch: Partial<DtOrderEntity> & { closeReason: DtOrderEntity['closeReason'] }, m?: EntityManager) {
    const closedAt = patch.closedAt ?? new Date();
    Object.assign(o, { status: 'closed', closedAt, error: null, ...patch });
    await (m?.getRepository(DtOrderEntity) ?? this.orders).update({ id: o.id }, { status: 'closed', closedAt, error: null, ...patch });
    this.logger.log(`closed ${o.symbol} ${o.id}: ${patch.closeReason}${patch.pnlUsdt != null ? ` ${patch.pnlUsdt} USDT` : ''}`);
    if (o.signalId && o.filledAt) void this.signals.extendChart(o.signalId, closedAt.getTime());
  }

  // ---- orders placed on the exchange by hand ----

  /**
   * Reads the exchange's orders since the last read (the first time: since DT_IMPORT_FROM, at most 30 days back)
   * and takes in the hand ones placed from DT_IMPORT_FROM on, oldest update first: buys become rows, sales are
   * shared out over the positions held. Orders of this app and orders placed earlier are left alone.
   */
  private async syncHandOrders(ex: TradeExchange, now: number): Promise<number> {
    if (this.importFrom === null || !ex.recentOrders || now < this.importFrom) return 0;
    const from = Math.max(this.importFrom, this.scannedTo !== null ? this.scannedTo - 10 * MINUTE : now - 30 * DAY);
    const listed = await ex.recentOrders(from, now);
    if (!listed.length) {
      this.scannedTo = now;
      return 0;
    }
    const ids = listed.map((o) => o.orderId);
    const rows = await this.orders.find({ select: ['id', 'exchangeOrderId', 'exitOrderIds'], where: { createdAt: MoreThanOrEqual(new Date(this.importFrom - 8 * DAY)) } });
    const done = await this.db.getRepository(DtExchangeSellEntity).find({ select: ['exchangeOrderId'], where: { exchangeOrderId: In(ids) } });
    const ours = { exchangeIds: new Set<string>(done.map((d) => d.exchangeOrderId)), clientIds: new Set<string>() };
    for (const r of rows) {
      if (r.exchangeOrderId) ours.exchangeIds.add(r.exchangeOrderId);
      for (const id of r.exitOrderIds?.split(',') ?? []) ours.exchangeIds.add(id);
      ours.clientIds.add(r.id).add(r.id.replace(/-/g, ''));
    }
    let changed = 0;
    for (const o of [...listed].sort((a, b) => a.updateTime - b.updateTime || a.time - b.time)) {
      const action = classify(o, this.importFrom, ours);
      if (action === 'skip') continue;
      try {
        if (action === 'track-buy') await this.trackHandBuy(ex, o);
        else await this.applyHandSale(ex, o);
        ours.exchangeIds.add(o.orderId);
        changed++;
      } catch (e) {
        // stop here, in order: the next read reaches back over this window and carries on from this order
        throw new Error(`${o.side} ${o.symbol} ${o.orderId}: ${msg(e)}`);
      }
    }
    this.scannedTo = now;
    return changed;
  }

  /** A hand buy becomes a row: waiting while on the book (the sync follows it like ours), held once filled. */
  private async trackHandBuy(ex: TradeExchange, o: ExListedOrder) {
    const shape = buyShape(o);
    const row: DtOrderEntity = {
      id: newId(o.time),
      source: 'exchange',
      placedBy: null,
      signalId: null,
      symbol: o.symbol,
      status: 'pending',
      risk: null,
      sizeUsdt: shape.sizeUsdt,
      price: shape.price,
      qty: shape.qty,
      tp: null,
      sl: null,
      filledQty: null,
      filledPrice: null,
      buyQuote: null,
      buyQuoteFee: null,
      filledAt: null,
      sellQty: null,
      dustQty: null,
      soldQty: null,
      sellQuote: null,
      sellQuoteFee: null,
      ocoListId: null,
      exitOrderId: null,
      exitPrice: null,
      closedAt: null,
      closeReason: null,
      pnlUsdt: null,
      exchangeOrderId: o.orderId,
      exitOrderIds: null,
      error: null,
      validTo: null,
      createdAt: new Date(o.time),
    };
    await this.orders.insert(row);
    this.logger.log(`synced hand buy ${o.symbol} ${o.orderId} (${o.status})`);
    if (!isWorking(o.status)) await this.recordFill(ex, row, o);
  }

  /**
   * A hand sale, shared out over the positions of its coin held when it sold that have no TP/SL working (oldest
   * first); what is left sold coins from before the sync started. Written in one transaction with its record, so it
   * counts once.
   */
  private async applyHandSale(ex: TradeExchange, sale: ExListedOrder) {
    const fees = await ex.fees(sale.symbol, sale.orderId);
    const f = await this.filters(sale.symbol);
    const soldAt = new Date(sale.updateTime || Date.now());
    const held = await this.orders.find({
      where: { symbol: sale.symbol, status: 'open', ocoListId: IsNull(), exitOrderId: IsNull(), filledAt: LessThanOrEqual(soldAt) },
      order: { filledAt: 'ASC', id: 'ASC' },
    });
    const { parts } = allocateSale(
      held.map((h) => ({ id: h.id, left: (h.sellQty ?? h.filledQty ?? 0) - (h.soldQty ?? 0) })),
      sale.executedQty,
    );
    const reason: CloseReason = isStopLeg(sale.type) ? 'sl' : 'sold';
    const closed: DtOrderEntity[] = [];
    await this.db.transaction(async (m) => {
      for (const part of parts) {
        const o = held.find((h) => h.id === part.id)!;
        const share = part.qty / sale.executedQty;
        const r = addSale(o, { qty: part.qty, quote: sale.quoteQty * share, fee: fees.quote * share }, f, false);
        const patch = { soldQty: r.soldQty, sellQuote: r.sellQuote, sellQuoteFee: r.sellQuoteFee, exitPrice: r.exitPrice, exitOrderIds: addId(o.exitOrderIds, sale.orderId) };
        if (r.done) {
          await this.finish(o, { ...patch, closeReason: reason, pnlUsdt: r.pnlUsdt, closedAt: soldAt }, m);
          closed.push(o);
        } else {
          Object.assign(o, patch);
          await m.getRepository(DtOrderEntity).update({ id: o.id }, patch);
        }
      }
      await m.getRepository(DtExchangeSellEntity).insert({
        exchangeOrderId: sale.orderId,
        symbol: sale.symbol,
        qty: sale.executedQty,
        appliedQty: parts.reduce((n, p) => n + p.qty, 0),
        soldAt,
        createdAt: new Date(),
      });
    });
    this.logger.log(`synced hand sale ${sale.symbol} ${sale.orderId}: ${sale.executedQty} sold, ${parts.length} position(s), ${closed.length} closed`);
  }

  private async ignoreUnknown(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      if (!isUnknownOrder(e)) throw e;
    }
  }
}
