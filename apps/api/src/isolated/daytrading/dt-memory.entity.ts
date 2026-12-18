import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The agent's notebook, one row per version (approved lessons are appended). The newest row is current. */
@Entity('dt_memory')
export class DtMemoryEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'text' }) body: string;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
