import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DT_ENTRY_ABOVE_TOLERANCE_PCT,
  DT_ENTRY_MAX_GAP_PCT,
  DT_FEE_PCT,
  type DtAgentContext,
  type DtAgentPlans,
  type DtJournal,
  type DtLessonInput,
  type DtMemory,
  type DtOverview,
  type DtRequestDone,
} from '@pkb/contracts';
import { DataSource, In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { BinanceClient } from './binance.client';
import { checkPlans, type CheckedPlan } from './domain/check-plans';
import { confidenceLabel, journal, journalText, type JournalRow } from './domain/stats';
import { decisionTime, utcDateKey } from './domain/time';
import { DAY_MS } from './domain/types';
import { toPlan, toProposal, toRequest, toRun, toWatchlist } from './dt-mappers';
import { DtMemoryEntity } from './dt-memory.entity';
import { DtPlanEntity } from './dt-plan.entity';
import { DtProposalEntity } from './dt-proposal.entity';
import { DtRequestEntity } from './dt-request.entity';
import { DtRunEntity } from './dt-run.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';

/** A claimed "analyse now" request no agent finished within this time may be claimed again. */
export const CLAIM_TIMEOUT_MS = 60 * 60_000;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Finance → Day Trading: the place that manages everything (watchlist, plans, journal, notebook, requests).
 * The analysis is the Day Trader agent's (studio-hq): it reads `agentContext()` and hands plans in through
 * `submitPlans()`, both over the Agent API. Grading lives in DaytradingGrader.
 */
@Injectable()
export class DaytradingService {
  private readonly logger = new Logger('Daytrading');

  constructor(
    private readonly db: DataSource,
    @InjectRepository(DtWatchlistEntity) private readonly watch: Repository<DtWatchlistEntity>,
    @InjectRepository(DtRunEntity) private readonly runs: Repository<DtRunEntity>,
    @InjectRepository(DtPlanEntity) private readonly plans: Repository<DtPlanEntity>,
    @InjectRepository(DtProposalEntity) private readonly proposals: Repository<DtProposalEntity>,
    @InjectRepository(DtMemoryEntity) private readonly memories: Repository<DtMemoryEntity>,
    @InjectRepository(DtRequestEntity) private readonly requests: Repository<DtRequestEntity>,
    private readonly binance: BinanceClient,
  ) {}

  // ---- overview ----

  async overview(agentSeenAt: string | null): Promise<DtOverview> {
    const [watchlist, latestRun, pendingProposals, lastRequest] = await Promise.all([
      this.watchlist(),
      this.latestRun(),
      this.proposals.count({ where: { status: 'pending' } }),
      this.requests.findOne({ where: {}, order: { createdAt: 'DESC' } }),
    ]);
    const plans = latestRun ? await this.plans.find({ where: { runId: latestRun.id }, order: { verdict: 'ASC', symbol: 'ASC' } }) : [];
    return {
      watchlist,
      latestRun: latestRun ? toRun(latestRun) : null,
      plans: plans.map(toPlan),
      pendingProposals,
      lastRequest: lastRequest ? toRequest(lastRequest) : null,
      agentSeenAt,
    };
  }

  private latestRun() {
    return this.runs.findOne({ where: { status: 'done' }, order: { date: 'DESC', createdAt: 'DESC' } });
  }

  // ---- watchlist ----

  async watchlist() {
    return (await this.watch.find({ order: { addedAt: 'ASC' } })).map(toWatchlist);
  }

  async enabledSymbols(): Promise<string[]> {
    return (await this.watch.find({ where: { enabled: true }, order: { addedAt: 'ASC' } })).map((w) => w.symbol);
  }

  async addSymbol(symbol: string) {
    const existing = await this.watch.findOneBy({ symbol });
    if (existing) return toWatchlist(existing);
    const info = await this.binance.symbolInfo(symbol);
    if (!info) throw new BadRequestException(`Binance has no spot pair ${symbol}.`);
    if (!info.trading) throw new BadRequestException(`${symbol} is not trading on Binance right now.`);
    const row = this.watch.create({ symbol, enabled: true, addedAt: new Date() });
    await this.watch.insert(row);
    return toWatchlist(row);
  }

  async toggleSymbol(symbol: string, enabled: boolean) {
    const row = await this.watch.findOneBy({ symbol });
    if (!row) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    await this.watch.update({ symbol }, { enabled });
    return toWatchlist({ ...row, enabled });
  }

  async removeSymbol(symbol: string) {
    const r = await this.watch.delete({ symbol });
    if (!r.affected) throw new NotFoundException(`${symbol} is not on the watchlist.`);
  }

  // ---- runs, plans, journal ----

  async listRuns(limit = 30) {
    return (await this.runs.find({ order: { date: 'DESC', createdAt: 'DESC' }, take: Math.min(Math.max(limit, 1), 200) })).map(toRun);
  }

  async runPlans(runId: string) {
    if (!(await this.runs.exist({ where: { id: runId } }))) throw new NotFoundException('Run not found.');
    return (await this.plans.find({ where: { runId }, order: { verdict: 'ASC', symbol: 'ASC' } })).map(toPlan);
  }

  async journal(): Promise<DtJournal> {
    const graded = await this.plans.find({ where: { verdict: 'long', outcome: Not(IsNull()) }, order: { validFrom: 'ASC', symbol: 'ASC' } });
    return { ...journal(graded.map(journalRow)), recent: graded.slice(-50).reverse().map(toPlan) };
  }

  // ---- notebook and lessons ----

  async memory(): Promise<DtMemory> {
    const row = await this.memories.findOne({ where: {}, order: { createdAt: 'DESC' } });
    return { body: row?.body ?? '', updatedAt: row ? row.createdAt.toISOString() : null };
  }

  async saveMemory(body: string): Promise<DtMemory> {
    const createdAt = new Date();
    await this.memories.insert({ id: newId(), body, createdAt });
    return { body, updatedAt: createdAt.toISOString() };
  }

  async listProposals() {
    return (await this.proposals.find({ order: { createdAt: 'DESC' }, take: 100 })).map(toProposal);
  }

  /** The agent suggests a lesson; it waits for the user. The same pending text is not suggested twice. */
  async proposeLesson(dto: DtLessonInput) {
    const dup = await this.proposals.findOneBy({ kind: 'lesson', status: 'pending', summary: dto.text });
    if (dup) return toProposal(dup);
    const row = this.proposals.create({
      id: newId(),
      kind: 'lesson',
      summary: dto.text,
      evidence: dto.evidence || null,
      baseVersion: 0,
      after: { lesson: dto.text },
      metrics: {},
      status: 'pending',
      createdAt: new Date(),
      decidedAt: null,
    });
    await this.proposals.insert(row);
    return toProposal(row);
  }

  /** Approving a lesson appends it to the notebook (a new notebook version). Old params proposals cannot be applied any more. */
  async approve(id: string) {
    return this.db.transaction(async (m) => {
      const p = await m.findOne(DtProposalEntity, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!p) throw new NotFoundException('Proposal not found.');
      if (p.status !== 'pending') throw new ConflictException(`This proposal is already ${p.status}.`);
      if (p.kind !== 'lesson') throw new ConflictException('This proposal is from the old indicator planner and cannot be applied; reject it.');
      const current = await m.findOne(DtMemoryEntity, { where: {}, order: { createdAt: 'DESC' } });
      const date = new Date().toISOString().slice(0, 10);
      const body = `${current?.body.trimEnd() ?? ''}${current?.body.trim() ? '\n' : ''}- (${date}) ${p.summary}`;
      await m.insert(DtMemoryEntity, { id: newId(), body, createdAt: new Date() });
      const decidedAt = new Date();
      await m.update(DtProposalEntity, { id }, { status: 'approved', decidedAt });
      return toProposal({ ...p, status: 'approved', decidedAt });
    });
  }

  async reject(id: string) {
    const p = await this.proposals.findOneBy({ id });
    if (!p) throw new NotFoundException('Proposal not found.');
    if (p.status !== 'pending') throw new ConflictException(`This proposal is already ${p.status}.`);
    const decidedAt = new Date();
    await this.proposals.update({ id }, { status: 'rejected', decidedAt });
    return toProposal({ ...p, status: 'rejected', decidedAt });
  }

  // ---- "analyse now" requests ----

  /** From the page. While one is still open, asking again returns it instead of queueing another. */
  async createRequest(note: string) {
    const open = await this.requests.findOne({ where: { status: In(['pending', 'claimed']) }, order: { createdAt: 'DESC' } });
    if (open && !this.stale(open)) return toRequest(open);
    const row = this.requests.create({ id: newId(), note, status: 'pending', message: null, createdAt: new Date(), claimedAt: null, doneAt: null });
    await this.requests.insert(row);
    return toRequest(row);
  }

  async listRequests(limit = 20) {
    return (await this.requests.find({ order: { createdAt: 'DESC' }, take: Math.min(Math.max(limit, 1), 100) })).map(toRequest);
  }

  private stale(r: DtRequestEntity) {
    return r.status === 'claimed' && !!r.claimedAt && Date.now() - r.claimedAt.getTime() > CLAIM_TIMEOUT_MS;
  }

  /** The agent takes a request; only one agent gets it (a claim no one finished within an hour can be taken again). */
  async claimRequest(id: string) {
    const now = new Date();
    const r = await this.db
      .createQueryBuilder()
      .update(DtRequestEntity)
      .set({ status: 'claimed', claimedAt: now })
      .where('id = :id', { id })
      .andWhere("(status = 'pending' OR (status = 'claimed' AND claimedAt < :cutoff))", { cutoff: new Date(now.getTime() - CLAIM_TIMEOUT_MS) })
      .execute();
    if (!r.affected) {
      const row = await this.requests.findOneBy({ id });
      if (!row) throw new NotFoundException('Request not found.');
      throw new ConflictException(`This request is already ${row.status}.`);
    }
    return toRequest((await this.requests.findOneBy({ id }))!);
  }

  async finishRequest(id: string, dto: DtRequestDone) {
    const row = await this.requests.findOneBy({ id });
    if (!row) throw new NotFoundException('Request not found.');
    if (row.status === 'done' || row.status === 'failed') throw new ConflictException(`This request is already ${row.status}.`);
    const done = { status: dto.ok ? ('done' as const) : ('failed' as const), message: dto.message || null, doneAt: new Date() };
    await this.requests.update({ id }, done);
    return toRequest({ ...row, ...done });
  }

  // ---- the agent's side ----

  /** Everything the agent needs for a plan, in one call. */
  async agentContext(): Promise<DtAgentContext> {
    const [symbols, latest, j, recent, memory, requests] = await Promise.all([
      this.enabledSymbols(),
      this.latestRun(),
      this.journal(),
      this.plans.find({ where: { setup: 'claude', gradedAt: Not(IsNull()) }, order: { validFrom: 'DESC' }, take: 30 }),
      this.memory(),
      this.requests.find({ where: [{ status: 'pending' }, { status: 'claimed', claimedAt: LessThan(new Date(Date.now() - CLAIM_TIMEOUT_MS)) }], order: { createdAt: 'ASC' } }),
    ]);
    const { recent: _recent, ...stats } = j;
    const todayPlans = latest ? await this.plans.find({ where: { runId: latest.id }, order: { symbol: 'ASC' } }) : [];
    return {
      now: new Date().toISOString(),
      feePct: DT_FEE_PCT,
      rules: { entryAboveTolerancePct: DT_ENTRY_ABOVE_TOLERANCE_PCT, entryMaxGapPct: DT_ENTRY_MAX_GAP_PCT, validHours: 24 },
      symbols,
      today: latest ? { run: toRun(latest), plans: todayPlans.map(toPlan) } : null,
      journal: stats,
      journalText: stats.overall.plans ? journalText(stats) : '',
      recent: recent.map(recentLine),
      notebook: memory.body,
      requests: requests.map(toRequest),
    };
  }

  /**
   * The agent's plan: checked against the price now (one per watchlist coin; a missing or unsound one is stored as
   * no trade with the reason), valid 24 hours from now, replacing earlier runs of the same UTC day. Closes the
   * request it answers.
   */
  async submitPlans(dto: DtAgentPlans) {
    const symbols = await this.enabledSymbols();
    if (!symbols.length) throw new ConflictException('The watchlist is empty: add a coin first.');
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
    const checked = checkPlans(dto, symbols, quotes, DT_FEE_PCT);
    const run = this.runs.create({
      id: newId(),
      date: utcDateKey(decisionTime(at)),
      status: 'done',
      paramsVersion: null,
      overview: dto.overview,
      btcDowntrend: null,
      model: dto.model,
      costUsd: null,
      error: null,
      createdAt: new Date(at),
      finishedAt: new Date(),
    });
    await this.store(run, checked, at);
    if (dto.requestId) {
      const req = await this.requests.findOneBy({ id: dto.requestId });
      if (req && (req.status === 'pending' || req.status === 'claimed')) {
        const valid = checked.filter((c) => c.draft.verdict === 'long').length;
        await this.requests.update({ id: req.id }, { status: 'done', message: `Đã nộp kế hoạch: ${valid}/${checked.length} lệnh hợp lệ.`, doneAt: new Date() });
      }
    }
    const plans = await this.plans.find({ where: { runId: run.id }, order: { verdict: 'ASC', symbol: 'ASC' } });
    return { run: toRun(run), plans: plans.map(toPlan) };
  }

  /** Stores a run with its plans and deletes the other runs of the same day (their plans go with them). */
  private async store(run: DtRunEntity, plans: CheckedPlan[], at: number) {
    await this.db.transaction(async (m) => {
      await m.insert(DtRunEntity, run);
      const rows = plans.map(({ draft: d, rationale }) =>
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
          claudeDecision: null,
          risk: d.risk ?? null,
          paramsVersion: 0,
          btcDowntrend: false,
          validFrom: new Date(at),
          validTo: new Date(at + DAY_MS),
          outcome: null,
          filledAt: null,
          exitPrice: null,
          rMultiple: null,
          gradedAt: null,
        }),
      );
      if (rows.length) await m.insert(DtPlanEntity, rows);
      await m.query('DELETE FROM dt_run WHERE date = ? AND id <> ?', [run.date, run.id]);
    });
  }
}

export const journalRow = (p: DtPlanEntity): JournalRow => ({
  symbol: p.symbol,
  setup: p.setup,
  outcome: p.outcome,
  rMultiple: p.rMultiple,
  risk: p.risk ?? null,
  confidence: confidenceLabel(p.indicators?.confidence),
});

/** One graded agent plan as a prompt line. */
export const recentLine = (p: DtPlanEntity) =>
  `- ${p.validFrom.toISOString().slice(0, 10)} ${p.symbol}: entry ${p.entry}, TP ${p.tp}, SL ${p.sl}, confidence ${confidenceLabel(p.indicators?.confidence) ?? '?'}, risk ${p.risk ?? '?'} → ${p.outcome}${p.rMultiple !== null ? ` ${p.rMultiple > 0 ? '+' : ''}${p.rMultiple}R` : ''}`;
