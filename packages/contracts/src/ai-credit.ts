import { z } from 'zod';
import { todayKey } from './dates';

/**
 * AI credit — API-key spending (platform/ai `askApi`). The subscription path (headless Claude Code)
 * costs nothing per call and is not counted here.
 *
 * Prices: USD per million tokens, checked against https://platform.claude.com/docs/en/about-claude/pricing
 * on 2026-12-18. Web search is $10 per 1,000 searches; web fetch has no extra charge.
 * Update this table (and the date) when Anthropic changes prices.
 */
export const PRICES_CHECKED_ON = '2026-12-18';
export const WEB_SEARCH_USD_PER_1K = 10;

export interface ModelPrice {
  input: number;
  /** 5-minute cache writes */
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export const API_MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'] as const;
export const ApiModel = z.enum(API_MODELS);
export type ApiModel = z.infer<typeof ApiModel>;

/** Keyed by model id. Haiku 5.5 has a second card for prompts over 100k tokens (`HAIKU_LONG`). */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  'claude-fable-5-2': { input: 8, cacheWrite: 10, cacheRead: 0.2, output: 40 },
  'claude-opus-5-5': { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 },
  'claude-opus-5': { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
  'claude-opus-4-8': { input: 5, cacheWrite: 6.25, cacheRead: 0.5, output: 25 },
  'claude-sonnet-5-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 },
  'claude-sonnet-5': { input: 2, cacheWrite: 2.5, cacheRead: 0.2, output: 10 },
  'claude-haiku-5-5': { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 },
  'claude-haiku-4-5': { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 },
};
const HAIKU_LONG: ModelPrice = { input: 0.5, cacheWrite: 0.625, cacheRead: 0.05, output: 2.5 };
const HAIKU_LONG_THRESHOLD = 100_000;

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearchRequests: number;
}

export const ZERO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearchRequests: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
    webSearchRequests: a.webSearchRequests + b.webSearchRequests,
  };
}

/** Cost in USD of one API request, or null when the model is not in the table. Model ids may carry a suffix (e.g. a date). */
export function priceUsd(model: string, u: TokenUsage): number | null {
  const key = Object.keys(MODEL_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => model === k || model.startsWith(`${k}-`) || model.startsWith(`${k}@`));
  if (!key) return null;
  let p = MODEL_PRICES[key];
  const prompt = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  if (key === 'claude-haiku-5-5' && prompt > HAIKU_LONG_THRESHOLD) p = HAIKU_LONG;
  const tokens = (u.inputTokens * p.input + u.cacheWriteTokens * p.cacheWrite + u.cacheReadTokens * p.cacheRead + u.outputTokens * p.output) / 1_000_000;
  return tokens + (u.webSearchRequests * WEB_SEARCH_USD_PER_1K) / 1000;
}

export const CreditTopupInput = z.object({
  amountUsd: z.number().finite().positive().max(100_000),
  note: z.string().trim().max(200).nullable().optional(),
});
export type CreditTopupInput = z.infer<typeof CreditTopupInput>;

export const CreditTopup = z.object({ id: z.string(), amountUsd: z.number(), note: z.string().nullable(), createdAt: z.string() });
export type CreditTopup = z.infer<typeof CreditTopup>;

export interface AiApiCall {
  id: string;
  module: string;
  purpose: string;
  model: string;
  status: 'ok' | 'error';
  error: string | null;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearchRequests: number;
  durationMs: number;
  createdAt: string;
}

export interface CreditSummary {
  /** Sum of recorded top-ups. */
  creditedUsd: number;
  /** All API-key spending ever. */
  spentUsd: number;
  /** creditedUsd - spentUsd; null until a first top-up is recorded. */
  remainingUsd: number | null;
  todayUsd: number;
  last7Usd: number;
  last30Usd: number;
  /** (last 7 days / 7) × 30 */
  monthlyEstimateUsd: number;
  byModule: { module: string; costUsd: number; calls: number }[];
  byModel: { model: string; costUsd: number; calls: number }[];
  /** Whether ANTHROPIC_API_KEY is set on the server. */
  apiKeyConfigured: boolean;
  pricesCheckedOn: string;
  topups: CreditTopup[];
  recent: AiApiCall[];
}

/** Totals for the AI credit page, from raw call rows (pure, shared by API and tests). "Today" is the calendar day in `tz`. */
export function summarizeSpend(
  calls: Pick<AiApiCall, 'costUsd' | 'createdAt'>[],
  now: Date,
  tz: string,
): { todayUsd: number; last7Usd: number; last30Usd: number; monthlyEstimateUsd: number } {
  const day = 86_400_000;
  const t = now.getTime();
  const today = todayKey(tz, now);
  let todayUsd = 0;
  let last7Usd = 0;
  let last30Usd = 0;
  for (const c of calls) {
    const d = new Date(c.createdAt);
    const at = d.getTime();
    if (todayKey(tz, d) === today) todayUsd += c.costUsd;
    if (at > t - 7 * day) last7Usd += c.costUsd;
    if (at > t - 30 * day) last30Usd += c.costUsd;
  }
  return { todayUsd, last7Usd, last30Usd, monthlyEstimateUsd: (last7Usd / 7) * 30 };
}
