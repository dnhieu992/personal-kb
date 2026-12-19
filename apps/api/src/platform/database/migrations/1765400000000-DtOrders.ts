import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Day Trading: the real-order table (empty until exchange keys, phase 3) and an index for the paged signal list
 * (agent plans newest first).
 */
export class DtOrders1765400000000 implements MigrationInterface {
  name = "DtOrders1765400000000";

  async up(q: QueryRunner): Promise<void> {
    const dec = "decimal(30,12)";
    await q.query(
      "CREATE TABLE `dt_order` (`id` char(36) NOT NULL, `planId` char(36) NULL, `symbol` varchar(20) NOT NULL, `status` varchar(10) NOT NULL, " +
        `\`price\` ${dec} NOT NULL, \`qty\` ${dec} NOT NULL, \`tp\` ${dec} NULL, \`sl\` ${dec} NULL, \`filledPrice\` ${dec} NULL, ` +
        `\`filledAt\` datetime(3) NULL, \`exitPrice\` ${dec} NULL, \`closedAt\` datetime(3) NULL, \`closeReason\` varchar(10) NULL, ` +
        "`pnlUsdt` decimal(30,8) NULL, `exchangeOrderId` varchar(64) NULL, `createdAt` datetime(3) NOT NULL, " +
        "PRIMARY KEY (`id`), INDEX `idx_dt_order_status` (`status`, `id`), INDEX `idx_dt_order_plan` (`planId`), " +
        "CONSTRAINT `ck_dt_order_status` CHECK (`status` IN ('pending','open','closed')), " +
        "CONSTRAINT `ck_dt_order_close` CHECK (`closeReason` IS NULL OR `closeReason` IN ('tp','sl','manual','cancelled','expired'))) " +
        "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci",
    );
    await q.query(
      "CREATE INDEX `idx_dt_plan_signals` ON `dt_plan` (`setup`, `verdict`, `id`)",
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query("DROP INDEX `idx_dt_plan_signals` ON `dt_plan`");
    await q.query("DROP TABLE `dt_order`");
  }
}
