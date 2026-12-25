import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const num = { type: 'decimal', precision: 30, scale: 12, transformer: decimal } as const;

/**
 * An order filled on the exchange before DAYTRADING_IMPORT_FROM, or the part of a later sale that sold coins from
 * before it. Only for the Review tab: kept apart from dt_order so the live positions and their P&L never see it.
 */
@Entity('dt_past_trade')
export class DtPastTradeEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 }) exchangeOrderId: string;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'varchar', length: 4 }) side: 'BUY' | 'SELL';
  @Column(num) qty: number;
  @Column(num) quote: number;
  @Column({ type: 'datetime', precision: 3 }) at: Date;
}
