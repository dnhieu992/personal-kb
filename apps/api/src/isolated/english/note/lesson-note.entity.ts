import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** A free-text note the learner writes while studying a lesson (the Notes button on the lesson page). */
@Entity('english_lesson_note')
export class LessonNoteEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  /** null once the lesson is deleted (ON DELETE SET NULL) — the note stays */
  @Column({ name: 'lesson_id', type: 'varchar', length: 36, nullable: true }) lessonId: string | null;
  /** the lesson's title when the note was written, so the log still reads after the lesson is gone */
  @Column({ name: 'lesson_title', type: 'varchar', length: 255 }) lessonTitle: string;
  @Column({ type: 'varchar', length: 2, nullable: true }) level: string | null;
  /** the lesson tab open when the note was written (theory / vocab / practice / listening) */
  @Column({ type: 'varchar', length: 16, nullable: true }) section: string | null;
  @Column({ type: 'text' }) content: string;
  @CreateDateColumn({ name: 'created_at', precision: 3 }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', precision: 3 }) updatedAt: Date;
}
