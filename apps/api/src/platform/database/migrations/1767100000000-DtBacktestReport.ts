import { MigrationInterface, QueryRunner } from 'typeorm';

/** Dry runs of the auto trader on the past, for the Backtest tab. */
export class DtBacktestReport1767100000000 implements MigrationInterface {
  name = 'DtBacktestReport1767100000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `dt_backtest_report` (`id` varchar(40) NOT NULL, `report` json NOT NULL, `updatedAt` datetime(3) NOT NULL, PRIMARY KEY (`id`)) ' +
        'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_backtest_report`');
  }
}
