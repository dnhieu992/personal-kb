import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtExchangeStatus, DtOrder, DtOrderQuery, DtPlaceOrder, Page } from '@pkb/contracts';
import { DataSource, In, LessThan, Repository, type FindOptionsWhere } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { BinanceError, BinanceTradeClient, type ExOrder, UNKNOWN_ORDER } from './binance-trade.client';
import { buyPlan, capFor, checkSize, exitPlan, type Filters, realisedPnl, sellableQty } from './domain/orders';
import { toOrder } from './dt-mappers';
import { DtOrderEntity } from './dt-order.entity';
import { DtSizeSetupEntity } from './dt-size-setup.entity';
import { page } from './paging';
import { SignalsService } from './signals.service';
import { GLOBAL, SizeSetupService } from './size-setup.service';

export const DT_TRADE = Symbol('DT_TRADE');

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const LIVE = ['pending', 'open'] as const;
const ORDER_STATUS = { open: In([...LIVE]), closed: 'closed' as const };
const base = (symbol: string) => symbol.replace(/USDT$/, '');

/**
 * Real Binance spot orders. A limit buy for a signal (size capped by its risk level), then, once filled, an OCO with
 * the signal's TP and SL; a minute sync follows the exchange. Every write runs one at a time (sync, place, close),
 * so a size check, a fill and a close never interleave.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger('DaytradingOrders');
  private chain: Promise<unknown> = Promise.resolve();
  private readonly filterCache = new Map<string, Filters>();

  constructor(
    private readonly db: DataSource,
    @InjectRepository(DtOrderEntity) private readonly orders: Repository<DtOrderEntity>,
    private readonly signals: SignalsService,
    private readonly sizes: SizeSetupService,
    @Inject(DT_TRADE) private readonly ex: BinanceTradeClient | null,
  ) {}

  get configured(): boolean {
    return !!this.ex;
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  private client(): BinanceTradeClient {
    if (!this.ex) throw new ServiceUnavailableException('The exchange is not connected: set BINANCE_API_KEY and BINANCE_API_SECRET on the server.');
    return this.ex;
  }

  private async filters(symbol: string): Promise<Filters> {
    const hit = this.filterCache.get(symbol);
    if (hit) return hit;
    const f = await this.client().filters(symbol);
    this.filterCache.set(symbol, f);
    return f;
  }

  async list(q: DtOrderQuery): Promise<Page<DtOrder>> {
    const where: FindOptionsWhere<DtOrderEntity> = {
      ...(q.status !== 'all' ? { status: ORDER_STATUS[q.status] } : {}),
      ...(q.cursor ? { id: LessThan(q.cursor) } : {}),
    };
    return page(await this.orders.find({ where, order: { id: 'DESC' }, take: q.limit + 1 }), q.limit, toOrder);
  }

  async openUsdt(): Promise<number> {
    const r = (await this.orders.createQueryBuilder('o').select('COALESCE(SUM(o.sizeUsdt), 0)', 'n').where('o.status IN (:...s)', { s: LIVE }).getRawOne()) as { n: string };
    return Number(r.n);
  }

  async status(): Promise<DtExchangeStatus> {
    const openUsdt = await this.openUsdt();
    if (!this.ex) return { configured: false, testnet: false, ok: false, usdtFree: null, usdtLocked: null, openUsdt, error: null };
    try {
      const b = await this.ex.balances();
      return { configured: true, testnet: this.ex.testnet, ok: true, usdtFree: b.USDT?.free ?? 0, usdtLocked: b.USDT?.locked ?? 0, openUsdt, error: null };
    } catch (e) {
      return { configured: true, testnet: this.ex.testnet, ok: false, usdtFree: null, usdtLocked: null, openUsdt, error: msg(e) };
    }
  }

  /** A limit buy for a signal: size within the cap for its risk level and the open-orders maximum. */
  place(dto: DtPlaceOrder): Promise<DtOrder> {
    return this.exclusive(async () => {
      const ex = this.client();
      const signal = await this.signals.forOrder(dto.signalId);
      const f = await this.filters(signal.symbol);
      const id = newId();
      // Size check and insert under a lock on the global setup row: two orders cannot both pass the maximum.
      const row = await this.db.transaction(async (m) => {
        await m.getRepository(DtSizeSetupEntity).createQueryBuilder('s').setLock('pessimistic_write').where('s.symbol = :g', { g: GLOBAL }).getOne();
        const setup = await this.sizes.get();
        const open = (await m
          .getRepository(DtOrderEntity)
          .createQueryBuilder('o')
          .select('COALESCE(SUM(o.sizeUsdt), 0)', 'n')
          .where('o.status IN (:...s)', { s: LIVE })
          .getRawOne()) as { n: string };
        const size = checkSize({
          requested: dto.sizeUsdt,
          cap: capFor(setup, signal.symbol, signal.risk),
          risk: signal.risk,
          symbol: signal.symbol,
          openUsdt: Number(open.n),
          maxOpenUsdt: setup.global.maxOpenUsdt,
        });
        if (!size.ok) throw new BadRequestException(size.reason);
        const plan = buyPlan(signal.entry, size.sizeUsdt, f);
        if (!plan.ok) throw new BadRequestException(plan.reason);
        const o: DtOrderEntity = {
          id,
          signalId: signal.id,
          symbol: signal.symbol,
          status: 'pending',
          risk: signal.risk,
          sizeUsdt: Number((plan.qty * plan.price).toFixed(8)),
          price: plan.price,
          qty: plan.qty,
          tp: signal.tp,
          sl: signal.sl,
          filledQty: null,
          filledPrice: null,
          buyQuote: null,
          buyQuoteFee: null,
          filledAt: null,
          sellQty: null,
          ocoListId: null,
          exitPrice: null,
          closedAt: null,
          closeReason: null,
          pnlUsdt: null,
          exchangeOrderId: null,
          error: null,
          validTo: new Date(signal.validTo),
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
        if (e instanceof BinanceError && e.status >= 400 && e.status < 500) {
          await this.orders.update({ id }, { status: 'closed', closeReason: 'rejected', closedAt: new Date(), error: e.message });
          throw new BadRequestException(e.message);
        }
        // No answer: the order may or may not be on the book; the sync looks it up by its client id.
        await this.orders.update({ id }, { error: `Sent, no answer yet (${msg(e)}); checking on the next sync.` });
      }
      return toOrder((await this.orders.findOneByOrFail({ id }))!);
    });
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
          if (o.ocoListId !== null) await this.ignoreUnknown(() => ex.cancelOrderList(o.symbol, o.ocoListId!));
          await this.sellAtMarket(ex, o);
        }
      } catch (e) {
        await this.orders.update({ id }, { error: msg(e) });
        throw new BadRequestException(`Could not close: ${msg(e)}`);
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
      return changed;
    });
  }

  // ---- steps ----

  private async lookup(ex: BinanceTradeClient, o: DtOrderEntity): Promise<ExOrder | null> {
    try {
      return o.exchangeOrderId ? await ex.order(o.symbol, Number(o.exchangeOrderId)) : await ex.orderByClientId(o.symbol, o.id);
    } catch (e) {
      if (e instanceof BinanceError && e.code !== null && UNKNOWN_ORDER.has(e.code)) return null;
      throw e;
    }
  }

  private async syncPending(ex: BinanceTradeClient, o: DtOrderEntity, now: number) {
    let buy = await this.lookup(ex, o);
    if (!buy) return this.finish(o, { closeReason: 'rejected', error: 'The exchange has no such order.' });
    if (!o.exchangeOrderId) await this.orders.update({ id: o.id }, { exchangeOrderId: String(buy.orderId), error: null });
    o.exchangeOrderId = String(buy.orderId);
    const working = buy.status === 'NEW' || buy.status === 'PARTIALLY_FILLED';
    if (working && now >= o.validTo.getTime()) buy = (await this.cancelBuy(ex, o)) ?? buy;
    if (buy.status === 'FILLED' || (!(buy.status === 'NEW' || buy.status === 'PARTIALLY_FILLED') && buy.executedQty > 0)) {
      await this.recordFill(ex, o, buy);
      return this.protect(ex, o);
    }
    if (buy.status === 'CANCELED' || buy.status === 'EXPIRED' || buy.status === 'EXPIRED_IN_MATCH') {
      return this.finish(o, { closeReason: now >= o.validTo.getTime() ? 'expired' : 'cancelled' });
    }
    if (buy.status === 'REJECTED') return this.finish(o, { closeReason: 'rejected', error: 'Rejected by the exchange.' });
  }

  private async syncOpen(ex: BinanceTradeClient, o: DtOrderEntity) {
    if (o.ocoListId === null) return this.protect(ex, o);
    const list = await ex.orderList(o.ocoListId);
    if (list.listOrderStatus !== 'ALL_DONE') return;
    const legs = await Promise.all(list.orderIds.map((id) => ex.order(o.symbol, id)));
    const hit = legs.find((l) => l.executedQty > 0);
    if (!hit) return this.finish(o, { closeReason: 'manual', error: 'TP / SL were cancelled outside the app; the coins are still in the account.' });
    await this.finishWithSale(ex, o, hit, hit.type === 'LIMIT_MAKER' ? 'tp' : 'sl');
  }

  private async cancelBuy(ex: BinanceTradeClient, o: DtOrderEntity): Promise<ExOrder | null> {
    if (!o.exchangeOrderId) {
      const found = await this.lookup(ex, o);
      if (!found) return null;
      o.exchangeOrderId = String(found.orderId);
    }
    await this.ignoreUnknown(() => ex.cancel(o.symbol, Number(o.exchangeOrderId)));
    return this.lookup(ex, o);
  }

  private async recordFill(ex: BinanceTradeClient, o: DtOrderEntity, buy: ExOrder) {
    const fees = await ex.fees(o.symbol, buy.orderId);
    const free = (await ex.balances())[base(o.symbol)]?.free ?? 0;
    const f = await this.filters(o.symbol);
    Object.assign(o, {
      status: 'open',
      filledQty: buy.executedQty,
      buyQuote: buy.quoteQty,
      buyQuoteFee: fees.quote,
      filledPrice: Number((buy.quoteQty / buy.executedQty).toPrecision(12)),
      filledAt: new Date(buy.updateTime || Date.now()),
      sellQty: sellableQty(buy.executedQty, fees.base, free, f.stepSize),
      error: null,
    });
    await this.orders.update({ id: o.id }, {
      status: o.status,
      filledQty: o.filledQty,
      buyQuote: o.buyQuote,
      buyQuoteFee: o.buyQuoteFee,
      filledPrice: o.filledPrice,
      filledAt: o.filledAt,
      sellQty: o.sellQty,
      error: null,
    });
  }

  /** Places the OCO for a filled buy; a position too small to protect is flagged for a manual close. */
  private async protect(ex: BinanceTradeClient, o: DtOrderEntity) {
    const f = await this.filters(o.symbol);
    const qty = o.sellQty ?? 0;
    const p = exitPlan(o.tp, o.sl, f);
    if (qty < f.minQty || qty * p.stopLimit < f.minNotional) {
      await this.orders.update({ id: o.id }, { error: `Filled ${qty}: too small for a TP/SL order on Binance; close it by hand.` });
      return;
    }
    const list = await ex.ocoSell(o.symbol, qty, p.tp, p.stop, p.stopLimit);
    o.ocoListId = list.orderListId;
    await this.orders.update({ id: o.id }, { ocoListId: list.orderListId, error: null });
  }

  private async sellAtMarket(ex: BinanceTradeClient, o: DtOrderEntity) {
    const f = await this.filters(o.symbol);
    const free = (await ex.balances())[base(o.symbol)]?.free ?? 0;
    const qty = Math.min(o.sellQty ?? 0, Math.floor(free / f.stepSize) * f.stepSize);
    if (qty < f.minQty || qty <= 0) return this.finish(o, { closeReason: 'manual', error: 'Nothing left to sell.' });
    const sale = await ex.marketSell(o.symbol, qty);
    await this.finishWithSale(ex, o, sale, 'manual');
  }

  private async finishWithSale(ex: BinanceTradeClient, o: DtOrderEntity, sale: ExOrder, reason: 'tp' | 'sl' | 'manual') {
    const sellFees = await ex.fees(o.symbol, sale.orderId);
    const filled = o.filledQty ?? 0;
    const pnl = realisedPnl({
      buyQuote: o.buyQuote ?? 0,
      buyQty: filled,
      soldQty: sale.executedQty,
      sellQuote: sale.quoteQty,
      quoteFees: (o.buyQuoteFee ?? 0) * (filled ? sale.executedQty / filled : 0) + sellFees.quote,
    });
    const exitPrice = sale.executedQty ? Number((sale.quoteQty / sale.executedQty).toPrecision(12)) : null;
    await this.finish(o, { closeReason: reason, exitPrice, pnlUsdt: pnl, closedAt: new Date(sale.updateTime || Date.now()) });
  }

  private async finish(o: DtOrderEntity, patch: Partial<DtOrderEntity> & { closeReason: DtOrderEntity['closeReason'] }) {
    const closedAt = patch.closedAt ?? new Date();
    Object.assign(o, { status: 'closed', closedAt, error: null, ...patch });
    await this.orders.update({ id: o.id }, { status: 'closed', closedAt, error: null, ...patch });
    this.logger.log(`closed ${o.symbol} ${o.id}: ${patch.closeReason}${patch.pnlUsdt != null ? ` ${patch.pnlUsdt} USDT` : ''}`);
    if (o.signalId && o.filledAt) void this.signals.extendChart(o.signalId, closedAt.getTime());
  }

  private async ignoreUnknown(fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof BinanceError && e.code !== null && UNKNOWN_ORDER.has(e.code))) throw e;
    }
  }
}
