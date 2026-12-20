import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const pct = { type: 'decimal', precision: 12, scale: 4, transformer: decimal } as const;
const px = { type: 'decimal', precision: 30, scale: 12, transformer: decimal } as const;

/**
 * One UTC day of a coin from Binance's daily candle: open, high, low, close, and how far it moved from the open, up to
 * the high and down to the low (%). One row per coin per day, written at 00:00 UTC for the day just closed (missed
 * days caught up, at most 30 back).
 */
@Entity('dt_price_day')
export class DtPriceDayEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  /** YYYY-MM-DD, UTC */
  @PrimaryColumn({ type: 'char', length: 10 }) day: string;
  @Column(px) open: number;
  @Column(px) high: number;
  @Column(px) low: number;
  @Column(px) close: number;
  @Column(pct) upPct: number;
  @Column(pct) downPct: number;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
