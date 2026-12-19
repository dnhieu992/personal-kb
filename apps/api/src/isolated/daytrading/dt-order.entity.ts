import type { DtOrderCloseReason, DtOrderStatus, DtRisk } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const num = { type: 'decimal', precision: 30, scale: 12, transformer: decimal } as const;

/**
 * A real Binance spot order placed from a signal: a limit buy, then (once filled) an OCO with the signal's TP and SL.
 * The id is also the exchange's client order id. Listed newest first by id, filtered by status.
 */
@Entity('dt_order')
@Index('idx_dt_order_status', ['status', 'id'])
@Index('idx_dt_order_signal', ['signalId'])
export class DtOrderEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36, nullable: true }) signalId: string | null;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'varchar', length: 10 }) status: DtOrderStatus;
  @Column({ type: 'varchar', length: 10 }) risk: DtRisk;
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) sizeUsdt: number;
  @Column(num) price: number;
  @Column(num) qty: number;
  @Column(num) tp: number;
  @Column(num) sl: number;
  @Column({ ...num, nullable: true }) filledQty: number | null;
  @Column({ ...num, nullable: true }) filledPrice: number | null;
  /** USDT the fills cost, and the buy fees paid in USDT */
  @Column({ ...num, nullable: true }) buyQuote: number | null;
  @Column({ ...num, nullable: true }) buyQuoteFee: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) filledAt: Date | null;
  /** coins the OCO sells (bought, less a fee charged in the coin) */
  @Column({ ...num, nullable: true }) sellQty: number | null;
  @Column({ type: 'bigint', nullable: true, transformer: decimal }) ocoListId: number | null;
  @Column({ ...num, nullable: true }) exitPrice: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) closedAt: Date | null;
  @Column({ type: 'varchar', length: 10, nullable: true }) closeReason: DtOrderCloseReason | null;
  @Column({ type: 'decimal', precision: 30, scale: 8, nullable: true, transformer: decimal }) pnlUsdt: number | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) exchangeOrderId: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'datetime', precision: 3 }) validTo: Date;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
