import type { DtBacktestReport } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A dry run of the auto trader on the past, whole as the agent sent it (dt_backtest is an unused table of an old version). */
@Entity('dt_backtest_report')
export class DtBacktestReportEntity {
  /** the name the agent gave the run; sent again it replaces the report */
  @PrimaryColumn({ type: 'varchar', length: 40 }) id: string;
  @Column({ type: 'json' }) report: DtBacktestReport;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
