import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DtAgentExams, DtAgentStyle, DtLimitBuy, DtReviewQuery } from '@pkb/contracts';
import { DaytradingController } from '../../src/isolated/daytrading/daytrading.controller';
import { DtExamEntity } from '../../src/isolated/daytrading/dt-exam.entity';
import { DtExchangeSellEntity } from '../../src/isolated/daytrading/dt-exchange-sell.entity';
import { DtJournalEntity } from '../../src/isolated/daytrading/dt-journal.entity';
import { DtOrderEntity } from '../../src/isolated/daytrading/dt-order.entity';
import { DtPastTradeEntity } from '../../src/isolated/daytrading/dt-past-trade.entity';
import { DtPositionReviewEntity } from '../../src/isolated/daytrading/dt-position-review.entity';
import { DtSizeSetupEntity } from '../../src/isolated/daytrading/dt-size-setup.entity';
import { DtStyleEntity } from '../../src/isolated/daytrading/dt-style.entity';
import { JournalService } from '../../src/isolated/daytrading/journal.service';
import { OrdersService } from '../../src/isolated/daytrading/orders.service';
import { ReviewsService } from '../../src/isolated/daytrading/reviews.service';
import { SizeSetupService } from '../../src/isolated/daytrading/size-setup.service';
import { StyleService } from '../../src/isolated/daytrading/style.service';
import { newId } from '../../src/platform/database/ids';
import { freshDb, IT_URL } from './db';
import { FakeExchange } from './fake-exchange';

const START = Date.now() - 3_600_000;
const buy = (o: object = {}) => DtLimitBuy.parse({ symbol: 'ETHUSDT', price: 95, risk: 'medium', sizeUsdt: 40, ...o });

