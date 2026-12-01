import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** A technical article the user writes for Interview Check. */
@Entity('english_interview_topic')
export class InterviewTopicEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  /** null until the first review names it (the user can rename it) */
  @Column({ type: 'varchar', length: 255, nullable: true }) title: string | null;
  @Column({ type: 'json', nullable: true }) tags: string[] | null;
  @Column({ type: 'mediumtext' }) content: string;
  @CreateDateColumn({ name: 'created_at', precision: 3 }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', precision: 3 }) updatedAt: Date;
}
