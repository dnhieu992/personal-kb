import { MigrationInterface, QueryRunner } from 'typeorm';

/** Day Trading → Review: your rating of past positions, and the exchange's older orders they are rebuilt from. */
export class DtReview1766800000000 implements MigrationInterface {
  name = 'DtReview1766800000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      'CREATE TABLE `dt_position_review` (' +
        '`buyId` varchar(64) NOT NULL, `rating` varchar(10) NOT NULL, `comment` text NOT NULL, `buys` int NOT NULL, ' +
        '`createdAt` datetime(3) NOT NULL, `updatedAt` datetime(3) NOT NULL, PRIMARY KEY (`buyId`), ' +
        "CONSTRAINT `ck_dt_position_review_rating` CHECK (`rating` IN ('good','medium','bad'))) " + opts,
    );
    await q.query(
      'CREATE TABLE `dt_past_trade` (' +
        '`exchangeOrderId` varchar(64) NOT NULL, `symbol` varchar(20) NOT NULL, `side` varchar(4) NOT NULL, ' +
        '`qty` decimal(30,12) NOT NULL, `quote` decimal(30,12) NOT NULL, `at` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`exchangeOrderId`), KEY `idx_dt_past_trade_symbol` (`symbol`, `at`)) ' + opts,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_past_trade`');
    await q.query('DROP TABLE `dt_position_review`');
  }
}
