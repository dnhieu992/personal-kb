import { BadRequestException, NotFoundException } from '@nestjs/common';
import { newId } from '../../src/platform/database/ids';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DtReviewQuery } from '@pkb/contracts';
import { DtExchangeSellEntity } from '../../src/isolated/daytrading/dt-exchange-sell.entity';
import { DtJournalEntity } from '../../src/isolated/daytrading/dt-journal.entity';
import { DtOrderEntity } from '../../src/isolated/daytrading/dt-order.entity';
import { DtPastTradeEntity } from '../../src/isolated/daytrading/dt-past-trade.entity';
import { DtPositionReviewEntity } from '../../src/isolated/daytrading/dt-position-review.entity';
import { ExchangeError, type ExListedOrder } from '../../src/isolated/daytrading/exchange';
import { OrdersService } from '../../src/isolated/daytrading/orders.service';
import { ReviewsService } from '../../src/isolated/daytrading/reviews.service';
import { freshDb, IT_URL } from './db';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 25);
const START = Date.UTC(2026, 11, 20);
const q = (o: object = {}) => DtReviewQuery.parse(o);

const listed = (id: string, side: 'BUY' | 'SELL', at: number, qty: number, price: number, o: Partial<ExListedOrder> = {}): ExListedOrder => ({
  orderId: id, symbol: 'ETHUSDT', side, status: 'FILLED', type: 'LIMIT', price, executedQty: qty, quoteQty: qty * price, updateTime: at, time: at, clientOrderId: '', origQty: qty, origQuoteQty: 0, ...o,
});