describe.skipIf(!IT_URL)('day trading: the journal and what is learned from it', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let ex: FakeExchange;
  let orders: OrdersService;
  let reviews: ReviewsService;
  let journal: JournalService;
  let style: StyleService;
  let page: DaytradingController;

  beforeAll(async () => {
    db = await freshDb([DtOrderEntity, DtExchangeSellEntity, DtSizeSetupEntity, DtPositionReviewEntity, DtPastTradeEntity, DtJournalEntity, DtStyleEntity, DtExamEntity]);
  });
  afterAll(async () => db?.drop());
  beforeEach(async () => {
    for (const t of ['dt_order', 'dt_exchange_sell', 'dt_position_review', 'dt_past_trade', 'dt_journal', 'dt_style', 'dt_exam']) await db.ds.query(`DELETE FROM ${t}`);
    ex = new FakeExchange();
    const r = <E extends object>(e: new () => E) => db.ds.getRepository(e);
    orders = new OrdersService(db.ds, r(DtOrderEntity), { extendChart: async () => undefined } as never, new SizeSetupService(r(DtSizeSetupEntity)), ex as never, START);
    reviews = new ReviewsService(orders, r(DtPositionReviewEntity), r(DtPastTradeEntity), r(DtOrderEntity), r(DtExchangeSellEntity), r(DtJournalEntity), ex as never, START);
    journal = new JournalService(reviews, r(DtJournalEntity), r(DtOrderEntity), r(DtPastTradeEntity));
    style = new StyleService(journal, r(DtStyleEntity), r(DtExamEntity));
    const no = null as never;
    page = new DaytradingController(no, orders, no, no, no, no, no, reviews, no, no, journal, style, no);
  });

  const fill = async (id: string) => {
    ex.fill((await db.ds.query('SELECT exchangeOrderId AS x FROM dt_order WHERE id = ?', [id]))[0].x);
    await orders.sync();
  };
  const list = (filter = 'all') => reviews.list(DtReviewQuery.parse({ filter }));

  it('a TP must be above the buy and a SL below it', () => {
    expect(DtLimitBuy.safeParse({ symbol: 'ETHUSDT', price: 95, risk: 'medium', tp: 94 }).success).toBe(false);
    expect(DtLimitBuy.safeParse({ symbol: 'ETHUSDT', price: 95, risk: 'medium', sl: 96 }).success).toBe(false);
  });

  it('keeps the reason and the plan of a buy, puts its TP on the exchange once filled, and every later change', async () => {
    const o = await page.limitBuy(buy({ tp: 105, reason: 'RSI 4h dưới 30, chạm hỗ trợ', timeframe: '4h' }));
    expect(o).toMatchObject({ status: 'pending', tp: 105, sl: null });
    expect((await journal.cases()).cases).toMatchObject([{ orderId: o.id, status: 'pending', filledAt: null, buyNo: null, tp: 105, reason: 'RSI 4h dưới 30, chạm hỗ trợ', timeframe: '4h' }]);
    await fill(o.id);
    expect(ex.calls.some((c) => c.startsWith('tp ') && c.endsWith('@105'))).toBe(true);

    await page.setExits(o.id, { tp: 110, reason: 'volume mạnh, chờ thêm' });
    await page.close(o.id, { reason: 'BTC yếu' });
    const [x] = (await list()).items;
    expect(x.position.buys[0]).toMatchObject({ tp: 110, closeReason: 'manual' });
    expect(x.notes).toMatchObject([
      { kind: 'buy', detail: { price: 95, tp: 105, sl: null, timeframe: '4h' }, notedAt: expect.any(String) },
      { kind: 'exits', reason: 'volume mạnh, chờ thêm', detail: { tp: 110, sl: null, before: { tp: 105, sl: null } } },
      { kind: 'sell', reason: 'BTC yếu' },
    ]);
    // the case tells the plan of the moment, then the changes
    expect((await journal.cases()).cases).toMatchObject([{ buyNo: 1, tp: 105, status: 'closed', changes: [{ kind: 'exits', tp: 110 }, { kind: 'sell', reason: 'BTC yếu' }] }]);
  });

  it('an order that went to the exchange answers fine even when its note cannot be kept', async () => {
    const broken = new JournalService(reviews, { insert: async () => Promise.reject(new Error('db away')) } as never, null as never, null as never);
    const p = new DaytradingController(null as never, orders, null as never, null as never, null as never, null as never, null as never, reviews, null as never, null as never, broken, style, null as never);
    expect(await p.limitBuy(buy({ reason: 'x' }))).toMatchObject({ status: 'pending' });
  });

  it('a buy without a reason waits in "No reason yet" until it is written; the agent has none to give', async () => {
    const mine = await page.limitBuy(buy());
    await fill(mine.id);
    expect(await list('noreason')).toMatchObject({ items: [{ key: mine.id }], counts: { noReason: 1 } });
    const n = await page.noteOrder(mine.id, { kind: 'buy', reason: 'bắt đáy' });
    expect(n).toMatchObject({ kind: 'buy', reason: 'bắt đáy' });
    expect(await page.noteOrder(mine.id, { kind: 'buy', reason: 'bắt đáy ở 95' })).toMatchObject({ id: n.id, notedAt: n.notedAt });
    expect(await list('noreason')).toMatchObject({ items: [], counts: { noReason: 0 } });
    await expect(page.noteOrder(mine.id, { kind: 'sell', reason: 'x' })).rejects.toThrow('not sold yet');
    await expect(page.noteOrder('nope', { kind: 'buy', reason: 'x' })).rejects.toThrow('not found');

    await db.ds.query("UPDATE dt_order SET placedBy = 'agent'");
    await db.ds.query('DELETE FROM dt_journal');
    expect((await list('noreason')).items).toEqual([]);
    expect((await journal.cases()).cases).toEqual([]);
  });

  it('a buy that never filled is not one still waiting for a reason', async () => {
    const o = await page.limitBuy(buy());
    expect((await style.get()).buys).toMatchObject({ total: 0, noted: 0 });
    await fill(o.id);
    expect((await style.get()).buys).toMatchObject({ total: 1, noted: 0 });
    await page.limitBuy(buy({ price: 90, reason: 'mua thêm nếu giảm' }));
    expect((await style.get()).buys).toMatchObject({ total: 2, noted: 1 });
  });

  it('takes reasons for old exchange orders and for coins passed on', async () => {
    await db.ds.getRepository(DtPastTradeEntity).insert({ exchangeOrderId: '777', symbol: 'SOLUSDT', side: 'BUY', qty: 1, quote: 50, at: new Date(START - 86_400_000) });
    await page.noteOrder('777', { kind: 'buy', reason: 'đáy cũ' });
    const s = await page.skip({ symbol: 'ICPUSDT', reason: 'chưa chạm hỗ trợ' });
    expect(await journal.cases()).toMatchObject({ cases: [{ orderId: '777', past: true, reason: 'đáy cũ', price: 50 }], skips: [{ symbol: 'ICPUSDT', reason: 'chưa chạm hỗ trợ' }] });
    await page.removeSkip(s.id);
    expect(await page.skips()).toEqual([]);
  });

  it('learning again replaces the drafts and open questions, never what the owner touched', async () => {
    const o = await page.limitBuy(buy({ reason: 'a' }));
    const learned = (rules: string[], questions: string[] = []) =>
      style.learned(DtAgentStyle.parse({ summary: 'mua ở hỗ trợ', trades: 1, rules: rules.map((text) => ({ topic: 'entry', text, fits: [o.id, 'gone'] })), questions: questions.map((text) => ({ topic: 'tp', text })) }));
    let st = await learned(['r1', 'r2', 'r3', 'r4'], ['q1', 'q2']);
    expect(st).toMatchObject({ summary: { text: 'mua ở hỗ trợ', trades: 1 }, buys: { total: 1, noted: 1, needed: 30 } });
    const id = (t: string) => st.items.find((x) => x.text === t)!.id;
    expect(st.items[0].fits).toMatchObject([{ orderId: o.id, symbol: 'ETHUSDT' }]);
    await page.stylePatch(id('r1'), { state: 'confirmed' });
    await page.stylePatch(id('r2'), { state: 'rejected' });
    await page.stylePatch(id('r3'), { text: 'r3 của tôi' });
    await page.stylePatch(id('q1'), { answer: 'vì kháng cự' });
    await expect(page.stylePatch(id('q2'), { state: 'confirmed' })).rejects.toThrow('takes an answer');
    await page.styleAdd({ topic: 'stay_out', text: 'không mua khi BTC rơi' });
    st = await learned(['r5']);
    expect(st.items.map((x) => [x.text, x.state]).sort()).toEqual([
      ['không mua khi BTC rơi', 'edited'], ['q1', 'answered'], ['r1', 'confirmed'], ['r2', 'rejected'], ['r3 của tôi', 'edited'], ['r5', 'draft'],
    ]);
  });

  it('keeps the first test of a trade', async () => {
    const item = { orderId: newId(), symbol: 'ETHUSDT', at: new Date().toISOString(), options: ['ETHUSDT', 'SOLUSDT'], pick: 'SOLUSDT', entry: 50, tp: 55, why: 'vì', yours: { price: 95, tp: null } };
    await style.tested(DtAgentExams.parse({ items: [item] }));
    const st = await style.tested(DtAgentExams.parse({ items: [{ ...item, pick: 'ETHUSDT' }] }));
    expect(st.exams).toMatchObject({ all: { tests: 1, hits: 0, chance: 0.5 }, recent: [{ pick: 'SOLUSDT', options: ['ETHUSDT', 'SOLUSDT'] }] });
  });
});
