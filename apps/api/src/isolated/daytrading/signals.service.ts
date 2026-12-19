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
  type DtSignal,
  type DtSignalDetail,
  type DtSignalResult,
  type Page,
} from '@pkb/contracts';
import { DataSource, LessThan, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { BinanceClient } from './binance.client';
import { netRR } from './domain/orders';
import { HOUR_MS, THIRTY_MIN_MS } from './domain/types';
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

  /** One analysis run of the agent and its signals, valid from now. */
  async submit(dto: DtAgentSignals) {
    const now = new Date();
    const runId = newId();
    const rows = dto.signals.map(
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
    await this.db.transaction(async (m) => {
      await m.insert(DtRunEntity, {
        id: runId,
        date: now.toISOString().slice(0, 10),
        status: 'done',
        paramsVersion: null,
        overview: dto.overview,
        btcDowntrend: null,
        model: dto.model,
        costUsd: null,
        error: null,
        createdAt: now,
        finishedAt: now,
      });
      await m.insert(DtSignalEntity, rows);
    });
    return { runId, signals: rows.map(toSignal) };
  }

  /** The agent's grade of a signal, and the candles up to its close; only once its validity is over. */
  async result(id: string, dto: DtSignalResult, now = Date.now()): Promise<DtSignal> {
    const s = await this.detailEntity(id);
    if (s.validTo.getTime() > now) throw new ConflictException(`This signal is valid until ${s.validTo.toISOString()}: grade it after that.`);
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

  /** Newest first, keyset-paged (the chart and analysis are left out of the list). */
  async list(q: DtPageQuery): Promise<Page<DtSignal>> {
    const rows = await this.signals.find({ where: q.cursor ? { id: LessThan(q.cursor) } : {}, order: { id: 'DESC' }, take: q.limit + 1 });
    return page(rows, q.limit, toSignal);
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

  /** The signal an order is placed for: it must exist and still be valid. */
  async forOrder(id: string, now = Date.now()): Promise<DtSignal> {
    const s = await this.signals.findOne({ where: { id } });
    if (!s) throw new NotFoundException('Signal not found.');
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
