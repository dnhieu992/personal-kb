import { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DaytradingGrader } from '../../src/isolated/daytrading/daytrading.grader';
import { CLAIM_TIMEOUT_MS, DaytradingService } from '../../src/isolated/daytrading/daytrading.service';
import type { Candle } from '../../src/isolated/daytrading/domain/types';
import { DtMemoryEntity } from '../../src/isolated/daytrading/dt-memory.entity';
import { DtPlanEntity } from '../../src/isolated/daytrading/dt-plan.entity';
import { DtProposalEntity } from '../../src/isolated/daytrading/dt-proposal.entity';
import { DtRequestEntity } from '../../src/isolated/daytrading/dt-request.entity';
import { DtRunEntity } from '../../src/isolated/daytrading/dt-run.entity';
import { DtWatchlistEntity } from '../../src/isolated/daytrading/dt-watchlist.entity';
import { newId } from '../../src/platform/database/ids';
import { freshDb, IT_URL } from './db';

const ENTITIES = [DtWatchlistEntity, DtRunEntity, DtPlanEntity, DtProposalEntity, DtMemoryEntity, DtRequestEntity];

const PRICE: Record<string, number> = { ETHUSDT: 100, SOLUSDT: 50, ADAUSDT: 0.5 };

function fakeBinance(rangeCandles: Candle[] = []) {
  return {
    symbolInfo: async (s: string) => (s === 'NOPEUSDT' ? null : { symbol: s, tickSize: s === 'ADAUSDT' ? 0.0001 : 0.01, trading: s !== 'HALTUSDT' }),
    ticker24h: async (s: string) => ({ symbol: s, last: PRICE[s] ?? 1, changePct: 0, high: 0, low: 0, quoteVolume: 0, bid: 0, ask: 0 }),
    range: async () => rangeCandles,
  };
}

const plan = (symbol: string, entry: number, take_profit: number, stop_loss: number, risk: 'safe' | 'medium' | 'risk' | 'high_risk' = 'medium') => ({
  symbol,
  entry,
  take_profit,
  stop_loss,
  confidence: 'medium' as const,
  risk,
  rationale: `lý do ${symbol}`,
});

