import { MigrationInterface, QueryRunner } from 'typeorm';

/** How each coin of the list has moved (falls, recoveries, daily range, link with BTC), measured weekly. */
export class DtCoinFacts1766900000000 implements MigrationInterface {
  name = 'DtCoinFacts1766900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `dt_coin_facts` (`symbol` varchar(20) NOT NULL, `facts` json NULL, `computedAt` datetime(3) NOT NULL, PRIMARY KEY (`symbol`)) ' +
        'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_coin_facts`');
  }
}
