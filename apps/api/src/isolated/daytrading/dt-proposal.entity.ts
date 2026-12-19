import type { DtProposalStatus } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * A lesson the agent suggests for the notebook; nothing changes until the user approves it.
 * Rows of kind params / disable_setup are from the old indicator planner (history only).
 */
@Entity('dt_proposal')
export class DtProposalEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 20 }) kind: string;
  @Column({ type: 'text' }) summary: string;
  @Column({ type: 'text', nullable: true }) evidence: string | null;
  /** old planner: params version the proposal was computed against (0 for lessons) */
  @Column({ type: 'int' }) baseVersion: number;
  @Column({ type: 'json' }) after: object;
  @Column({ type: 'json' }) metrics: object;
  @Column({ type: 'varchar', length: 10 }) status: DtProposalStatus;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) decidedAt: Date | null;
}
