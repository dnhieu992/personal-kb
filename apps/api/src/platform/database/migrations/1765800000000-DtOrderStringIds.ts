import { MigrationInterface, QueryRunner } from 'typeorm';

/** BingX order and OCO list ids exceed 2^53: the OCO list id is kept as text, like the exchange order id. */
export class DtOrderStringIds1765800000000 implements MigrationInterface {
  name = 'DtOrderStringIds1765800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` MODIFY `ocoListId` varchar(64) NULL');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_order` MODIFY `ocoListId` bigint NULL');
  }
}
