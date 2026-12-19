import { DEFAULT_DT_PARAMS } from '@pkb/contracts';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiGateway } from '../../src/platform/ai/ai.gateway';
import { newId } from '../../src/platform/database/ids';
import { DaytradingService } from '../../src/isolated/daytrading/daytrading.service';
import { DtBacktestEntity } from '../../src/isolated/daytrading/dt-backtest.entity';
import { DtMemoryEntity } from '../../src/isolated/daytrading/dt-memory.entity';
import { DtParamsEntity } from '../../src/isolated/daytrading/dt-params.entity';
import { DtPlanEntity } from '../../src/isolated/daytrading/dt-plan.entity';
import { DtProposalEntity } from '../../src/isolated/daytrading/dt-proposal.entity';
import { DtRunEntity } from '../../src/isolated/daytrading/dt-run.entity';
import { DtSettingEntity } from '../../src/isolated/daytrading/dt-setting.entity';
import { DtWatchlistEntity } from '../../src/isolated/daytrading/dt-watchlist.entity';
import { freshDb, IT_URL } from './db';

const ENTITIES = [DtWatchlistEntity, DtParamsEntity, DtRunEntity, DtPlanEntity, DtProposalEntity, DtBacktestEntity, DtMemoryEntity, DtSettingEntity];

