import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BingxTradeClient, parseBig } from './bingx-trade.client';
import { ExchangeError, isUnknownOrder } from './exchange';

type Call = { method: string; url: URL; key: string | null; body: string | null; type: string | null };
const BIG = '1736012449498123456';

function client(respond: (c: Call) => { status?: number; body: string }, calls: Call[] = []) {
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const h = new Headers(init.headers);
    const c = { method: init.method ?? 'GET', url: new URL(url), key: h.get('x-bx-apikey'), body: (init.body as string) ?? null, type: h.get('content-type') };
    calls.push(c);
    const r = respond(c);
    return new Response(r.body, { status: r.status ?? 200 });
  }) as typeof fetch;
  return new BingxTradeClient({ apiKey: 'K', apiSecret: 'S', baseUrl: 'https://open-api-vst.bingx.com', fetch: fetchFn, now: () => 1_700_000_000_000 });
}
const ok = (data: string) => ({ body: `{"code":0,"msg":"","data":${data}}` });
const signedOk = (canonical: string) => {
  const [rest, sig] = canonical.split('&signature=');
  return sig === createHmac('sha256', 'S').update(rest).digest('hex');
};

describe('BingxTradeClient', () => {
  it('posts a form body signed over the sorted params, maps the symbol and client id, keeps the big order id as text', async () => {
    const calls: Call[] = [];
    const c = client(() => ok(`{"orderId":${BIG},"status":"PENDING","type":"LIMIT","price":"1541.23","executedQty":"0","cummulativeQuoteQty":"0","transactTime":1}`), calls);
    const o = await c.limitBuy('ETHUSDT', 0.0648, 1541.23, '01900000-0000-7000-8000-000000000001');
    expect(o).toMatchObject({ orderId: BIG, status: 'NEW', executedQty: 0 });
    const { method, url, key, body, type } = calls[0];
    expect([method, url.pathname, key, type]).toEqual(['POST', '/openApi/spot/v1/trade/order', 'K', 'application/x-www-form-urlencoded']);
    expect(body).toBe(
      'newClientOrderId=01900000000070008000000000000001&price=1541.23&quantity=0.0648&recvWindow=5000&side=BUY&symbol=ETH-USDT&timeInForce=GTC&timestamp=1700000000000&type=LIMIT' +
        `&signature=${createHmac('sha256', 'S').update('newClientOrderId=01900000000070008000000000000001&price=1541.23&quantity=0.0648&recvWindow=5000&side=BUY&symbol=ETH-USDT&timeInForce=GTC&timestamp=1700000000000&type=LIMIT').digest('hex')}`,
    );
    expect(c.testnet).toBe(true);
    expect(c.name).toBe('bingx');
  });

  it('signs GET queries too; an unknown order is flagged, other refusals are 4xx, busy is 5xx', async () => {
    const calls: Call[] = [];
    let answer = '{"code":100404,"msg":"Order does not exist."}';
    const c = client(() => ({ body: answer }), calls);
    const err = await c.order('ETHUSDT', BIG).catch((e) => e);
    expect(signedOk(calls[0].url.search.slice(1))).toBe(true);
    expect(calls[0].url.searchParams.get('orderId')).toBe(BIG);
    expect(err).toBeInstanceOf(ExchangeError);
    expect(isUnknownOrder(err)).toBe(true);
    answer = '{"code":100202,"msg":"Account balance is insufficient."}';
    expect(await c.limitBuy('ETHUSDT', 1, 1, 'x').catch((e) => e)).toMatchObject({ status: 400, code: 100202, unknownOrder: false });
    answer = '{"code":100500,"msg":"busy"}';
    expect(await c.limitBuy('ETHUSDT', 1, 1, 'x').catch((e) => e)).toMatchObject({ status: 503 });
    answer = '{"code":100400,"msg":"order already filled or cancelled"}';
    expect(isUnknownOrder(await c.cancel('ETHUSDT', BIG).catch((e) => e))).toBe(true);
    expect(isUnknownOrder(await c.order('ETHUSDT', BIG).catch((e) => e))).toBe(false);
  });

  it('OCO: places TP limit / stop trigger / stop limit, reads the list status from its legs, cancels through a leg', async () => {
    const calls: Call[] = [];
    const legs: Record<string, string> = { '1736012449498000001': 'NEW', '1736012449498000002': 'NEW' };
    const c = client((call) => {
      const p = call.url.pathname;
      if (p === '/openApi/spot/v1/oco/order' || p === '/openApi/spot/v1/oco/orderList')
        return ok(`{"orderListId":${BIG},"listOrderStatus":"EXECUTING","orders":[{"orderId":1736012449498000001},{"orderId":1736012449498000002}]}`);
      if (p === '/openApi/spot/v1/trade/query') {
        const id = call.url.searchParams.get('orderId')!;
        return ok(`{"orderId":${id},"status":"${legs[id]}","type":"${id.endsWith('1') ? 'LIMIT' : 'TRIGGER_LIMIT'}","executedQty":"0","cummulativeQuoteQty":"0"}`);
      }
      return ok('{}');
    }, calls);
    expect(await c.ocoSell('ETHUSDT', 0.0647, 1608.01, 1509, 1501.45)).toEqual({ orderListId: BIG, listOrderStatus: 'EXECUTING', orderIds: ['1736012449498000001', '1736012449498000002'] });
    expect(Object.fromEntries(new URLSearchParams(calls[0].body!))).toMatchObject({ symbol: 'ETH-USDT', side: 'SELL', quantity: '0.0647', limitPrice: '1608.01', triggerPrice: '1509', orderPrice: '1501.45' });
    expect((await c.orderList('ETHUSDT', BIG)).listOrderStatus).toBe('EXECUTING');
    legs['1736012449498000002'] = 'FILLED';
    expect((await c.orderList('ETHUSDT', BIG)).listOrderStatus).toBe('ALL_DONE');
    calls.length = 0;
    await c.cancelOrderList('ETHUSDT', BIG);
    const cancel = calls.find((x) => x.url.pathname === '/openApi/spot/v1/oco/cancel')!;
    expect(new URLSearchParams(cancel.body!).get('orderId')).toBe('1736012449498000001');
  });

  it('reads filters, balances and fees (BingX may sign fees negative)', async () => {
    const c = client((call) => {
      const p = call.url.pathname;
      if (p === '/openApi/spot/v1/common/symbols') return ok('{"symbols":[{"symbol":"ETH-USDT","tickSize":0.01,"stepSize":0.0001,"minQty":0.0001,"minNotional":5,"status":1}]}');
      if (p === '/openApi/spot/v1/account/balance') return ok('{"balances":[{"asset":"USDT","free":"120.5","locked":"30"}]}');
      return ok('{"fills":[{"commission":"-0.0000648","commissionAsset":"ETH"},{"commission":"0.1","commissionAsset":"USDT"},{"commission":"0.01","commissionAsset":"BNB"}]}');
    });
    expect(await c.filters('ETHUSDT')).toEqual({ tickSize: 0.01, stepSize: 0.0001, minQty: 0.0001, minNotional: 5 });
    expect(await c.balances()).toEqual({ USDT: { free: 120.5, locked: 30 } });
    expect(await c.fees('ETHUSDT', BIG)).toEqual({ base: 0.0000648, quote: 0.1 });
  });

  it('keeps only integers of 16+ digits as text', () => {
    expect(parseBig(`{"a":${BIG},"b":[${BIG}, 12],"c":1.5,"d":"x"}`)).toEqual({ a: BIG, b: [BIG, 12], c: 1.5, d: 'x' });
  });

  it('lists every pair: open orders, then history pages until a short one; USDT pairs only, each order once', async () => {
    const calls: Call[] = [];
    const row = (id: string, symbol = 'NEAR-USDT', extra = '') =>
      `{"symbol":"${symbol}","orderId":${id},"price":"2.385","origQty":"10.482","executedQty":"10.482","cummulativeQuoteQty":"24.99957","status":"FILLED","type":"LIMIT","side":"BUY","time":1797733848198,"updateTime":1797733848217,"origQuoteOrderQty":"25","clientOrderId":""${extra}}`;
    const page1 = Array.from({ length: 100 }, (_, i) => row(`21344765808842${17000 + i}`)).join(',');
    const c = client((x) => {
      if (x.url.pathname.endsWith('/openOrders')) return ok(`{"orders":[${row(BIG, 'ETH-USDT', ',"side":"SELL"').replace('"side":"BUY",', '').replace('"FILLED"', '"PENDING"')}]}`);
      const page = x.url.searchParams.get('pageIndex');
      return ok(`{"orders":[${page === '1' ? page1 : `${row(BIG, 'ETH-USDT')},${row('2134476580884219999', 'NEAR-BTC')}`}]}`);
    }, calls);
    const list = await c.recentOrders(1_000, 2_000);
    expect(calls.map((x) => `${x.url.pathname} ${x.url.searchParams.get('pageIndex') ?? ''}`)).toEqual([
      '/openApi/spot/v1/trade/openOrders ',
      '/openApi/spot/v1/trade/historyOrders 1',
      '/openApi/spot/v1/trade/historyOrders 2',
    ]);
    const h = calls[1].url.searchParams;
    expect([h.get('startTime'), h.get('endTime'), h.get('pageSize'), h.get('symbol')]).toEqual(['1000', '2000', '100', null]);
    expect(list).toHaveLength(101);
    expect(list[0]).toMatchObject({ orderId: BIG, symbol: 'ETHUSDT', side: 'SELL', status: 'NEW' });
    expect(list[1]).toEqual({
      orderId: '2134476580884217000',
      symbol: 'NEARUSDT',
      side: 'BUY',
      status: 'FILLED',
      type: 'LIMIT',
      price: 2.385,
      origQty: 10.482,
      origQuoteQty: 25,
      executedQty: 10.482,
      quoteQty: 24.99957,
      clientOrderId: '',
      time: 1797733848198,
      updateTime: 1797733848217,
    });
  });

  it('reads every last price in one public call (unsigned), USDT pairs only, Binance-style symbols', async () => {
    const calls: Call[] = [];
    const c = client(() => ok('[{"symbol":"NEAR-USDT","timestamp":0,"price":"2.382"},{"symbol":"ETH-BTC","price":"0.03"},{"symbol":"X-USDT","price":"0"}]'), calls);
    expect(await c.prices()).toEqual({ NEARUSDT: 2.382 });
    expect(calls[0].url.pathname).toBe('/openApi/spot/v2/ticker/price');
    expect(calls[0].url.searchParams.has('signature')).toBe(false);
  });

  it('a lone TP is a GTC limit sell, a lone SL a TAKE_STOP_LIMIT with its stop and limit', async () => {
    const calls: Call[] = [];
    const c = client(() => ok(`{"orderId":${BIG},"status":"PENDING","type":"TAKE_STOP_LIMIT","price":"94.5","executedQty":"0","cummulativeQuoteQty":"0"}`), calls);
    await c.limitSell('NEARUSDT', 10.47, 2.5);
    expect(new URLSearchParams(calls[0].body!).get('type')).toBe('LIMIT');
    expect(Object.fromEntries(new URLSearchParams(calls[0].body!))).toMatchObject({ symbol: 'NEAR-USDT', side: 'SELL', timeInForce: 'GTC', quantity: '10.47', price: '2.5' });
    expect(await c.stopSell('NEARUSDT', 10.47, 2.3, 2.288)).toMatchObject({ orderId: BIG, status: 'NEW' });
    expect(Object.fromEntries(new URLSearchParams(calls[1].body!))).toMatchObject({ symbol: 'NEAR-USDT', side: 'SELL', type: 'TAKE_STOP_LIMIT', quantity: '10.47', stopPrice: '2.3', price: '2.288' });
  });
});
