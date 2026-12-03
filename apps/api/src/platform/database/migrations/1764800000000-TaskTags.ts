import { MigrationInterface, QueryRunner } from 'typeorm';

/** Tasks get tags from the same `tag` vocabulary as notes (core/tag); links go with the task. */
export class TaskTags1764800000000 implements MigrationInterface {
  name = 'TaskTags1764800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `task_tag` (`task_id` char(36) NOT NULL, `tag_id` char(36) NOT NULL, ' +
        'PRIMARY KEY (`task_id`, `tag_id`), INDEX `idx_task_tag_tag` (`tag_id`), ' +
        'CONSTRAINT `fk_task_tag_task` FOREIGN KEY (`task_id`) REFERENCES `task`(`id`) ON DELETE CASCADE, ' +
        'CONSTRAINT `fk_task_tag_tag` FOREIGN KEY (`tag_id`) REFERENCES `tag`(`id`) ON DELETE CASCADE' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `task_tag`');
  }
}
