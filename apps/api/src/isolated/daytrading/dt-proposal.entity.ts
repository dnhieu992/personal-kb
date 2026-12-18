import type { DtParams, DtProposalKind, DtProposalStatus } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A change the learning loop suggests; nothing changes until the user approves it. */
@Entity('dt_proposal')
export class DtProposalEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 20 }) kind: DtProposalKind;
  @Column({ type: 'text' }) summary: string;
  /** params version the proposal was computed against; approval is refused once another is active */
  @Column({ type: 'int' }) baseVersion: number;
  @Column({ type: 'json' }) after: DtParams | { lesson: string };
  @Column({ type: 'json' }) metrics: unknown;
  @Column({ type: 'varchar', length: 10 }) status: DtProposalStatus;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) decidedAt: Date | null;
}
