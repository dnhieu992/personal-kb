import { describe, expect, it } from 'vitest';
import { BinanceClient } from './binance.client';

const NOW = Date.UTC(2026, 11, 18, 3);
const H = 3_600_000;
const kline = (openTime: number, ms = H) => [openTime, '1.5', '2', '1', '1.8', '10', openTime + ms - 1, '18', 5, '4', '7', '0'];

type Call = { url: string };
function fakeFetch(responses: Array<{ status: number; body?: unknown }>, calls: Call[]) {
  let i = 0;
  return (async (url: string) => {
    calls.push({ url });
    const r = responses[Math.min(i++, responses.length - 1)];
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body, text: async () => JSON.stringify(r.body ?? '') };
  }) as unknown as typeof fetch;
}

const client = (responses: Array<{ status: number; body?: unknown }>, calls: Call[] = []) =>
  new BinanceClient({ fetch: fakeFetch(responses, calls), baseUrl: 'https://b.test', sleep: async () => undefined, now: () => NOW });

describe('BinanceClient', () => {
  it('parses klines into numbers and drops the candle still open', async () => {
    const c = client([{ status: 200, body: [kline(NOW - 2 * H), kline(NOW - H), kline(NOW)] }]);
    const cs = await c.klines('ETHUSDT', '1h', { limit: 3 });
    expect(cs).toHaveLength(2);
    expect(cs[0]).toEqual({ openTime: NOW - 2 * H, open: 1.5, high: 2, low: 1, close: 1.8, volume: 10, quoteVolume: 18, closeTime: NOW - H - 1 });
  });

  it('retries 429 and 5xx with growing waits, then gives up naming the symbol', async () => {
    const waits: number[] = [];
    const calls: Call[] = [];
    const ok = new BinanceClient({
      fetch: fakeFetch([{ status: 429 }, { status: 503 }, { status: 200, body: [kline(NOW - H)] }], calls),
      baseUrl: 'https://b.test',
      sleep: async (ms) => void waits.push(ms),
      now: () => NOW,
    });
    expect(await ok.klines('ETHUSDT', '1h', { limit: 1 })).toHaveLength(1);
    expect(waits.length).toBe(2);
    expect(waits[1]).toBeGreaterThan(waits[0]);
    await expect(client([{ status: 500 }]).klines('SOLUSDT', '1h', { limit: 1 })).rejects.toThrow(/SOLUSDT/);
  });

  it('pages a long range 1000 candles at a time', async () => {
    const calls: Call[] = [];
    const M = 60_000;
    const start = NOW - 2500 * M;
    const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => kline(from + i * M, M));
    const c = client([{ status: 200, body: page(start, 1000) }, { status: 200, body: page(start + 1000 * M, 1000) }, { status: 200, body: page(start + 2000 * M, 500) }], calls);
    const cs = await c.range('ETHUSDT', '1m', start, NOW);
    expect(cs).toHaveLength(2500);
    expect(calls).toHaveLength(3);
    expect(calls[1].url).toContain(`startTime=${start + 1000 * M}`);
  });

  it('symbol info: tick size, trading status, unknown symbol', async () => {
    const info = { symbols: [{ symbol: 'ETHUSDT', status: 'TRADING', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }] }] };
    expect(await client([{ status: 200, body: info }]).symbolInfo('ETHUSDT')).toEqual({ symbol: 'ETHUSDT', tickSize: 0.01, trading: true });
    const halted = { symbols: [{ ...info.symbols[0], status: 'BREAK' }] };
    expect((await client([{ status: 200, body: halted }]).symbolInfo('ETHUSDT'))?.trading).toBe(false);
    expect(await client([{ status: 400, body: { code: -1121, msg: 'Invalid symbol.' } }]).symbolInfo('NOPEUSDT')).toBeNull();
  });
});