describe.skipIf(!IT_URL)('day trading (agent API side) on MySQL 8', () => {
  let ds: DataSource;
  let drop: () => Promise<void>;
  let svc: DaytradingService;
  const r = <T extends object>(e: new () => T) => ds.getRepository(e);
  const make = (binance = fakeBinance()) =>
    new DaytradingService(ds, r(DtWatchlistEntity), r(DtRunEntity), r(DtPlanEntity), r(DtProposalEntity), r(DtMemoryEntity), r(DtRequestEntity), binance as never);

  beforeAll(async () => {
    ({ ds, drop } = await freshDb(ENTITIES));
    svc = make();
  });
  afterAll(async () => drop?.());
  beforeEach(async () => {
    await ds.query('DELETE FROM dt_run');
    await ds.query('DELETE FROM dt_request');
  });

  it('watchlist: validates against Binance, is idempotent, toggles and removes', async () => {
    await expect(svc.addSymbol('NOPEUSDT')).rejects.toThrow(/no spot pair/);
    await expect(svc.addSymbol('HALTUSDT')).rejects.toThrow(/not trading/);
    await svc.addSymbol('ETHUSDT');
    await svc.addSymbol('ETHUSDT');
    await svc.addSymbol('SOLUSDT');
    await svc.addSymbol('XRPUSDT');
    await svc.toggleSymbol('XRPUSDT', false);
    expect(await svc.enabledSymbols()).toEqual(['ETHUSDT', 'SOLUSDT']);
    await svc.removeSymbol('XRPUSDT');
    await expect(svc.removeSymbol('XRPUSDT')).rejects.toThrow(/not on the watchlist/);
  });

  it('submitted plans are checked per coin, stored with risk, valid 24h, and replace the day; a missing coin is no trade', async () => {
    const before = Date.now();
    const first = await svc.submitPlans({ overview: 'lần 1', model: 'm', plans: [plan('ETHUSDT', 98, 104, 96)] });
    expect(first.plans).toHaveLength(2);
    const res = await svc.submitPlans({
      overview: 'Thị trường hồi.',
      model: 'claude-opus-5-5 via studio-hq',
      plans: [plan('ethusdt', 97.123, 103.456, 95.009, 'safe'), plan('SOLUSDT', 60, 70, 55, 'high_risk'), plan('XRPUSDT', 1, 2, 0.5)],
    });
    const by = Object.fromEntries(res.plans.map((p) => [p.symbol, p]));
    expect(by.ETHUSDT).toMatchObject({ verdict: 'long', setup: 'claude', entry: 97.12, tp: 103.45, sl: 95, risk: 'safe' });
    expect(by.ETHUSDT.indicators).toMatchObject({ price: 100, confidence: 2 });
    expect(by.SOLUSDT).toMatchObject({ verdict: 'no_trade', reason: 'invalid', risk: null });
    expect(by.SOLUSDT.rationale).toMatch(/cao hơn giá hiện tại/);
    expect(Date.parse(by.ETHUSDT.validTo) - Date.parse(by.ETHUSDT.validFrom)).toBe(86_400_000);
    expect(Date.parse(by.ETHUSDT.validFrom)).toBeGreaterThanOrEqual(before);
    expect(await r(DtRunEntity).count()).toBe(1);
    const o = await svc.overview(null);
    expect(o.latestRun).toMatchObject({ overview: 'Thị trường hồi.', model: 'claude-opus-5-5 via studio-hq', status: 'done' });
    expect(o.plans.map((p) => p.symbol).sort()).toEqual(['ETHUSDT', 'SOLUSDT']);
  });

  it('refuses a plan when the watchlist is empty', async () => {
    await ds.query('UPDATE dt_watchlist SET enabled = 0');
    await expect(svc.submitPlans({ overview: 'x', model: 'm', plans: [plan('ETHUSDT', 98, 104, 96)] })).rejects.toThrow(/watchlist is empty/);
    await ds.query('UPDATE dt_watchlist SET enabled = 1');
  });

  it('requests: one open at a time, claimed by one agent only, a stale claim can be taken again, and a plan closes it', async () => {
    const a = await svc.createRequest('xem lại SOL');
    expect(await svc.createRequest('lần nữa')).toMatchObject({ id: a.id });
    expect((await svc.agentContext()).requests.map((x) => x.id)).toEqual([a.id]);
    const claims = await Promise.allSettled([svc.claimRequest(a.id), svc.claimRequest(a.id)]);
    expect(claims.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    expect((await svc.agentContext()).requests).toEqual([]);
    await ds.query('UPDATE dt_request SET claimedAt = ? WHERE id = ?', [new Date(Date.now() - CLAIM_TIMEOUT_MS - 1000), a.id]);
    expect((await svc.agentContext()).requests.map((x) => x.id)).toEqual([a.id]);
    await svc.claimRequest(a.id);
    await svc.submitPlans({ overview: 'x', model: 'm', requestId: a.id, plans: [plan('ETHUSDT', 98, 104, 96)] });
    const done = (await svc.listRequests())[0];
    expect(done).toMatchObject({ id: a.id, status: 'done', message: 'Đã nộp kế hoạch: 1/2 lệnh hợp lệ.' });
    await expect(svc.claimRequest(a.id)).rejects.toThrow(/already done/);
    await expect(svc.finishRequest(a.id, { ok: false, message: '' })).rejects.toThrow(/already done/);
    const b = await svc.createRequest('');
    expect(b.id).not.toBe(a.id);
    await svc.claimRequest(b.id);
    expect(await svc.finishRequest(b.id, { ok: false, message: 'Binance lỗi' })).toMatchObject({ status: 'failed', message: 'Binance lỗi' });
    expect((await svc.overview(null)).lastRequest).toMatchObject({ id: b.id, status: 'failed' });
  });

  it('the context carries the watchlist, today, journal by risk, recent graded plans and the notebook', async () => {
    const res = await svc.submitPlans({ overview: 'x', model: 'm', plans: [plan('ETHUSDT', 98, 104, 96, 'high_risk'), plan('SOLUSDT', 49, 52, 48)] });
    const eth = res.plans.find((p) => p.symbol === 'ETHUSDT')!;
    await ds.query("UPDATE dt_plan SET outcome = 'sl', rMultiple = -1, gradedAt = NOW(3) WHERE id = ?", [eth.id]);
    await svc.saveMemory('- ghi chú');
    const c = await svc.agentContext();
    expect(c).toMatchObject({ feePct: 0.1, symbols: ['ETHUSDT', 'SOLUSDT'], notebook: '- ghi chú', rules: { entryAboveTolerancePct: 0.5, entryMaxGapPct: 30, validHours: 24 } });
    expect(c.today?.plans).toHaveLength(2);
    expect(c.journal.byRisk.high_risk).toMatchObject({ filled: 1, totalR: -1 });
    expect(c.journalText).toMatch(/risk high_risk: plans 1/);
    expect(c.recent).toEqual([expect.stringMatching(/ETHUSDT: entry 98, TP 104, SL 96, confidence medium, risk high_risk → sl -1R$/)]);
  });

  it('a lesson waits for approval (not suggested twice), approving appends it to the notebook; an old params proposal cannot be applied', async () => {
    await svc.saveMemory('- bài học cũ');
    const p = await svc.proposeLesson({ text: 'Lệnh high_risk thua nhiều, nên bỏ.', evidence: 'high_risk: 9 filled, -0.6R' });
    expect(await svc.proposeLesson({ text: 'Lệnh high_risk thua nhiều, nên bỏ.', evidence: '' })).toMatchObject({ id: p.id });
    expect(p).toMatchObject({ kind: 'lesson', status: 'pending', evidence: 'high_risk: 9 filled, -0.6R' });
    await svc.approve(p.id);
    expect((await svc.memory()).body).toMatch(/^- bài học cũ\n- \(\d{4}-\d{2}-\d{2}\) Lệnh high_risk thua nhiều, nên bỏ\.$/);
    await expect(svc.approve(p.id)).rejects.toThrow(/already approved/);
    const old = newId();
    await r(DtProposalEntity).insert({ id: old, kind: 'params', summary: 'minRR', evidence: null, baseVersion: 1, after: {}, metrics: {}, status: 'pending', createdAt: new Date(), decidedAt: null });
    await expect(svc.approve(old)).rejects.toThrow(/old indicator planner/);
    expect(await svc.reject(old)).toMatchObject({ status: 'rejected' });
  });

  it('the grader grades a finished long plan on 1-minute candles, once', async () => {
    const runId = newId();
    await r(DtRunEntity).insert({ id: runId, date: '2026-01-01', status: 'done', createdAt: new Date() });
    const planId = newId();
    await r(DtPlanEntity).insert({
      id: planId, runId, symbol: 'ETHUSDT', verdict: 'long', setup: 'claude', entry: 100, tp: 110, sl: 95, rr: 1.88, reason: 'setup',
      indicators: {}, rationale: 'x', claudeDecision: null, risk: 'medium', paramsVersion: 0, btcDowntrend: false,
      validFrom: new Date('2026-01-01T00:00:00Z'), validTo: new Date('2026-01-02T00:00:00Z'),
    });
    const t = Date.parse('2026-01-01T01:00:00Z');
    const m1 = (i: number, low: number, high: number): Candle => ({ openTime: t + i * 60_000, open: 101, high, low, close: 101, volume: 1, quoteVolume: 1, closeTime: t + (i + 1) * 60_000 - 1 });
    const grader = new DaytradingGrader(fakeBinance([m1(0, 99.5, 101), m1(1, 100.5, 111)]) as never, {} as never, { DAYTRADING_GRADE_CRON: '' } as never, r(DtPlanEntity), r(DtRunEntity));
    expect(await grader.gradeDue()).toBe(1);
    const p = await r(DtPlanEntity).findOneByOrFail({ id: planId });
    expect(p.outcome).toBe('tp');
    expect(p.rMultiple).toBeCloseTo(1.8845, 3);
    expect(await grader.gradeDue()).toBe(0);
    const j = await svc.journal();
    expect(j.byRisk.medium).toMatchObject({ filled: 1 });
  });

  it('closes runs of the old planner left open by a restart', async () => {
    const id = newId();
    await r(DtRunEntity).insert({ id, date: '2026-01-05', status: 'running', createdAt: new Date() });
    const grader = new DaytradingGrader(fakeBinance() as never, {} as never, { DAYTRADING_GRADE_CRON: '' } as never, r(DtPlanEntity), r(DtRunEntity));
    await grader.onApplicationBootstrap();
    expect(await r(DtRunEntity).findOneByOrFail({ id })).toMatchObject({ status: 'failed' });
  });
});
