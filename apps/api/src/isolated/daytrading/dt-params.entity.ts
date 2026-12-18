import type { DtParams } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A version of the rule parameters. Exactly one is active; approving a proposal adds a version. */
@Entity('dt_params')
export class DtParamsEntity {
  @PrimaryColumn({ type: 'int' }) version: number;
  @Column({ type: 'json' }) params: DtParams;
  /** 'default', 'proposal #<id>' or 'restore of v<n>' */
  @Column({ type: 'varchar', length: 100 }) source: string;
  @Column({ type: 'boolean', default: false }) active: boolean;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
