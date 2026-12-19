import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One agent signal per coin per Vietnam day (UTC+7): removes a day's earlier agent signals of a coin that has a newer
 * one that day, unless the earlier one has an order or a result. The app enforces the rule from now on.
 */
export class DtOneSignalPerDay1765900000000 implements MigrationInterface {
  name = 'DtOneSignalPerDay1765900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      DELETE s FROM dt_signal s
      JOIN dt_signal n
        ON n.source = 'agent' AND n.symbol = s.symbol AND n.id <> s.id
       AND DATE(DATE_ADD(n.createdAt, INTERVAL 7 HOUR)) = DATE(DATE_ADD(s.createdAt, INTERVAL 7 HOUR))
       AND (n.createdAt > s.createdAt OR (n.createdAt = s.createdAt AND n.id > s.id))
      LEFT JOIN dt_order o ON o.signalId = s.id
      WHERE s.source = 'agent' AND s.outcome IS NULL AND o.id IS NULL`);
  }

  async down(): Promise<void> {
    // removed duplicates are not restored
  }
}
