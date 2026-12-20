import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Orders placed on the exchange by hand are synced into dt_order (source = 'exchange'): no signal, risk, TP/SL or
 * expiry; sold there in one or more parts (soldQty / sellQuote / sellQuoteFee add up), closed as 'sold'. The ids of
 * the app's own sell orders are kept (exitOrderIds) so the sync never takes them for hand sales, and every hand sale
 * applied is written once to dt_exchange_sell. An exchange order id appears on one row at most.
 */
export class DtExchangeOrders1766000000000 implements MigrationInterface {
  name = 'DtExchangeOrders1766000000000';

  async up(q: QueryRunner): Promise<void> {
    const dec = 'decimal(30,12)';
    await q.query('ALTER TABLE `dt_order` DROP CHECK `ck_dt_order_close`');
    await q.query(
      "ALTER TABLE `dt_order` ADD `source` varchar(10) NOT NULL DEFAULT 'app' AFTER `id`, " +
        'MODIFY `risk` varchar(10) NULL, ' +
        `MODIFY \`tp\` ${dec} NULL, MODIFY \`sl\` ${dec} NULL, MODIFY \`validTo\` datetime(3) NULL, ` +
        `ADD \`soldQty\` ${dec} NULL AFTER \`sellQty\`, ADD \`sellQuote\` ${dec} NULL AFTER \`soldQty\`, ADD \`sellQuoteFee\` ${dec} NULL AFTER \`sellQuote\`, ` +
        'ADD `exitOrderIds` text NULL AFTER `exchangeOrderId`, ' +
        'ADD UNIQUE INDEX `uq_dt_order_exchange_id` (`exchangeOrderId`), ' +
        "ADD CONSTRAINT `ck_dt_order_source` CHECK (`source` IN ('app','exchange')), " +
        "ADD CONSTRAINT `ck_dt_order_close` CHECK (`closeReason` IS NULL OR `closeReason` IN ('tp','sl','manual','sold','cancelled','expired','rejected'))",
    );
    await q.query(
      'CREATE TABLE `dt_exchange_sell` (`exchangeOrderId` varchar(64) NOT NULL, `symbol` varchar(20) NOT NULL, ' +
        `\`qty\` ${dec} NOT NULL, \`appliedQty\` ${dec} NOT NULL, \`soldAt\` datetime(3) NOT NULL, \`createdAt\` datetime(3) NOT NULL, ` +
        'PRIMARY KEY (`exchangeOrderId`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_exchange_sell`');
    await q.query("DELETE FROM `dt_order` WHERE `source` = 'exchange'");
    await q.query("UPDATE `dt_order` SET `closeReason` = 'manual' WHERE `closeReason` = 'sold'");
    await q.query('ALTER TABLE `dt_order` DROP CHECK `ck_dt_order_close`');
    await q.query('ALTER TABLE `dt_order` DROP CHECK `ck_dt_order_source`');
    await q.query(
      'ALTER TABLE `dt_order` DROP INDEX `uq_dt_order_exchange_id`, DROP `source`, DROP `soldQty`, DROP `sellQuote`, DROP `sellQuoteFee`, DROP `exitOrderIds`, ' +
        'MODIFY `risk` varchar(10) NOT NULL, MODIFY `tp` decimal(30,12) NOT NULL, MODIFY `sl` decimal(30,12) NOT NULL, MODIFY `validTo` datetime(3) NOT NULL, ' +
        "ADD CONSTRAINT `ck_dt_order_close` CHECK (`closeReason` IS NULL OR `closeReason` IN ('tp','sl','manual','cancelled','expired','rejected'))",
    );
  }
}
