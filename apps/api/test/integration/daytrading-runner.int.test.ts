import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../src/platform/database/ids';
import { DaytradingRunner } from '../../src/isolated/daytrading/daytrading.runner';
import { DaytradingService } from '../../src/isolated/daytrading/daytrading.service';
import { AT, breakoutH1, downtrendHigherTf, pullbackH1, uptrendHigherTf } from '../../src/isolated/daytrading/domain/test-candles';
import type { Candle } from '../../src/isolated/daytrading/domain/types';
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

// The rule fixtures decide at AT (08:00); a run decides at 00:00 UTC of its date, so shift them onto 2026-01-10.
const DATE = '2026-01-10';
const MIDNIGHT = Date.parse(`${DATE}T00:00:00Z`);
const shift = (cs: Candle[]) => cs.map((c) => ({ ...c, openTime: c.openTime + MIDNIGHT - AT, closeTime: c.closeTime + MIDNIGHT - AT }));

/** ETHUSDT has a pullback setup, SOLUSDT a breakout, ADAUSDT is in a downtrend; BTC is up. */
function fakeBinance(rangeCandles: Candle[] = []) {
  const up = uptrendHigherTf();
  const down = downtrendHigherTf();
  const tf = (s: string) => (s === 'ADAUSDT' ? down : up);
  return {
    symbolInfo: async (s: string) => ({ symbol: s, tickSize: 0.01, trading: true }),
    last: async (s: string, interval: string) => {
      if (interval === '1d') return shift(tf(s).d1);
      if (interval === '4h') return shift(tf(s).h4);
      return shift(s === 'SOLUSDT' ? breakoutH1() : pullbackH1()).map((c) => ({ ...c, quoteVolume: 5e6 }));
    },
    range: async () => rangeCandles,
    ticker24h: async (s: string) => ({ symbol: s, last: s === 'ETHUSDT' ? 100 : 50, changePct: 0, high: 0, low: 0, quoteVolume: 0, bid: 0, ask: 0 }),
  };
}

