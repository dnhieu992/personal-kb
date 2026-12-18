import { addUsage, priceUsd, TokenUsage, ZERO_USAGE } from '@pkb/contracts';

/** The usage block of a Messages API response, only the fields billing needs (kept loose so tests need no SDK types). */
export interface ApiUsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
  iterations?: Array<{ type: string; model?: string | null; input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }> | null;
}

const tokens = (u: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }, searches = 0): TokenUsage => ({
  inputTokens: u.input_tokens ?? 0,
  outputTokens: u.output_tokens ?? 0,
  cacheReadTokens: u.cache_read_input_tokens ?? 0,
  cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  webSearchRequests: searches,
});

/**
 * Cost of one response. Normally every token is priced at the requested model. When a server-side
 * refusal fallback ran, `usage.iterations` holds one entry per model: the declined part at the
 * requested model, each `fallback_message` at its own model. Unknown models count as 0 and are reported.
 */
export function responseCost(requestedModel: string, u: ApiUsageLike): { usage: TokenUsage; costUsd: number; unpriced: string[] } {
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  const unpriced: string[] = [];
  const price = (model: string, t: TokenUsage) => {
    const c = priceUsd(model, t);
    if (c === null) unpriced.push(model);
    return c ?? 0;
  };
  const fallback = u.iterations?.some((i) => i.type === 'fallback_message');
  if (!fallback) {
    const usage = tokens(u, searches);
    return { usage, costUsd: price(requestedModel, usage), unpriced };
  }
  let usage = ZERO_USAGE;
  let costUsd = 0;
  for (const it of u.iterations ?? []) {
    const t = tokens(it);
    usage = addUsage(usage, t);
    costUsd += price(it.type === 'fallback_message' && it.model ? it.model : requestedModel, t);
  }
  const s = { ...ZERO_USAGE, webSearchRequests: searches };
  return { usage: addUsage(usage, s), costUsd: costUsd + (priceUsd(requestedModel, s) ?? 0), unpriced };
}
