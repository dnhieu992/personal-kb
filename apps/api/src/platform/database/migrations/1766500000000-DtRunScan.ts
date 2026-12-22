import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * What the Swing Trader's daily scan saw, kept on its run: the market gate, the day's breakouts, the coins nearest to
 * one and the real orders to close by hand. The Signals tab shows it as "Today"; null for runs from before it.
 */
export class DtRunScan1766500000000 implements MigrationInterface {
  name = 'DtRunScan1766500000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_run` ADD `scan` json NULL AFTER `overview`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_run` DROP `scan`');
  }
}
