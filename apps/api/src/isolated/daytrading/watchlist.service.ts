import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtWatchItem, DtWatchSet } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { toWatch } from './dt-mappers';
import { DtWatchlistEntity } from './dt-watchlist.entity';

/** The coins the agent analyses, each with your stars: edited on the page (Setup), read by the agent. */
@Injectable()
export class WatchlistService {
  constructor(@InjectRepository(DtWatchlistEntity) private readonly rows: Repository<DtWatchlistEntity>) {}

  async list(): Promise<DtWatchItem[]> {
    return (await this.rows.find({ order: { symbol: 'ASC' } })).map(toWatch);
  }

  /** Adds a coin (not rated), or switches it back on if it is there (its stars are kept). */
  async add(symbol: string): Promise<DtWatchItem[]> {
    const had = await this.rows.findOne({ where: { symbol } });
    await this.rows.save(had ? { ...had, enabled: true } : { symbol, enabled: true, rating: 0, addedAt: new Date() });
    return this.list();
  }

  /** Switches a coin's analysis on or off, rates it (0 = not rated), or both. */
  async set(symbol: string, patch: DtWatchSet): Promise<DtWatchItem[]> {
    const r = await this.rows.update({ symbol }, { ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}), ...(patch.rating !== undefined ? { rating: patch.rating } : {}) });
    if (!r.affected) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    return this.list();
  }

  async remove(symbol: string): Promise<DtWatchItem[]> {
    const r = await this.rows.delete({ symbol });
    if (!r.affected) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    return this.list();
  }
}
