import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * dt_price_day keeps each day's open, high, low and close too (the history view shows them). The rows so far only
 * had the two %: they are dropped and written again with their prices by the next run (at start, 30 days back).
 */
export class DtPriceDayPrices1766300000000 implements MigrationInterface {
  name = 'DtPriceDayPrices1766300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('DELETE FROM `dt_price_day`');
    await q.query(
      'ALTER TABLE `dt_price_day` ' +
        'ADD `open` decimal(30,12) NOT NULL AFTER `day`, ADD `high` decimal(30,12) NOT NULL AFTER `open`, ' +
        'ADD `low` decimal(30,12) NOT NULL AFTER `high`, ADD `close` decimal(30,12) NOT NULL AFTER `low`',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_price_day` DROP `open`, DROP `high`, DROP `low`, DROP `close`');
  }
}
