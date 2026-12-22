import { MigrationInterface, QueryRunner } from 'typeorm';

/** Your stars for a coin of the list, 1 to 5 (0 = not rated): the Setup tab lists the coins by them, most stars first. */
export class DtWatchlistRating1766700000000 implements MigrationInterface {
  name = 'DtWatchlistRating1766700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_watchlist` ADD `rating` tinyint unsigned NOT NULL DEFAULT 0 AFTER `enabled`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_watchlist` DROP `rating`');
  }
}
