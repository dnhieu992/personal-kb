import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/** One buy or sell of a coin in a portfolio — the ledger every holding is computed from. */
@Entity('finance_transaction')
@Index('idx_finance_tx_coin', ['portfolioId', 'coinId'])
export class FinanceTransaction {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36 }) portfolioId: string;
  @Column({ length: 20 }) coinId: string;
  @Column({ length: 4 }) type: 'buy' | 'sell';
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) price: number;
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) amount: number;
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) totalValue: number;
  @Column({ type: 'decimal', precision: 20, scale: 8, default: 0, transformer: decimal }) fee: number;
  @Column({ type: 'text', nullable: true }) note: string | null;
  /** Reference image URLs. */
  @Column({ type: 'json' }) images: string[];
  @Column({ type: 'datetime', precision: 3 }) transactedAt: Date;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
