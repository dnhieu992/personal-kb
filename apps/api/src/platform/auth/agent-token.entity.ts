import type { AgentScope } from '@pkb/contracts';
import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** A token an outside agent uses for `/agent/*` routes. Only the sha256 of the token is stored. */
@Entity('agent_token')
@Index('uq_agent_token_hash', ['tokenHash'], { unique: true })
export class AgentTokenEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ type: 'varchar', length: 60 }) name: string;
  @Column({ type: 'char', length: 64 }) tokenHash: string;
  @Column({ type: 'varchar', length: 20 }) prefix: string;
  @Column({ type: 'json' }) scopes: AgentScope[];
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) lastUsedAt: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) revokedAt: Date | null;
}
