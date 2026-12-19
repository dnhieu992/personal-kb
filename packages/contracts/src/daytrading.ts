import { z } from 'zod';
import { ApiModel } from './ai-credit';

/**
 * Finance → Day Trading (isolated/daytrading). Dry-run only: the app plans spot limit buys from
 * public Binance data and grades them afterwards; it never holds exchange keys or places orders.
 */

export const DtSymbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,15}USDT$/, 'A Binance spot USDT pair, e.g. ETHUSDT');

/**
 * `claude`: a plan Claude made itself from market data it fetched with tools (planner = claude).
 * `daily_limit`: when no strict setup qualifies, a limit buy at the nearest support below price anyway,
 * so every coin has an order each day. Its plan's `reason` names the strict filter it waived.
 */
export const DT_SETUPS = ['pullback', 'breakout_retest', 'daily_limit', 'claude'] as const;
export const DtSetup = z.enum(DT_SETUPS);
export type DtSetup = z.infer<typeof DtSetup>;

/** `invalid`: Claude's plan for the coin was missing or failed the checks (SL < entry < TP, entry at or below the price). */
export const DT_NO_TRADE_REASONS = ['btc_downtrend', 'trend', 'liquidity', 'volatility', 'no_setup', 'rr', 'disabled', 'no_data', 'invalid'] as const;
export type DtNoTradeReason = (typeof DT_NO_TRADE_REASONS)[number];

/**
 * How dangerous a Claude plan is (set by Claude, separate from its confidence in the setup). A plan is required
 * every day, so a day with no real setup still gets one, marked `high_risk`.
 */
export const DT_RISKS = ['safe', 'medium', 'risk', 'high_risk'] as const;
export const DtRisk = z.enum(DT_RISKS);
export type DtRisk = z.infer<typeof DtRisk>;

export const DT_OUTCOMES = ['tp', 'sl', 'expired', 'not_filled'] as const;
export type DtOutcome = (typeof DT_OUTCOMES)[number];

export const DtParams = z.object({
  minQuoteVolume: z.number().min(0),
  minAtrPct: z.number().min(0),
  maxAtrPct: z.number().min(0),
  rsiMin: z.number().min(0).max(100),
  rsiMax: z.number().min(0).max(100),
  slMaxAtr: z.number().positive(),
  slMinAtr: z.number().min(0),
  minRR: z.number().positive(),
  fallbackRR: z.number().positive(),
  feePct: z.number().min(0),
  supportMaxAtr: z.number().positive(),
  breakoutLookback: z.number().int().positive(),
  breakoutVolMult: z.number().positive(),
  /** how far below the price (in 1h ATRs) a daily_limit entry may sit; params saved before it existed get 3 */
  dailyMaxAtr: z.number().positive().default(3),
  setups: z.object({ pullback: z.boolean(), breakout_retest: z.boolean(), daily_limit: z.boolean().default(true) }),
  /** symbol → setups switched off for that coin (approved disable_setup proposals) */
  disabled: z.record(z.array(DtSetup)),
});
export type DtParams = z.infer<typeof DtParams>;

export const DEFAULT_DT_PARAMS: DtParams = {
  minQuoteVolume: 20_000_000,
  minAtrPct: 0.4,
  maxAtrPct: 4,
  rsiMin: 40,
  rsiMax: 55,
  slMaxAtr: 1.5,
  slMinAtr: 0.5,
  minRR: 1.8,
  fallbackRR: 2,
  feePct: 0.1,
  supportMaxAtr: 1.5,
  breakoutLookback: 48,
  breakoutVolMult: 1.5,
  dailyMaxAtr: 3,
  setups: { pullback: true, breakout_retest: true, daily_limit: true },
  disabled: {},
};

// ---- inputs ----

export const DtWatchlistInput = z.object({ symbol: DtSymbol });
export type DtWatchlistInput = z.infer<typeof DtWatchlistInput>;

export const DtWatchlistToggle = z.object({ enabled: z.boolean() });
export type DtWatchlistToggle = z.infer<typeof DtWatchlistToggle>;

export const DtBacktestInput = z.object({ days: z.number().int().min(30).max(365).default(180) });
export type DtBacktestInput = z.infer<typeof DtBacktestInput>;

/** Who makes the daily plan: Claude from raw market data (default), or the indicator rules. */
export const DT_PLANNERS = ['claude', 'rules'] as const;
export const DtPlanner = z.enum(DT_PLANNERS);
export type DtPlanner = z.infer<typeof DtPlanner>;

