import { SetMetadata } from '@nestjs/common';
import type { AgentScope } from '@pkb/contracts';

export const AGENT_SCOPE = 'agentScope';
/**
 * An Agent API route: authenticated by an agent token with this scope (`Authorization: Bearer pkb_agt_…`)
 * instead of the login session. The web session does NOT open these routes.
 */
export const AgentRoute = (scope: AgentScope) => SetMetadata(AGENT_SCOPE, scope);

/** What the guard attaches to the request of an agent route. */
export interface AgentRequest {
  agent?: { tokenId: string; name: string };
}
