import type { DtRunScan } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/**
 * One analysis run of the agent: its market overview, its model and what the Swing Trader's scan saw; its signals
 * point to it (dt_signal.runId).
 */
@Entity('dt_run')
@Index('idx_dt_run_date', ['date'])
export class DtRunEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  /** UTC day the plans are for (YYYY-MM-DD) */
  @Column({ type: 'char', length: 10 }) date: string;
  @Column({ type: 'varchar', length: 10 }) status: 'queued' | 'running' | 'done' | 'failed';
  /** old indicator planner only */
  @Column({ type: 'int', nullable: true }) paramsVersion: number | null;
  @Column({ type: 'text', nullable: true }) overview: string | null;
  /** what the Swing Trader's daily scan saw (gate, breakouts, coins nearest to one); null for any other run */
  @Column({ type: 'json', nullable: true }) scan: DtRunScan | null;
  @Column({ type: 'boolean', nullable: true }) btcDowntrend: boolean | null;
  @Column({ type: 'varchar', length: 60, nullable: true }) model: string | null;
  @Column({ type: 'decimal', precision: 10, scale: 4, nullable: true, transformer: decimal }) costUsd: number | null;
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) finishedAt: Date | null;
}