describe.skipIf(!IT_URL)('day trading: reviews of past positions', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let history: ExListedOrder[];
  /** the exchange refuses to read before this moment */
  let oldest: number;
  let reviews: ReviewsService;
  let orders: OrdersService;

  const ex = {
    name: 'bingx',
    recentOrders: async (from: number, to: number) => {
      if (from < oldest) throw new ExchangeError('time range too old', 400, 100400);
      return history.filter((o) => o.status === 'NEW' || (o.updateTime >= from && o.updateTime <= to));
    },
  };

  const buy = async (symbol: string, at: number, o: Partial<DtOrderEntity> = {}) => {
    const row = {
      id: newId(), signalId: null, symbol, source: 'exchange', placedBy: null, status: 'open', testnet: false, price: 100, qty: 1, sizeUsdt: 100, tp: null, sl: null, slLimit: null,
      exchangeOrderId: newId().slice(0, 20), clientOrderId: null, filledAt: new Date(at), filledQty: 1, filledPrice: 100, buyQuote: 100, sellQty: 1, createdAt: new Date(at), updatedAt: new Date(at), ...o,
    };
    await db.ds.getRepository(DtOrderEntity).insert(row as never);
    return row.id;
  };

  beforeAll(async () => {
    db = await freshDb([DtOrderEntity, DtExchangeSellEntity, DtPositionReviewEntity, DtPastTradeEntity, DtJournalEntity]);
  });
  afterAll(async () => db?.drop());
  beforeEach(async () => {
    for (const t of ['dt_order', 'dt_exchange_sell', 'dt_position_review', 'dt_past_trade']) await db.ds.query(`DELETE FROM ${t}`);
    history = [];
    oldest = 0;
    const r = <E extends object>(e: new () => E) => db.ds.getRepository(e);
    orders = new OrdersService(db.ds, r(DtOrderEntity), null as never, null as never, ex as never, START);
    reviews = new ReviewsService(orders, r(DtPositionReviewEntity), r(DtPastTradeEntity), r(DtOrderEntity), r(DtExchangeSellEntity), r(DtJournalEntity), ex as never, START);
  });

  it('rates a position and changes the rating; the unreviewed list and its count follow', async () => {
    const a = await buy('ETHUSDT', START);
    const b = await buy('SOLUSDT', START + DAY);
    expect(await reviews.list(q())).toMatchObject({ items: [{ key: b, review: null, past: false }, { key: a }], counts: { unreviewed: 2, total: 2 }, symbols: ['ETHUSDT', 'SOLUSDT'] });

    expect(await reviews.save(a, { rating: 'bad', comment: 'mua quá sớm' })).toMatchObject({ key: a, review: { rating: 'bad', comment: 'mua quá sớm', buys: 1 }, counts: { unreviewed: 1 } });
    expect((await reviews.list(q())).items.map((x) => x.key)).toEqual([b]);
    expect((await reviews.list(q({ filter: 'bad' }))).items.map((x) => x.key)).toEqual([a]);

    await reviews.save(a, { rating: 'good', comment: '' });
    expect((await reviews.list(q({ filter: 'bad' }))).items).toEqual([]);
    expect((await reviews.list(q({ filter: 'all', symbol: 'ETHUSDT' }))).items).toMatchObject([{ key: a, review: { rating: 'good', comment: '' } }]);
    await expect(reviews.save('nope', { rating: 'good', comment: '' })).rejects.toThrow(NotFoundException);
  });

  it('asks for another look after a new DCA buy, and keeps the review when an earlier buy turns up', async () => {
    const a = await buy('ETHUSDT', START + DAY);
    await reviews.save(a, { rating: 'good', comment: 'ok' });
    await buy('ETHUSDT', START + 2 * DAY);
    expect((await reviews.list(q())).items).toMatchObject([{ key: a, stale: true, review: { rating: 'good', buys: 1 } }]);

    const first = await buy('ETHUSDT', START);
    expect((await reviews.list(q())).items).toMatchObject([{ key: first, stale: true, review: { comment: 'ok' } }]);
    await reviews.save(first, { rating: 'medium', comment: 'ok' });
    expect((await reviews.list(q())).items).toEqual([]);
    expect(await db.ds.query('SELECT buyId, buys FROM dt_position_review')).toEqual([{ buyId: first, buys: 3 }]);
  });

  it('pages on even when the last item of a page was rated meanwhile', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.unshift(await buy(`C${i}USDT`, START + i * 3_600_000));
    const p1 = await reviews.list(q({ limit: 2 }));
    expect(p1.items.map((x) => x.key)).toEqual(ids.slice(0, 2));
    await reviews.save(ids[1], { rating: 'good', comment: '' });
    const p2 = await reviews.list(q({ limit: 2, cursor: p1.nextCursor! }));
    expect(p2.items.map((x) => x.key)).toEqual(ids.slice(2, 4));
    expect((await reviews.list(q({ limit: 2, cursor: p2.nextCursor! }))).nextCursor).toBeNull();
  });

  it("imports older orders for Review only, once, and leaves the live positions alone", async () => {
    history = [
      listed('900000000000000001', 'BUY', START - 40 * DAY, 1, 100),
      listed('900000000000000002', 'BUY', START - 30 * DAY, 1, 80),
      listed('900000000000000003', 'SELL', START - 20 * DAY, 1.998, 95),
      listed('900000000000000004', 'BUY', START - 10 * DAY, 1, 90, { status: 'CANCELED', executedQty: 0, quoteQty: 0 }),
      // placed before the start, filled after it: the live sync leaves it out
      listed('900000000000000005', 'BUY', START + DAY, 2, 50, { symbol: 'SOLUSDT', time: START - DAY }),
      // placed after the start: the live sync's
      listed('900000000000000006', 'BUY', START + DAY, 1, 100),
      listed('900000000000000007', 'BUY', START - DAY, 1, 70, { status: 'NEW', executedQty: 0, quoteQty: 0 }),
    ];
    const got = await reviews.importPast(NOW);
    expect(got).toMatchObject({ added: 4, total: 4, oldest: new Date(START - 40 * DAY).toISOString(), stopped: expect.stringContaining('weeks in a row') });
    expect(await reviews.importPast(NOW)).toMatchObject({ added: 0, total: 4 });

    const { items } = await reviews.list(q());
    expect(items.map((x) => [x.position.symbol, x.position.status, x.past, x.position.buys.length])).toEqual([['SOLUSDT', 'open', true, 1], ['ETHUSDT', 'closed', true, 2]]);
    expect(await orders.runs()).toEqual([]);
    expect(await reviews.save('900000000000000002', { rating: 'good', comment: '' })).toMatchObject({ key: '900000000000000001' });
  });

  it('takes the part of a later sale that sold old coins', async () => {
    history = [listed('1', 'BUY', START - 5 * DAY, 1, 100), listed('2', 'SELL', START + DAY, 1.5, 120)];
    await db.ds.getRepository(DtExchangeSellEntity).insert({ exchangeOrderId: '2', symbol: 'ETHUSDT', qty: 1.5, appliedQty: 0.501, soldAt: new Date(START + DAY), createdAt: new Date(NOW) });
    // the sale is also written on the followed position it closed in part
    await buy('ETHUSDT', START, { exitOrderIds: '2' });
    await reviews.importPast(NOW);
    const old = (await reviews.list(q())).items.find((x) => x.past)!;
    expect(old.position).toMatchObject({ status: 'closed', soldQty: 0.999 });
  });

  it('keeps what it read when the exchange refuses to go further back, and says so', async () => {
    oldest = START - 21 * DAY;
    history = [listed('1', 'BUY', START - 10 * DAY, 1, 100)];
    expect(await reviews.importPast(NOW)).toMatchObject({ added: 1, readBackTo: new Date(oldest).toISOString(), stopped: expect.stringContaining('time range too old') });
    oldest = NOW;
    await expect(reviews.importPast(NOW)).rejects.toThrow(BadRequestException);
  });
});
