import { BadRequestException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtPastImport, DtReview, DtReviewCounts, DtReviewInput, DtReviewItem, DtReviewPage, DtReviewQuery, DtReviewSaved } from '@pkb/contracts';
import { In, IsNull, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { isWorking } from './domain/exchange-sync';
import { pastRuns } from './domain/past';
import { DtExchangeSellEntity } from './dt-exchange-sell.entity';
import { DtJournalEntity } from './dt-journal.entity';
import { DtOrderEntity } from './dt-order.entity';
import { DtPastTradeEntity } from './dt-past-trade.entity';
import { DtPositionReviewEntity } from './dt-position-review.entity';
import type { ExListedOrder, TradeExchange } from './exchange';
import { toEntry } from './journal-entry';
import { DT_IMPORT_FROM, DT_TRADE, OrdersService } from './orders.service';

const DAY = 86_400_000;
/** The older orders are read a week at a time, a year back; so many empty weeks in a row end it sooner. */
const WINDOW = 7 * DAY;
const YEAR = 364 * DAY;
const EMPTY_WEEKS = 12;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** A buy of yours in it (not the agent's) without a reason. */
const noReason = (x: DtReviewItem) => x.position.buys.some((b) => b.source !== 'llm' && !x.notes.some((n) => n.kind === 'buy' && n.orderId === b.orderId && n.reason));
const toReview = (r: DtPositionReviewEntity): DtReview => ({ rating: r.rating, comment: r.comment, buys: r.buys, updatedAt: r.updatedAt.toISOString() });

/**
 * Journal: every position held or closed (yours, the agent's, and those rebuilt from the exchange's older orders) with
 * the reasons you wrote, your rating and comment on it. The agent reads the rated ones to learn how you trade; it cannot write any.
 */
@Injectable()
export class ReviewsService {
  private readonly logger = new Logger('DaytradingReview');
  private importing: Promise<DtPastImport> | null = null;

  constructor(
    private readonly orders: OrdersService,
    @InjectRepository(DtPositionReviewEntity) private readonly reviews: Repository<DtPositionReviewEntity>,
    @InjectRepository(DtPastTradeEntity) private readonly past: Repository<DtPastTradeEntity>,
    @InjectRepository(DtOrderEntity) private readonly rows: Repository<DtOrderEntity>,
    @InjectRepository(DtExchangeSellEntity) private readonly sells: Repository<DtExchangeSellEntity>,
    @InjectRepository(DtJournalEntity) private readonly journal: Repository<DtJournalEntity>,
    @Inject(DT_TRADE) private readonly ex: TradeExchange | null,
    @Inject(DT_IMPORT_FROM) private readonly importFrom: number | null,
  ) {}

  /** Every position with its review, the latest first buy first (a personal account: hundreds at most). */
  async all(): Promise<DtReviewItem[]> {
    const [now, old, saved, written] = await Promise.all([this.orders.runs(), this.past.find(), this.reviews.find(), this.journal.find({ where: { orderId: Not(IsNull()) }, order: { at: 'ASC', id: 'ASC' } })]);
    const notes = new Map<string, DtJournalEntity[]>();
    for (const e of written) notes.set(e.orderId!, [...(notes.get(e.orderId!) ?? []), e]);
    const byBuy = new Map(saved.map((r) => [r.buyId, r]));
    const item = (past: boolean) => (position: DtReviewItem['position']): DtReviewItem => {
      // an order synced in late can put a buy before the one that was rated: look under every buy, the newest review wins
      const mine = position.buys.flatMap((b) => byBuy.get(b.orderId) ?? []).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
      return { key: position.buys[0].orderId, past, position, review: mine ? toReview(mine) : null, stale: !!mine && position.buys.length > mine.buys, notes: position.buys.flatMap((b) => notes.get(b.orderId) ?? []).map(toEntry) };
    };
    return [...now.map(item(false)), ...pastRuns(old).map(item(true))].sort((a, b) => b.position.firstBuyAt.localeCompare(a.position.firstBuyAt) || b.key.localeCompare(a.key));
  }

  private static counts = (all: DtReviewItem[]): DtReviewCounts => ({ unreviewed: all.filter((x) => !x.review || x.stale).length, total: all.length, noReason: all.filter(noReason).length });

  async list(q: DtReviewQuery): Promise<DtReviewPage> {
    const all = await this.all();
    // the cursor is looked up among all positions: the item it names may have left the filter once rated
    const from = q.cursor ? all.findIndex((x) => x.position.buys.some((b) => b.orderId === q.cursor)) + 1 : 0;
    const hit = all
      .slice(from)
      .filter((x) => (!q.symbol || x.position.symbol === q.symbol) && (q.filter === 'all' || (q.filter === 'noreason' ? noReason(x) : q.filter === 'unreviewed' ? !x.review || x.stale : x.review?.rating === q.filter)));
    const items = hit.slice(0, q.limit);
    return {
      items,
      nextCursor: hit.length > q.limit ? items[items.length - 1].key : null,
      counts: ReviewsService.counts(all),
      symbols: [...new Set(all.map((x) => x.position.symbol))].sort(),
    };
  }

  /** Rates a position (named by any of its buys); rating it again replaces the first one. */
  async save(key: string, dto: DtReviewInput): Promise<DtReviewSaved> {
    const all = await this.all();
    const it = all.find((x) => x.position.buys.some((b) => b.orderId === key));
    if (!it) throw new NotFoundException('No position with that buy.');
    const ids = it.position.buys.map((b) => b.orderId);
    const before = await this.reviews.find({ where: { buyId: In(ids) }, order: { createdAt: 'ASC' } });
    const now = new Date();
    const row: DtPositionReviewEntity = { buyId: it.key, rating: dto.rating, comment: dto.comment, buys: ids.length, createdAt: before[0]?.createdAt ?? now, updatedAt: now };
    await this.reviews.manager.transaction(async (m) => {
      const repo = m.getRepository(DtPositionReviewEntity);
      const moved = before.map((b) => b.buyId).filter((id) => id !== it.key);
      if (moved.length) await repo.delete({ buyId: In(moved) });
      await repo.save(row);
    });
    it.review = toReview(row);
    it.stale = false;
    return { key: it.key, review: it.review, counts: ReviewsService.counts(all) };
  }

  /** Reads the exchange's orders from before the app followed them (only reads; one import at a time). */
  importPast(now = Date.now()): Promise<DtPastImport> {
    this.importing ??= this.readPast(now).finally(() => (this.importing = null));
    return this.importing;
  }

  private async readPast(now: number): Promise<DtPastImport> {
    const ex = this.ex;
    if (!ex) throw new ServiceUnavailableException('The exchange is not connected.');
    if (!ex.recentOrders) throw new BadRequestException('Only BingX lists the orders of every pair: old orders cannot be read from this exchange.');
    if (this.importFrom === null) throw new BadRequestException('Hand orders are not synced (DAYTRADING_IMPORT_FROM is empty).');
    const start = Math.min(this.importFrom, now);
    const found = new Map<string, DtPastTradeEntity>();
    const take = (o: ExListedOrder, part = 1) => {
      if (isWorking(o.status) || !(o.executedQty > 0) || !(part > 0)) return false;
      found.set(o.orderId, { exchangeOrderId: o.orderId, symbol: o.symbol, side: o.side, qty: o.executedQty * part, quote: o.quoteQty * part, at: new Date(o.updateTime || o.time) });
      return true;
    };

    // The sync follows orders placed from the start on. Left out of it, and taken here: orders placed before and filled
    // after, and the part of later sales that no followed position took (coins bought before the start).
    const later = await this.sells.find({ where: { soldAt: MoreThanOrEqual(new Date(start)) } });
    const loose = new Map(later.filter((s) => s.qty - s.appliedQty > 1e-12).map((s) => [s.exchangeOrderId, (s.qty - s.appliedQty) / s.qty]));
    let stopped: string | null = null;
    try {
      for (let t = start; t < now; t += WINDOW)
        for (const o of await ex.recentOrders(t, Math.min(t + WINDOW, now))) take(o, o.time < start ? 1 : (loose.get(o.orderId) ?? 0));
    } catch (e) {
      // nothing older was read yet: let the page say why
      throw new BadRequestException(`Could not read the exchange's orders: ${msg(e)}`);
    }

    let back = start;
    let empty = 0;
    while (start - back < YEAR) {
      let listed: ExListedOrder[];
      try {
        listed = await ex.recentOrders(back - WINDOW, back);
      } catch (e) {
        if (back === start) throw new BadRequestException(`Could not read the exchange's older orders: ${msg(e)}`);
        stopped = `The exchange refused to go further back: ${msg(e)}`;
        break;
      }
      back -= WINDOW;
      let any = false;
      for (const o of listed) if (o.time < start && take(o)) any = true;
      empty = any ? 0 : empty + 1;
      if (empty >= EMPTY_WEEKS) {
        stopped = `No orders in ${EMPTY_WEEKS} weeks in a row`;
        break;
      }
    }

    const ids = [...found.keys()];
    if (ids.length) {
      // orders this app placed or follows are in the live history already
      const mine = await this.rows.find({ select: ['id', 'exchangeOrderId', 'exitOrderIds'] });
      for (const r of mine) for (const id of [r.exchangeOrderId, ...(r.exitOrderIds?.split(',') ?? [])]) if (id && !loose.has(id)) found.delete(id);
    }
    const before = await this.past.count();
    const list = [...found.values()];
    for (let i = 0; i < list.length; i += 500) await this.past.upsert(list.slice(i, i + 500), ['exchangeOrderId']);
    const [total, first] = await Promise.all([this.past.count(), this.past.findOne({ where: {}, order: { at: 'ASC' } })]);
    this.logger.log(`old orders: ${total - before} added, ${total} kept, read back to ${new Date(back).toISOString().slice(0, 10)}${stopped ? ` (${stopped})` : ''}`);
    return { added: total - before, total, oldest: first?.at.toISOString() ?? null, readBackTo: new Date(back).toISOString(), stopped };
  }
}
