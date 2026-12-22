import type { DtOrderCloseReason, DtOrderPlacedBy, DtOrderSource, DtOrderStatus, DtRisk } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const num = { type: 'decimal', precision: 30, scale: 12, transformer: decimal } as const;

/**
 * A real spot order. source 'app': placed from a signal, a limit buy then (once filled) an OCO with the signal's TP
 * and SL; the id is also the exchange's client order id. source 'exchange': a buy placed on the exchange by hand and
 * synced in (no signal, risk, TP/SL or expiry), sold there in one or more parts. Listed newest first by id.
 */
@Entity('dt_order')
@Index('idx_dt_order_status', ['status', 'id'])
@Index('idx_dt_order_signal', ['signalId'])
export class DtOrderEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 10, default: 'app' }) source: DtOrderSource;
  /** app orders: placed from the page (user) or by the agent; null for hand buys on the exchange and older rows */
  @Column({ type: 'varchar', length: 10, nullable: true }) placedBy: DtOrderPlacedBy | null;
  @Column({ type: 'char', length: 36, nullable: true }) signalId: string | null;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'varchar', length: 10 }) status: DtOrderStatus;
  @Column({ type: 'varchar', length: 10, nullable: true }) risk: DtRisk | null;
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) sizeUsdt: number;
  @Column(num) price: number;
  @Column(num) qty: number;
  @Column({ ...num, nullable: true }) tp: number | null;
  @Column({ ...num, nullable: true }) sl: number | null;
  @Column({ ...num, nullable: true }) filledQty: number | null;
  @Column({ ...num, nullable: true }) filledPrice: number | null;
  /** USDT the fills cost, and the buy fees paid in USDT */
  @Column({ ...num, nullable: true }) buyQuote: number | null;
  @Column({ ...num, nullable: true }) buyQuoteFee: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) filledAt: Date | null;
  /** coins the OCO sells (bought, less a fee charged in the coin) */
  @Column({ ...num, nullable: true }) sellQty: number | null;
  /**
   * coins bought that are too few to sell (under one lot step after the fee in the coin): they stay in the wallet and
   * are left out of the profit; null on rows from before this was recorded (then the whole buy cost counts)
   */
  @Column({ ...num, nullable: true }) dustQty: number | null;
  /** coins sold so far, the USDT they brought and the sale fees paid in USDT (added up over partial sales) */
  @Column({ ...num, nullable: true }) soldQty: number | null;
  @Column({ ...num, nullable: true }) sellQuote: number | null;
  @Column({ ...num, nullable: true }) sellQuoteFee: number | null;
  /** the OCO selling a held position at TP or SL (both set) */
  @Column({ type: 'varchar', length: 64, nullable: true }) ocoListId: string | null;
  /** the one sell order working when only TP (a limit) or only SL (a stop-limit) is set */
  @Column({ type: 'varchar', length: 64, nullable: true }) exitOrderId: string | null;
  @Column({ ...num, nullable: true }) exitPrice: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) closedAt: Date | null;
  @Column({ type: 'varchar', length: 10, nullable: true }) closeReason: DtOrderCloseReason | null;
  @Column({ type: 'decimal', precision: 30, scale: 8, nullable: true, transformer: decimal }) pnlUsdt: number | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) exchangeOrderId: string | null;
  /** exchange ids of the sell orders behind this row (its OCO legs, a market sale, hand sales), comma-separated */
  @Column({ type: 'text', nullable: true }) exitOrderIds: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) validTo: Date | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
