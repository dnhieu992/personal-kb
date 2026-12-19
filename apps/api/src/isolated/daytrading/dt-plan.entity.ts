import type { DtNoTradeReason, DtOutcome, DtRisk, DtSetup } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/** The plan for one coin in a run (a dry-run limit buy, or no trade) and, once its 24 hours are over, its grade. */
@Entity('dt_plan')
@Index('idx_dt_plan_run', ['runId'])
@Index('idx_dt_plan_grading', ['verdict', 'gradedAt', 'validTo'])
@Index('idx_dt_plan_signals', ['setup', 'verdict', 'id'])
export class DtPlanEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36 }) runId: string;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'varchar', length: 10 }) verdict: 'long' | 'no_trade';
  @Column({ type: 'varchar', length: 20, nullable: true }) setup: DtSetup | null;
  @Column({ type: 'decimal', precision: 30, scale: 12, nullable: true, transformer: decimal }) entry: number | null;
  @Column({ type: 'decimal', precision: 30, scale: 12, nullable: true, transformer: decimal }) tp: number | null;
  @Column({ type: 'decimal', precision: 30, scale: 12, nullable: true, transformer: decimal }) sl: number | null;
  @Column({ type: 'decimal', precision: 10, scale: 4, nullable: true, transformer: decimal }) rr: number | null;
  @Column({ type: 'varchar', length: 20 }) reason: DtNoTradeReason | 'setup';
  @Column({ type: 'json' }) indicators: Record<string, number>;
  @Column({ type: 'text' }) rationale: string;
  @Column({ type: 'varchar', length: 5, nullable: true }) claudeDecision: 'keep' | 'skip' | null;
  @Column({ type: 'varchar', length: 10, nullable: true }) risk: DtRisk | null;
  /** old indicator planner's params version; 0 for agent plans */
  @Column({ type: 'int' }) paramsVersion: number;
  @Column({ type: 'boolean', default: false }) btcDowntrend: boolean;
  @Column({ type: 'datetime', precision: 3 }) validFrom: Date;
  @Column({ type: 'datetime', precision: 3 }) validTo: Date;
  @Column({ type: 'varchar', length: 12, nullable: true }) outcome: DtOutcome | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) filledAt: Date | null;
  @Column({ type: 'decimal', precision: 30, scale: 12, nullable: true, transformer: decimal }) exitPrice: number | null;
  @Column({ type: 'decimal', precision: 10, scale: 4, nullable: true, transformer: decimal }) rMultiple: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) gradedAt: Date | null;
}
