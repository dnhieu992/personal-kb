import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtWatchItem } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { toWatch } from './dt-mappers';
import { DtWatchlistEntity } from './dt-watchlist.entity';

/** The coins the agent analyses: edited on the page (Setup), read by the agent. */
@Injectable()
export class WatchlistService {
  constructor(@InjectRepository(DtWatchlistEntity) private readonly rows: Repository<DtWatchlistEntity>) {}

  async list(): Promise<DtWatchItem[]> {
    return (await this.rows.find({ order: { symbol: 'ASC' } })).map(toWatch);
  }

  /** Adds a coin, or switches it back on if it is there. */
  async add(symbol: string): Promise<DtWatchItem[]> {
    const had = await this.rows.findOne({ where: { symbol } });
    await this.rows.save(had ? { ...had, enabled: true } : { symbol, enabled: true, addedAt: new Date() });
    return this.list();
  }

  async setEnabled(symbol: string, enabled: boolean): Promise<DtWatchItem[]> {
    const r = await this.rows.update({ symbol }, { enabled });
    if (!r.affected) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    return this.list();
  }

  async remove(symbol: string): Promise<DtWatchItem[]> {
    const r = await this.rows.delete({ symbol });
    if (!r.affected) throw new NotFoundException(`${symbol} is not on the watchlist.`);
    return this.list();
  }
}
