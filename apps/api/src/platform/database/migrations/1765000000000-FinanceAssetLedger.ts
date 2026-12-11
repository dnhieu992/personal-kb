import { MigrationInterface, QueryRunner } from 'typeorm';
import { newId as v7 } from '../ids';

/**
 * Finance asset ledger (deposits / withdrawals / transfers between categories). No data comes over from
 * market-analysis: the book starts with the two non-trading buckets (Spot, Wallet) and ONE deposit into
 * Spot worth everything already spent buying coins (non-transfer buys in finance_transaction), dated at
 * the first buy — so the book opens balanced against the portfolios.
 */
export class FinanceAssetLedger1765000000000 implements MigrationInterface {
  name = 'FinanceAssetLedger1765000000000';

  async up(q: QueryRunner): Promise<void> {
    const opts = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      'CREATE TABLE `finance_asset_category` (`id` char(36) NOT NULL, `key` varchar(30) NOT NULL, `label` varchar(60) NOT NULL, ' +
        '`sortOrder` int NOT NULL DEFAULT 0, `createdAt` datetime(3) NOT NULL, PRIMARY KEY (`id`), UNIQUE INDEX `uq_finance_asset_category_key` (`key`)) ' + opts,
    );
    await q.query(
      'CREATE TABLE `finance_asset_transaction` (`id` char(36) NOT NULL, `type` varchar(10) NOT NULL, `amountUsdt` decimal(20,8) NOT NULL, ' +
        '`fromCategoryId` char(36) NULL, `toCategoryId` char(36) NULL, `note` text NULL, `occurredAt` datetime(3) NOT NULL, `createdAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`id`), INDEX `idx_finance_asset_tx_time` (`occurredAt`), ' +
        "CONSTRAINT `ck_finance_asset_tx_type` CHECK (`type` IN ('DEPOSIT','WITHDRAW','TRANSFER')), " +
        'CONSTRAINT `fk_finance_asset_tx_from` FOREIGN KEY (`fromCategoryId`) REFERENCES `finance_asset_category`(`id`), ' +
        'CONSTRAINT `fk_finance_asset_tx_to` FOREIGN KEY (`toCategoryId`) REFERENCES `finance_asset_category`(`id`)) ' + opts,
    );

    const spot = v7();
    await q.query(
      'INSERT INTO `finance_asset_category` (`id`, `key`, `label`, `sortOrder`, `createdAt`) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3)), (?, ?, ?, ?, UTC_TIMESTAMP(3))',
      [spot, 'spot', 'Spot', 0, v7(), 'wallet', 'Wallet', 1],
    );
    const [row] = await q.query(
      "SELECT COALESCE(SUM(`totalValue`), 0) AS spent, MIN(`transactedAt`) AS firstBuy FROM `finance_transaction` " +
        "WHERE `type` = 'buy' AND (`note` IS NULL OR `note` NOT LIKE '[transfer]%')",
    );
    if (Number(row.spent) > 0) {
      await q.query(
        'INSERT INTO `finance_asset_transaction` (`id`, `type`, `amountUsdt`, `fromCategoryId`, `toCategoryId`, `note`, `occurredAt`, `createdAt`) ' +
          "VALUES (?, 'DEPOSIT', ?, NULL, ?, ?, ?, UTC_TIMESTAMP(3))",
        [v7(), row.spent, spot, 'Vốn đã dùng để mua coin (khởi tạo sổ)', row.firstBuy],
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `finance_asset_transaction`');
    await q.query('DROP TABLE `finance_asset_category`');
  }
}
