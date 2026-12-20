import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * TP and SL can be set one at a time: with only one of them, the position's exit is a single sell order on the
 * exchange (a limit for TP, a stop-limit for SL) kept in exitOrderId; with both, it is still an OCO (ocoListId).
 */
export class DtExitOrder1766100000000 implements MigrationInterface {
  name = 'DtExitOrder1766100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` ADD `exitOrderId` varchar(64) NULL AFTER `ocoListId`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` DROP `exitOrderId`');
  }
}
