import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** One row per Agent API call (who, which route, what came back), so every agent action can be traced. */
@Entity('agent_call')
@Index('idx_agent_call_at', ['at'])
export class AgentCallEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'char', length: 36 }) tokenId: string;
  @Column({ type: 'varchar', length: 60 }) tokenName: string;
  @Column({ type: 'varchar', length: 8 }) method: string;
  @Column({ type: 'varchar', length: 200 }) route: string;
  @Column({ type: 'int' }) status: number;
  @Column({ type: 'int' }) durationMs: number;
  @Column({ type: 'datetime', precision: 3 }) at: Date;
}
