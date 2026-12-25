import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtAgentJournal, DtChartInterval, DtJournalEntry, DtOrder, DtOrderNoteInput, DtReviewItem, DtSkipInput, DtTradeCase } from '@pkb/contracts';
import { In, IsNull, Not, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { DtJournalEntity } from './dt-journal.entity';
import { DtOrderEntity } from './dt-order.entity';
import { DtPastTradeEntity } from './dt-past-trade.entity';
import { toEntry } from './journal-entry';
import { ReviewsService } from './reviews.service';

/**
 * Why you traded (dt_journal). What you do on the page is recorded as you do it, with or without a reason; buys and
 * sales made on the exchange get their reason here afterwards. The agent reads it all as cases and writes nothing.
 */
@Injectable()
export class JournalService {
  private readonly logger = new Logger('DaytradingJournal');

  constructor(
    private readonly reviews: ReviewsService,
    @InjectRepository(DtJournalEntity) private readonly rows: Repository<DtJournalEntity>,
    @InjectRepository(DtOrderEntity) private readonly orders: Repository<DtOrderEntity>,
    @InjectRepository(DtPastTradeEntity) private readonly past: Repository<DtPastTradeEntity>,
  ) {}

  // ---- as it happens ----

  bought(o: DtOrder, reason = '', timeframe?: DtChartInterval) {
    return this.record({ kind: 'buy', symbol: o.symbol, orderId: o.id, reason, detail: { price: o.price, sizeUsdt: o.sizeUsdt, tp: o.tp, sl: o.sl, ...(timeframe ? { timeframe } : {}) } });
  }

  exitsMoved(before: Pick<DtOrder, 'tp' | 'sl'>, o: DtOrder, reason = '') {
    return this.record({ kind: 'exits', symbol: o.symbol, orderId: o.id, reason, detail: { tp: o.tp, sl: o.sl, before: { tp: before.tp, sl: before.sl } } });
  }

  sold(o: DtOrder, reason = '') {
    return this.record({ kind: 'sell', symbol: o.symbol, orderId: o.id, reason, detail: o.exitPrice === null ? {} : { price: o.exitPrice } });
  }

  /** The order has gone to the exchange already: a note that cannot be kept must not look like an order that failed. */
  private async record(e: Pick<DtJournalEntity, 'kind' | 'symbol' | 'orderId' | 'reason' | 'detail'>): Promise<void> {
    const now = new Date();
    try {
      await this.rows.insert({ id: newId(), ...e, at: now, notedAt: e.reason ? now : null });
    } catch (err) {
      this.logger.error(`${e.kind} ${e.symbol} ${e.orderId} not noted: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ---- afterwards ----

  /** The reason of a buy or sale of any order, ours or the exchange's. */
  async noteOrder(orderId: string, dto: DtOrderNoteInput): Promise<DtJournalEntry> {
    const now = new Date();
    const had = await this.rows.findOne({ where: { orderId, kind: dto.kind }, order: { at: 'DESC' } });
    if (had) return this.note(had.id, dto.reason);
    const o = await this.orders.findOneBy({ id: orderId });
    const old = o ? null : await this.past.findOneBy({ exchangeOrderId: orderId });
    if (!o && !old) throw new NotFoundException('Order not found.');
    const buy = dto.kind === 'buy';
    if (!buy && o && o.status !== 'closed') throw new BadRequestException('It is not sold yet.');
    const row: DtJournalEntity = {
      id: newId(),
      kind: dto.kind,
      symbol: (o ?? old)!.symbol,
      orderId,
      reason: dto.reason,
      // the exits of that moment were not recorded: left out rather than guessed
      detail: o ? (buy ? { price: o.price, sizeUsdt: o.sizeUsdt } : o.exitPrice === null ? {} : { price: o.exitPrice }) : buy ? { price: old!.quote / old!.qty, sizeUsdt: old!.quote } : {},
      at: o ? (buy ? o.createdAt : (o.closedAt ?? now)) : old!.at,
      notedAt: dto.reason ? now : null,
    };
    await this.rows.insert(row);
    return toEntry(row);
  }

  async note(id: string, reason: string): Promise<DtJournalEntry> {
    const row = await this.rows.findOneBy({ id });
    if (!row) throw new NotFoundException('Note not found.');
    // the first time it was written is what tells a reason of the moment from one written knowing the result
    row.notedAt = reason ? (row.notedAt ?? new Date()) : null;
    row.reason = reason;
    await this.rows.update({ id }, { reason, notedAt: row.notedAt });
    return toEntry(row);
  }

  async skips(): Promise<DtJournalEntry[]> {
    return (await this.rows.find({ where: { kind: 'skip' }, order: { at: 'DESC', id: 'DESC' }, take: 200 })).map(toEntry);
  }

  async skip(dto: DtSkipInput): Promise<DtJournalEntry> {
    const now = new Date();
    const row: DtJournalEntity = { id: newId(), kind: 'skip', symbol: dto.symbol, orderId: null, reason: dto.reason, detail: {}, at: now, notedAt: now };
    await this.rows.insert(row);
    return toEntry(row);
  }

  async removeSkip(id: string): Promise<void> {
    if (!(await this.rows.delete({ id, kind: 'skip' })).affected) throw new NotFoundException('Note not found.');
  }

  // ---- for the agent ----

  /** Every buy of yours with its reason, what you did with it and how it ended. */
  async cases(): Promise<DtAgentJournal> {
    const items = await this.reviews.all();
    const [waiting, skips] = await Promise.all([
      this.orders.find({ where: { source: 'app', filledAt: IsNull(), closeReason: IsNull() } }),
      this.skips(),
    ]);
    const missed = await this.orders.find({ where: { source: 'app', filledAt: IsNull(), closeReason: In(['cancelled', 'expired']) } });
    const unfilled = [...waiting, ...missed].filter((o) => o.placedBy !== 'agent');
    const notes = unfilled.length ? await this.rows.findBy({ kind: 'buy', orderId: In(unfilled.map((o) => o.id)) }) : [];
    const placed = new Map((await this.orders.find({ select: ['id', 'createdAt'], where: { filledAt: Not(IsNull()) } })).map((o) => [o.id, o.createdAt]));
    const cases = [
      ...items.flatMap((x) => fromPosition(x, placed)),
      ...unfilled.map((o): DtTradeCase => {
        const n = notes.find((e) => e.orderId === o.id);
        return {
          orderId: o.id, symbol: o.symbol, past: false, placedAt: o.createdAt.toISOString(), filledAt: null, price: o.price, sizeUsdt: o.sizeUsdt, tp: o.tp, sl: o.sl,
          timeframe: n?.detail.timeframe ?? null, reason: n?.reason ?? '', reasonAt: n?.notedAt?.toISOString() ?? null, buyNo: null, avgBefore: null, status: o.status,
          exitPrice: null, closedAt: o.closedAt?.toISOString() ?? null, closeReason: o.closeReason, pnlUsdt: null, changes: [], rating: null, comment: '',
        };
      }),
    ].sort((a, b) => a.placedAt.localeCompare(b.placedAt) || a.orderId.localeCompare(b.orderId));
    return { cases, skips: skips.map((s) => ({ id: s.id, symbol: s.symbol, at: s.at, reason: s.reason })).reverse() };
  }
}

function fromPosition(x: DtReviewItem, placed: Map<string, Date>): DtTradeCase[] {
  return x.position.buys.flatMap((b, i) => {
    if (b.source === 'llm') return [];
    const mine = x.notes.filter((n) => n.orderId === b.orderId);
    const buy = mine.find((n) => n.kind === 'buy');
    // with a plan recorded, "none" is known to be none
    const plan = buy?.detail.tp !== undefined;
    const first = mine.find((n) => n.kind === 'exits')?.detail.before;
    return [{
      orderId: b.orderId,
      symbol: x.position.symbol,
      past: x.past,
      placedAt: (placed.get(b.orderId) ?? new Date(b.at)).toISOString(),
      filledAt: b.at,
      price: buy?.detail.price ?? b.price,
      sizeUsdt: b.usdt,
      tp: plan ? buy!.detail.tp! : first ? first.tp : b.tp,
      sl: plan ? (buy!.detail.sl ?? null) : first ? first.sl : b.sl,
      timeframe: buy?.detail.timeframe ?? null,
      reason: buy?.reason ?? '',
      reasonAt: buy?.notedAt ?? null,
      buyNo: i + 1,
      avgBefore: i ? x.position.buys[i - 1].avgAfter : null,
      status: b.status,
      exitPrice: b.exitPrice,
      closedAt: b.closedAt,
      closeReason: b.closeReason,
      pnlUsdt: b.pnlUsdt,
      changes: mine.flatMap((n) => (n.kind === 'exits' || n.kind === 'sell' ? [{ at: n.at, kind: n.kind, tp: n.detail.tp ?? null, sl: n.detail.sl ?? null, reason: n.reason }] : [])),
      rating: x.review?.rating ?? null,
      comment: x.review?.comment ?? '',
    }];
  });
}
