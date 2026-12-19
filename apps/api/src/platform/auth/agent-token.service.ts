import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { AgentCall, AgentScope, AgentToken, AgentTokenCreated, AgentTokenInput } from '@pkb/contracts';
import { DataSource, IsNull } from 'typeorm';
import { newId } from '../database/ids';
import { AgentCallEntity } from './agent-call.entity';
import { displayPrefix, hashAgentToken, newAgentToken } from './agent-token';
import { AgentTokenEntity } from './agent-token.entity';

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const toToken = (t: AgentTokenEntity): AgentToken => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  scopes: t.scopes,
  createdAt: t.createdAt.toISOString(),
  lastUsedAt: iso(t.lastUsedAt),
  revokedAt: iso(t.revokedAt),
});

/** Agent tokens: create (shown once), list, revoke, verify, and the log of calls made with them. */
@Injectable()
export class AgentTokenService {
  private readonly logger = new Logger('AgentApi');

  constructor(private readonly db: DataSource) {}

  async create(dto: AgentTokenInput): Promise<AgentTokenCreated> {
    const token = newAgentToken();
    const row: AgentTokenEntity = {
      id: newId(),
      name: dto.name,
      tokenHash: hashAgentToken(token),
      prefix: displayPrefix(token),
      scopes: dto.scopes,
      createdAt: new Date(),
      lastUsedAt: null,
      revokedAt: null,
    };
    await this.db.manager.insert(AgentTokenEntity, row);
    return { ...toToken(row), token };
  }

  async list(): Promise<AgentToken[]> {
    return (await this.db.manager.find(AgentTokenEntity, { order: { createdAt: 'DESC' } })).map(toToken);
  }

  async revoke(id: string): Promise<AgentToken> {
    const row = await this.db.manager.findOneBy(AgentTokenEntity, { id });
    if (!row) throw new NotFoundException('Token not found.');
    if (!row.revokedAt) {
      row.revokedAt = new Date();
      await this.db.manager.update(AgentTokenEntity, { id }, { revokedAt: row.revokedAt });
    }
    return toToken(row);
  }

  /** The live (not revoked) token with this value, or null. Marks it used. */
  async verify(token: string): Promise<{ id: string; name: string; scopes: AgentScope[] } | null> {
    const row = await this.db.manager.findOneBy(AgentTokenEntity, { tokenHash: hashAgentToken(token), revokedAt: IsNull() });
    if (!row) return null;
    void this.db.manager.update(AgentTokenEntity, { id: row.id }, { lastUsedAt: new Date() }).catch(() => undefined);
    return { id: row.id, name: row.name, scopes: row.scopes };
  }

  async logCall(c: Omit<AgentCallEntity, 'id'>) {
    try {
      await this.db.manager.insert(AgentCallEntity, { id: newId(), ...c, route: c.route.slice(0, 200) });
    } catch (e) {
      this.logger.warn(`agent_call log failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async calls(limit = 100): Promise<AgentCall[]> {
    const rows = await this.db.manager.find(AgentCallEntity, { order: { at: 'DESC' }, take: Math.min(Math.max(limit, 1), 500) });
    return rows.map((r) => ({ id: r.id, tokenName: r.tokenName, method: r.method, route: r.route, status: r.status, durationMs: r.durationMs, at: r.at.toISOString() }));
  }

  /** When any agent last called the API (null: never). */
  async lastSeen(): Promise<string | null> {
    const row = await this.db.manager.findOne(AgentCallEntity, { where: {}, order: { at: 'DESC' } });
    return row ? row.at.toISOString() : null;
  }
}
