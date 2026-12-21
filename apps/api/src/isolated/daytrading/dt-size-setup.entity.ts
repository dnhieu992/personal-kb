import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

const usdt = { type: 'decimal', precision: 20, scale: 2, transformer: decimal } as const;

/** Most USDT an order may use per risk level: the global row (symbol `*`, with the open-orders maximum, per coin) and coin rows. */
@Entity('dt_size_setup')
export class DtSizeSetupEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  @Column(usdt) safe: number;
  @Column(usdt) medium: number;
  @Column(usdt) risk: number;
  @Column(usdt) highRisk: number;
  @Column({ ...usdt, nullable: true }) maxOpenUsdt: number | null;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
