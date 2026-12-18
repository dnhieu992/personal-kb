import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Finance → Day Trading (isolated/daytrading: tables dt_*) and the AI credit ledger
 * (platform/ai: ai_credit_topup + token/billing columns on ai_call for API-key calls).
 */
export class DayTradingAiCredit1765100000000 implements MigrationInterface {
  name = 'DayTradingAiCredit1765100000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      "ALTER TABLE `ai_call` ADD `billing` varchar(12) NOT NULL DEFAULT 'subscription', ADD `input_tokens` int NULL, ADD `output_tokens` int NULL, " +
        'ADD `cache_read_tokens` int NULL, ADD `cache_write_tokens` int NULL, ADD `web_search_requests` int NULL, ' +
        'ADD INDEX `idx_ai_call_billing` (`billing`, `created_at`)',
    );
    await q.query(
      'CREATE TABLE `ai_credit_topup` (`id` char(36) NOT NULL, `amount_usd` decimal(12,4) NOT NULL, `note` varchar(200) NULL, ' +
        '`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`)) ' + opts,
    );
    await q.query('CREATE TABLE `dt_watchlist` (`symbol` varchar(20) NOT NULL, `enabled` tinyint NOT NULL DEFAULT 1, `addedAt` datetime(3) NOT NULL, PRIMARY KEY (`symbol`)) ' + opts);
    await q.query(
      'CREATE TABLE `dt_params` (`version` int NOT NULL, `params` json NOT NULL, `source` varchar(100) NOT NULL, `active` tinyint NOT NULL DEFAULT 0, ' +
        '`createdAt` datetime(3) NOT NULL, PRIMARY KEY (`version`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `dt_run` (`id` char(36) NOT NULL, `date` char(10) NOT NULL, `status` varchar(10) NOT NULL, `paramsVersion` int NULL, `overview` text NULL, ' +
        '`btcDowntrend` tinyint NULL, `model` varchar(60) NULL, `costUsd` decimal(10,4) NULL, `error` text NULL, `createdAt` datetime(3) NOT NULL, ' +
        '`finishedAt` datetime(3) NULL, PRIMARY KEY (`id`), INDEX `idx_dt_run_date` (`date`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `dt_plan` (`id` char(36) NOT NULL, `runId` char(36) NOT NULL, `symbol` varchar(20) NOT NULL, `verdict` varchar(10) NOT NULL, ' +
        '`setup` varchar(20) NULL, `entry` decimal(30,12) NULL, `tp` decimal(30,12) NULL, `sl` decimal(30,12) NULL, `rr` decimal(10,4) NULL, ' +
        '`reason` varchar(20) NOT NULL, `indicators` json NOT NULL, `rationale` text NOT NULL, `claudeDecision` varchar(5) NULL, `paramsVersion` int NOT NULL, ' +
        '`btcDowntrend` tinyint NOT NULL DEFAULT 0, `validFrom` datetime(3) NOT NULL, `validTo` datetime(3) NOT NULL, `outcome` varchar(12) NULL, ' +
        '`filledAt` datetime(3) NULL, `exitPrice` decimal(30,12) NULL, `rMultiple` decimal(10,4) NULL, `gradedAt` datetime(3) NULL, PRIMARY KEY (`id`), ' +
        'INDEX `idx_dt_plan_run` (`runId`), INDEX `idx_dt_plan_grading` (`verdict`, `gradedAt`, `validTo`), ' +
        "CONSTRAINT `ck_dt_plan_verdict` CHECK (`verdict` IN ('long','no_trade')), " +
        'CONSTRAINT `fk_dt_plan_run` FOREIGN KEY (`runId`) REFERENCES `dt_run`(`id`) ON DELETE CASCADE) ' + opts,
    );
    await q.query(
      'CREATE TABLE `dt_proposal` (`id` char(36) NOT NULL, `kind` varchar(20) NOT NULL, `summary` text NOT NULL, `baseVersion` int NOT NULL, ' +
        '`after` json NOT NULL, `metrics` json NOT NULL, `status` varchar(10) NOT NULL, `createdAt` datetime(3) NOT NULL, `decidedAt` datetime(3) NULL, ' +
        'PRIMARY KEY (`id`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `dt_backtest` (`id` char(36) NOT NULL, `status` varchar(10) NOT NULL, `days` int NOT NULL, `symbols` json NOT NULL, ' +
        '`paramsVersion` int NOT NULL, `result` json NULL, `proposalId` char(36) NULL, `error` text NULL, `createdAt` datetime(3) NOT NULL, ' +
        '`finishedAt` datetime(3) NULL, PRIMARY KEY (`id`)) ' + opts,
    );
    await q.query('CREATE TABLE `dt_memory` (`id` char(36) NOT NULL, `body` text NOT NULL, `createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`)) ' + opts);
    await q.query('CREATE TABLE `dt_setting` (`key` varchar(40) NOT NULL, `value` text NOT NULL, PRIMARY KEY (`key`)) ' + opts);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['dt_setting', 'dt_memory', 'dt_backtest', 'dt_proposal', 'dt_plan', 'dt_run', 'dt_params', 'dt_watchlist', 'ai_credit_topup']) {
      await q.query(`DROP TABLE \`${t}\``);
    }
    await q.query(
      'ALTER TABLE `ai_call` DROP INDEX `idx_ai_call_billing`, DROP COLUMN `billing`, DROP COLUMN `input_tokens`, DROP COLUMN `output_tokens`, ' +
        'DROP COLUMN `cache_read_tokens`, DROP COLUMN `cache_write_tokens`, DROP COLUMN `web_search_requests`',
    );
  }
}
