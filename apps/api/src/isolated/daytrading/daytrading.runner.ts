import { ConflictException, Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtMetrics, DtParams, DtPlanImport, DtSetup } from '@pkb/contracts';
import { CronJob } from 'cron';
import { In, IsNull, LessThanOrEqual, Not, Repository } from 'typeorm';
import { AiGateway } from '../../platform/ai/ai.gateway';
import { ENV, Env } from '../../platform/config/config';
import { newId } from '../../platform/database/ids';
import { BinanceClient } from './binance.client';
import {
  applyReview,
  filterLessons,
  LESSONS_SCHEMA,
  LESSONS_SYSTEM,
  LessonsOutput,
  lessonsPrompt,
  planText,
  REVIEW_SCHEMA,
  REVIEW_SYSTEM,
  ReviewOutput,
  reviewPrompt,
} from './daytrading.prompts';
import { checkPlans, marketTools, PLAN_SCHEMA, PlanOutput, plannerPrompt, PLANNER_SYSTEM, type CheckedPlan } from './daytrading.planner';
import { DaytradingService, journalRow } from './daytrading.service';
import { backtest, CoinHistory, History, metrics, tune } from './domain/backtest';
import { gradePlan } from './domain/grading';
import { analyze, btcDowntrend } from './domain/rules';
import { journal, journalText } from './domain/stats';
import { decisionTime, utcDateKey } from './domain/time';
import { DAY_MS, Draft, HOUR_MS, Snapshot, WINDOW } from './domain/types';
import { DtBacktestEntity } from './dt-backtest.entity';
import { toBacktest, toRun } from './dt-mappers';
import { DtPlanEntity } from './dt-plan.entity';
import { DtRunEntity } from './dt-run.entity';


/** Warm-up before the first backtest day, so the indicators exist on day one. */
const WARMUP = { d1: 130 * DAY_MS, h4: 25 * DAY_MS, h1: 10 * DAY_MS };

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const INTERRUPTED = 'Interrupted by a server restart; run it again.';

/**
 * The long tasks of Finance → Day Trading (analysis, backtest, lessons). They run in the background of this
 * process, NOT on the shared job queue: they take minutes (the queue runs jobs one after another, so they would
 * hold up note embedding and English jobs), and a queue retry after the 5-minute lock would pay Claude twice.
 * Each records its own result or failure on its row; one left unfinished by a restart is marked failed at boot.
 */
