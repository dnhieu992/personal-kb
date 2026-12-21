import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Who placed an order from this app: `user` (the page) or `agent` (the Day Trader agent's API); null for a buy placed
 * on the exchange by hand, and for orders from before this column (they cannot be told apart).
 */
export class DtOrderPlacedBy1766400000000 implements MigrationInterface {
  name = 'DtOrderPlacedBy1766400000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` ADD `placedBy` varchar(10) NULL AFTER `source`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` DROP `placedBy`');
  }
}
