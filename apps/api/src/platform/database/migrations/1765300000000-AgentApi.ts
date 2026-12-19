import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Agent API: agent tokens (sha256 only) and the log of their calls (platform/auth), plus Day Trading's
 * "analyse now" requests and the evidence of a suggested lesson. The old planner tables (dt_params, dt_backtest)
 * and the AI credit ledger stay in place, unused: no data is dropped.
 */
export class AgentApi1765300000000 implements MigrationInterface {
  name = 'AgentApi1765300000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      'CREATE TABLE `agent_token` (`id` char(36) NOT NULL, `name` varchar(60) NOT NULL, `tokenHash` char(64) NOT NULL, `prefix` varchar(20) NOT NULL, ' +
        '`scopes` json NOT NULL, `createdAt` datetime(3) NOT NULL, `lastUsedAt` datetime(3) NULL, `revokedAt` datetime(3) NULL, ' +
        'PRIMARY KEY (`id`), UNIQUE INDEX `uq_agent_token_hash` (`tokenHash`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `agent_call` (`id` char(36) NOT NULL, `tokenId` char(36) NOT NULL, `tokenName` varchar(60) NOT NULL, `method` varchar(8) NOT NULL, ' +
        '`route` varchar(200) NOT NULL, `status` int NOT NULL, `durationMs` int NOT NULL, `at` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`id`), INDEX `idx_agent_call_at` (`at`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `dt_request` (`id` char(36) NOT NULL, `note` varchar(500) NOT NULL, `status` varchar(10) NOT NULL, `message` text NULL, ' +
        '`createdAt` datetime(3) NOT NULL, `claimedAt` datetime(3) NULL, `doneAt` datetime(3) NULL, ' +
        'PRIMARY KEY (`id`), INDEX `idx_dt_request_status` (`status`, `createdAt`), ' +
        "CONSTRAINT `ck_dt_request_status` CHECK (`status` IN ('pending','claimed','done','failed'))) " + opts,
    );
    await q.query('ALTER TABLE `dt_proposal` ADD `evidence` text NULL AFTER `summary`');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_proposal` DROP COLUMN `evidence`');
    await q.query('DROP TABLE `dt_request`');
    await q.query('DROP TABLE `agent_call`');
    await q.query('DROP TABLE `agent_token`');
  }
}
