import type { DtMetrics, DtRunStatus } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/** One backtest of the active params (plus the walk-forward tuning that may produce a proposal). */
@Entity('dt_backtest')
export class DtBacktestEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 10 }) status: DtRunStatus;
  @Column({ type: 'int' }) days: number;
  @Column({ type: 'json' }) symbols: string[];
  @Column({ type: 'int' }) paramsVersion: number;
  @Column({ type: 'json', nullable: true }) result: { overall: DtMetrics; bySymbol: Record<string, DtMetrics>; bySetup: Record<string, DtMetrics> } | null;
  @Column({ type: 'char', length: 36, nullable: true }) proposalId: string | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) finishedAt: Date | null;
}
