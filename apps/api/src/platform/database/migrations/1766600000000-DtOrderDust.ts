import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Coins a buy brought that are too few to sell (under one lot step once the fee in the coin is taken): they stay in
 * the wallet, so the profit leaves them out instead of counting their cost as a loss (0.001 BNB is 1.5% of a 30 USDT
 * order). Null on earlier rows: closed ones keep their profit, open ones are filled in by the next sync.
 */
export class DtOrderDust1766600000000 implements MigrationInterface {
  name = 'DtOrderDust1766600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` ADD `dustQty` decimal(30,12) NULL AFTER `sellQty`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` DROP `dustQty`');
  }
}
