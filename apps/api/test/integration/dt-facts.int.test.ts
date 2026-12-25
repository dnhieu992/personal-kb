import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BinanceBadRequest } from '../../src/isolated/daytrading/binance.client';
import { DtCoinFactsEntity } from '../../src/isolated/daytrading/dt-coin-facts.entity';
import { FactsService } from '../../src/isolated/daytrading/facts.service';
import { freshDb, IT_URL } from './db';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 25, 3);

describe.skipIf(!IT_URL)('day trading: coin facts', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  beforeAll(async () => {
    db = await freshDb([DtCoinFactsEntity]);
  });
  afterAll(async () => db?.drop());

  it('measures when a coin joined or after a week, keeps the old numbers when Binance fails', async () => {
    let symbols = ['ETHUSDT'];
    let fail = false;
    const asked: string[] = [];
    const binance = {
      range: async (s: string, _i: string, _from: number, to: number) => {
        asked.push(s);
        if (fail) throw new Error('down');
        if (s === 'NOPEUSDT') throw new BinanceBadRequest('no pair');
        return Array.from({ length: 400 }, (_, i) => {
          const close = i % 40 < 32 ? 100 : 75;
          return { openTime: to - (400 - i) * DAY, open: close, high: close * 1.01, low: close * 0.99, close };
        });
      },
    };
    const svc = new FactsService(db.ds.getRepository(DtCoinFactsEntity), { symbols: async () => symbols } as never, binance as never);

    expect(await svc.refresh(NOW)).toBe(true);
    expect(asked).toEqual(['BTCUSDT', 'ETHUSDT']);
    const got = await svc.get(NOW);
    expect(got).toMatchObject({ computedAt: new Date(NOW).toISOString(), group: { coins: 1 }, coins: [{ symbol: 'ETHUSDT', days: 400, firstDay: '2025-11-20' }] });
    expect(got.group!.falls.map((f) => f.drop)).toEqual([10, 20, 30, 40, 50]);
    expect(await svc.refresh(NOW + DAY)).toBe(false);

    // a coin Binance lacks is remembered as such, not asked for every day
    symbols = ['BTCUSDT', 'ETHUSDT', 'NOPEUSDT'];
    expect(await svc.refresh(NOW + DAY)).toBe(true);
    expect((await svc.get(NOW + DAY)).coins.map((c) => c.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(await svc.refresh(NOW + 2 * DAY)).toBe(false);

    fail = true;
    await expect(svc.refresh(NOW + 9 * DAY)).rejects.toThrow('down');
    expect((await svc.get(NOW + 9 * DAY)).computedAt).toBe(new Date(NOW + DAY).toISOString());

    fail = false;
    symbols = ['ETHUSDT'];
    expect(await svc.refresh(NOW + 9 * DAY)).toBe(true);
    expect((await db.ds.query('SELECT symbol FROM dt_coin_facts ORDER BY symbol')) as unknown).toEqual([{ symbol: '*' }, { symbol: 'ETHUSDT' }]);
  });
});
