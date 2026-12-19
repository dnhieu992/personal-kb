import type { DtNoteSource } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The agent's notebook, one note per row: yours (written on the page) or its lessons. The agent reads all before analysing. */
@Entity('dt_note')
export class DtNoteEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'text' }) text: string;
  @Column({ type: 'varchar', length: 2000 }) evidence: string;
  @Column({ type: 'varchar', length: 10 }) source: DtNoteSource;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
