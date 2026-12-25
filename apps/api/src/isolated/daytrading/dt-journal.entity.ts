import type { DtJournalEntry, DtJournalKind } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * Why you traded: one row per buy, per change of TP / SL and per sale by hand (with what was planned, as the order row
 * only keeps the latest), and per coin you passed on. The reason may be written later.
 */
@Entity('dt_journal')
@Index('idx_dt_journal_order', ['orderId'])
@Index('idx_dt_journal_kind', ['kind', 'at'])
export class DtJournalEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 10 }) kind: DtJournalKind;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  /** ours, or the exchange's id for an order from before this app followed it; null for a skip */
  @Column({ type: 'varchar', length: 64, nullable: true }) orderId: string | null;
  @Column({ type: 'text' }) reason: string;
  @Column({ type: 'json' }) detail: DtJournalEntry['detail'];
  @Column({ type: 'datetime', precision: 3 }) at: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) notedAt: Date | null;
}
