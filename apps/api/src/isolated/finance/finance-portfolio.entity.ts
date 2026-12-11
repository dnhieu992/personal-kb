import { Column, Entity, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/** A crypto portfolio (My Portfolio). Its holdings are replayed from finance_transaction, never stored. */
@Entity('finance_portfolio')
export class FinancePortfolio {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ length: 100 }) name: string;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ type: 'decimal', precision: 20, scale: 2, nullable: true, transformer: decimal }) totalCapital: number | null;
  /** Set by the service from the app clock (the VPS MySQL runs on +07, the driver on UTC). */
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