@Injectable()
export class DaytradingRunner implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger('Daytrading');

  constructor(
    private readonly service: DaytradingService,
    private readonly ai: AiGateway,
    private readonly binance: BinanceClient,
    private readonly scheduler: SchedulerRegistry,
    @Inject(ENV) private readonly env: Env,
    @InjectRepository(DtRunEntity) private readonly runs: Repository<DtRunEntity>,
    @InjectRepository(DtPlanEntity) private readonly plans: Repository<DtPlanEntity>,
    @InjectRepository(DtBacktestEntity) private readonly backtests: Repository<DtBacktestEntity>,
  ) {}

  /** Rows a restart left half done: nothing is resumed automatically (a resumed review would pay again). */
  async onApplicationBootstrap() {
    try {
      const open = In(['queued', 'running']);
      await this.runs.update({ status: open }, { status: 'failed', error: INTERRUPTED, finishedAt: new Date() });
      await this.backtests.update({ status: open }, { status: 'failed', error: INTERRUPTED, finishedAt: new Date() });
      const review = await this.service.reviewState();
      if (review && (review.status === 'queued' || review.status === 'running')) await this.service.setReviewState({ ...review, status: 'failed', message: INTERRUPTED });
    } catch (e) {
      this.logger.warn(`could not clean up unfinished day-trading tasks: ${msg(e)}`);
    }
  }

  /** Runs a task in the background; its own code records failures on its row. */
  private background(name: string, task: () => Promise<void>) {
    void task().catch((e) => this.logger.error(`${name} crashed: ${msg(e)}`));
  }

  onModuleInit() {
    if (!this.env.DAYTRADING_CRON) return;
    const job = new CronJob(
      this.env.DAYTRADING_CRON_TIME,
      () => void this.startAnalysis().catch((e) => this.logger.warn(`daily analysis not started: ${msg(e)}`)),
      null,
      false,
      this.env.APP_TZ,
    );
    this.scheduler.addCronJob('daytrading-daily', job);
    job.start();
    this.logger.log(`daily analysis scheduled (${this.env.DAYTRADING_CRON_TIME}, ${this.env.APP_TZ})`);
  }

  // ---- analyze ----

  async startAnalysis() {
    if (await this.runs.exist({ where: { status: In(['queued', 'running']) } })) throw new ConflictException('An analysis is already running.');
    if (!(await this.service.enabledSymbols()).length) throw new ConflictException('Add at least one coin to the watchlist first.');
    if ((await this.service.planner()) === 'claude') {
      if (!this.ai.apiKeyConfigured()) throw new ServiceUnavailableException('Claude planning needs ANTHROPIC_API_KEY on the server. Add it, or switch the planner to Rules.');
      const remaining = await this.ai.creditRemaining();
      if (remaining !== null && remaining <= 0) throw new ConflictException('AI credit is used up. Add a top-up on the AI credit page, or switch the planner to Rules.');
    }
    const run = this.runs.create({
      id: newId(),
      date: utcDateKey(decisionTime(Date.now())),
      status: 'queued',
      paramsVersion: null,
      overview: null,
      btcDowntrend: null,
      model: null,
      costUsd: null,
      error: null,
      createdAt: new Date(),
      finishedAt: null,
    });
    await this.runs.insert(run);
    this.background('analysis', () => this.analyzeRun(run.id));
    return toRun(run);
  }

  async analyzeRun(runId: string): Promise<void> {
    const run = await this.runs.findOneBy({ id: runId });
    if (!run || run.status === 'done' || run.status === 'failed') return;
    await this.runs.update({ id: runId }, { status: 'running' });
    try {
      await this.gradeDue();
      await this.plan(run);
    } catch (e) {
      this.logger.error(`analysis ${runId} failed: ${msg(e)}`);
      await this.runs.update({ id: runId }, { status: 'failed', error: msg(e).slice(0, 2000), finishedAt: new Date() });
    }
  }

  /** Grades every long plan whose 24 hours are over, on 1-minute candles. */
  async gradeDue(): Promise<number> {
    const due = await this.plans.find({ where: { verdict: 'long', gradedAt: IsNull(), validTo: LessThanOrEqual(new Date()) }, take: 200 });
    const fee = (await this.service.activeParams()).params.feePct;
    let graded = 0;
    for (const p of due) {
      try {
        const candles = await this.binance.range(p.symbol, '1m', p.validFrom.getTime(), p.validTo.getTime());
        const g = gradePlan({ entry: p.entry!, tp: p.tp!, sl: p.sl!, validFrom: p.validFrom.getTime(), validTo: p.validTo.getTime() }, candles, fee);
        await this.plans.update(
          { id: p.id },
          { outcome: g.outcome, filledAt: g.filledAt ? new Date(g.filledAt) : null, exitPrice: g.exitPrice, rMultiple: g.r, gradedAt: new Date() },
        );
        graded++;
      } catch (e) {
        this.logger.warn(`grading ${p.symbol} ${p.id} skipped: ${msg(e)}`);
      }
    }
    return graded;
  }

  private async snapshot(symbol: string, at: number): Promise<Snapshot> {
    const info = await this.binance.symbolInfo(symbol);
    if (!info) throw new Error(`unknown symbol ${symbol}`);
    const [d1, h4, h1] = await Promise.all([
      this.binance.last(symbol, '1d', WINDOW.d1, at),
      this.binance.last(symbol, '4h', WINDOW.h4, at),
      this.binance.last(symbol, '1h', WINDOW.h1, at),
    ]);
    const quoteVolume24h = h1.filter((c) => c.openTime >= at - 24 * HOUR_MS).reduce((s, c) => s + c.quoteVolume, 0);
    return { symbol, d1, h4, h1, quoteVolume24h, tickSize: info.tickSize };
  }

  private async plan(run: DtRunEntity) {
    if ((await this.service.planner()) === 'claude') return this.claudePlan(run);
    return this.rulesPlan(run);
  }

  /** Claude reads raw prices through tools and writes one limit buy per coin; the code checks and stores them. */
  private async claudePlan(run: DtRunEntity) {
    const active = await this.service.activeParams();
    const symbols = await this.service.enabledSymbols();
    const fee = active.params.feePct;
    const started = Date.now();
    const recent = await this.plans.find({ where: { setup: 'claude', gradedAt: Not(IsNull()) }, order: { validFrom: 'DESC' }, take: 30 });
    const j = await this.service.journal();
    const res = await this.ai.askApi<unknown>({
      module: 'daytrading',
      purpose: 'daily-plan',
      model: await this.service.model(),
      system: PLANNER_SYSTEM,
      user: plannerPrompt({
        now: started,
        symbols,
        feePct: fee,
        stats: j.overall.plans ? journalText(j) : '',
        recent: recent.map(
          (p) =>
            `- ${p.validFrom.toISOString().slice(0, 10)} ${p.symbol}: entry ${p.entry}, TP ${p.tp}, SL ${p.sl}, confidence ${p.indicators?.confidence ?? '?'}, risk ${p.risk ?? '?'} → ${p.outcome}${p.rMultiple !== null ? ` ${p.rMultiple > 0 ? '+' : ''}${p.rMultiple}R` : ''}`,
        ),
        memory: (await this.service.memory()).body,
      }),
      schema: PLAN_SCHEMA,
      tools: marketTools(this.binance),
      webSearches: 3,
      effort: 'high',
      maxTokens: 16_000,
    });
    await this.storeClaudePlan(run, PlanOutput.parse(res.data), res.model, res.costUsd);
  }

  /**
   * A plan Claude made outside the server (Claude chat / Claude Code on the subscription, same prompt and
   * tools): stored as a run of its own after the same checks, replacing earlier runs of the day.
   */
  async importPlan(dto: DtPlanImport) {
    if (await this.runs.exist({ where: { status: In(['queued', 'running']) } })) throw new ConflictException('An analysis is running; import when it is done.');
    const run = this.runs.create({
      id: newId(),
      date: utcDateKey(decisionTime(Date.now())),
      status: 'running',
      paramsVersion: null,
      overview: null,
      btcDowntrend: null,
      model: null,
      costUsd: null,
      error: null,
      createdAt: new Date(),
      finishedAt: null,
    });
    await this.runs.insert(run);
    try {
      await this.storeClaudePlan(run, dto, dto.model, null);
    } catch (e) {
      await this.runs.update({ id: run.id }, { status: 'failed', error: msg(e).slice(0, 2000), finishedAt: new Date() });
      throw e;
    }
    return toRun((await this.runs.findOneBy({ id: run.id }))!);
  }

  /** Checks Claude's plans against the price now and stores them, valid for 24 hours from now. */
  private async storeClaudePlan(run: DtRunEntity, output: PlanOutput, model: string, costUsd: number | null) {
    const active = await this.service.activeParams();
    const symbols = await this.service.enabledSymbols();
    const fee = active.params.feePct;
    const at = Date.now();
    const quotes = new Map<string, { price: number; tickSize: number }>();
    for (const s of symbols) {
      try {
        const [t, info] = await Promise.all([this.binance.ticker24h(s), this.binance.symbolInfo(s)]);
        if (info) quotes.set(s, { price: t.last, tickSize: info.tickSize });
      } catch (e) {
        this.logger.warn(`${s}: no price to check the plan (${msg(e)})`);
      }
    }
    const [btcD1, btcH4] = await Promise.all([this.binance.last('BTCUSDT', '1d', WINDOW.d1, at), this.binance.last('BTCUSDT', '4h', WINDOW.h4, at)]);
    const btcDown = btcDowntrend({ d1: btcD1, h4: btcH4 }, at);
    const checked = checkPlans(output, symbols, quotes, fee);
    await this.store(run, checked, { at, paramsVersion: active.version, btcDown, overview: output.overview, model, costUsd, error: null });
  }

  /** Stores a run's plans (replacing earlier runs of the same day) and closes the run. */
  private async store(
    run: DtRunEntity,
    plans: (CheckedPlan & { claudeDecision?: 'keep' | 'skip' | null })[],
    r: { at: number; paramsVersion: number; btcDown: boolean; overview: string; model: string | null; costUsd: number | null; error: string | null },
  ) {
    await this.runs.manager.transaction(async (m) => {
      await m.delete(DtPlanEntity, { runId: run.id });
      const rows = plans.map(({ draft: d, rationale, claudeDecision }) =>
        m.create(DtPlanEntity, {
          id: newId(),
          runId: run.id,
          symbol: d.symbol,
          verdict: d.verdict,
          setup: d.setup,
          entry: d.entry,
          tp: d.tp,
          sl: d.sl,
          rr: d.rr,
          reason: d.reason,
          indicators: d.indicators,
          rationale,
          claudeDecision: claudeDecision ?? null,
          risk: d.risk ?? null,
          paramsVersion: r.paramsVersion,
          btcDowntrend: r.btcDown,
          validFrom: new Date(r.at),
          validTo: new Date(r.at + DAY_MS),
          outcome: null,
          filledAt: null,
          exitPrice: null,
          rMultiple: null,
          gradedAt: null,
        }),
      );
      if (rows.length) await m.insert(DtPlanEntity, rows);
      await m.update(
        DtRunEntity,
        { id: run.id },
        { status: 'done', paramsVersion: r.paramsVersion, btcDowntrend: r.btcDown, overview: r.overview, model: r.model, costUsd: r.costUsd, error: r.error, finishedAt: new Date() },
      );
      // a new run of the same day replaces the earlier ones (their plans go with them)
      await m.query('DELETE FROM dt_run WHERE date = ? AND id <> ? AND status IN (?, ?)', [run.date, run.id, 'done', 'failed']);
    });
  }

  /** The indicator rules (planner = rules), with Claude's keep / skip review when there is a key. */
  private async rulesPlan(run: DtRunEntity) {
    const at = Date.parse(`${run.date}T00:00:00Z`);
    const active = await this.service.activeParams();
    const symbols = await this.service.enabledSymbols();
    const [btcD1, btcH4] = await Promise.all([this.binance.last('BTCUSDT', '1d', WINDOW.d1, at), this.binance.last('BTCUSDT', '4h', WINDOW.h4, at)]);
    const btcDown = btcDowntrend({ d1: btcD1, h4: btcH4 }, at);

    const drafts: Draft[] = [];
    for (const symbol of symbols) {
      try {
        drafts.push(analyze(await this.snapshot(symbol, at), btcDown, active.params, at));
      } catch (e) {
        this.logger.warn(`${symbol}: no data (${msg(e)})`);
        drafts.push({ symbol, verdict: 'no_trade', setup: null, entry: null, tp: null, sl: null, rr: null, reason: 'no_data', indicators: {} });
      }
    }

    const review = await this.review(run.date, btcDown, drafts);
    const decisions = review.output ? applyReview(drafts, review.output) : new Map<string, { decision: 'keep' | 'skip'; rationale: string }>();

    await this.store(
      run,
      drafts.map((d) => {
        const c = decisions.get(d.symbol);
        return { draft: d, rationale: c?.rationale || planText(d), claudeDecision: c?.decision ?? null };
      }),
      { at, paramsVersion: active.version, btcDown, overview: review.overview, model: review.model, costUsd: review.costUsd, error: review.error },
    );
  }

  /** Claude reviews the long candidates (keep / skip). Code-only when there is no key, no credit, or nothing to review. */
  private async review(
    date: string,
    btcDown: boolean,
    drafts: Draft[],
  ): Promise<{ output: ReviewOutput | null; overview: string; model: string | null; costUsd: number | null; error: string | null }> {
    const longs = drafts.filter((d) => d.verdict === 'long').length;
    const daily = drafts.filter((d) => d.setup === 'daily_limit').length;
    const candidates = longs - daily;
    const codeOnly = (why: string, error: string | null = null) => ({
      output: null,
      overview:
        `${btcDown ? 'BTC đang giảm: không có setup đạt chuẩn, chỉ lệnh hằng ngày (rủi ro cao hơn). ' : ''}` +
        `${longs} lệnh chờ mua / ${drafts.length} coin${daily ? ` (${daily} lệnh hằng ngày)` : ''}. ${why}`,
      model: null,
      costUsd: null,
      error,
    });
    if (!candidates) return codeOnly(daily ? 'Lệnh hằng ngày chỉ theo bộ quy tắc, không cần Claude duyệt.' : 'Không có ứng viên nên không cần Claude duyệt.');
    if (!this.ai.apiKeyConfigured()) return codeOnly('Chưa có ANTHROPIC_API_KEY trên server: chỉ dùng bộ quy tắc.');
    const remaining = await this.ai.creditRemaining();
    if (remaining !== null && remaining <= 0) return codeOnly('Đã hết AI credit: chỉ dùng bộ quy tắc.');

    const model = await this.service.model();
    try {
      const j = await this.service.journal();
      const res = await this.ai.askApi<unknown>({
        module: 'daytrading',
        purpose: 'daily-review',
        model,
        system: REVIEW_SYSTEM,
        user: reviewPrompt({ date, btcDowntrend: btcDown, drafts, stats: j.overall.plans ? journalText(j) : '', memory: (await this.service.memory()).body }),
        schema: REVIEW_SCHEMA,
        webSearches: 3,
        effort: 'medium',
        maxTokens: 16_000,
      });
      const output = ReviewOutput.parse(res.data);
      return { output, overview: output.overview, model: res.model, costUsd: res.costUsd, error: null };
    } catch (e) {
      this.logger.warn(`review failed, keeping code-only plans: ${msg(e)}`);
      return codeOnly('Claude duyệt bị lỗi: giữ nguyên kết quả của bộ quy tắc.', `Claude review failed: ${msg(e)}`.slice(0, 2000));
    }
  }

  // ---- backtest ----

  async startBacktest(days: number) {
    if (await this.backtests.exist({ where: { status: In(['queued', 'running']) } })) throw new ConflictException('A backtest is already running.');
    const symbols = await this.service.enabledSymbols();
    if (!symbols.length) throw new ConflictException('Add at least one coin to the watchlist first.');
    const active = await this.service.activeParams();
    const row = this.backtests.create({
      id: newId(),
      status: 'queued',
      days,
      symbols,
      paramsVersion: active.version,
      result: null,
      proposalId: null,
      error: null,
      createdAt: new Date(),
      finishedAt: null,
    });
    await this.backtests.insert(row);
    this.background('backtest', () => this.backtestRun(row.id));
    return toBacktest(row);
  }

  async backtestRun(id: string): Promise<void> {
    const row = await this.backtests.findOneBy({ id });
    if (!row || row.status === 'done' || row.status === 'failed') return;
    await this.backtests.update({ id }, { status: 'running' });
    try {
      const to = decisionTime(Date.now());
      const from = to - row.days * DAY_MS;
      const history = await this.history(row.symbols, from, to);
      const active = await this.service.activeParams();
      const r = backtest(history, active.params, from, to);
      const t = tune(history, active.params, from, to);
      let proposalId: string | null = null;
      if (t) {
        proposalId = await this.service.createProposal({
          kind: 'params',
          summary: paramsSummary(active.params, t.best.params, t.changed, t.current.validation, t.best.validation),
          baseVersion: active.version,
          after: t.best.params,
          metrics: { split: new Date(t.split).toISOString(), current: t.current, best: { train: t.best.train, validation: t.best.validation }, changed: t.changed },
        });
      }
      await this.backtests.update(
        { id },
        { status: 'done', result: { overall: r.overall, bySymbol: r.bySymbol, bySetup: r.bySetup }, proposalId, finishedAt: new Date() },
      );
    } catch (e) {
      this.logger.error(`backtest ${id} failed: ${msg(e)}`);
      await this.backtests.update({ id }, { status: 'failed', error: msg(e).slice(0, 2000), finishedAt: new Date() });
    }
  }

  private async history(symbols: string[], from: number, to: number): Promise<History> {
    const coins: Record<string, CoinHistory> = {};
    for (const s of symbols) {
      const info = await this.binance.symbolInfo(s);
      if (!info) continue;
      coins[s] = {
        d1: await this.binance.range(s, '1d', from - WARMUP.d1, to),
        h4: await this.binance.range(s, '4h', from - WARMUP.h4, to),
        h1: await this.binance.range(s, '1h', from - WARMUP.h1, to),
        m15: await this.binance.range(s, '15m', from, to),
        tickSize: info.tickSize,
      };
    }
    return {
      btc: { d1: await this.binance.range('BTCUSDT', '1d', from - WARMUP.d1, to), h4: await this.binance.range('BTCUSDT', '4h', from - WARMUP.h4, to) },
      coins,
    };
  }

  // ---- lessons (weekly, manual for now) ----

  async startLessons() {
    if (!this.ai.apiKeyConfigured()) throw new ServiceUnavailableException('ANTHROPIC_API_KEY is not set on the server.');
    const state = await this.service.reviewState();
    if (state && (state.status === 'queued' || state.status === 'running')) throw new ConflictException('Claude is already studying the journal.');
    const at = new Date().toISOString();
    await this.service.setReviewState({ status: 'queued', message: null, at });
    this.background('lessons', () => this.lessonsRun(at));
    return { status: 'queued' as const, at };
  }

  async lessonsRun(at: string): Promise<void> {
    const state = await this.service.reviewState();
    if (!state || state.at !== at || state.status === 'done' || state.status === 'failed') return;
    await this.service.setReviewState({ ...state, status: 'running' });
    try {
      const graded = await this.plans.find({ where: { verdict: 'long', gradedAt: Not(IsNull()) }, order: { validFrom: 'ASC', symbol: 'ASC' } });
      const rows = graded.map(journalRow);
      const j = journal(rows);
      const bySymbolSetup: Record<string, DtMetrics> = {};
      for (const r of rows) {
        const key = `${r.symbol} ${r.setup}`;
        if (!bySymbolSetup[key]) bySymbolSetup[key] = metrics(rows.filter((x) => `${x.symbol} ${x.setup}` === key).map((x) => ({ outcome: x.outcome ?? 'not_filled', r: x.rMultiple })));
      }
      if (j.overall.filled < 20) {
        await this.service.setReviewState({ status: 'done', message: `Mới có ${j.overall.filled} lệnh khớp; cần ít nhất 20 để rút bài học.`, at });
        return;
      }
      const res = await this.ai.askApi<unknown>({
        module: 'daytrading',
        purpose: 'weekly-lessons',
        model: await this.service.model(),
        system: LESSONS_SYSTEM,
        user: lessonsPrompt(journalText(j), bySymbolSetup, (await this.service.memory()).body),
        schema: LESSONS_SCHEMA,
        effort: 'medium',
        maxTokens: 16_000,
      });
      const groups = groupFilled(j);
      const out = filterLessons(
        LessonsOutput.parse(res.data),
        (g) => groups[g] ?? null,
        (symbol, setup) => bySymbolSetup[`${symbol} ${setup}`]?.filled ?? 0,
      );
      const active = await this.service.activeParams();
      for (const l of out.lessons) {
        await this.service.createProposal({ kind: 'lesson', summary: l.text, baseVersion: active.version, after: { lesson: l.text }, metrics: { group: l.group, filled: groups[l.group] } });
      }
      for (const d of out.disable) {
        const symbol = d.symbol.toUpperCase();
        const after = withDisabled(active.params, symbol, d.setup);
        if (!after) continue;
        await this.service.createProposal({
          kind: 'disable_setup',
          summary: `Tắt ${d.setup} cho ${symbol}: ${d.reason}`,
          baseVersion: active.version,
          after,
          metrics: bySymbolSetup[`${symbol} ${d.setup}`] ?? null,
        });
      }
      const n = out.lessons.length + out.disable.length;
      await this.service.setReviewState({ status: 'done', message: n ? `${n} đề xuất mới (chi phí $${res.costUsd.toFixed(4)}).` : `Chưa có bài học đủ dữ liệu (chi phí $${res.costUsd.toFixed(4)}).`, at });
    } catch (e) {
      this.logger.error(`lessons failed: ${msg(e)}`);
      await this.service.setReviewState({ status: 'failed', message: msg(e).slice(0, 500), at });
    }
  }
}

