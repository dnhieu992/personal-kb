import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/**
 * One Binance spot USDT pair the agent analyses (when enabled), with the stars you gave it (0 = not rated). Edited on
 * the page; the agent only reads it (the auto-trade switch too: it can never switch a coin on).
 */
@Entity('dt_watchlist')
export class DtWatchlistEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  @Column({ type: 'tinyint', unsigned: true, default: 0 }) rating: number;
  /** Claude trades it on its own, with at most this budget, since then */
  @Column({ type: 'boolean', default: false }) autoTrade: boolean;
  @Column({ type: 'decimal', precision: 20, scale: 8, nullable: true, transformer: decimal }) autoBudgetUsdt: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) autoSince: Date | null;
  @Column({ type: 'datetime', precision: 3 }) addedAt: Date;
}
