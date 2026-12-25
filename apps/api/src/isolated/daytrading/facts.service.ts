import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtCoinFacts, DtFacts } from '@pkb/contracts';
import { In, Not, Repository } from 'typeorm';
import { BinanceBadRequest, BinanceClient } from './binance.client';
import { measure, type DayCandle } from './domain/facts';
import { DAY, dayStart } from './domain/market';
import { DtCoinFactsEntity } from './dt-coin-facts.entity';
import { MarketService } from './market.service';

const GROUP = '*';
const BTC = 'BTCUSDT';
/** Binance opened in 2017: a coin's whole history. */
const SINCE = Date.UTC(2017, 0, 1);
const MAX_AGE = 7 * DAY;
/** After a failed or a finished try, reading the page does not start another one sooner than this. */
const RETRY = 60 * 60_000;

/**
 * The measured half of a coin's profile (design v4 §4.1), from Binance's daily candles since the coin was listed.
 * Measured again once a week, or when a coin joined the list. All or nothing: a coin that could not be read leaves
 * every number as it was, so the group's numbers never silently lose a coin.
 */
@Injectable()
export class FactsService {
  private readonly logger = new Logger('DaytradingFacts');
  private running: Promise<boolean> | null = null;
  private triedAt = 0;

  constructor(
    @InjectRepository(DtCoinFactsEntity) private readonly facts: Repository<DtCoinFactsEntity>,
    private readonly market: MarketService,
    private readonly binance: BinanceClient,
  ) {}

  /** What is known now; a coin just added is measured in the background and shows on a later read. */
  async get(now = Date.now()): Promise<DtFacts> {
    const [symbols, rows] = await Promise.all([this.market.symbols(), this.facts.find()]);
    if (this.due(symbols, rows, now) && now - this.triedAt > RETRY) void this.refresh(now).catch((e: Error) => this.logger.warn(e.message));
    const group = rows.find((r) => r.symbol === GROUP);
    return {
      computedAt: group?.computedAt.toISOString() ?? null,
      group: (group?.facts as DtFacts['group']) ?? null,
      coins: rows.filter((r) => r.facts && symbols.includes(r.symbol)).map((r) => r.facts as DtCoinFacts).sort((a, b) => a.symbol.localeCompare(b.symbol)),
    };
  }

  private due(symbols: string[], rows: DtCoinFactsEntity[], now: number): boolean {
    if (!symbols.length) return false;
    const group = rows.find((r) => r.symbol === GROUP);
    return !group || now - group.computedAt.getTime() > MAX_AGE || symbols.some((s) => !rows.some((r) => r.symbol === s));
  }

  /** Measures every coin again when due (one at a time); true when it did. */
  refresh(now = Date.now()): Promise<boolean> {
    this.running ??= this.run(now).finally(() => (this.running = null));
    return this.running;
  }

  private async run(now: number): Promise<boolean> {
    const symbols = await this.market.symbols();
    if (!this.due(symbols, await this.facts.find(), now)) return false;
    this.triedAt = now;
    const today = dayStart(now);
    const read = (s: string): Promise<DayCandle[]> => this.binance.range(s, '1d', SINCE, today);
    const btc = await read(BTC);
    const candles = new Map<string, DayCandle[]>();
    for (const s of symbols) {
      if (s === BTC) candles.set(s, btc);
      else
        try {
          candles.set(s, await read(s));
        } catch (e) {
          if (!(e instanceof BinanceBadRequest)) throw new Error(`coin facts not measured: ${s}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    const { group, coins } = measure(candles, btc);
    const computedAt = new Date(now);
    const rows = [{ symbol: GROUP, facts: group as unknown }, ...symbols.map((symbol) => ({ symbol, facts: (coins.find((c) => c.symbol === symbol) ?? null) as unknown }))].map((r) => ({ ...r, computedAt }));
    await this.facts.manager.transaction(async (m) => {
      const repo = m.getRepository(DtCoinFactsEntity);
      await repo.save(rows as DtCoinFactsEntity[]);
      await repo.delete({ symbol: Not(In(rows.map((r) => r.symbol))) });
    });
    this.logger.log(`measured ${coins.length} coin(s)`);
    return true;
  }
}
