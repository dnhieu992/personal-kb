import type { Candle } from './domain/types';

export type Interval = '1m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

const INTERVAL_MS: Record<Interval, number> = { '1m': 60_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000, '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000, '1w': 604_800_000 };
const PAGE = 1000;
const WAITS = [500, 1500];

export interface BinanceDeps {
  fetch?: typeof fetch;
  baseUrl?: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Thrown for a 400 from Binance (bad symbol etc.): not worth retrying. */
export class BinanceBadRequest extends Error {}

/**
 * Public Binance spot market data (no API key): klines, exchange info. Retries 429 / 5xx / network
 * errors twice with growing waits. Only closed candles are returned, unless the open one is asked for.
 */
export class BinanceClient {
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(deps: BinanceDeps = {}) {
    this.fetchFn = deps.fetch ?? fetch;
    this.baseUrl = deps.baseUrl ?? process.env.BINANCE_BASE_URL ?? 'https://api.binance.com';
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = deps.now ?? Date.now;
  }

  private async get<T>(path: string, what: string): Promise<T> {
    let last = '';
    for (let attempt = 0; attempt <= WAITS.length; attempt++) {
      if (attempt) await this.sleep(WAITS[attempt - 1]);
      try {
        const res = await this.fetchFn(`${this.baseUrl}${path}`, { headers: { accept: 'application/json' } });
        if (res.ok) return (await res.json()) as T;
        if (res.status === 400) throw new BinanceBadRequest(`Binance 400 for ${what}: ${await res.text()}`);
        last = `HTTP ${res.status}`;
        if (res.status !== 429 && res.status !== 418 && res.status < 500) break;
      } catch (e) {
        if (e instanceof BinanceBadRequest) throw e;
        last = e instanceof Error ? e.message : String(e);
      }
    }
    throw new Error(`Binance request failed for ${what} (${last})`);
  }

  /** Closed klines, ascending; `withOpen` keeps the one still open too (a live chart). */
  async klines(symbol: string, interval: Interval, opts: { limit?: number; startTime?: number; endTime?: number; withOpen?: boolean }): Promise<Candle[]> {
    const q = new URLSearchParams({ symbol, interval, limit: String(opts.limit ?? PAGE) });
    if (opts.startTime !== undefined) q.set('startTime', String(opts.startTime));
    if (opts.endTime !== undefined) q.set('endTime', String(opts.endTime));
    const rows = await this.get<unknown[][]>(`/api/v3/klines?${q}`, `${symbol} ${interval}`);
    const now = this.now();
    return rows
      .map((r) => ({
        openTime: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volume: Number(r[5]),
        closeTime: Number(r[6]),
        quoteVolume: Number(r[7]),
      }))
      .filter((c) => opts.withOpen || c.closeTime < now);
  }

  /** The last `n` closed candles up to `endTime` (fits in one request for n ≤ 1000). */
  last(symbol: string, interval: Interval, n: number, endTime: number): Promise<Candle[]> {
    return this.klines(symbol, interval, { limit: Math.min(n, PAGE), endTime: endTime - 1 });
  }

  /** Every closed candle opening in [from, to), paged 1000 at a time. */
  async range(symbol: string, interval: Interval, from: number, to: number): Promise<Candle[]> {
    const out: Candle[] = [];
    let start = from;
    while (start < to) {
      const page = await this.klines(symbol, interval, { startTime: start, endTime: to - 1, limit: PAGE });
      out.push(...page.filter((c) => c.openTime < to));
      if (page.length < PAGE) break;
      start = page[page.length - 1].openTime + INTERVAL_MS[interval];
    }
    return out;
  }

  /** 24h rolling stats with the best bid / ask. */
  async ticker24h(symbol: string): Promise<{ symbol: string; last: number; changePct: number; high: number; low: number; quoteVolume: number; bid: number; ask: number }> {
    const t = await this.get<Record<string, string>>(`/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`, symbol);
    return {
      symbol,
      last: Number(t.lastPrice),
      changePct: Number(t.priceChangePercent),
      high: Number(t.highPrice),
      low: Number(t.lowPrice),
      quoteVolume: Number(t.quoteVolume),
      bid: Number(t.bidPrice),
      ask: Number(t.askPrice),
    };
  }

  /** Order book: the best `limit` levels per side, [price, quantity]. */
  async depth(symbol: string, limit: number): Promise<{ bids: [number, number][]; asks: [number, number][] }> {
    const d = await this.get<{ bids: string[][]; asks: string[][] }>(`/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=${limit}`, symbol);
    const num = (rows: string[][]) => rows.map(([p, q]) => [Number(p), Number(q)] as [number, number]);
    return { bids: num(d.bids), asks: num(d.asks) };
  }

  /** Price tick size and trading status; null when Binance does not know the symbol. */
  async symbolInfo(symbol: string): Promise<{ symbol: string; tickSize: number; trading: boolean } | null> {
    try {
      const info = await this.get<{ symbols: { symbol: string; status: string; filters: { filterType: string; tickSize?: string }[] }[] }>(
        `/api/v3/exchangeInfo?symbol=${encodeURIComponent(symbol)}`,
        symbol,
      );
      const s = info.symbols?.find((x) => x.symbol === symbol);
      if (!s) return null;
      const tick = Number(s.filters.find((f) => f.filterType === 'PRICE_FILTER')?.tickSize ?? '0');
      return { symbol, tickSize: tick, trading: s.status === 'TRADING' };
    } catch (e) {
      if (e instanceof BinanceBadRequest) return null;
      throw e;
    }
  }
}
