import { describe, expect, it } from 'vitest';
import { runToolLoop, type LoopResponse } from './ai-api-loop';

const usage = { input_tokens: 10, output_tokens: 5 };
const res = (stop_reason: string, content: LoopResponse['content']): LoopResponse => ({ model: 'm', stop_reason, content, usage });

describe('runToolLoop', () => {
  it('runs client tools, sends their results back, and returns the submitted answer', async () => {
    const sent: unknown[][] = [];
    const replies = [
      res('tool_use', [
        { type: 'text', text: 'Lấy giá. ' },
        { type: 'tool_use', id: 't1', name: 'get_price', input: { symbol: 'ETHUSDT' } },
        { type: 'tool_use', id: 't2', name: 'nope', input: {} },
      ]),
      res('tool_use', [{ type: 'tool_use', id: 't3', name: 'submit', input: { ok: true } }]),
    ];
    const ran: unknown[] = [];
    const r = await runToolLoop(
      async (messages) => {
        sent.push(structuredClone(messages));
        return replies.shift()!;
      },
      {
        user: 'go',
        maxRounds: 5,
        tools: [{ name: 'get_price', description: '', inputSchema: {}, run: async (i) => (ran.push(i), 'price 100') }],
        onResponse: () => undefined,
      },
    );
    expect(r).toEqual({ data: { ok: true }, text: 'Lấy giá. ', model: 'm', rounds: 2 });
    expect(ran).toEqual([{ symbol: 'ETHUSDT' }]);
    const second = sent[1] as { role: string; content: unknown }[];
    expect(second).toHaveLength(3);
    expect(second[2]).toEqual({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 't1', content: 'price 100' },
        { type: 'tool_result', tool_use_id: 't2', content: 'Unknown tool: nope', is_error: true },
      ],
    });
  });

  it('a failing tool comes back as an error result, not a crash', async () => {
    const replies = [
      res('tool_use', [{ type: 'tool_use', id: 't1', name: 'get_price', input: {} }]),
      res('tool_use', [{ type: 'tool_use', id: 't2', name: 'submit', input: 1 }]),
    ];
    let last: any[] = [];
    await runToolLoop(
      async (m) => ((last = structuredClone(m)), replies.shift()!),
      { user: 'go', maxRounds: 5, tools: [{ name: 'get_price', description: '', inputSchema: {}, run: async () => { throw new Error('Binance down'); } }], onResponse: () => undefined },
    );
    expect(last[2].content[0]).toMatchObject({ is_error: true, content: 'Error: Binance down' });
  });

  it('pause_turn resumes without a nudge; plain text gets a nudge to submit', async () => {
    const replies = [res('pause_turn', [{ type: 'text', text: 'a' }]), res('end_turn', [{ type: 'text', text: 'b' }]), res('tool_use', [{ type: 'tool_use', id: 'x', name: 'submit', input: 2 }])];
    const seen: any[][] = [];
    const r = await runToolLoop(async (m) => (seen.push(structuredClone(m)), replies.shift()!), { user: 'go', maxRounds: 5, tools: [], onResponse: () => undefined });
    expect(r.data).toBe(2);
    expect(seen[1].map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(seen[2].map((m) => m.role)).toEqual(['user', 'assistant', 'assistant', 'user']);
  });

  it('reports usage of every round and stops at the round limit, on refusal and on max_tokens', async () => {
    const usages: unknown[] = [];
    const loop = (r: LoopResponse) => runToolLoop(async () => r, { user: 'go', maxRounds: 3, tools: [], onResponse: (x) => usages.push(x.usage) });
    await expect(loop(res('end_turn', []))).rejects.toThrow(/after 3 rounds/);
    expect(usages).toHaveLength(3);
    await expect(loop(res('refusal', []))).rejects.toThrow(/declined/);
    await expect(loop(res('max_tokens', []))).rejects.toThrow(/max_tokens/);
  });
});
