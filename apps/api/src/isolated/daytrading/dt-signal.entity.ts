import type { DtCandle, DtConfidence, DtRisk, DtSignalOutcome, DtSignalSource } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import { decimal } from './decimal';

/**
 * A setup: a limit buy the Day Trader agent wrote (with what its analysis saw), or one you made by hand. Its 30m
 * chart and its result (graded by the agent) are written to it later. Listed newest first by id (UUID v7).
 */
@Entity('dt_signal')
@Index('idx_dt_signal_run', ['runId'])
export class DtSignalEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36, nullable: true }) runId: string | null;
  @Column({ type: 'varchar', length: 8 }) source: DtSignalSource;
  @Column({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'decimal', precision: 30, scale: 12, transformer: decimal }) entry: number;
  @Column({ type: 'decimal', precision: 30, scale: 12, transformer: decimal }) tp: number;
  @Column({ type: 'decimal', precision: 30, scale: 12, transformer: decimal }) sl: number;
  @Column({ type: 'decimal', precision: 10, scale: 4, transformer: decimal }) rr: number;
  @Column({ type: 'varchar', length: 10 }) risk: DtRisk;
  @Column({ type: 'varchar', length: 8, nullable: true }) confidence: DtConfidence | null;
  @Column({ type: 'text' }) rationale: string;
  @Column({ type: 'json', select: false }) analysis: object;
  @Column({ type: 'json', select: false }) chart: DtCandle[];
  @Column({ type: 'int' }) chartCandles: number;
  @Column({ type: 'datetime', precision: 3 }) validFrom: Date;
  @Column({ type: 'datetime', precision: 3 }) validTo: Date;
  @Column({ type: 'varchar', length: 12, nullable: true }) outcome: DtSignalOutcome | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) filledAt: Date | null;
  @Column({ type: 'decimal', precision: 30, scale: 12, nullable: true, transformer: decimal }) exitPrice: number | null;
  @Column({ type: 'decimal', precision: 10, scale: 4, nullable: true, transformer: decimal }) rMultiple: number | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) gradedAt: Date | null;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