describe.skipIf(!IT_URL)('day trading on MySQL 8', () => {
  let ds: DataSource;
  let drop: () => Promise<void>;
  let svc: DaytradingService;
  let ai: AiGateway;

  beforeAll(async () => {
    ({ ds, drop } = await freshDb(ENTITIES));
    ai = new AiGateway(ds);
    const binance = { symbolInfo: async (s: string) => (s === 'NOPEUSDT' ? null : { symbol: s, tickSize: 0.01, trading: s !== 'HALTUSDT' }) };
    const r = <T extends object>(e: new () => T) => ds.getRepository(e);
    svc = new DaytradingService(
      ds,
      r(DtWatchlistEntity),
      r(DtParamsEntity),
      r(DtRunEntity),
      r(DtPlanEntity),
      r(DtProposalEntity),
      r(DtBacktestEntity),
      r(DtMemoryEntity),
      r(DtSettingEntity),
      ai,
      binance as never,
      { DAYTRADING_CRON: false } as never,
    );
  });
  afterAll(async () => drop?.());

  it('creates params v1 from the defaults on first use, once', async () => {
    const [a, b] = await Promise.all([svc.activeParams(), svc.activeParams()]);
    expect(a.version).toBe(1);
    expect(b.version).toBe(1);
    expect(a.params).toEqual(DEFAULT_DT_PARAMS);
    expect(await ds.getRepository(DtParamsEntity).count()).toBe(1);
  });

  it('params saved before daily_limit existed read with it switched on', async () => {
    const { dailyMaxAtr: _drop, ...old } = DEFAULT_DT_PARAMS;
    const legacy = { ...old, setups: { pullback: true, breakout_retest: true } };
    await ds.query('UPDATE dt_params SET params = ? WHERE version = 1', [JSON.stringify(legacy)]);
    const a = await svc.activeParams();
    expect(a.params.setups).toEqual({ pullback: true, breakout_retest: true, daily_limit: true });
    expect(a.params.dailyMaxAtr).toBe(3);
    await ds.query('UPDATE dt_params SET params = ? WHERE version = 1', [JSON.stringify(DEFAULT_DT_PARAMS)]);
  });

  it('watchlist: validates against Binance, is idempotent, toggles and removes', async () => {
    await expect(svc.addSymbol('NOPEUSDT')).rejects.toThrow(/no spot pair/);
    await expect(svc.addSymbol('HALTUSDT')).rejects.toThrow(/not trading/);
    await svc.addSymbol('ETHUSDT');
    await svc.addSymbol('ETHUSDT');
    await svc.addSymbol('SOLUSDT');
    await svc.toggleSymbol('SOLUSDT', false);
    expect(await svc.enabledSymbols()).toEqual(['ETHUSDT']);
    await svc.removeSymbol('SOLUSDT');
    await expect(svc.removeSymbol('SOLUSDT')).rejects.toThrow(/not on the watchlist/);
  });

  it('approving a params proposal adds a version; a stale one is refused', async () => {
    const after = { ...DEFAULT_DT_PARAMS, minRR: 2.2 };
    const p1 = await svc.createProposal({ kind: 'params', summary: 'minRR', baseVersion: 1, after, metrics: {} });
    const p2 = await svc.createProposal({ kind: 'params', summary: 'rsi', baseVersion: 1, after: { ...DEFAULT_DT_PARAMS, rsiMin: 45 }, metrics: {} });
    await svc.approve(p1);
    const active = await svc.activeParams();
    expect(active).toMatchObject({ version: 2, params: { minRR: 2.2 } });
    await expect(svc.approve(p2)).rejects.toThrow(/Params changed since this proposal/);
    await expect(svc.approve(p1)).rejects.toThrow(/already approved/);
    expect(await ds.getRepository(DtParamsEntity).count({ where: { active: true } })).toBe(1);
  });

  it('restoring an old version makes a new active copy', async () => {
    const v = await svc.restoreVersion(1);
    expect(v).toMatchObject({ version: 3, source: 'restore of v1', active: true });
    expect(v.params).toEqual(DEFAULT_DT_PARAMS);
  });

  it('approving a lesson appends it to the notebook', async () => {
    await svc.saveMemory('- bài học cũ');
    const id = await svc.createProposal({ kind: 'lesson', summary: 'x', baseVersion: 3, after: { lesson: 'SOL breakout hay thất bại' }, metrics: {} });
    await svc.approve(id);
    const m = await svc.memory();
    expect(m.body).toMatch(/^- bài học cũ\n- \(\d{4}-\d{2}-\d{2}\) SOL breakout hay thất bại$/);
  });

  it('journal counts graded long plans; deleting a run deletes its plans', async () => {
    const runId = newId();
    await ds.getRepository(DtRunEntity).insert({ id: runId, date: '2026-12-01', status: 'done', createdAt: new Date() });
    const plan = (outcome: 'tp' | 'sl' | null, r: number | null, claude: 'keep' | 'skip' | null) => ({
      id: newId(),
      runId,
      symbol: 'ETHUSDT',
      verdict: 'long' as const,
      setup: 'pullback' as const,
      entry: 100.123456789,
      tp: 110,
      sl: 95,
      rr: 1.88,
      reason: 'setup' as const,
      indicators: { close: 101 },
      rationale: 'x',
      claudeDecision: claude,
      paramsVersion: 1,
      btcDowntrend: false,
      validFrom: new Date('2026-12-01T00:00:00Z'),
      validTo: new Date('2026-12-02T00:00:00Z'),
      outcome,
      rMultiple: r,
      gradedAt: outcome ? new Date() : null,
    });
    await ds.getRepository(DtPlanEntity).insert([plan('tp', 1.9, 'keep'), plan('sl', -1.04, 'skip'), plan(null, null, null)]);
    const j = await svc.journal();
    expect(j.overall).toMatchObject({ plans: 2, filled: 2, totalR: 0.86 });
    expect(j.byClaude.keep.totalR).toBe(1.9);
    expect(j.recent[0].entry).toBeCloseTo(100.123456789, 9);
    await ds.getRepository(DtRunEntity).delete({ id: runId });
    expect(await ds.getRepository(DtPlanEntity).count()).toBe(0);
  });

  it('credit: null without top-ups, then top-ups minus API spend (subscription calls do not count)', async () => {
    expect(await ai.creditRemaining()).toBeNull();
    await ds.query('INSERT INTO ai_credit_topup (id, amount_usd, note) VALUES (?, 50, ?)', [newId(), 'Max credit']);
    for (const [billing, cost] of [['api', 1.25], ['api', 0.5], ['subscription', 9]] as const) {
      await ds.query(
        "INSERT INTO ai_call (id, module, purpose, model, duration_ms, status, cost_usd, billing) VALUES (?, 'daytrading', 'x', 'claude-opus-5-5', 1, 'ok', ?, ?)",
        [newId(), cost, billing],
      );
    }
    expect(await ai.creditRemaining()).toBeCloseTo(48.25, 4);
  });

  it('settings: model defaults to Opus 5.5, planner to Claude; each can be changed alone', async () => {
    expect(await svc.model()).toBe('claude-opus-5-5');
    expect(await svc.planner()).toBe('claude');
    expect(await svc.saveSettings({ model: 'claude-sonnet-5-5' })).toEqual({ model: 'claude-sonnet-5-5', planner: 'claude' });
    expect(await svc.saveSettings({ planner: 'rules' })).toEqual({ model: 'claude-sonnet-5-5', planner: 'rules' });
    expect((await svc.overview()).planner).toBe('rules');
    await svc.saveSettings({ planner: 'claude' });
  });
});
