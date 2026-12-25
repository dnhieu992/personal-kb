import type { DtAutoAction, DtAutoDecision } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Everything Claude decided on the coins it trades on its own, carried out or refused, with its reason. */
@Entity('dt_auto_decision')
@Index('idx_dt_auto_decision_at', ['createdAt'])
export class DtAutoDecisionEntity {
  /** made by the agent, so a decision sent twice is carried out once */
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36 }) runId: string;
  @Column({ type: 'varchar', length: 20, nullable: true }) symbol: string | null;
  @Column({ type: 'varchar', length: 10 }) action: DtAutoAction;
  @Column({ type: 'text' }) reason: string;
  @Column({ type: 'json' }) detail: DtAutoDecision['detail'];
  @Column({ type: 'varchar', length: 10 }) status: DtAutoDecision['status'];
  @Column({ type: 'text', nullable: true }) message: string | null;
  @Column({ type: 'char', length: 36, nullable: true }) orderId: string | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
