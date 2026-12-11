import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/** One deposit / withdraw / transfer in the asset ledger (append-only; balances are summed from it). */
@Entity('finance_asset_transaction')
@Index('idx_finance_asset_tx_time', ['occurredAt'])
export class FinanceAssetTransaction {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ length: 10 }) type: 'DEPOSIT' | 'WITHDRAW' | 'TRANSFER';
  @Column({ type: 'decimal', precision: 20, scale: 8, transformer: decimal }) amountUsdt: number;
  @Column({ type: 'char', length: 36, nullable: true }) fromCategoryId: string | null;
  @Column({ type: 'char', length: 36, nullable: true }) toCategoryId: string | null;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'datetime', precision: 3 }) occurredAt: Date;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
