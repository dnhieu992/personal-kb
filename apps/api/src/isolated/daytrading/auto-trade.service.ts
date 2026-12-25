import { BadRequestException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtAutoCoin, DtAutoDecide, DtAutoDecision, DtAutoSet, DtAutoState } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { autoLeft, checkAutoBuy } from './domain/auto';
import { DtAutoDecisionEntity } from './dt-auto-decision.entity';
import { toOrder } from './dt-mappers';
import { DtWatchlistEntity } from './dt-watchlist.entity';
import { OrdersService } from './orders.service';

const DAY = 86_400_000;
const CLOSED_KEPT = 40;
const DECISIONS_KEPT = 80;

const toDecision = (d: DtAutoDecisionEntity): DtAutoDecision => ({
  id: d.id, runId: d.runId, at: d.createdAt.toISOString(), symbol: d.symbol, action: d.action, reason: d.reason, detail: d.detail, status: d.status, message: d.message, orderId: d.orderId,
});

/**
 * Claude trading on its own, only on the coins the owner switched on (all off at first), each with a budget. The
 * agent sends decisions; this checks them against the switch and the limits (domain/auto.ts), carries them out through
 * OrdersService and records every one, refused ones too. It only ever touches orders Claude placed itself.
 */
@Injectable()
export class AutoTradeService {
  private readonly logger = new Logger('DaytradingAuto');

  constructor(
    private readonly orders: OrdersService,
    @InjectRepository(DtWatchlistEntity) private readonly watch: Repository<DtWatchlistEntity>,
    @InjectRepository(DtAutoDecisionEntity) private readonly log: Repository<DtAutoDecisionEntity>,
  ) {}

  // ---- the owner's side ----

  /** On (with a budget), or a new budget while on; off cancels Claude's waiting buys, what it holds keeps its TP / SL. */
  async set(symbol: string, dto: DtAutoSet): Promise<DtAutoState> {
    const row = await this.watch.findOneBy({ symbol });
    if (!row) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    if (dto.on) {
      await this.watch.update({ symbol }, { autoTrade: true, autoBudgetUsdt: dto.budgetUsdt, ...(row.autoTrade ? {} : { autoSince: new Date() }) });
      this.logger.log(`${symbol} on, ${dto.budgetUsdt} USDT`);
      return this.state();
    }
    const errors = await this.off(symbol);
    if (errors.length) throw new BadRequestException(`Switched off, but some waiting buys could not be cancelled, cancel them by hand: ${errors.join('; ')}`);
    return this.state();
  }

  async offIfOn(symbol: string): Promise<void> {
    if (await this.watch.findOneBy({ symbol, autoTrade: true })) await this.set(symbol, { on: false });
  }

  async stopAll(): Promise<DtAutoState> {
    const errors: string[] = [];
    // every switch first, so nothing new starts while the buys are being cancelled
    const on = await this.watch.findBy({ autoTrade: true });
    await this.watch.update({ autoTrade: true }, { autoTrade: false });
    for (const w of on) errors.push(...(await this.off(w.symbol)));
    if (errors.length) throw new BadRequestException(`All switched off, but some waiting buys could not be cancelled, cancel them by hand: ${errors.join('; ')}`);
    return this.state();
  }

  private async off(symbol: string): Promise<string[]> {
    await this.watch.update({ symbol }, { autoTrade: false });
    this.logger.log(`${symbol} off`);
    return this.orders.cancelAutoWaiting(symbol);
  }

  /** `agent`: only the coins switched on (it may act on nothing else). */
  async state(agent = false): Promise<DtAutoState> {
    const on = await this.watch.find({ where: { autoTrade: true }, order: { symbol: 'ASC' } });
    const names = new Set(on.map((w) => w.symbol));
    const prices = on.length ? await this.orders.prices([...names]).catch(() => ({}) as Record<string, number>) : {};
    const coins: DtAutoCoin[] = [];
    for (const w of on) coins.push({ symbol: w.symbol, ...(await this.money(w)), price: prices[w.symbol] ?? null, since: (w.autoSince ?? w.addedAt).toISOString() });
    const mine = (s: string | null) => !agent || s === null || names.has(s);
    const [live, closed, decisions] = await Promise.all([
      this.orders.autoOrders({ status: 'live' }),
      this.orders.autoOrders({ status: 'closed', take: CLOSED_KEPT }),
      this.log.find({ order: { createdAt: 'DESC', id: 'DESC' }, take: DECISIONS_KEPT }),
    ]);
    return { coins, live: live.filter((o) => mine(o.symbol)).map(toOrder), closed: closed.filter((o) => mine(o.symbol)).map(toOrder), decisions: decisions.filter((d) => mine(d.symbol)).map(toDecision) };
  }

