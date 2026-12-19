import type { DtRequestStatus } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** "Ask the agent to analyse now" from the page; the agent claims it on its next check and closes it. */
@Entity('dt_request')
@Index('idx_dt_request_status', ['status', 'createdAt'])
export class DtRequestEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 500 }) note: string;
  @Column({ type: 'varchar', length: 10 }) status: DtRequestStatus;
  @Column({ type: 'text', nullable: true }) message: string | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) claimedAt: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) doneAt: Date | null;
}
