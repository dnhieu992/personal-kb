import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  ApiModel,
  DEFAULT_DT_PARAMS,
  DtJournal,
  DtMemory,
  DtOverview,
  DtParams,
  DtParamsVersion,
  DtPlanner,
  DtRunStatus,
  DtSettingsInput,
} from '@pkb/contracts';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { AiGateway } from '../../platform/ai/ai.gateway';
import { ENV, Env } from '../../platform/config/config';
import { newId } from '../../platform/database/ids';
import { BinanceClient } from './binance.client';
import { journal, JournalRow } from './domain/stats';
import { DtBacktestEntity } from './dt-backtest.entity';
import { toBacktest, toParams, toPlan, toProposal, toRun, toWatchlist } from './dt-mappers';
import { DtMemoryEntity } from './dt-memory.entity';
import { DtParamsEntity } from './dt-params.entity';
import { DtPlanEntity } from './dt-plan.entity';
import { DtProposalEntity } from './dt-proposal.entity';
import { DtRunEntity } from './dt-run.entity';
import { DtSettingEntity } from './dt-setting.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';

export const DEFAULT_MODEL: ApiModel = 'claude-opus-5-5';
const OPEN: DtRunStatus[] = ['queued', 'running'];

export interface ReviewState {
  status: DtRunStatus;
  message: string | null;
  at: string;
}

