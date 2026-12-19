import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Day Trading v3 (docs/v2/day-trading-v3.md): signals written by the agent (with their analysis and 30m chart),
 * real orders reshaped for the exchange flow, and the size setup by risk level. The agent's long plans in dt_plan
 * are copied into dt_signal; dt_plan and the other v2 tables stay, unused (no data dropped).
 */
export class DayTradingV31765500000000 implements MigrationInterface {
  name = 'DayTradingV31765500000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    const dec = 'decimal(30,12)';
    await q.query(
      'CREATE TABLE `dt_signal` (`id` char(36) NOT NULL, `runId` char(36) NULL, `source` varchar(8) NOT NULL, `symbol` varchar(20) NOT NULL, ' +
        `\`entry\` ${dec} NOT NULL, \`tp\` ${dec} NOT NULL, \`sl\` ${dec} NOT NULL, \`rr\` decimal(10,4) NOT NULL, ` +
        '`risk` varchar(10) NOT NULL, `confidence` varchar(8) NULL, `rationale` text NOT NULL, `analysis` json NOT NULL, `chart` json NOT NULL, ' +
        '`chartCandles` int NOT NULL, `validFrom` datetime(3) NOT NULL, `validTo` datetime(3) NOT NULL, `outcome` varchar(12) NULL, ' +
        `\`filledAt\` datetime(3) NULL, \`exitPrice\` ${dec} NULL, \`rMultiple\` decimal(10,4) NULL, \`gradedAt\` datetime(3) NULL, ` +
        '`createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`), INDEX `idx_dt_signal_run` (`runId`), ' +
        "CONSTRAINT `ck_dt_signal_source` CHECK (`source` IN ('agent','manual')), " +
        "CONSTRAINT `ck_dt_signal_risk` CHECK (`risk` IN ('safe','medium','risk','high_risk')), " +
        'CONSTRAINT `ck_dt_signal_long` CHECK (`sl` < `entry` AND `entry` < `tp`)) ' +
        opts,
    );
    await q.query(
      'INSERT INTO `dt_signal` (`id`, `runId`, `source`, `symbol`, `entry`, `tp`, `sl`, `rr`, `risk`, `confidence`, `rationale`, `analysis`, `chart`, ' +
        '`chartCandles`, `validFrom`, `validTo`, `outcome`, `filledAt`, `exitPrice`, `rMultiple`, `gradedAt`, `createdAt`) ' +
        "SELECT `id`, `runId`, 'agent', `symbol`, `entry`, `tp`, `sl`, COALESCE(`rr`, 0), COALESCE(`risk`, 'high_risk'), " +
        "CASE CAST(JSON_UNQUOTE(JSON_EXTRACT(`indicators`, '$.confidence')) AS UNSIGNED) WHEN 1 THEN 'low' WHEN 2 THEN 'medium' WHEN 3 THEN 'high' ELSE NULL END, " +
        '`rationale`, JSON_OBJECT(), JSON_ARRAY(), 0, `validFrom`, `validTo`, `outcome`, `filledAt`, `exitPrice`, `rMultiple`, `gradedAt`, `validFrom` ' +
        "FROM `dt_plan` WHERE `setup` = 'claude' AND `verdict` = 'long' AND `entry` IS NOT NULL AND `sl` < `entry` AND `entry` < `tp`",
    );
    // dt_order came yesterday with no writer (no exchange keys yet): reshape it for the real flow.
    const [{ n }] = (await q.query('SELECT COUNT(*) AS n FROM `dt_order`')) as { n: string | number }[];
    if (Number(n) > 0) throw new Error('dt_order is not empty: reshape it by hand');
    await q.query('DROP TABLE `dt_order`');
    await q.query(
      'CREATE TABLE `dt_order` (`id` char(36) NOT NULL, `signalId` char(36) NULL, `symbol` varchar(20) NOT NULL, `status` varchar(10) NOT NULL, ' +
        `\`risk\` varchar(10) NOT NULL, \`sizeUsdt\` decimal(20,8) NOT NULL, \`price\` ${dec} NOT NULL, \`qty\` ${dec} NOT NULL, ` +
        `\`tp\` ${dec} NOT NULL, \`sl\` ${dec} NOT NULL, \`filledQty\` ${dec} NULL, \`filledPrice\` ${dec} NULL, \`buyQuote\` ${dec} NULL, ` +
        `\`buyQuoteFee\` ${dec} NULL, \`filledAt\` datetime(3) NULL, \`sellQty\` ${dec} NULL, \`ocoListId\` bigint NULL, \`exitPrice\` ${dec} NULL, ` +
        '`closedAt` datetime(3) NULL, `closeReason` varchar(10) NULL, `pnlUsdt` decimal(30,8) NULL, `exchangeOrderId` varchar(64) NULL, ' +
        '`error` text NULL, `validTo` datetime(3) NOT NULL, `createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`), ' +
        'INDEX `idx_dt_order_status` (`status`, `id`), INDEX `idx_dt_order_signal` (`signalId`), ' +
        "CONSTRAINT `ck_dt_order_status` CHECK (`status` IN ('pending','open','closed')), " +
        "CONSTRAINT `ck_dt_order_close` CHECK (`closeReason` IS NULL OR `closeReason` IN ('tp','sl','manual','cancelled','expired','rejected'))) " +
        opts,
    );
    await q.query(
      'CREATE TABLE `dt_size_setup` (`symbol` varchar(20) NOT NULL, `safe` decimal(20,2) NOT NULL, `medium` decimal(20,2) NOT NULL, ' +
        '`risk` decimal(20,2) NOT NULL, `highRisk` decimal(20,2) NOT NULL, `maxOpenUsdt` decimal(20,2) NULL, `updatedAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`symbol`), CONSTRAINT `ck_dt_size_nonneg` CHECK (`safe` >= 0 AND `medium` >= 0 AND `risk` >= 0 AND `highRisk` >= 0)) ' +
        opts,
    );
    // Every level starts at 0 (no orders) until you set the sizes.
    await q.query("INSERT INTO `dt_size_setup` VALUES ('*', 0, 0, 0, 0, 0, NOW(3))");
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_size_setup`');
    await q.query('DROP TABLE `dt_order`');
    await q.query(
      'CREATE TABLE `dt_order` (`id` char(36) NOT NULL, `planId` char(36) NULL, `symbol` varchar(20) NOT NULL, `status` varchar(10) NOT NULL, ' +
        '`price` decimal(30,12) NOT NULL, `qty` decimal(30,12) NOT NULL, `tp` decimal(30,12) NULL, `sl` decimal(30,12) NULL, ' +
        '`filledPrice` decimal(30,12) NULL, `filledAt` datetime(3) NULL, `exitPrice` decimal(30,12) NULL, `closedAt` datetime(3) NULL, ' +
        '`closeReason` varchar(10) NULL, `pnlUsdt` decimal(30,8) NULL, `exchangeOrderId` varchar(64) NULL, `createdAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`id`), INDEX `idx_dt_order_status` (`status`, `id`), INDEX `idx_dt_order_plan` (`planId`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
    await q.query('DROP TABLE `dt_signal`');
  }
}
