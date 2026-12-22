import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DT_CHART_CANDLES, type DtCandle, type DtCandleQuery, type DtCoinStats, type DtPriceDay, type DtPriceDayQuery } from '@pkb/contracts';
import { MoreThanOrEqual, Not, Repository } from 'typeorm';
import { BinanceBadRequest, BinanceClient } from './binance.client';
import { DAY, dayOf, dayStart, firstMissing, longMoves, swing } from './domain/market';
import { DtPriceDayEntity } from './dt-price-day.entity';
import { DtSizeSetupEntity } from './dt-size-setup.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';
import { GLOBAL } from './size-setup.service';

/** Stats are read from Binance at most this often for the same coins. */
const STATS_TTL = 5 * 60_000;
/** Days kept back to: the 90d column's span (older days stay once written). */
export const PRICE_DAYS_BACK = 90;

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Market data for the coin list (the watchlist and the coins with their own sizes), from Binance's public API: the
 * 24h / 7d / 30d / 90d moves shown in Setup, and each coin's day (open, high, low, close, swing) recorded at 00:00 UTC
 * (dt_price_day).
 */
@Injectable()
export class MarketService {
  private readonly logger = new Logger('DaytradingMarket');
  private cache: { key: string; at: number; data: Promise<DtCoinStats[]> } | null = null;

  constructor(
    @InjectRepository(DtPriceDayEntity) private readonly days: Repository<DtPriceDayEntity>,
    @InjectRepository(DtWatchlistEntity) private readonly watch: Repository<DtWatchlistEntity>,
    @InjectRepository(DtSizeSetupEntity) private readonly sizes: Repository<DtSizeSetupEntity>,
    private readonly binance: BinanceClient,
  ) {}

  /** The coins of the list, sorted. */
  async symbols(): Promise<string[]> {
    const [w, s] = await Promise.all([this.watch.find({ select: ['symbol'] }), this.sizes.find({ select: ['symbol'], where: { symbol: Not(GLOBAL) } })]);
    return [...new Set([...w, ...s].map((r) => r.symbol))].sort();
  }

  /** 24h / 7d / 30d / 90d moves of every coin of the list (cached a few minutes; a pair Binance lacks gets nulls). */
  async stats(now = Date.now()): Promise<DtCoinStats[]> {
    const symbols = await this.symbols();
    const key = symbols.join(',');
    if (this.cache && this.cache.key === key && now - this.cache.at < STATS_TTL) return this.cache.data;
    const data = Promise.all(symbols.map((s) => this.coinStats(s, now)));
    this.cache = { key, at: now, data };
    data.catch(() => (this.cache = null));
    return data;
  }

  private async coinStats(symbol: string, now: number): Promise<DtCoinStats> {
    try {
      const [t, candles] = await Promise.all([this.binance.ticker24h(symbol), this.binance.last(symbol, '1d', 91, dayStart(now))]);
      return { symbol, change24h: Number.isFinite(t.changePct) ? t.changePct : null, ...longMoves(t.last, candles.map((c) => c.close)) };
    } catch (e) {
      this.logger.warn(`no stats for ${symbol}: ${msg(e)}`);
      return { symbol, change24h: null, change7d: null, change30d: null, change90d: null };
    }
  }

  /** A coin's chart: its last candles in one timeframe, oldest first, the one still open too. */
  async candles(q: DtCandleQuery): Promise<DtCandle[]> {
    try {
      const rows = await this.binance.klines(q.symbol, q.interval, { limit: DT_CHART_CANDLES, withOpen: true });
      return rows.map((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume]);
    } catch (e) {
      if (e instanceof BinanceBadRequest) throw new NotFoundException(`Binance has no ${q.symbol} pair.`);
      this.logger.warn(`no ${q.interval} candles for ${q.symbol}: ${msg(e)}`);
      throw new ServiceUnavailableException('Binance did not answer, try again in a moment.');
    }
  }

  /**
   * Records the daily swing of every coin of the list for each closed UTC day it lacks (at most 90 back), from
   * Binance's daily candles. Idempotent; a coin that fails is skipped until the next run. Returns the days written.
   */
  async recordDays(now = Date.now()): Promise<number> {
    const today = dayStart(now);
    let written = 0;
    for (const symbol of await this.symbols()) {
      try {
        const have = (await this.days
          .createQueryBuilder('d')
          .select('MIN(d.day)', 'first')
          .addSelect('MAX(d.day)', 'last')
          .where('d.symbol = :symbol', { symbol })
          .getRawOne()) as { first: string | null; last: string | null } | undefined;
        const from = firstMissing(have?.first && have.last ? { first: have.first, last: have.last } : null, today, PRICE_DAYS_BACK);
        if (from >= today) continue;
        const rows = (await this.binance.range(symbol, '1d', from, today))
          .map((c) => ({ c, s: swing(c) }))
          .filter((x): x is { c: (typeof x)['c']; s: NonNullable<(typeof x)['s']> } => x.s !== null)
          .map(({ c, s }) => ({ symbol, day: dayOf(c.openTime), open: c.open, high: c.high, low: c.low, close: c.close, ...s, createdAt: new Date() }));
        if (rows.length) await this.days.upsert(rows, ['symbol', 'day']);
        written += rows.length;
      } catch (e) {
        this.logger.warn(`daily swings of ${symbol} not recorded: ${msg(e)}`);
      }
    }
    if (written) this.logger.log(`recorded ${written} daily swing(s)`);
    return written;
  }

  /** Daily swings, newest first: one coin or all, over the last `days` days. */
  async priceDays(q: DtPriceDayQuery, now = Date.now()): Promise<DtPriceDay[]> {
    const since = dayOf(dayStart(now) - q.days * DAY);
    const rows = await this.days.find({
      where: { ...(q.symbol ? { symbol: q.symbol } : {}), day: MoreThanOrEqual(since) },
      order: { day: 'DESC', symbol: 'ASC' },
    });
    return rows.map((r) => ({ symbol: r.symbol, day: r.day, open: r.open, high: r.high, low: r.low, close: r.close, upPct: r.upPct, downPct: r.downPct }));
  }
}
