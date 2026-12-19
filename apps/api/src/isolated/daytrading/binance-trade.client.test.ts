import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BinanceTradeClient } from './binance-trade.client';
import { ExchangeError } from './exchange';

type Call = { method: string; url: URL; key: string | null };

function client(respond: (c: Call) => { status?: number; body: unknown }, calls: Call[] = []) {
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const c = { method: init.method ?? 'GET', url: new URL(url), key: new Headers(init.headers).get('x-mbx-apikey') };
    calls.push(c);
    const r = respond(c);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return new BinanceTradeClient({ apiKey: 'K', apiSecret: 'S', baseUrl: 'https://testnet.binance.vision', fetch: fetchFn, now: () => 1_700_000_000_000 });
}

describe('BinanceTradeClient', () => {
  it('signs every private call with HMAC-SHA256 of the query, sends the key header, formats amounts plainly', async () => {
    const calls: Call[] = [];
    const c = client(() => ({ body: { orderId: 7, status: 'NEW', type: 'LIMIT', price: '1541.23', executedQty: '0', cummulativeQuoteQty: '0', transactTime: 1 } }), calls);
    const o = await c.limitBuy('ETHUSDT', 0.0648, 1541.23, 'abc');
    expect(o).toMatchObject({ orderId: '7', status: 'NEW', executedQty: 0 });
    const { url, method, key } = calls[0];
    expect([method, url.pathname, key]).toEqual(['POST', '/api/v3/order', 'K']);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ symbol: 'ETHUSDT', side: 'BUY', type: 'LIMIT', timeInForce: 'GTC', quantity: '0.0648', price: '1541.23', newClientOrderId: 'abc', timestamp: '1700000000000' });
    const signed = new URLSearchParams(url.searchParams);
    const sig = signed.get('signature');
    signed.delete('signature');
    expect(sig).toBe(createHmac('sha256', 'S').update(signed.toString()).digest('hex'));
    expect(c.testnet).toBe(true);
  });

  it('places the OCO with TP as limit maker and SL as a stop-limit', async () => {
    const calls: Call[] = [];
    const c = client(() => ({ body: { orderListId: 9, listOrderStatus: 'EXECUTING', orders: [{ orderId: 1 }, { orderId: 2 }] } }), calls);
    expect(await c.ocoSell('ETHUSDT', 0.0647, 1608.01, 1509, 1501.45)).toEqual({ orderListId: '9', listOrderStatus: 'EXECUTING', orderIds: ['1', '2'] });
    expect(Object.fromEntries(calls[0].url.searchParams)).toMatchObject({ side: 'SELL', quantity: '0.0647', aboveType: 'LIMIT_MAKER', abovePrice: '1608.01', belowType: 'STOP_LOSS_LIMIT', belowStopPrice: '1509', belowPrice: '1501.45' });
  });

  it('reads filters, splits fees by asset, and reports an error with its Binance code (never retried)', async () => {
    const calls: Call[] = [];
    const c = client((call) => {
      if (call.url.pathname === '/api/v3/exchangeInfo')
        return { body: { symbols: [{ symbol: 'ETHUSDT', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01' }, { filterType: 'LOT_SIZE', stepSize: '0.0001', minQty: '0.0001' }, { filterType: 'NOTIONAL', minNotional: '5' }] }] } };
      if (call.url.pathname === '/api/v3/myTrades') return { body: [{ commission: '0.0000648', commissionAsset: 'ETH' }, { commission: '0.1', commissionAsset: 'USDT' }, { commission: '0.01', commissionAsset: 'BNB' }] };
      return { status: 400, body: { code: -2010, msg: 'Account has insufficient balance' } };
    }, calls);
    expect(await c.filters('ETHUSDT')).toEqual({ tickSize: 0.01, stepSize: 0.0001, minQty: 0.0001, minNotional: 5 });
    expect(calls[0].url.searchParams.has('signature')).toBe(false);
    expect(await c.fees('ETHUSDT', '1')).toEqual({ base: 0.0000648, quote: 0.1 });
    const err = await c.limitBuy('ETHUSDT', 1, 1, 'x').catch((e) => e);
    expect(err).toBeInstanceOf(ExchangeError);
    expect(err).toMatchObject({ status: 400, code: -2010, message: expect.stringContaining('insufficient balance') });
    expect(calls.filter((x) => x.url.pathname === '/api/v3/order')).toHaveLength(1);
  });
});
