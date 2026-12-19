import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One Binance spot USDT pair the agent analyses (when enabled). Edited on the page; the agent only reads it. */
@Entity('dt_watchlist')
export class DtWatchlistEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  @Column({ type: 'datetime', precision: 3 }) addedAt: Date;
}
