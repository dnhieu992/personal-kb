import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DtAutoDecide } from '@pkb/contracts';
import { AutoTradeService } from '../../src/isolated/daytrading/auto-trade.service';
import { DtAutoDecisionEntity } from '../../src/isolated/daytrading/dt-auto-decision.entity';
import { DtExchangeSellEntity } from '../../src/isolated/daytrading/dt-exchange-sell.entity';
import { DtOrderEntity } from '../../src/isolated/daytrading/dt-order.entity';
import { DtSizeSetupEntity } from '../../src/isolated/daytrading/dt-size-setup.entity';
import { DtWatchlistEntity } from '../../src/isolated/daytrading/dt-watchlist.entity';
import { OrdersService } from '../../src/isolated/daytrading/orders.service';
import { SizeSetupService } from '../../src/isolated/daytrading/size-setup.service';
import { newId } from '../../src/platform/database/ids';
import { freshDb, IT_URL } from './db';
import { FakeExchange } from './fake-exchange';

const START = Date.now() - 3_600_000;
const run = newId();
const d = (o: Record<string, unknown>) => DtAutoDecide.parse({ id: newId(), runId: run, symbol: 'ETHUSDT', reason: 'vì sao', ...o });
const buy = (o: Record<string, unknown> = {}) => d({ action: 'buy', price: 95, sizeUsdt: 40, tp: 105, risk: 'medium', ...o });

