import { MigrationInterface, QueryRunner } from 'typeorm';

/** Learning the owner's way of trading: why each trade was made, what the agent drew from it, and its tests against new trades. */
export class DtJournalStyle1767200000000 implements MigrationInterface {
  name = 'DtJournalStyle1767200000000';

  async up(q: QueryRunner): Promise<void> {
    const end = ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    await q.query(
      'CREATE TABLE `dt_journal` (' +
        '`id` char(36) NOT NULL, `kind` varchar(10) NOT NULL, `symbol` varchar(20) NOT NULL, `orderId` varchar(64) NULL, `reason` text NOT NULL, ' +
        '`detail` json NOT NULL, `at` datetime(3) NOT NULL, `notedAt` datetime(3) NULL, ' +
        'PRIMARY KEY (`id`), KEY `idx_dt_journal_order` (`orderId`), KEY `idx_dt_journal_kind` (`kind`, `at`)' + end,
    );
    await q.query(
      'CREATE TABLE `dt_style` (' +
        '`id` char(36) NOT NULL, `kind` varchar(10) NOT NULL, `topic` varchar(10) NOT NULL, `text` text NOT NULL, `state` varchar(10) NOT NULL, ' +
        '`answer` text NOT NULL, `detail` json NOT NULL, `createdAt` datetime(3) NOT NULL, `updatedAt` datetime(3) NOT NULL, PRIMARY KEY (`id`)' + end,
    );
    await q.query(
      'CREATE TABLE `dt_exam` (' +
        '`orderId` varchar(64) NOT NULL, `symbol` varchar(20) NOT NULL, `at` datetime(3) NOT NULL, `options` json NOT NULL, `pick` varchar(20) NULL, ' +
        '`entry` double NULL, `tp` double NULL, `why` text NOT NULL, `yours` json NOT NULL, `takenAt` datetime(3) NOT NULL, ' +
        'PRIMARY KEY (`orderId`), KEY `idx_dt_exam_at` (`at`)' + end,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['dt_exam', 'dt_style', 'dt_journal']) await q.query(`DROP TABLE \`${t}\``);
  }
}
