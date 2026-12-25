import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DtBacktestReport } from '@pkb/contracts';
import { BacktestsService } from '../../src/isolated/daytrading/backtests.service';
import { DtBacktestReportEntity } from '../../src/isolated/daytrading/dt-backtest-report.entity';
import { freshDb, IT_URL } from './db';

const at = '2026-01-05T00:00:00.000Z';
const make = (id: string, createdAt: string, totalUsdt = 12.5) =>
  DtBacktestReport.parse({
    id, symbol: 'BTCUSDT', model: 'claude', createdAt, planned: 8,
    summary: {
      budgetUsdt: 1000, buys: 1, closed: 1, wins: 1, open: 0, tp: 1, sold: 0, sl: 0, realisedUsdt: totalUsdt, openUsdt: 0, totalUsdt, holdUsdt: -3, drawdownUsdt: 4, avgWinUsdt: 12.5, avgLossUsdt: null, medianDays: 2,
      investedPct: 20, looks: 9, failedLooks: 0, refused: 0, costUsd: 1, expectedLow: { tests: 0, held: 0 }, random: { runs: 500, beatPct: 60, low: -5, median: 1, high: 9 },
      unseen: { from: at, buys: 1, closed: 1, totalUsdt }, guesses: null,
    },
    segments: [{ from: at, to: '2026-04-05T00:00:00.000Z', buys: 1, closed: 1, wins: 1, realisedUsdt: totalUsdt, openUsdt: 0, totalPct: 1.25, holdPct: -0.3, drawdownPct: 0.4, beatRandomPct: 60 }],
    curve: [{ t: at, claude: 0, hold: 0 }],
    trades: [{ n: 1, segment: 0, boughtAt: at, buyPrice: 90000, sizeUsdt: 100, tp: 95000, sl: null, soldAt: at, sellPrice: 95000, result: 'tp', pnlUsdt: totalUsdt, dipPct: 1, reason: 'vùng đỡ giữ được', exitReason: null }],
  });

describe.skipIf(!IT_URL)('day trading: backtests', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let s: BacktestsService;
  beforeAll(async () => {
    db = await freshDb([DtBacktestReportEntity]);
    s = new BacktestsService(db.ds.getRepository(DtBacktestReportEntity));
  });
  afterAll(async () => db?.drop());

  it('keeps a run whole, lists the newest first, and the same id again replaces it', async () => {
    await s.save(make('btc-one', '2026-12-24T00:00:00.000Z'));
    await s.save(make('btc-two', '2026-12-25T00:00:00.000Z'));
    expect(await s.save(make('btc-one', '2026-12-24T00:00:00.000Z', 20))).toEqual({ id: 'btc-one', trades: 1 });
    expect((await s.list()).map((x) => [x.id, x.totalUsdt, x.to])).toEqual([['btc-two', 12.5, '2026-04-05T00:00:00.000Z'], ['btc-one', 20, '2026-04-05T00:00:00.000Z']]);
    expect(await s.get('btc-one')).toEqual(make('btc-one', '2026-12-24T00:00:00.000Z', 20));
    await expect(s.get('none')).rejects.toThrow('No such backtest');
  });
});
