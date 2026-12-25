import type { DtStyleState, DtStyleTopic } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** How you trade, as the agent worked it out from the journal: rules, questions to you, and one summary row. */
@Entity('dt_style')
export class DtStyleEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 10 }) kind: 'rule' | 'question' | 'summary';
  @Column({ type: 'varchar', length: 10 }) topic: DtStyleTopic | '';
  @Column({ type: 'text' }) text: string;
  @Column({ type: 'varchar', length: 10 }) state: DtStyleState;
  @Column({ type: 'text' }) answer: string;
  /** order ids that show it and go against it; the summary: how many trades it was drawn from */
  @Column({ type: 'json' }) detail: { fits?: string[]; against?: string[]; trades?: number };
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
