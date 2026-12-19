import { MigrationInterface, QueryRunner } from 'typeorm';

/** Day Trading: the risk level Claude gives each plan (safe / medium / risk / high_risk); null for rule plans. */
export class DtPlanRisk1765200000000 implements MigrationInterface {
  name = 'DtPlanRisk1765200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'ALTER TABLE `dt_plan` ADD `risk` varchar(10) NULL AFTER `claudeDecision`, ' +
        "ADD CONSTRAINT `ck_dt_plan_risk` CHECK (`risk` IS NULL OR `risk` IN ('safe','medium','risk','high_risk'))",
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE `dt_plan` DROP CHECK `ck_dt_plan_risk`, DROP COLUMN `risk`');
  }
}
