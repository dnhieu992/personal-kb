import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/** One row per model call: which module/purpose, how long, did it work. */
@Entity('ai_call')
@Index(['createdAt'])
@Index('idx_ai_call_billing', ['billing', 'createdAt'])
export class AiCallEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 40 }) module: string;
  @Column({ type: 'varchar', length: 80 }) purpose: string;
  @Column({ type: 'varchar', length: 60 }) model: string;
  @Column({ name: 'duration_ms', type: 'int' }) durationMs: number;
  @Column({ type: 'varchar', length: 10 }) status: 'ok' | 'error';
  @Column({ type: 'text', nullable: true }) error: string | null;
  @Column({ name: 'cost_usd', type: 'decimal', precision: 10, scale: 4, nullable: true }) costUsd: string | null;
  /** 'subscription' = headless Claude Code on the server's claude.ai login (cost is the SDK's estimate, not billed);
   *  'api' = ANTHROPIC_API_KEY, billed against the AI credit (cost from the price table in contracts). */
  @Column({ type: 'varchar', length: 12, default: 'subscription' }) billing: 'subscription' | 'api';
  @Column({ name: 'input_tokens', type: 'int', nullable: true }) inputTokens: number | null;
  @Column({ name: 'output_tokens', type: 'int', nullable: true }) outputTokens: number | null;
  @Column({ name: 'cache_read_tokens', type: 'int', nullable: true }) cacheReadTokens: number | null;
  @Column({ name: 'cache_write_tokens', type: 'int', nullable: true }) cacheWriteTokens: number | null;
  @Column({ name: 'web_search_requests', type: 'int', nullable: true }) webSearchRequests: number | null;
  @CreateDateColumn({ name: 'created_at', precision: 3 }) createdAt: Date;
}
