import { z } from 'zod';

/**
 * Agent API (platform/agent): tokens that let an outside agent (the Day Trader in studio-hq) call `/agent/*`
 * routes with `Authorization: Bearer <token>`, each limited to its scopes. The token itself is shown once.
 */
export const AGENT_SCOPES = ['daytrading:read', 'daytrading:write', 'daytrading:trade'] as const;
export const AgentScope = z.enum(AGENT_SCOPES);
export type AgentScope = z.infer<typeof AgentScope>;

/** Prefix of every agent token (`pkb_agt_` + 43 base64url characters). */
export const AGENT_TOKEN_PREFIX = 'pkb_agt_';

export const AgentTokenInput = z.object({
  name: z.string().trim().min(1).max(60),
  scopes: z.array(AgentScope).min(1).transform((s) => [...new Set(s)]),
});
export type AgentTokenInput = z.infer<typeof AgentTokenInput>;

export interface AgentToken {
  id: string;
  name: string;
  /** first characters of the token, to tell tokens apart */
  prefix: string;
  scopes: AgentScope[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** Returned once, when the token is created; only its hash is stored. */
export interface AgentTokenCreated extends AgentToken {
  token: string;
}

export interface AgentCall {
  id: string;
  tokenName: string;
  method: string;
  route: string;
  status: number;
  durationMs: number;
  at: string;
}
