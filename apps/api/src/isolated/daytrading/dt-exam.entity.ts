import type { DtExam } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** One of your buys the agent was tested on, before it was allowed to learn from it. */
@Entity('dt_exam')
@Index('idx_dt_exam_at', ['at'])
export class DtExamEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 }) orderId: string;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'datetime', precision: 3 }) at: Date;
  @Column({ type: 'json' }) options: string[];
  @Column({ type: 'varchar', length: 20, nullable: true }) pick: string | null;
  @Column({ type: 'double', nullable: true }) entry: number | null;
  @Column({ type: 'double', nullable: true }) tp: number | null;
  @Column({ type: 'text' }) why: string;
  @Column({ type: 'json' }) yours: DtExam['yours'];
  @Column({ type: 'datetime', precision: 3 }) takenAt: Date;
}