describe.skipIf(!IT_URL)('day trading runner on MySQL 8', () => {
  let ds: DataSource;
  let drop: () => Promise<void>;
  let review: { decisions: { symbol: string; decision: 'keep' | 'skip'; rationale: string }[] } | null;
  let calls: number;
  let planAnswer: unknown = null;
  let lastAsk: any = null;

  const make = (binance = fakeBinance()) => {
    const ai = {
      apiKeyConfigured: () => review !== null || planAnswer !== null,
      creditRemaining: async () => null,
      askApi: async (o: any) => {
        calls++;
        lastAsk = o;
        if (o.purpose === 'daily-plan') return { data: planAnswer, text: '', model: 'claude-opus-5-5', usage: {}, costUsd: 0.31 };
        return { data: { overview: 'Thị trường tích cực.', decisions: review!.decisions }, text: '', model: 'claude-opus-5-5', usage: {}, costUsd: 0.0421 };
      },
    };
    const r = <T extends object>(e: new () => T) => ds.getRepository(e);
    const env = { DAYTRADING_CRON: false, APP_TZ: 'Asia/Ho_Chi_Minh' } as never;
    const svc = new DaytradingService(ds, r(DtWatchlistEntity), r(DtParamsEntity), r(DtRunEntity), r(DtPlanEntity), r(DtProposalEntity), r(DtBacktestEntity), r(DtMemoryEntity), r(DtSettingEntity), ai as never, binance as never, env);
    return { svc, runner: new DaytradingRunner(svc, ai as never, binance as never, {} as never, env, r(DtRunEntity), r(DtPlanEntity), r(DtBacktestEntity)) };
  };
  const newRun = async (status: 'queued' | 'done' = 'queued') => {
    const id = newId();
    await ds.getRepository(DtRunEntity).insert({ id, date: DATE, status, createdAt: new Date() });
    return id;
  };

  beforeAll(async () => {
    ({ ds, drop } = await freshDb(ENTITIES));
    for (const s of ['ETHUSDT', 'SOLUSDT', 'ADAUSDT']) await ds.getRepository(DtWatchlistEntity).insert({ symbol: s, enabled: true, addedAt: new Date() });
  });
  beforeEach(async () => {
    review = null;
    planAnswer = null;
    calls = 0;
    // the rule tests below run with planner = rules; the Claude planner has its own tests
    await make().svc.saveSettings({ planner: 'rules' });
  });
  afterAll(async () => drop?.());

  it('without an API key: plans from the rules alone, valid for the UTC day', async () => {
    const { runner } = make();
    const id = await newRun();
    await runner.analyzeRun(id);
    const run = await ds.getRepository(DtRunEntity).findOneByOrFail({ id });
    expect(run).toMatchObject({ status: 'done', model: null, error: null, paramsVersion: 1 });
    expect(run.overview).toMatch(/Chưa có ANTHROPIC_API_KEY/);
    expect(run.overview).toMatch(/3 lệnh chờ mua \/ 3 coin \(1 lệnh hằng ngày\)/);
    const plans = await ds.getRepository(DtPlanEntity).find({ where: { runId: id }, order: { symbol: 'ASC' } });
    expect(plans.map((p) => [p.symbol, p.verdict, p.setup === 'daily_limit' ? 'daily_limit' : 'strict', p.reason])).toEqual([
      ['ADAUSDT', 'long', 'daily_limit', 'trend'],
      ['ETHUSDT', 'long', 'strict', 'setup'],
      ['SOLUSDT', 'long', 'strict', 'setup'],
    ]);
    expect(plans[0].rationale).toMatch(/^Lệnh hằng ngày/);
    const eth = plans[1];
    expect(eth.claudeDecision).toBeNull();
    expect(eth.validFrom.toISOString()).toBe('2026-01-10T00:00:00.000Z');
    expect(eth.validTo.toISOString()).toBe('2026-01-11T00:00:00.000Z');
    expect(calls).toBe(0);
  });

  it('with a key: Claude keeps or skips, a new run replaces the earlier one of the same day, a finished run is not redone', async () => {
    review = { decisions: [{ symbol: 'SOLUSDT', decision: 'skip', rationale: 'Có tin xấu.' }] };
    const { runner } = make();
    const old = (await ds.getRepository(DtRunEntity).findOneByOrFail({ date: DATE })).id;
    const id = await newRun();
    await runner.analyzeRun(id);
    const run = await ds.getRepository(DtRunEntity).findOneByOrFail({ id });
    expect(run).toMatchObject({ status: 'done', overview: 'Thị trường tích cực.', model: 'claude-opus-5-5', costUsd: 0.0421 });
    const plans = await ds.getRepository(DtPlanEntity).find({ where: { runId: id }, order: { symbol: 'ASC' } });
    expect(plans.find((p) => p.symbol === 'SOLUSDT')).toMatchObject({ claudeDecision: 'skip', rationale: 'Có tin xấu.' });
    expect(plans.find((p) => p.symbol === 'ETHUSDT')?.claudeDecision).toBeNull();
    expect(plans.find((p) => p.symbol === 'ADAUSDT')).toMatchObject({ setup: 'daily_limit', claudeDecision: null });
    expect(await ds.getRepository(DtRunEntity).existsBy({ id: old })).toBe(false);
    await runner.analyzeRun(id);
    expect(calls).toBe(1);
  });

  it('grades a finished long plan on 1-minute candles', async () => {
    const runId = await newRun('done');
    const planId = newId();
    await ds.getRepository(DtPlanEntity).insert({
      id: planId, runId, symbol: 'ETHUSDT', verdict: 'long', setup: 'pullback', entry: 100, tp: 110, sl: 95, rr: 1.88, reason: 'setup',
      indicators: {}, rationale: 'x', claudeDecision: null, paramsVersion: 1, btcDowntrend: false,
      validFrom: new Date('2026-01-01T00:00:00Z'), validTo: new Date('2026-01-02T00:00:00Z'),
    });
    await ds.query('DELETE FROM dt_plan WHERE id <> ?', [planId]);
    const t = Date.parse('2026-01-01T01:00:00Z');
    const m1 = (i: number, low: number, high: number): Candle => ({ openTime: t + i * 60_000, open: 101, high, low, close: 101, volume: 1, quoteVolume: 1, closeTime: t + (i + 1) * 60_000 - 1 });
    const { runner } = make(fakeBinance([m1(0, 99.5, 101), m1(1, 100.5, 111)]));
    expect(await runner.gradeDue()).toBe(1);
    const p = await ds.getRepository(DtPlanEntity).findOneByOrFail({ id: planId });
    expect(p.outcome).toBe('tp');
    expect(p.rMultiple).toBeCloseTo(1.8845, 3);
    expect(await runner.gradeDue()).toBe(0);
  });

  it('marks tasks a restart left unfinished as failed instead of resuming them', async () => {
    const { runner, svc } = make();
    const id = await newRun('queued');
    await ds.getRepository(DtRunEntity).update({ id }, { status: 'running' });
    await svc.setReviewState({ status: 'running', message: null, at: new Date().toISOString() });
    await runner.onApplicationBootstrap();
    expect(await ds.getRepository(DtRunEntity).findOneByOrFail({ id })).toMatchObject({ status: 'failed', error: expect.stringMatching(/restart/) });
    expect((await svc.reviewState())?.status).toBe('failed');
  });

  it('planner = claude: refused without a key; with one, Claude plans from tools and the code checks each plan', async () => {
    const { runner, svc } = make();
    await svc.saveSettings({ planner: 'claude' });
    await expect(runner.startAnalysis()).rejects.toThrow(/ANTHROPIC_API_KEY/);

    planAnswer = {
      overview: 'BTC đi ngang.',
      plans: [
        { symbol: 'ETHUSDT', entry: 97.123, take_profit: 103.456, stop_loss: 95.009, confidence: 'high', risk: 'medium', rationale: 'Hỗ trợ 97 giữ ba lần.' },
        { symbol: 'SOLUSDT', entry: 60, take_profit: 70, stop_loss: 55, confidence: 'low', risk: 'high_risk', rationale: 'Entry trên giá.' },
      ],
    };
    const before = Date.now();
    const id = await newRun();
    await runner.analyzeRun(id);
    expect(await ds.getRepository(DtRunEntity).findOneByOrFail({ id })).toMatchObject({ status: 'done', overview: 'BTC đi ngang.', model: 'claude-opus-5-5', costUsd: 0.31, error: null });
    expect(lastAsk).toMatchObject({ purpose: 'daily-plan', effort: 'high' });
    expect(lastAsk.tools.map((t: { name: string }) => t.name)).toEqual(['get_candles', 'get_ticker', 'get_order_book']);
    for (const c of ['ADAUSDT', 'ETHUSDT', 'SOLUSDT']) expect(lastAsk.user).toMatch(new RegExp(`Watchlist: .*${c}`));
    expect(await lastAsk.tools[0].run({ symbol: 'ETHUSDT', interval: '1d', limit: 50 })).toContain('ETHUSDT 1d');

    const plans = await ds.getRepository(DtPlanEntity).find({ where: { runId: id }, order: { symbol: 'ASC' } });
    expect(plans.map((p) => [p.symbol, p.verdict, p.setup, p.reason])).toEqual([
      ['ADAUSDT', 'no_trade', null, 'invalid'],
      ['ETHUSDT', 'long', 'claude', 'setup'],
      ['SOLUSDT', 'no_trade', null, 'invalid'],
    ]);
    const eth = plans[1];
    expect([eth.entry, eth.tp, eth.sl]).toEqual([97.12, 103.45, 95]);
    expect(eth.rationale).toBe('Hỗ trợ 97 giữ ba lần.');
    expect(eth.indicators).toMatchObject({ price: 100, confidence: 3 });
    expect(eth.risk).toBe('medium');
    expect(plans[0].risk).toBeNull();
    expect(eth.validFrom.getTime()).toBeGreaterThanOrEqual(before);
    expect(eth.validTo.getTime() - eth.validFrom.getTime()).toBe(24 * 3_600_000);
    expect(plans[2].rationale).toMatch(/cao hơn giá hiện tại/);
    await ds.getRepository(DtRunEntity).delete({ id });
  });

  it('imports a plan Claude made outside the server: same checks, no key needed, replaces the day', async () => {
    const { runner } = make();
    const run = await runner.importPlan({
      overview: 'Phân tích qua Claude Code.',
      model: 'claude-opus-5-5 via Claude Code',
      plans: [{ symbol: 'ethusdt', entry: 98.004, take_profit: 104, stop_loss: 96, confidence: 'medium', risk: 'safe', rationale: 'Retest vùng 98.' }],
    });
    expect(run).toMatchObject({ status: 'done', overview: 'Phân tích qua Claude Code.', model: 'claude-opus-5-5 via Claude Code', costUsd: null });
    const plans = await ds.getRepository(DtPlanEntity).find({ where: { runId: run.id }, order: { symbol: 'ASC' } });
    expect(plans.map((p) => [p.symbol, p.verdict, p.setup, p.entry, p.risk])).toEqual([
      ['ADAUSDT', 'no_trade', null, null, null],
      ['ETHUSDT', 'long', 'claude', 98, 'safe'],
      ['SOLUSDT', 'no_trade', null, null, null],
    ]);
    expect(calls).toBe(0);
    await ds.getRepository(DtRunEntity).delete({ id: run.id });
  });

  it('refuses a second analysis while one is open', async () => {
    const { runner } = make();
    const id = await newRun('queued');
    await expect(runner.startAnalysis()).rejects.toThrow(/already running/);
    await ds.getRepository(DtRunEntity).delete({ id });
  });
});
