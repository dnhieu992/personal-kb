import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A signal is graded only once its validity is over. On 2026-12-19 the agent's grader, running against a kb that did
 * not filter by state yet, wrote "not_filled" on signals that were still valid. Clears every result written before its
 * signal ended, so it is graded again at the right time (the API now refuses such results).
 */
export class ResetPrematureGrades1765700000000 implements MigrationInterface {
  name = 'ResetPrematureGrades1765700000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'UPDATE `dt_signal` SET `outcome` = NULL, `filledAt` = NULL, `exitPrice` = NULL, `rMultiple` = NULL, `gradedAt` = NULL ' +
        'WHERE `gradedAt` IS NOT NULL AND `gradedAt` < `validTo`',
    );
  }

  async down(): Promise<void> {
    // the wrong results are not restored
  }
}
