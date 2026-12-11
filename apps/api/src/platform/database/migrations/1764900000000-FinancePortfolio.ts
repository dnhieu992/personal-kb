import { MigrationInterface, QueryRunner } from 'typeorm';

/** Finance → My Portfolio (isolated/finance): portfolios, their transaction ledger, per-coin notes. */
export class FinancePortfolio1764900000000 implements MigrationInterface {
  name = 'FinancePortfolio1764900000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      'CREATE TABLE `finance_portfolio` (`id` char(36) NOT NULL, `name` varchar(100) NOT NULL, `description` text NULL, ' +
        '`totalCapital` decimal(20,2) NULL, `createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `finance_transaction` (`id` char(36) NOT NULL, `portfolioId` char(36) NOT NULL, `coinId` varchar(20) NOT NULL, ' +
        "`type` varchar(4) NOT NULL, `price` decimal(20,8) NOT NULL, `amount` decimal(20,8) NOT NULL, `totalValue` decimal(20,8) NOT NULL, " +
        '`fee` decimal(20,8) NOT NULL DEFAULT 0, `note` text NULL, `images` json NOT NULL, `transactedAt` datetime(3) NOT NULL, ' +
        '`createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`), INDEX `idx_finance_tx_coin` (`portfolioId`, `coinId`), ' +
        "CONSTRAINT `ck_finance_tx_type` CHECK (`type` IN ('buy','sell')), " +
        'CONSTRAINT `fk_finance_tx_portfolio` FOREIGN KEY (`portfolioId`) REFERENCES `finance_portfolio`(`id`) ON DELETE CASCADE) ' + opts,
    );
    await q.query(
      'CREATE TABLE `finance_holding_note` (`portfolioId` char(36) NOT NULL, `coinId` varchar(20) NOT NULL, `note` text NOT NULL, ' +
        'PRIMARY KEY (`portfolioId`, `coinId`), ' +
        'CONSTRAINT `fk_finance_note_portfolio` FOREIGN KEY (`portfolioId`) REFERENCES `finance_portfolio`(`id`) ON DELETE CASCADE) ' + opts,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `finance_holding_note`');
    await q.query('DROP TABLE `finance_transaction`');
    await q.query('DROP TABLE `finance_portfolio`');
  }
}
