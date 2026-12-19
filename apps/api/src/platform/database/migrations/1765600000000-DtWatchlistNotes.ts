import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The agent keeps nothing of its own: its watchlist (dt_watchlist, still there from v2) and its notebook live here.
 * dt_note holds one note per row; the newest v2 notebook (dt_memory keeps one whole version per row) is copied in as
 * one lesson. dt_memory stays, unused.
 */
export class DtWatchlistNotes1765600000000 implements MigrationInterface {
  name = 'DtWatchlistNotes1765600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `dt_note` (`id` char(36) NOT NULL, `text` text NOT NULL, `evidence` varchar(2000) NOT NULL, `source` varchar(10) NOT NULL, ' +
        '`createdAt` datetime(3) NOT NULL, `updatedAt` datetime(3) NOT NULL, PRIMARY KEY (`id`), ' +
        "CONSTRAINT `ck_dt_note_source` CHECK (`source` IN ('you','lesson'))) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    );
    await q.query(
      "INSERT INTO `dt_note` (`id`, `text`, `evidence`, `source`, `createdAt`, `updatedAt`) SELECT `id`, `body`, '', 'lesson', `createdAt`, `createdAt` " +
        "FROM `dt_memory` WHERE TRIM(`body`) <> '' ORDER BY `createdAt` DESC LIMIT 1",
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_note`');
  }
}
