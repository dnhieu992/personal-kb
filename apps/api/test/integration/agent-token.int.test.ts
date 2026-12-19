import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AgentCallEntity } from '../../src/platform/auth/agent-call.entity';
import { AgentTokenEntity } from '../../src/platform/auth/agent-token.entity';
import { AgentTokenService } from '../../src/platform/auth/agent-token.service';
import { freshDb, IT_URL } from './db';

describe.skipIf(!IT_URL)('agent tokens on MySQL 8', () => {
  let ds: DataSource;
  let drop: () => Promise<void>;
  let svc: AgentTokenService;

  beforeAll(async () => {
    ({ ds, drop } = await freshDb([AgentTokenEntity, AgentCallEntity]));
    svc = new AgentTokenService(ds);
  });
  afterAll(async () => drop?.());

  it('creates a token shown once (only its hash is stored), verifies it, and stops after revoke', async () => {
    const t = await svc.create({ name: 'studio-hq', scopes: ['daytrading:read', 'daytrading:write'] });
    expect(t.token).toMatch(/^pkb_agt_/);
    const [row] = await ds.query('SELECT * FROM agent_token');
    expect(JSON.stringify(row)).not.toContain(t.token);
    expect(await svc.verify(t.token)).toMatchObject({ id: t.id, name: 'studio-hq', scopes: ['daytrading:read', 'daytrading:write'] });
    expect(await svc.verify(`${t.token}x`)).toBeNull();
    const listed = await svc.list();
    expect(listed[0]).not.toHaveProperty('token');
    expect(listed[0].prefix).toBe(t.token.slice(0, 12));
    await svc.revoke(t.id);
    expect(await svc.verify(t.token)).toBeNull();
    await expect(svc.revoke('00000000-0000-7000-8000-000000000000')).rejects.toThrow(/not found/);
  });

  it('logs calls and knows when an agent was last seen', async () => {
    expect(await svc.lastSeen()).toBeNull();
    const at = new Date('2026-12-19T03:00:00Z');
    await svc.logCall({ tokenId: 't', tokenName: 'studio-hq', method: 'GET', route: '/api/agent/daytrading/context', status: 200, durationMs: 12, at });
    expect(await svc.lastSeen()).toBe(at.toISOString());
    expect((await svc.calls())[0]).toMatchObject({ tokenName: 'studio-hq', route: '/api/agent/daytrading/context', status: 200 });
  });
});