/** Finance → Day Trading: everything except the jobs (those live in DaytradingRunner). */
@Injectable()
export class DaytradingService {
  constructor(
    private readonly db: DataSource,
    @InjectRepository(DtWatchlistEntity) private readonly watch: Repository<DtWatchlistEntity>,
    @InjectRepository(DtParamsEntity) private readonly params: Repository<DtParamsEntity>,
    @InjectRepository(DtRunEntity) private readonly runs: Repository<DtRunEntity>,
    @InjectRepository(DtPlanEntity) private readonly plans: Repository<DtPlanEntity>,
    @InjectRepository(DtProposalEntity) private readonly proposals: Repository<DtProposalEntity>,
    @InjectRepository(DtBacktestEntity) private readonly backtests: Repository<DtBacktestEntity>,
    @InjectRepository(DtMemoryEntity) private readonly memories: Repository<DtMemoryEntity>,
    @InjectRepository(DtSettingEntity) private readonly settings: Repository<DtSettingEntity>,
    private readonly ai: AiGateway,
    private readonly binance: BinanceClient,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ---- overview ----

  async overview(): Promise<DtOverview> {
    const [watchlist, latestRun, activeParams, model, planner, pendingProposals, review, analyzeBusy, backtestBusy] = await Promise.all([
      this.watchlist(),
      this.runs.findOne({ where: { status: 'done' }, order: { date: 'DESC', createdAt: 'DESC' } }),
      this.activeParams(),
      this.model(),
      this.planner(),
      this.proposals.count({ where: { status: 'pending' } }),
      this.reviewState(),
      this.runs.exist({ where: { status: In(OPEN) } }),
      this.backtests.exist({ where: { status: In(OPEN) } }),
    ]);
    const plans = latestRun ? await this.plans.find({ where: { runId: latestRun.id }, order: { verdict: 'ASC', symbol: 'ASC' } }) : [];
    return {
      watchlist,
      latestRun: latestRun ? toRun(latestRun) : null,
      plans: plans.map(toPlan),
      pendingProposals,
      activeParams,
      model,
      planner,
      apiKeyConfigured: this.ai.apiKeyConfigured(),
      cronEnabled: this.env.DAYTRADING_CRON,
      busy: { analyze: analyzeBusy, backtest: backtestBusy, review: !!review && OPEN.includes(review.status) },
      lastReview: review,
    };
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

  // ---- runs and plans ----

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

  // ---- params ----

  /** The active params version; the first call creates v1 from the defaults. */
  async activeParams(m: EntityManager = this.db.manager): Promise<DtParamsVersion> {
    const active = await m.findOne(DtParamsEntity, { where: { active: true } });
    if (active) return toParams(active);
    try {
      await m.insert(DtParamsEntity, { version: 1, params: DEFAULT_DT_PARAMS, source: 'default', active: true, createdAt: new Date() });
    } catch {
      // another request created it first
    }
    return toParams((await m.findOne(DtParamsEntity, { where: { active: true } }))!);
  }

  async paramsVersions() {
    await this.activeParams();
    return (await this.params.find({ order: { version: 'DESC' } })).map(toParams);
  }

  /** Adds a new version and makes it the only active one. */
  private async addVersion(m: EntityManager, params: DtParams, source: string): Promise<number> {
    const [{ v }] = await m.query('SELECT COALESCE(MAX(version), 0) AS v FROM dt_params FOR UPDATE');
    const version = Number(v) + 1;
    await m.update(DtParamsEntity, { active: true }, { active: false });
    await m.insert(DtParamsEntity, { version, params, source, active: true, createdAt: new Date() });
    return version;
  }

  async restoreVersion(version: number) {
    return this.db.transaction(async (m) => {
      const row = await m.findOne(DtParamsEntity, { where: { version } });
      if (!row) throw new NotFoundException(`Params v${version} not found.`);
      if (row.active) return toParams(row);
      const v = await this.addVersion(m, row.params, `restore of v${version}`);
      return toParams((await m.findOne(DtParamsEntity, { where: { version: v } }))!);
    });
  }

  // ---- proposals ----

  async listProposals() {
    return (await this.proposals.find({ order: { createdAt: 'DESC' }, take: 100 })).map(toProposal);
  }

  async createProposal(p: Pick<DtProposalEntity, 'kind' | 'summary' | 'baseVersion' | 'after' | 'metrics'>): Promise<string> {
    const id = newId();
    await this.proposals.save(this.proposals.create({ id, ...p, status: 'pending', createdAt: new Date(), decidedAt: null }));
    return id;
  }

  async approve(id: string) {
    return this.db.transaction(async (m) => {
      const p = await m.findOne(DtProposalEntity, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!p) throw new NotFoundException('Proposal not found.');
      if (p.status !== 'pending') throw new ConflictException(`This proposal is already ${p.status}.`);
      if (p.kind === 'lesson') {
        const lesson = (p.after as { lesson: string }).lesson;
        const current = await m.findOne(DtMemoryEntity, { where: {}, order: { createdAt: 'DESC' } });
        const date = new Date().toISOString().slice(0, 10);
        const body = `${current?.body.trimEnd() ?? ''}${current?.body.trim() ? '\n' : ''}- (${date}) ${lesson}`;
        await m.insert(DtMemoryEntity, { id: newId(), body, createdAt: new Date() });
      } else {
        const active = await this.activeParams(m);
        if (active.version !== p.baseVersion) throw new ConflictException('Params changed since this proposal; run the backtest again.');
        await this.addVersion(m, p.after as DtParams, `proposal ${p.id.slice(-8)}`);
      }
      await m.update(DtProposalEntity, { id }, { status: 'approved', decidedAt: new Date() });
      return toProposal({ ...p, status: 'approved', decidedAt: new Date() });
    });
  }

  async reject(id: string) {
    const p = await this.proposals.findOneBy({ id });
    if (!p) throw new NotFoundException('Proposal not found.');
    if (p.status !== 'pending') throw new ConflictException(`This proposal is already ${p.status}.`);
    await this.proposals.update({ id }, { status: 'rejected', decidedAt: new Date() });
    return toProposal({ ...p, status: 'rejected', decidedAt: new Date() });
  }

  // ---- backtests ----

  async listBacktests() {
    return (await this.backtests.find({ order: { createdAt: 'DESC' }, take: 30 })).map(toBacktest);
  }

  // ---- memory ----

  async memory(): Promise<DtMemory> {
    const row = await this.memories.findOne({ where: {}, order: { createdAt: 'DESC' } });
    return { body: row?.body ?? '', updatedAt: row ? row.createdAt.toISOString() : null };
  }

  async saveMemory(body: string): Promise<DtMemory> {
    const createdAt = new Date();
    await this.memories.insert({ id: newId(), body, createdAt });
    return { body, updatedAt: createdAt.toISOString() };
  }

  // ---- settings ----

  async model(): Promise<ApiModel> {
    const row = await this.settings.findOneBy({ key: 'model' });
    const parsed = ApiModel.safeParse(row?.value);
    return parsed.success ? parsed.data : DEFAULT_MODEL;
  }

  /** Who makes the daily plan; Claude unless switched to the rules. */
  async planner(): Promise<DtPlanner> {
    const row = await this.settings.findOneBy({ key: 'planner' });
    const parsed = DtPlanner.safeParse(row?.value);
    return parsed.success ? parsed.data : 'claude';
  }

  async saveSettings(dto: DtSettingsInput) {
    if (dto.model) await this.settings.upsert({ key: 'model', value: dto.model }, ['key']);
    if (dto.planner) await this.settings.upsert({ key: 'planner', value: dto.planner }, ['key']);
    return { model: await this.model(), planner: await this.planner() };
  }

  async reviewState(): Promise<ReviewState | null> {
    const row = await this.settings.findOneBy({ key: 'review' });
    if (!row) return null;
    try {
      return JSON.parse(row.value) as ReviewState;
    } catch {
      return null;
    }
  }

  async setReviewState(s: ReviewState) {
    await this.settings.upsert({ key: 'review', value: JSON.stringify(s) }, ['key']);
  }
}

export const journalRow = (p: DtPlanEntity): JournalRow => ({
  symbol: p.symbol,
  setup: p.setup,
  outcome: p.outcome,
  rMultiple: p.rMultiple,
  claudeDecision: p.claudeDecision,
  paramsVersion: p.paramsVersion,
  btcDowntrend: !!p.btcDowntrend,
  risk: p.risk ?? null,
});
