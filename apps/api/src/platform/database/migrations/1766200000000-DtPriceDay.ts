import { MigrationInterface, QueryRunner } from 'typeorm';

/** Each coin's daily swing from the open (up to the high, down to the low, %), recorded at 00:00 UTC. */
export class DtPriceDay1766200000000 implements MigrationInterface {
  name = 'DtPriceDay1766200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `dt_price_day` (' +
        '`symbol` varchar(20) NOT NULL, `day` char(10) NOT NULL, ' +
        '`upPct` decimal(12,4) NOT NULL, `downPct` decimal(12,4) NOT NULL, `createdAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`symbol`, `day`), KEY `idx_dt_price_day_day` (`day`)' +
        ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_price_day`');
  }
}
