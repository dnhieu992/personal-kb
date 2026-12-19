import { z } from 'zod';

/**
 * Finance → Day Trading (isolated/daytrading). The app manages everything (watchlist, plans, grading, journal,
 * notebook); the Day Trader agent in studio-hq does the analysis and talks to it through the Agent API
 * (`/agent/daytrading/*`). Dry run: no exchange keys, no orders yet.
 */

export const DtSymbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,15}USDT$/, 'A Binance spot USDT pair, e.g. ETHUSDT');

/** `claude`: a plan the agent made from raw prices. The others are from the old indicator rules (history only). */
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

/** Taker/maker fee per side used for net R:R and grading (Binance spot 0.1%). */
export const DT_FEE_PCT = 0.1;
/** A plan's entry may sit at most this far above the price when it is submitted (%), and at most MAX_GAP below. */
export const DT_ENTRY_ABOVE_TOLERANCE_PCT = 0.5;
export const DT_ENTRY_MAX_GAP_PCT = 30;

// ---- inputs ----

export const DtWatchlistInput = z.object({ symbol: DtSymbol });
export type DtWatchlistInput = z.infer<typeof DtWatchlistInput>;

export const DtWatchlistToggle = z.object({ enabled: z.boolean() });
export type DtWatchlistToggle = z.infer<typeof DtWatchlistToggle>;

export const DT_CONFIDENCES = ['low', 'medium', 'high'] as const;

/**
 * The agent's daily plan (POST /agent/daytrading/plans): one limit buy per watchlist coin, checked against the
 * price on arrival and stored as the day's run (replacing earlier runs of the same day).
 */
export const DtAgentPlans = z.object({
  overview: z.string().trim().min(1).max(4000),
  /** who made it, shown on the run, e.g. "claude-opus-5-5 via studio-hq" */
  model: z.string().trim().min(1).max(60),
  /** the "analyse now" request this plan answers, if any (it is closed as done) */
  requestId: z.string().uuid().optional(),
  plans: z
    .array(
      z.object({
        symbol: z.string().trim().max(20),
        entry: z.number().positive(),
        take_profit: z.number().positive(),
        stop_loss: z.number().positive(),
        confidence: z.enum(DT_CONFIDENCES),
        risk: DtRisk,
        rationale: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(50),
});
export type DtAgentPlans = z.infer<typeof DtAgentPlans>;

/** A lesson the agent suggests for its notebook; it is written only when the user approves it. */
export const DtLessonInput = z.object({
  text: z.string().trim().min(1).max(1000),
  /** what in the journal supports it, e.g. "high_risk: 9 filled, -0.6R" */
  evidence: z.string().trim().max(1000).default(''),
});
export type DtLessonInput = z.infer<typeof DtLessonInput>;

/** "Ask the agent to analyse now", from the page; the agent picks it up on its next check (every few minutes). */
export const DtRequestInput = z.object({ note: z.string().trim().max(500).default('') });
export type DtRequestInput = z.infer<typeof DtRequestInput>;

export const DtRequestDone = z.object({ ok: z.boolean(), message: z.string().trim().max(2000).default('') });
export type DtRequestDone = z.infer<typeof DtRequestDone>;

export const DtMemoryInput = z.object({ body: z.string().max(20_000) });
export type DtMemoryInput = z.infer<typeof DtMemoryInput>;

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
  /** old rule plans only: Claude's keep / skip review */
  claudeDecision: 'keep' | 'skip' | null;
  /** agent plans only; null for old rule plans and no-trade rows */
  risk: DtRisk | null;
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
  byRisk: Record<string, DtMetrics>;
  byConfidence: Record<string, DtMetrics>;
  recent: DtPlan[];
}

export type DtProposalStatus = 'pending' | 'approved' | 'rejected';

/** A notebook lesson suggested by the agent (old rows may be params / disable_setup proposals: history only). */
export interface DtProposal {
  id: string;
  kind: string;
  summary: string;
  evidence: string | null;
  status: DtProposalStatus;
  createdAt: string;
  decidedAt: string | null;
}

export type DtRequestStatus = 'pending' | 'claimed' | 'done' | 'failed';

export interface DtRequest {
  id: string;
  note: string;
  status: DtRequestStatus;
  message: string | null;
  createdAt: string;
  claimedAt: string | null;
  doneAt: string | null;
}

export interface DtOverview {
  watchlist: DtWatchlistItem[];
  latestRun: DtRun | null;
  plans: DtPlan[];
  pendingProposals: number;
  /** the newest "analyse now" request (open or finished) */
  lastRequest: DtRequest | null;
  /** when the agent last called the Agent API (null: never) */
  agentSeenAt: string | null;
}

/**
 * Everything the agent needs for a plan, in one call (GET /agent/daytrading/context).
 * `journalText` and `recent` are prompt-ready text.
 */
export interface DtAgentContext {
  now: string;
  feePct: number;
  rules: { entryAboveTolerancePct: number; entryMaxGapPct: number; validHours: number };
  symbols: string[];
  today: { run: DtRun; plans: DtPlan[] } | null;
  journal: Omit<DtJournal, 'recent'>;
  journalText: string;
  recent: string[];
  notebook: string;
  requests: DtRequest[];
}

export interface DtMemory {
  body: string;
  updatedAt: string | null;
}

// ---- signals and orders (paged) ----

/** Newest first, keyset-paged on the row id (UUID v7, so time-ordered): pass the last page's nextCursor. */
export const DtPageQuery = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type DtPageQuery = z.infer<typeof DtPageQuery>;

/**
 * A real exchange order (phase 3: placed by personal-kb with its own keys after you approve a signal).
 * pending = limit order waiting on the book · open = filled, position held · closed = done (see closeReason).
 */
export const DT_ORDER_STATUSES = ['pending', 'open', 'closed'] as const;
export type DtOrderStatus = (typeof DT_ORDER_STATUSES)[number];
export const DT_ORDER_CLOSE_REASONS = ['tp', 'sl', 'manual', 'cancelled', 'expired'] as const;
export type DtOrderCloseReason = (typeof DT_ORDER_CLOSE_REASONS)[number];

/** open = pending or open (still live on the exchange) · closed · all */
export const DtOrderQuery = DtPageQuery.extend({ status: z.enum(['all', 'open', 'closed']).default('all') });
export type DtOrderQuery = z.infer<typeof DtOrderQuery>;

export interface DtOrder {
  id: string;
  /** the signal it came from */
  planId: string | null;
  symbol: string;
  status: DtOrderStatus;
  /** limit price */
  price: number;
  qty: number;
  tp: number | null;
  sl: number | null;
  filledPrice: number | null;
  filledAt: string | null;
  exitPrice: number | null;
  closedAt: string | null;
  closeReason: DtOrderCloseReason | null;
  /** realised profit in USDT after fees, once closed */
  pnlUsdt: number | null;
  exchangeOrderId: string | null;
  createdAt: string;
}
