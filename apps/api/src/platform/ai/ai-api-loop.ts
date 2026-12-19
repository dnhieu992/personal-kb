/**
 * The Messages API tool loop behind `AiGateway.askApi`, kept free of the SDK so it can be tested:
 * Claude may call client tools (run here, results sent back), server tools (web search: resumed on
 * `pause_turn`) and finally `submit`, whose input is the answer.
 */

/** A tool that runs in this process. Its result goes back to Claude as text. */
export interface ClientTool {
  name: string;
  description: string;
  /** JSON schema of the input (strict-tool rules). */
  inputSchema: Record<string, unknown>;
  run: (input: unknown) => Promise<string>;
}

export type LoopBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: string; [k: string]: unknown };

export interface LoopResponse {
  model: string;
  stop_reason: string | null;
  content: LoopBlock[];
  usage: unknown;
}

export type LoopMessage = { role: 'user' | 'assistant'; content: unknown };

export interface LoopOptions {
  user: string;
  maxRounds: number;
  tools: ClientTool[];
  /** called once per response, before anything else (billing) */
  onResponse: (r: LoopResponse) => void;
}

export interface LoopResult<T> {
  data: T;
  text: string;
  model: string;
  rounds: number;
}

const NUDGE = 'Call the submit tool now with your final answer.';
const MAX_TOOL_RESULT = 60_000;

export async function runToolLoop<T>(create: (messages: LoopMessage[]) => Promise<LoopResponse>, o: LoopOptions): Promise<LoopResult<T>> {
  const messages: LoopMessage[] = [{ role: 'user', content: o.user }];
  const byName = new Map(o.tools.map((t) => [t.name, t]));
  let text = '';
  for (let round = 1; round <= o.maxRounds; round++) {
    const res = await create(messages);
    o.onResponse(res);
    for (const b of res.content) if (b.type === 'text') text += (b as { text: string }).text;
    if (res.stop_reason === 'refusal') throw new Error('the model declined this request');
    const uses = res.content.filter((b): b is { type: 'tool_use'; id: string; name: string; input: unknown } => b.type === 'tool_use');
    const submit = uses.find((b) => b.name === 'submit');
    if (submit) return { data: submit.input as T, text, model: res.model, rounds: round };
    if (res.stop_reason === 'max_tokens') throw new Error('the answer hit max_tokens before it was submitted');
    messages.push({ role: 'assistant', content: res.content });
    // pause_turn: the server resumes its paused server-tool turn from the unchanged assistant message.
    if (res.stop_reason === 'pause_turn') continue;
    if (uses.length) {
      const results = [];
      for (const u of uses) {
        const tool = byName.get(u.name);
        if (!tool) {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: `Unknown tool: ${u.name}`, is_error: true });
          continue;
        }
        try {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: (await tool.run(u.input)).slice(0, MAX_TOOL_RESULT) });
        } catch (e) {
          results.push({ type: 'tool_result', tool_use_id: u.id, content: `Error: ${e instanceof Error ? e.message : String(e)}`, is_error: true });
        }
      }
      messages.push({ role: 'user', content: results });
      continue;
    }
    messages.push({ role: 'user', content: NUDGE });
  }
  throw new Error(`no answer after ${o.maxRounds} rounds`);
}