  private async money(w: DtWatchlistEntity) {
    const rows = await this.orders.autoOrders({ symbol: w.symbol });
    const since = w.autoSince?.getTime() ?? 0;
    const m = {
      budgetUsdt: w.autoBudgetUsdt ?? 0,
      usedUsdt: Number(rows.filter((o) => o.status !== 'closed').reduce((a, o) => a + o.sizeUsdt, 0).toFixed(8)),
      realisedUsdt: Number(rows.filter((o) => o.status === 'closed' && o.closedAt && o.closedAt.getTime() >= since).reduce((a, o) => a + (o.pnlUsdt ?? 0), 0).toFixed(8)),
    };
    return { ...m, leftUsdt: autoLeft(m) };
  }

  // ---- the agent's side ----

  /** Carries out one decision and records it. The same id again answers what came of it the first time. */
  async decide(d: DtAutoDecide, now = Date.now()): Promise<DtAutoDecision> {
    const row: DtAutoDecisionEntity = {
      id: d.id,
      runId: d.runId,
      symbol: d.action === 'note' ? null : d.symbol,
      action: d.action,
      reason: d.reason,
      detail:
        d.action === 'buy'
          ? { price: d.price, sizeUsdt: d.sizeUsdt, tp: d.tp, sl: d.sl, risk: d.risk, expectedLow: d.expectedLow }
          : d.action === 'exits'
            ? { ...(d.tp !== undefined ? { tp: d.tp } : {}), ...(d.sl !== undefined ? { sl: d.sl } : {}) }
            : {},
      status: 'pending',
      message: null,
      orderId: 'orderId' in d ? d.orderId : null,
      createdAt: new Date(now),
    };
    try {
      await this.log.insert(row);
    } catch (e) {
      const had = await this.log.findOneBy({ id: d.id });
      if (had) return toDecision(had);
      throw e;
    }
    try {
      row.orderId = (await this.carryOut(d, now)) ?? row.orderId;
      row.status = 'done';
    } catch (e) {
      row.status = 'refused';
      row.message = e instanceof Error ? e.message : String(e);
      if (!(e instanceof HttpException)) this.logger.error(`${d.action} ${row.symbol}: ${row.message}`);
    }
    await this.log.update({ id: row.id }, { status: row.status, message: row.message, orderId: row.orderId });
    this.logger.log(`${d.action} ${row.symbol ?? ''}: ${row.status}${row.message ? ` (${row.message})` : ''}`);
    return toDecision(row);
  }

  private async on(symbol: string): Promise<DtWatchlistEntity> {
    const w = await this.watch.findOneBy({ symbol });
    if (!w?.autoTrade || !(Number(w.autoBudgetUsdt) > 0)) throw new BadRequestException(`Auto trade is off for ${symbol}.`);
    return w;
  }

  /** The order of a decision: one Claude placed itself, on that coin. */
  private async own(symbol: string, orderId: string) {
    await this.on(symbol);
    const o = (await this.orders.autoOrders({ symbol, status: 'live' })).find((x) => x.id === orderId);
    if (!o) throw new BadRequestException('Not one of its own waiting or held orders on this coin.');
    return o;
  }

  private async carryOut(d: DtAutoDecide, now: number): Promise<string | null> {
    switch (d.action) {
      case 'note':
        return null;
      case 'hold':
        await this.on(d.symbol);
        return null;
      case 'buy': {
        const placed = await this.orders.autoBuy({ ...d, validTo: new Date(now + d.validHours * 3_600_000) }, async () => {
          const w = await this.on(d.symbol);
          const [m, rows, prices] = await Promise.all([this.money(w), this.orders.autoOrders({ symbol: d.symbol }), this.orders.prices([d.symbol])]);
          const no = checkAutoBuy(d, {
            ...m,
            last: prices[d.symbol],
            live: rows.filter((o) => o.status !== 'closed').length,
            buys24h: rows.filter((o) => now - o.createdAt.getTime() < DAY && o.closeReason !== 'rejected').length,
          });
          if (no) throw new BadRequestException(no);
        });
        return placed.id;
      }
      case 'cancel':
        return (await this.orders.cancelWaiting((await this.own(d.symbol, d.orderId)).id)).id;
      case 'exits':
        return (await this.orders.setExits((await this.own(d.symbol, d.orderId)).id, { ...(d.tp !== undefined ? { tp: d.tp } : {}), ...(d.sl !== undefined ? { sl: d.sl } : {}) })).id;
      case 'sell': {
        const o = await this.own(d.symbol, d.orderId);
        if (o.status !== 'open') throw new BadRequestException('This buy has not filled: cancel it instead.');
        return (await this.orders.close(o.id)).id;
      }
    }
  }
}
