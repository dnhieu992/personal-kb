import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const pct = { type: 'decimal', precision: 12, scale: 4, transformer: decimal } as const;

/**
 * How far a coin moved within one UTC day, from the day's open: up to its high, down to its low (%). One row per coin
 * per day, written at 00:00 UTC for the day just closed (missed days caught up, at most 30 back).
 */
@Entity('dt_price_day')
export class DtPriceDayEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  /** YYYY-MM-DD, UTC */
  @PrimaryColumn({ type: 'char', length: 10 }) day: string;
  @Column(pct) upPct: number;
  @Column(pct) downPct: number;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
