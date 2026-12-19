import { existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { Options, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import Anthropic from '@anthropic-ai/sdk';
import { addUsage, TokenUsage, ZERO_USAGE } from '@pkb/contracts';
import { DataSource } from 'typeorm';
import { newId } from '../database/ids';
import { responseCost } from './ai-api-cost';
import { ClientTool, LoopResponse, runToolLoop } from './ai-api-loop';
import { AiCallEntity } from './ai-call.entity';

/**
 * The ONLY way the app talks to a model. It knows nothing about notes, courses or
 * English: modules own their prompts + JSON schemas and call `ask()`.
 *
 * Transport = headless Claude Code (Agent SDK) signed in with the server's claude.ai
 * login (no API key). Each call is one model turn: no tools, no settings, nothing
 * persisted. At most AI_MAX_CONCURRENCY (default 2) run at once — each process is
 * ~150 MB and unbounded fan-out once OOM-killed the shared MySQL. Extra calls queue FIFO.
 * Every call is logged in `ai_call` (module, purpose, duration, status).
 */
export type Effort = 'low' | 'medium' | 'high';

export interface AskOptions {
  /** e.g. 'english', 'note' — for the ai_call log */
  module: string;
  /** e.g. 'check-english', 'lesson.generate' */
  purpose: string;
  model: string;
  system: string;
  user: string;
  /** JSON schema: the reply is validated against it and returned parsed. */
  schema?: object;
  effort?: Effort;
  timeoutMs?: number;
}

export interface AskResult<T = unknown> {
  text: string;
  data: T;
  stopReason: string | null;
}

export const FAST_MODEL = 'claude-haiku-4-5';

/** `askApi`: one task over the Messages API, billed to ANTHROPIC_API_KEY and counted against the AI credit. */
export interface AskApiOptions {
  module: string;
  purpose: string;
  model: string;
  system: string;
  user: string;
  /**
   * JSON schema of the answer (strict-tool rules: every object lists all keys in `required` and sets
   * `additionalProperties: false`). Claude hands the answer in by calling a `submit` tool.
   */
  schema: Record<string, unknown>;
  /** Let Claude search the web (server tool, $10 per 1,000 searches) at most this many times. */
  webSearches?: number;
  /** Tools that run in this process (e.g. market data). With tools, the growing conversation is prompt-cached. */
  tools?: ClientTool[];
  /** Model calls allowed before giving up (default 6, or 24 with tools). */
  maxRounds?: number;
  effort?: Effort;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AskApiResult<T = unknown> {
  data: T;
  /** Text Claude wrote around its tool calls (diagnostics). */
  text: string;
  model: string;
  usage: TokenUsage;
  costUsd: number;
}

/** Thrown (HTTP 402) when recorded top-ups are used up. */
export class AiCreditExhausted extends HttpException {
  constructor(remaining: number) {
    super(`AI credit is used up ($${remaining.toFixed(2)} left). Add a top-up on the AI credit page.`, HttpStatus.PAYMENT_REQUIRED);
  }
}

const FALLBACK_MODELS = /^claude-(opus|sonnet)-5-5/;
const MAX_API_ROUNDS = 6;
const MAX_TOOL_ROUNDS = 24;

// ESM-only package in a CommonJS build: keep it a real dynamic import.
const importEsm = new Function('s', 'return import(s)') as (
  s: string,
) => Promise<typeof import('@anthropic-ai/claude-agent-sdk')>;

function buildEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  env.DISABLE_AUTOUPDATER = '1';
  env.ENABLE_CLAUDEAI_MCP_SERVERS = 'false';
  env.CLAUDE_AGENT_SDK_CLIENT_APP = 'personal-kb';
  env.CLAUDE_CODE_MAX_OUTPUT_TOKENS ??= '32000';
  return env;
}

@Injectable()
export class AiGateway {
  private readonly logger = new Logger('AI');
  private readonly enabled: boolean;
  private readonly max = Math.max(1, Number(process.env.AI_MAX_CONCURRENCY) || 2);
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly db: DataSource) {
    const configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    this.enabled =
      process.env.AI_DISABLED !== '1' &&
      (!!process.env.CLAUDE_CODE_OAUTH_TOKEN || process.platform === 'darwin' || existsSync(join(configDir, '.credentials.json')));
    if (!this.enabled) this.logger.warn(`No Claude login in ${configDir} — AI features degrade to fallbacks.`);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  /** Throws 503 with a friendly message when AI is off. */
  assertEnabled(): void {
    if (!this.enabled) throw new ServiceUnavailableException('AI is not available (Claude is not logged in on the server).');
  }

  async ask<T = unknown>(opts: AskOptions): Promise<AskResult<T>> {
    this.assertEnabled();
    await this.acquire();
    const started = Date.now();
    let cost: number | null = null;
    try {
      const r = await this.run<T>(opts, (c) => (cost = c));
      void this.log(opts, started, 'ok', null, cost);
      return r;
    } catch (e) {
      void this.log(opts, started, 'error', e instanceof Error ? e.message : String(e), cost);
      throw e;
    } finally {
      this.release();
    }
  }

  /** Strip a ```json fence and parse — for prompts that answer JSON as text. */
  static parseJson<T>(raw: string): T {
    return JSON.parse(raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()) as T;
  }

  /** Whether ANTHROPIC_API_KEY is set (the subscription path needs no key; `askApi` does). */
  apiKeyConfigured(): boolean {
    return !!process.env.ANTHROPIC_API_KEY && process.env.AI_DISABLED !== '1';
  }

  /** Credit left: top-ups minus all API spending. null until a first top-up is recorded (then nothing is blocked). */
  async creditRemaining(): Promise<number | null> {
    const [row] = await this.db.query(
      'SELECT (SELECT COUNT(*) FROM ai_credit_topup) AS n, (SELECT COALESCE(SUM(amount_usd), 0) FROM ai_credit_topup) AS credited, ' +
        "(SELECT COALESCE(SUM(cost_usd), 0) FROM ai_call WHERE billing = 'api') AS spent",
    );
    if (Number(row.n) === 0) return null;
    return Number(row.credited) - Number(row.spent);
  }

  async askApi<T = unknown>(opts: AskApiOptions): Promise<AskApiResult<T>> {
    if (!this.apiKeyConfigured()) throw new ServiceUnavailableException('ANTHROPIC_API_KEY is not set on the server.');
    const remaining = await this.creditRemaining();
    if (remaining !== null && remaining <= 0) throw new AiCreditExhausted(remaining);
    await this.acquire();
    const started = Date.now();
    let usage = ZERO_USAGE;
    let cost = 0;
    try {
      const r = await this.runApi<T>(opts, (u, c) => {
        usage = addUsage(usage, u);
        cost += c;
      });
      void this.log(opts, started, 'ok', null, cost, usage);
      this.logger.log(`${opts.module}/${opts.purpose} ${r.model} ok ($${cost.toFixed(4)}, api)`);
      return r;
    } catch (e) {
      void this.log(opts, started, 'error', e instanceof Error ? e.message : String(e), cost, usage);
      throw e;
    } finally {
      this.release();
    }
  }

  private async runApi<T>(opts: AskApiOptions, onUsage: (u: TokenUsage, costUsd: number) => void): Promise<AskApiResult<T>> {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: opts.timeoutMs ?? 10 * 60_000, maxRetries: 2 });
    const clientTools = opts.tools ?? [];
    const tools: Anthropic.Beta.BetaToolUnion[] = [
      ...(opts.webSearches ? [{ type: 'web_search_20260318' as const, name: 'web_search' as const, max_uses: opts.webSearches }] : []),
      ...clientTools.map((t) => ({ name: t.name, description: t.description, strict: true, input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema })),
      {
        name: 'submit',
        description: 'Hand in your final answer. Call it exactly once, when you are done.',
        strict: true,
        input_schema: opts.schema as Anthropic.Beta.BetaTool.InputSchema,
      },
    ];
    const fallback = FALLBACK_MODELS.test(opts.model);
    let usage = ZERO_USAGE;
    let cost = 0;
    const r = await runToolLoop<T>(
      async (messages) =>
        (await client.beta.messages.create({
          model: opts.model,
          max_tokens: opts.maxTokens ?? 16_000,
          system: opts.system,
          messages: messages as Anthropic.Beta.BetaMessageParam[],
          tools,
          tool_choice: { type: 'auto' },
          // tool loops resend the whole conversation each round: cache it (automatic breakpoint on the last block)
          ...(clientTools.length ? { cache_control: { type: 'ephemeral' as const } } : {}),
          ...(opts.effort ? { output_config: { effort: opts.effort } } : {}),
          ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        })) as unknown as LoopResponse,
      {
        user: opts.user,
        maxRounds: opts.maxRounds ?? (clientTools.length ? MAX_TOOL_ROUNDS : MAX_API_ROUNDS),
        tools: clientTools,
        onResponse: (res) => {
          const c = responseCost(opts.model, res.usage as Anthropic.Beta.BetaUsage);
          if (c.unpriced.length) this.logger.warn(`No price for ${c.unpriced.join(', ')}: counted as $0`);
          usage = addUsage(usage, c.usage);
          cost += c.costUsd;
          onUsage(c.usage, c.costUsd);
        },
      },
    );
    return { data: r.data, text: r.text, model: r.model, usage, costUsd: cost };
  }

  private acquire(): Promise<void> {
    if (this.running < this.max) {
      this.running++;
      return Promise.resolve();
    }
    if (this.waiting.length >= 10) this.logger.warn(`${this.waiting.length + 1} AI calls queued`);
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  private release() {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }

  private async log(
    o: { module: string; purpose: string; model: string },
    started: number,
    status: 'ok' | 'error',
    error: string | null,
    cost: number | null,
    usage?: TokenUsage,
  ) {
    try {
      await this.db.manager.insert(AiCallEntity, {
        id: newId(),
        module: o.module.slice(0, 40),
        purpose: o.purpose.slice(0, 80),
        model: o.model.slice(0, 60),
        durationMs: Date.now() - started,
        status,
        error: error?.slice(0, 2000) ?? null,
        costUsd: cost === null ? null : cost.toFixed(4),
        billing: usage ? 'api' : 'subscription',
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        cacheReadTokens: usage?.cacheReadTokens ?? null,
        cacheWriteTokens: usage?.cacheWriteTokens ?? null,
        webSearchRequests: usage?.webSearchRequests ?? null,
      });
    } catch (e) {
      this.logger.warn(`ai_call log failed: ${e.message}`);
    }
  }

  private async run<T>(opts: AskOptions, onCost: (c: number) => void): Promise<AskResult<T>> {
    const { query } = await importEsm('@anthropic-ai/claude-agent-sdk');
    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), opts.timeoutMs ?? 10 * 60_000);
    const options: Options = {
      model: opts.model,
      systemPrompt: opts.system,
      abortController,
      cwd: tmpdir(),
      env: buildEnv(),
      tools: [],
      permissionMode: 'dontAsk',
      strictMcpConfig: true,
      settingSources: [],
      persistSession: false,
      maxTurns: opts.schema ? 3 : 1,
      ...(opts.effort ? { effort: opts.effort } : { thinking: { type: 'disabled' } }),
      ...(opts.schema ? { outputFormat: { type: 'json_schema', schema: opts.schema as Record<string, unknown> } } : {}),
      ...(process.env.CLAUDE_CODE_PATH ? { pathToClaudeCodeExecutable: process.env.CLAUDE_CODE_PATH } : {}),
      stderr: (data) => this.logger.debug(data.trim()),
    };
    let result: SDKResultMessage | undefined;
    try {
      for await (const message of query({ prompt: opts.user, options })) {
        if (message.type === 'result') result = message;
      }
    } finally {
      clearTimeout(timer);
    }
    if (!result) throw new Error('Claude Code exited without a result');
    onCost(result.total_cost_usd ?? 0);
    if (result.subtype !== 'success' || result.is_error) {
      const detail = 'errors' in result ? result.errors.join('; ') : result.result;
      throw new Error(`Claude Code ${result.subtype}: ${detail}`);
    }
    if (result.stop_reason === 'refusal') throw new Error('the model declined to write this');
    this.logger.log(`${opts.module}/${opts.purpose} ${opts.model} ok (~$${result.total_cost_usd.toFixed(3)})`);
    let data = result.structured_output as T;
    if (opts.schema && data === undefined) data = JSON.parse(result.result) as T;
    return { text: result.result ?? '', data, stopReason: result.stop_reason };
  }
}