export const DtSettingsInput = z
  .object({ model: ApiModel.optional(), planner: DtPlanner.optional() })
  .refine((v) => v.model !== undefined || v.planner !== undefined, 'Nothing to change');

/**
 * A plan Claude made outside the server (Claude chat or Claude Code on the subscription, following the same
 * planner prompt and market-data tools). Stored exactly like an API-made plan, after the same checks.
 */
export const DtPlanImport = z.object({
  overview: z.string().trim().min(1).max(4000),
  /** who made it, shown on the run, e.g. "claude-opus-5-5 via Claude Code" */
  model: z.string().trim().min(1).max(60),
  plans: z
    .array(
      z.object({
        symbol: z.string().trim().max(20),
        entry: z.number().positive(),
        take_profit: z.number().positive(),
        stop_loss: z.number().positive(),
        confidence: z.enum(['low', 'medium', 'high']),
        risk: DtRisk,
        rationale: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(50),
});
export type DtPlanImport = z.infer<typeof DtPlanImport>;

export const DtMemoryInput = z.object({ body: z.string().max(20_000) });
export type DtMemoryInput = z.infer<typeof DtMemoryInput>;
export type DtSettingsInput = z.infer<typeof DtSettingsInput>;

// ---- outputs ----

export interface DtWatchlistItem {
  symbol: string;
  enabled: boolean;
  addedAt: string;
}

export interface DtPlan {
  id: string;
  runId: string;
  symbol: string;
  verdict: 'long' | 'no_trade';
  setup: DtSetup | null;
  entry: number | null;
  tp: number | null;
  sl: number | null;
  rr: number | null;
  reason: DtNoTradeReason | 'setup';
  indicators: Record<string, number>;
  rationale: string;
  claudeDecision: 'keep' | 'skip' | null;
  /** Claude plans only; null for the rules and for no-trade rows */
  risk: DtRisk | null;
  paramsVersion: number;
  validFrom: string;
  validTo: string;
  outcome: DtOutcome | null;
  filledAt: string | null;
  exitPrice: number | null;
  rMultiple: number | null;
  gradedAt: string | null;
}

export type DtRunStatus = 'queued' | 'running' | 'done' | 'failed';

export interface DtRun {
  id: string;
  date: string;
  status: DtRunStatus;
  paramsVersion: number | null;
  overview: string | null;
  btcDowntrend: boolean | null;
  model: string | null;
  costUsd: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface DtMetrics {
  plans: number;
  filled: number;
  fillRate: number;
  wins: number;
  winRate: number;
  expectancyR: number;
  totalR: number;
  maxLosingStreak: number;
  maxDrawdownR: number;
}

export interface DtJournal {
  overall: DtMetrics;
  bySymbol: Record<string, DtMetrics>;
  bySetup: Record<string, DtMetrics>;
  byClaude: { keep: DtMetrics; skip: DtMetrics; none: DtMetrics };
  byParamsVersion: Record<string, DtMetrics>;
  byBtc: { up: DtMetrics; down: DtMetrics };
  byRisk: Record<string, DtMetrics>;
  recent: DtPlan[];
}

export interface DtBacktest {
  id: string;
  status: DtRunStatus;
  days: number;
  symbols: string[];
  paramsVersion: number;
  overall: DtMetrics | null;
  bySymbol: Record<string, DtMetrics> | null;
  bySetup: Record<string, DtMetrics> | null;
  proposalId: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export type DtProposalKind = 'params' | 'disable_setup' | 'lesson';
export type DtProposalStatus = 'pending' | 'approved' | 'rejected';

export interface DtProposal {
  id: string;
  kind: DtProposalKind;
  summary: string;
  baseVersion: number;
  after: DtParams | { lesson: string };
  metrics: unknown;
  status: DtProposalStatus;
  createdAt: string;
  decidedAt: string | null;
}

export interface DtParamsVersion {
  version: number;
  params: DtParams;
  source: string;
  active: boolean;
  createdAt: string;
}

export interface DtOverview {
  watchlist: DtWatchlistItem[];
  latestRun: DtRun | null;
  plans: DtPlan[];
  pendingProposals: number;
  activeParams: DtParamsVersion;
  model: ApiModel;
  planner: DtPlanner;
  apiKeyConfigured: boolean;
  cronEnabled: boolean;
  /** an analyze / backtest / review job that has not finished yet */
  busy: { analyze: boolean; backtest: boolean; review: boolean };
  /** the last "ask Claude for lessons" run */
  lastReview: { status: DtRunStatus; message: string | null; at: string } | null;
}

export interface DtMemory {
  body: string;
  updatedAt: string | null;
}