/** Filled trades per journal group, keyed the way `journalText` labels them. */
function groupFilled(j: ReturnType<typeof journal>): Record<string, number> {
  const out: Record<string, number> = { ALL: j.overall.filled, 'Claude kept': j.byClaude.keep.filled, 'Claude skipped': j.byClaude.skip.filled, 'no Claude review': j.byClaude.none.filled };
  for (const [k, v] of Object.entries(j.bySymbol)) out[`coin ${k}`] = v.filled;
  for (const [k, v] of Object.entries(j.bySetup)) out[`setup ${k}`] = v.filled;
  for (const [k, v] of Object.entries(j.byParamsVersion)) out[`params v${k}`] = v.filled;
  return out;
}

export function withDisabled(p: DtParams, symbol: string, setup: DtSetup): DtParams | null {
  const current = p.disabled[symbol] ?? [];
  if (current.includes(setup)) return null;
  return { ...p, disabled: { ...p.disabled, [symbol]: [...current, setup] } };
}

export function paramsSummary(before: DtParams, after: DtParams, changed: (keyof DtParams)[], cur: DtMetrics, best: DtMetrics): string {
  const fmt = (k: keyof DtParams, p: DtParams) =>
    k === 'setups' ? Object.entries(p.setups).filter(([, on]) => on).map(([s]) => s).join('+') || 'none' : String(p[k]);
  const diff = changed.map((k) => `${k}: ${fmt(k, before)} → ${fmt(k, after)}`).join(', ');
  return `${diff}. Trên 30% dữ liệu kiểm tra: kỳ vọng ${cur.expectancyR}R → ${best.expectancyR}R/lệnh, ${best.filled} lệnh khớp, win ${(best.winRate * 100).toFixed(0)}%.`;
}
