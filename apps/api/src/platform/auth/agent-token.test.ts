import { describe, expect, it } from 'vitest';
import { bearerAgentToken, displayPrefix, hashAgentToken, hasScope, newAgentToken, sameHash } from './agent-token';

describe('agent tokens', () => {
  it('are long, random and prefixed; the hash is stable and not the token', () => {
    const a = newAgentToken();
    const b = newAgentToken();
    expect(a).toMatch(/^pkb_agt_[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(hashAgentToken(a)).toBe(hashAgentToken(a));
    expect(hashAgentToken(a)).not.toContain(a);
    expect(sameHash(hashAgentToken(a), hashAgentToken(a))).toBe(true);
    expect(sameHash(hashAgentToken(a), hashAgentToken(b))).toBe(false);
    expect(displayPrefix(a)).toHaveLength(12);
  });

  it('reads only a Bearer agent token from the header', () => {
    const t = newAgentToken();
    expect(bearerAgentToken(`Bearer ${t}`)).toBe(t);
    expect(bearerAgentToken(`bearer ${t}`)).toBe(t);
    expect(bearerAgentToken(t)).toBeNull();
    expect(bearerAgentToken('Bearer something-else')).toBeNull();
    expect(bearerAgentToken(undefined)).toBeNull();
  });

  it('checks scopes exactly', () => {
    expect(hasScope(['daytrading:read'], 'daytrading:read')).toBe(true);
    expect(hasScope(['daytrading:read'], 'daytrading:write')).toBe(false);
  });
});
