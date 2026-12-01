import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Interview Check (isolated/english): technical articles the user writes (`english_interview_topic`)
 * and each senior-engineer review of them (`english_interview_review`, the article snapshot + report +
 * English pass). Reviews go with their topic; review cards already filed stay.
 */
export class InterviewCheck1764600000000 implements MigrationInterface {
  name = 'InterviewCheck1764600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `english_interview_topic` (`id` char(36) NOT NULL, `title` varchar(255) NULL, `tags` json NULL, ' +
        '`content` mediumtext NOT NULL, `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), ' +
        '`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), ' +
        'INDEX `idx_interview_topic_updated` (`updated_at`), PRIMARY KEY (`id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
    await q.query(
      'CREATE TABLE `english_interview_review` (`id` char(36) NOT NULL, `topic_id` char(36) NOT NULL, ' +
        "`status` varchar(10) NOT NULL DEFAULT 'PENDING', `error` text NULL, `content` mediumtext NOT NULL, " +
        '`score` int NULL, `report` json NULL, `english` json NULL, `cards_saved` int NOT NULL DEFAULT 0, ' +
        '`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), ' +
        '`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3), ' +
        'INDEX `idx_interview_review_topic` (`topic_id`, `created_at`), PRIMARY KEY (`id`), ' +
        "CONSTRAINT `ck_interview_review_status` CHECK (`status` IN ('PENDING','READY','FAILED')), " +
        'CONSTRAINT `fk_interview_review_topic` FOREIGN KEY (`topic_id`) REFERENCES `english_interview_topic`(`id`) ON DELETE CASCADE' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `english_interview_review`');
    await q.query('DROP TABLE `english_interview_topic`');
  }
}
