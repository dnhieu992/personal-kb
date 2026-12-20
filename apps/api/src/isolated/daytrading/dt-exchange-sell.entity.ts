import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const num = { type: 'decimal', precision: 30, scale: 12, transformer: decimal } as const;

/**
 * A sale made on the exchange by hand that the sync has taken into account (once): how much of it went to synced
 * positions; the rest sold coins held from before the sync started, which are left out.
 */
@Entity('dt_exchange_sell')
export class DtExchangeSellEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 }) exchangeOrderId: string;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column(num) qty: number;
  @Column(num) appliedQty: number;
  @Column({ type: 'datetime', precision: 3 }) soldAt: Date;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
