import { describe, expect, it } from 'vitest';
import { responseCost } from './ai-api-cost';

describe('responseCost', () => {
  it('prices a plain response at the requested model, web searches included', () => {
    const r = responseCost('claude-opus-5-5', {
      input_tokens: 10_000,
      output_tokens: 2_000,
      cache_read_input_tokens: 50_000,
      cache_creation_input_tokens: 4_000,
      server_tool_use: { web_search_requests: 3 },
    });
    expect(r.usage).toEqual({ inputTokens: 10_000, outputTokens: 2_000, cacheReadTokens: 50_000, cacheWriteTokens: 4_000, webSearchRequests: 3 });
    // 0.04 + 0.04 + 0.01 + 0.02 + 0.03
    expect(r.costUsd).toBeCloseTo(0.14, 6);
    expect(r.unpriced).toEqual([]);
  });

  it('prices each fallback iteration at the model that served it', () => {
    const r = responseCost('claude-opus-5-5', {
      input_tokens: 0,
      output_tokens: 0,
      iterations: [
        { type: 'message', input_tokens: 1_000_000, output_tokens: 0 },
        { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 1_000_000, output_tokens: 100_000 },
      ],
    });
    expect(r.costUsd).toBeCloseTo(4 + 5 + 2.5, 6);
    expect(r.usage.inputTokens).toBe(2_000_000);
  });

  it('reports models missing from the price table', () => {
    expect(responseCost('claude-next-9', { input_tokens: 5, output_tokens: 5 }).unpriced).toEqual(['claude-next-9']);
  });
});