describe.skipIf(!IT_URL)('day trading: Claude trades on its own', () => {
  let db: Awaited<ReturnType<typeof freshDb>>;
  let ex: FakeExchange;
  let orders: OrdersService;
  let auto: AutoTradeService;

  beforeAll(async () => {
    db = await freshDb([DtOrderEntity, DtExchangeSellEntity, DtSizeSetupEntity, DtWatchlistEntity, DtAutoDecisionEntity]);
  });
  afterAll(async () => db?.drop());
  beforeEach(async () => {
    for (const t of ['dt_order', 'dt_exchange_sell', 'dt_auto_decision', 'dt_watchlist']) await db.ds.query(`DELETE FROM ${t}`);
    await db.ds.query("INSERT INTO dt_watchlist (symbol, enabled, rating, addedAt) VALUES ('ETHUSDT', 1, 0, NOW(3)), ('SOLUSDT', 1, 0, NOW(3))");
    ex = new FakeExchange();
    const signals = { extendChart: async () => undefined };
    orders = new OrdersService(db.ds, db.ds.getRepository(DtOrderEntity), signals as never, new SizeSetupService(db.ds.getRepository(DtSizeSetupEntity)), ex as never, START);
    auto = new AutoTradeService(orders, db.ds.getRepository(DtWatchlistEntity), db.ds.getRepository(DtAutoDecisionEntity));
  });

  it('every coin is off at first: nothing is placed, and the refusal is recorded', async () => {
    expect((await auto.state()).coins).toEqual([]);
    expect(await auto.decide(buy())).toMatchObject({ status: 'refused', message: expect.stringContaining('off for ETHUSDT') });
    expect(ex.calls).toEqual([]);
    expect((await auto.state()).decisions).toMatchObject([{ action: 'buy', status: 'refused', reason: 'vì sao', detail: { price: 95, sizeUsdt: 40 } }]);
  });

  it('buys inside the budget once per decision, then the TP goes on the exchange when it fills', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 100 });
    const one = buy();
    const got = await auto.decide(one);
    expect(got).toMatchObject({ status: 'done', orderId: expect.any(String) });
    expect(await auto.decide(one)).toMatchObject({ status: 'done', orderId: got.orderId });
    expect(ex.calls.filter((c) => c.startsWith('buy'))).toHaveLength(1);
    const st = await auto.state(true);
    expect(st.coins).toMatchObject([{ symbol: 'ETHUSDT', budgetUsdt: 100, realisedUsdt: 0, price: 100 }]);
    expect(st.coins[0].usedUsdt).toBeCloseTo(40, 1);
    expect(st.live).toMatchObject([{ placedBy: 'agent', signalId: null, status: 'pending', tp: 105, sl: null, risk: 'medium' }]);

    expect(await auto.decide(buy({ price: 90, sizeUsdt: 70 }))).toMatchObject({ status: 'refused', message: expect.stringContaining('left of the budget') });
    expect(await auto.decide(buy({ symbol: 'SOLUSDT' }))).toMatchObject({ status: 'refused' });

    ex.fill((await db.ds.query('SELECT exchangeOrderId AS x FROM dt_order'))[0].x);
    await orders.sync();
    expect((await auto.state()).live).toMatchObject([{ status: 'open', tp: 105 }]);
    expect(ex.calls.some((c) => c.startsWith('tp ') && c.endsWith('@105'))).toBe(true);
  });

  it('two buys at the same moment cannot both spend the same money', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 60 });
    const r = await Promise.all([auto.decide(buy()), auto.decide(buy({ price: 94 }))]);
    expect(r.map((x) => x.status).sort()).toEqual(['done', 'refused']);
  });

  it('moves a TP, sells at a loss when it decides to, and the loss takes from the budget', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 100 });
    const { orderId } = await auto.decide(buy({ price: 100, tp: 110 }));
    expect(await auto.decide(d({ action: 'sell', orderId }))).toMatchObject({ status: 'refused', message: expect.stringContaining('cancel it instead') });
    ex.fill((await db.ds.query('SELECT exchangeOrderId AS x FROM dt_order'))[0].x);
    await orders.sync();
    expect(await auto.decide(d({ action: 'exits', orderId, tp: 104, sl: 90 }))).toMatchObject({ status: 'done' });
    expect((await auto.state()).live).toMatchObject([{ tp: 104, sl: 90 }]);
    expect(await auto.decide(d({ action: 'sell', orderId }))).toMatchObject({ status: 'done' }); // the fake sells at 99
    const [c] = (await auto.state()).coins;
    expect(c.usedUsdt).toBe(0);
    expect(c.realisedUsdt).toBeLessThan(0);
    expect(c.leftUsdt).toBeCloseTo(100 + c.realisedUsdt, 6);
    // switched on again: a clean slate
    await auto.set('ETHUSDT', { on: false });
    await new Promise((r) => setTimeout(r, 5));
    expect((await auto.set('ETHUSDT', { on: true, budgetUsdt: 50 })).coins).toMatchObject([{ realisedUsdt: 0, leftUsdt: 50 }]);
  });

  it("never touches an order that is not its own", async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 100 });
    const yours = await orders.limitBuy({ symbol: 'ETHUSDT', price: 90, risk: 'medium', sizeUsdt: 50 });
    for (const action of ['cancel', 'sell', 'exits']) expect(await auto.decide(d({ action, orderId: yours.id, tp: 120 }))).toMatchObject({ status: 'refused', message: expect.stringContaining('Not one of its own') });
    expect((await auto.state()).coins[0].usedUsdt).toBe(0);
    await auto.set('ETHUSDT', { on: false });
    expect(await orders.waiting()).toMatchObject([{ id: yours.id, status: 'pending' }]);
  });

  it('switching off cancels its waiting buys and leaves what it holds with its TP; stop all does it for every coin', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 200 });
    await auto.decide(buy({ price: 100, tp: 110 }));
    ex.fill((await db.ds.query('SELECT exchangeOrderId AS x FROM dt_order'))[0].x);
    await orders.sync();
    await auto.decide(buy({ price: 90 }));
    const st = await auto.set('ETHUSDT', { on: false });
    expect(st.coins).toEqual([]);
    expect(st.live).toMatchObject([{ status: 'open', tp: 110 }]);
    expect(st.closed).toMatchObject([{ price: 90, closeReason: 'cancelled' }]);
    expect(await auto.state(true)).toMatchObject({ coins: [], live: [], closed: [] });

    await auto.set('ETHUSDT', { on: true, budgetUsdt: 200 });
    await auto.set('SOLUSDT', { on: true, budgetUsdt: 20 });
    await auto.decide(buy({ price: 90 }));
    expect(await auto.stopAll()).toMatchObject({ coins: [], live: [{ status: 'open' }] });
  });

  it('a waiting buy cancelled after part of it filled keeps that part, with its TP', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 100 });
    const { orderId } = await auto.decide(buy({ price: 100, sizeUsdt: 100, tp: 110 }));
    const o = [...ex.orders.values()][0];
    Object.assign(o, { status: 'CANCELED', executedQty: 0.4, quoteQty: 40 });
    ex.coin += 0.3996;
    expect(await auto.decide(d({ action: 'cancel', orderId }))).toMatchObject({ status: 'done' });
    expect((await auto.state()).live).toMatchObject([{ status: 'open', filledQty: 0.4, tp: 110 }]);
    expect(ex.calls.at(-1)).toBe('tp 0.3996@110');
  });

  it('moving a TP that had sold part of the position keeps following the rest', async () => {
    await auto.set('ETHUSDT', { on: true, budgetUsdt: 100 });
    const { orderId } = await auto.decide(buy({ price: 100, sizeUsdt: 100, tp: 110 }));
    ex.fill((await db.ds.query('SELECT exchangeOrderId AS x FROM dt_order'))[0].x);
    await orders.sync();
    const tp = [...ex.orders.values()].find((o) => o.side === 'SELL')!;
    Object.assign(tp, { status: 'PARTIALLY_FILLED', executedQty: 0.4, quoteQty: 44 });
    ex.coin -= 0.4;
    ex.cancel = async (_s: string, id: string) => {
      const o = ex.orders.get(id)!;
      o.status = 'CANCELED';
      return { ...o };
    };
    expect(await auto.decide(d({ action: 'exits', orderId, tp: 120 }))).toMatchObject({ status: 'done' });
    expect((await auto.state()).live).toMatchObject([{ status: 'open', soldQty: 0.4, tp: 120 }]);
    expect(ex.calls.at(-1)).toBe('tp 0.599@120');
  });
});
