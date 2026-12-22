import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DT_FEE_PCT,
  type DtAgentSignalQuery,
  type DtAgentSignalRow,
  type DtAgentSignals,
  type DtCandle,
  type DtManualSignal,
  type DtPageQuery,
  type DtSignalOrder,
  type DtSignalQuery,
  type DtSignal,
  type DtSignalDetail,
  type DtSignalFill,
  type DtSignalResult,
  type Page,
} from '@pkb/contracts';
import { Between, DataSource, In, IsNull, LessThan, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { BinanceClient } from './binance.client';
import { netRR } from './domain/orders';
import { HOUR_MS, THIRTY_MIN_MS, vnDayEnd, vnDayStart } from './domain/types';
import { toAgentSignal, toRun, toSignal, toSignalDetail } from './dt-mappers';
import { DtRunEntity } from './dt-run.entity';
import { DtSignalEntity } from './dt-signal.entity';
import { page } from './paging';

/** 30m candles kept for a manual setup's chart (2 days), and the most a chart may grow to. */
const CHART_BEFORE = 96;
const CHART_MAX = 2000;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Appends candles newer than the last one, oldest first, capped at CHART_MAX. */
export function appendCandles(chart: DtCandle[], more: DtCandle[]): DtCandle[] {
  const last = chart.length ? chart[chart.length - 1][0] : -1;
  const fresh = [...more].sort((a, b) => a[0] - b[0]).filter((c, i, all) => c[0] > last && (i === 0 || c[0] !== all[i - 1][0]));
  return [...chart, ...fresh].slice(-CHART_MAX);
}

/**
 * Signals: written by the agent (with its analysis and chart) or by you; their result comes from the agent. This app
 * never grades or analyses; it only fetches public 30m candles to draw a manual setup or a closed order.
 */
@Injectable()
export class SignalsService {
  private readonly logger = new Logger('Daytrading');

  constructor(
    private readonly db: DataSource,
    @InjectRepository(DtSignalEntity) private readonly signals: Repository<DtSignalEntity>,
    @InjectRepository(DtRunEntity) private readonly runs: Repository<DtRunEntity>,
    private readonly market: BinanceClient,
  ) {}

  async latestRun() {
    const r = await this.runs.findOne({ where: { status: 'done' }, order: { createdAt: 'DESC' } });
    return r ? toRun(r) : null;
  }

  /**
   * One analysis run of the agent and its signals (possibly none: a day with nothing to buy), valid from now. One agent
   * signal per coin per Vietnam day: a newer one replaces that day's earlier one, unless the earlier one has an order
   * or a result; then the new one is dropped (`kept` lists those coins). A run without signals replaces nothing.
   */
  async submit(dto: DtAgentSignals, at = new Date()) {
    const now = at;
    const runId = newId();
    const latest = new Map(dto.signals.map((s) => [s.symbol, s]));
    const rows = [...latest.values()].map(
      (s): DtSignalEntity => ({
        id: newId(),
        runId,
        source: 'agent',
        symbol: s.symbol,
        entry: s.entry,
        tp: s.take_profit,
        sl: s.stop_loss,
        rr: Number(netRR(s.entry, s.take_profit, s.stop_loss, DT_FEE_PCT).toFixed(4)),
        risk: s.risk,
        confidence: s.confidence,
        rationale: s.rationale,
        analysis: s.analysis,
        chart: appendCandles([], s.chart),
        chartCandles: 0,
        validFrom: now,
        validTo: new Date(now.getTime() + s.validHours * HOUR_MS),
        outcome: null,
        filledAt: null,
        exitPrice: null,
        rMultiple: null,
        gradedAt: null,
        createdAt: now,
      }),
    );
    for (const r of rows) r.chartCandles = r.chart.length;
    const kept: string[] = [];
    let replaced = 0;
    const fresh: DtSignalEntity[] = [];
    await this.db.transaction(async (m) => {
      // a run without signals (nothing to buy today) only stores its overview
      const today = rows.length
        ? await m.find(DtSignalEntity, {
            select: { id: true, symbol: true, outcome: true },
            where: { source: 'agent', symbol: In(rows.map((r) => r.symbol)), createdAt: Between(new Date(vnDayStart(now.getTime())), new Date(vnDayEnd(now.getTime()) - 1)) },
          })
        : [];
      const ordered = new Set(
        today.length ? ((await m.query('SELECT signalId FROM dt_order WHERE signalId IN (?)', [today.map((t) => t.id)])) as { signalId: string }[]).map((o) => o.signalId) : [],
      );
      const drop: string[] = [];
      for (const r of rows) {
        const earlier = today.filter((t) => t.symbol === r.symbol);
        if (earlier.some((t) => t.outcome !== null || ordered.has(t.id))) {
          kept.push(r.symbol);
          continue;
        }
        drop.push(...earlier.map((t) => t.id));
        fresh.push(r);
      }
      if (drop.length) await m.delete(DtSignalEntity, { id: In(drop), outcome: IsNull() });
      replaced = drop.length;
      await m.insert(DtRunEntity, {
        id: runId,
        date: now.toISOString().slice(0, 10),
        status: 'done',
        paramsVersion: null,
        overview: dto.overview,
        scan: dto.scan ?? null,
        btcDowntrend: null,
        model: dto.model,
        costUsd: null,
        error: null,
        createdAt: now,
        finishedAt: now,
      });
      if (fresh.length) await m.insert(DtSignalEntity, fresh);
    });
    if (replaced || kept.length) this.logger.log(`run ${runId}: replaced ${replaced} earlier signal(s) of today; kept today's traded/graded one for ${kept.join(', ') || '-'}`);
    return { runId, signals: fresh.map(toSignal), replaced, kept };
  }

  /**
   * The agent's grade of a signal, and the candles up to its close. Only once its validity is over, unless the setup
   * filled: a held one may hit its stop, target or trail while its fill window is still open.
   */
  async result(id: string, dto: DtSignalResult, now = Date.now()): Promise<DtSignal> {
    const s = await this.detailEntity(id);
    const over = dto.filledAt !== null && dto.outcome !== 'not_filled';
    if (s.validTo.getTime() > now && !over) throw new ConflictException(`This signal is valid until ${s.validTo.toISOString()}: grade it after that.`);
    const chart = appendCandles(s.chart ?? [], dto.chart);
    await this.signals.update(
      { id },
      {
        outcome: dto.outcome,
        filledAt: dto.filledAt ? new Date(dto.filledAt) : null,
        exitPrice: dto.exitPrice,
        rMultiple: dto.rMultiple,
        gradedAt: new Date(),
        chart,
        chartCandles: chart.length,
      },
    );
    return toSignal({ ...s, ...dto, filledAt: dto.filledAt ? new Date(dto.filledAt) : null, gradedAt: new Date(), chartCandles: chart.length });
  }

  /**
   * The agent saw the setup's limit buy fill on paper: it is held from then on (the Signals tab shows it so), and its
   * result comes later. The first fill reported stands; a graded setup takes none.
   */
  async fill(id: string, dto: DtSignalFill): Promise<DtSignal> {
    const s = await this.detailEntity(id);
    if (s.outcome !== null) throw new ConflictException('This signal already has its result.');
    if (!s.filledAt) {
      s.filledAt = new Date(dto.filledAt);
      await this.signals.update({ id, outcome: IsNull() }, { filledAt: s.filledAt });
    }
    return toSignal(s);
  }

  /** A setup made by hand; its chart is the last two days of public 30m candles (left empty if Binance fails). */
  async manual(dto: DtManualSignal): Promise<DtSignal> {
    const now = new Date();
    let chart: DtCandle[] = [];
    try {
      chart = (await this.market.last(dto.symbol, '30m', CHART_BEFORE, now.getTime())).map((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume]);
    } catch (e) {
      this.logger.warn(`chart for manual ${dto.symbol} skipped: ${msg(e)}`);
    }
    const row: DtSignalEntity = {
      id: newId(),
      runId: null,
      source: 'manual',
      symbol: dto.symbol,
      entry: dto.entry,
      tp: dto.take_profit,
      sl: dto.stop_loss,
      rr: Number(netRR(dto.entry, dto.take_profit, dto.stop_loss, DT_FEE_PCT).toFixed(4)),
      risk: dto.risk,
      confidence: null,
      rationale: dto.rationale,
      analysis: {},
      chart,
      chartCandles: chart.length,
      validFrom: now,
      validTo: new Date(now.getTime() + dto.validHours * HOUR_MS),
      outcome: null,
      filledAt: null,
      exitPrice: null,
      rMultiple: null,
      gradedAt: null,
      createdAt: now,
    };
    await this.signals.insert(row);
    return toSignal(row);
  }

  /**
   * Newest first, keyset-paged (the chart is left out of the list, and of the analysis only a swing setup's plan is
   * kept, as `swing`), each with its latest order; ordering = only those with a limit buy waiting to fill.
   */
  async list(q: DtSignalQuery): Promise<Page<DtSignal>> {
    const qb = this.signals.createQueryBuilder('s').addSelect('s.analysis').orderBy('s.id', 'DESC').take(q.limit + 1);
    if (q.cursor) qb.andWhere('s.id < :cursor', { cursor: q.cursor });
    if (q.filter === 'ordering') qb.andWhere("s.id IN (SELECT o.signalId FROM dt_order o WHERE o.status = 'pending')");
    const rows = await qb.getMany();
    const orders = rows.length
      ? ((await this.db.query(
          'SELECT id, signalId, status, price, sizeUsdt, filledAt, closeReason, error FROM dt_order WHERE signalId IN (?) ORDER BY id DESC',
          [rows.map((r) => r.id)],
        )) as { id: string; signalId: string; status: DtSignalOrder['status']; price: string; sizeUsdt: string; filledAt: Date | null; closeReason: DtSignalOrder['closeReason']; error: string | null }[])
      : [];
    const latest = new Map<string, DtSignalOrder>();
    for (const o of orders) {
      if (latest.has(o.signalId)) continue;
      latest.set(o.signalId, { id: o.id, status: o.status, price: Number(o.price), sizeUsdt: Number(o.sizeUsdt), filled: o.filledAt !== null, closeReason: o.closeReason, error: o.error });
    }
    return page(rows, q.limit, (r) => ({ ...toSignal(r), order: latest.get(r.id) ?? null }));
  }

  /**
   * For the agent, with each signal's analysis (no chart): to_grade = validity over and no result yet, oldest first, so
   * it grades in order and resumes where it stopped; graded and all = newest first.
   */
  async agentList(q: DtAgentSignalQuery, now = new Date()): Promise<Page<DtAgentSignalRow>> {
    const qb = this.signals.createQueryBuilder('s').addSelect('s.analysis').take(q.limit + 1);
    if (q.state === 'to_grade') {
      qb.where('s.outcome IS NULL AND s.validTo <= :now', { now }).orderBy('s.id', 'ASC');
      if (q.cursor) qb.andWhere('s.id > :cursor', { cursor: q.cursor });
    } else {
      qb.orderBy('s.id', 'DESC');
      if (q.state === 'graded') qb.where('s.outcome IS NOT NULL');
      if (q.cursor) qb.andWhere('s.id < :cursor', { cursor: q.cursor });
    }
    return page(await qb.getMany(), q.limit, toAgentSignal);
  }

  async detail(id: string): Promise<DtSignalDetail> {
    return toSignalDetail(await this.detailEntity(id));
  }

  /** The signal an order is placed for: it must exist, still be valid and have no result (a held setup may end early). */
  async forOrder(id: string, now = Date.now()): Promise<DtSignal> {
    const s = await this.signals.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Signal not found.');
    if (s.outcome !== null) throw new ConflictException('This setup has already ended.');
    if (s.validTo.getTime() <= now) throw new ConflictException('This signal has expired: make a new setup.');
    return toSignal(s);
  }

  /** Draws a closed order to its end: public 30m candles after the chart's last one, up to `until`. */
  async extendChart(id: string, until: number): Promise<void> {
    try {
      const s = await this.detailEntity(id);
      const chart = s.chart ?? [];
      const from = chart.length ? chart[chart.length - 1][0] + THIRTY_MIN_MS : s.validFrom.getTime() - CHART_BEFORE * THIRTY_MIN_MS;
      if (from >= until) return;
      const more = (await this.market.range(s.symbol, '30m', from, until + THIRTY_MIN_MS)).map((c): DtCandle => [c.openTime, c.open, c.high, c.low, c.close, c.volume]);
      const next = appendCandles(chart, more);
      await this.signals.update({ id }, { chart: next, chartCandles: next.length });
    } catch (e) {
      this.logger.warn(`chart of signal ${id} not extended: ${msg(e)}`);
    }
  }

  private async detailEntity(id: string): Promise<DtSignalEntity> {
    const s = await this.signals.createQueryBuilder('s').addSelect(['s.analysis', 's.chart']).where('s.id = :id', { id }).getOne();
    if (!s) throw new NotFoundException('Signal not found.');
    return s;
  }
}
