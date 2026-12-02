import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lesson notes (isolated/english): free-text notes written on a lesson page, listed newest first at
 * /english/notes. The lesson title is copied in, so a note outlives its lesson (lesson_id → NULL).
 */
export class LessonNotes1764700000000 implements MigrationInterface {
  name = 'LessonNotes1764700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `english_lesson_note` (`id` char(36) NOT NULL, `lesson_id` varchar(36) NULL, ' +
        '`lesson_title` varchar(255) NOT NULL, `level` varchar(2) NULL, `section` varchar(16) NULL, `content` text NOT NULL, ' +
        '`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), ' +
        '`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), ' +
        'INDEX `idx_lesson_note_created` (`created_at`), INDEX `idx_lesson_note_lesson` (`lesson_id`, `created_at`), PRIMARY KEY (`id`), ' +
        'CONSTRAINT `fk_lesson_note_lesson` FOREIGN KEY (`lesson_id`) REFERENCES `english_course_lesson`(`id`) ON DELETE SET NULL' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `english_lesson_note`');
  }
}
