import { MigrationInterface, QueryRunner } from 'typeorm';

/** Claude trades a coin on its own: a switch (off for every coin) and a budget per coin, and a log of what it decided. */
export class DtAutoTrade1767000000000 implements MigrationInterface {
  name = 'DtAutoTrade1767000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'ALTER TABLE `dt_watchlist` ADD `autoTrade` tinyint(1) NOT NULL DEFAULT 0 AFTER `rating`, ' +
        'ADD `autoBudgetUsdt` decimal(20,8) NULL AFTER `autoTrade`, ADD `autoSince` datetime(3) NULL AFTER `autoBudgetUsdt`',
    );
    await q.query(
      'CREATE TABLE `dt_auto_decision` (' +
        '`id` char(36) NOT NULL, `runId` char(36) NOT NULL, `symbol` varchar(20) NULL, `action` varchar(10) NOT NULL, `reason` text NOT NULL, ' +
        '`detail` json NOT NULL, `status` varchar(10) NOT NULL, `message` text NULL, `orderId` char(36) NULL, `createdAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`id`), KEY `idx_dt_auto_decision_at` (`createdAt`)' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_auto_decision`');
    await q.query('ALTER TABLE `dt_watchlist` DROP `autoSince`, DROP `autoBudgetUsdt`, DROP `autoTrade`');
  }
}
