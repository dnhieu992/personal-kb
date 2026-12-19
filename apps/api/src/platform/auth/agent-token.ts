import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AGENT_TOKEN_PREFIX, type AgentScope } from '@pkb/contracts';

/** A new agent token: the prefix plus 32 random bytes (base64url). Only its hash is stored. */
export function newAgentToken(): string {
  return AGENT_TOKEN_PREFIX + randomBytes(32).toString('base64url');
}

export function hashAgentToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** What the list shows of a token: enough to tell it apart, useless to an attacker. */
export const displayPrefix = (token: string) => token.slice(0, AGENT_TOKEN_PREFIX.length + 4);

/** The bearer token of an `Authorization` header, if it looks like an agent token. */
export function bearerAgentToken(header: string | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  if (!m || !m[1].startsWith(AGENT_TOKEN_PREFIX) || m[1].length > 200) return null;
  return m[1];
}

export const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export const hasScope = (granted: AgentScope[], needed: AgentScope) => granted.includes(needed);
