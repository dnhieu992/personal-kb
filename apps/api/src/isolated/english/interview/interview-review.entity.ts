import type { InterviewEnglish, InterviewReport, InterviewReviewStatus } from '@pkb/contracts';
import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** One evaluation of a topic: the article as evaluated, the technical report and the English pass. */
@Entity('english_interview_review')
export class InterviewReviewEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ name: 'topic_id', type: 'char', length: 36 }) topicId: string;
  @Column({ type: 'varchar', length: 10, default: 'PENDING' }) status: InterviewReviewStatus;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'mediumtext' }) content: string;
  @Column({ type: 'int', nullable: true }) score: number | null;
  @Column({ type: 'json', nullable: true }) report: InterviewReport | null;
  @Column({ type: 'json', nullable: true }) english: InterviewEnglish | null;
  @Column({ name: 'cards_saved', type: 'int', default: 0 }) cardsSaved: number;
  @CreateDateColumn({ name: 'created_at', precision: 3 }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', precision: 3 }) updatedAt: Date;
}
