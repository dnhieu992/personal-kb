import { MigrationInterface, QueryRunner } from 'typeorm';

/** The owner's own analyses (Day Trading → Analyze): text and screenshots. */
export class DtAnalysis1767300000000 implements MigrationInterface {
  name = 'DtAnalysis1767300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'CREATE TABLE `dt_analysis` (' +
        '`id` char(36) NOT NULL, `text` mediumtext NOT NULL, `images` json NOT NULL, `createdAt` datetime(3) NOT NULL, `updatedAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`id`)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE `dt_analysis`');
  }
}
