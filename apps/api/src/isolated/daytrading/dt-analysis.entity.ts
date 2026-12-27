import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One analysis you wrote on the page (Analyze tab), with its screenshots. */
@Entity('dt_analysis')
export class DtAnalysisEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'mediumtext' }) text: string;
  /** /api/uploads/images/… addresses, in the order added */
  @Column({ type: 'json' }) images: string[];
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
