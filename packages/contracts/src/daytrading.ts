import { z } from 'zod';
import type { Page } from './common';

/**
 * Finance → Day Trading (isolated/daytrading), v3 (docs/v2/day-trading-v3.md). One way only: the Day Trader agent in
 * studio-hq analyses and writes signals here through the Agent API (`/agent/daytrading/*`); this app shows signals
 * and orders, holds the exchange connection, opens and closes real orders (by you, or by the agent when you ask),
 * and caps their size by risk level.
 */

export const DtSymbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,15}USDT$/, 'A Binance spot USDT pair, e.g. ETHUSDT');

/** How dangerous a signal is: the agent's checklist sets a floor, the agent may only raise it. */
export const DT_RISKS = ['safe', 'medium', 'risk', 'high_risk'] as const;
export const DtRisk = z.enum(DT_RISKS);
export type DtRisk = z.infer<typeof DtRisk>;

export const DT_CONFIDENCES = ['low', 'medium', 'high'] as const;
export const DtConfidence = z.enum(DT_CONFIDENCES);
export type DtConfidence = z.infer<typeof DtConfidence>;

/** Taker/maker fee per side used for net R:R (Binance spot 0.1%). */
export const DT_FEE_PCT = 0.1;

export const DT_SIGNAL_OUTCOMES = ['tp', 'sl', 'expired', 'not_filled'] as const;
export const DtSignalOutcome = z.enum(DT_SIGNAL_OUTCOMES);
export type DtSignalOutcome = z.infer<typeof DtSignalOutcome>;

export const DT_SIGNAL_SOURCES = ['agent', 'manual'] as const;
export type DtSignalSource = (typeof DT_SIGNAL_SOURCES)[number];

/** One 30-minute candle: [open time (ms), open, high, low, close, base volume]. */
export const DtCandle = z.tuple([
  z.number().int().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
  z.number().nonnegative(),
]);
export type DtCandle = z.infer<typeof DtCandle>;
export const DtCandles = z.array(DtCandle).max(2000);

const price = z.number().positive().finite();

/** The timeframes of a coin's chart. */
export const DT_CHART_INTERVALS = ['1w', '1d', '4h', '1h', '30m', '15m', '5m'] as const;
export type DtChartInterval = (typeof DT_CHART_INTERVALS)[number];
const isLong = (v: { entry: number; take_profit: number; stop_loss: number }) => v.stop_loss < v.entry && v.entry < v.take_profit;
const LONG_MSG = { message: 'A long needs stop loss < entry < take profit', path: ['entry'] };

// ---- the Swing Trader: what its runs and signals carry, for the page to show (this app never applies the rules) ----

/** The rules a run or a signal was made with (studio-hq swing/params.ts). null = that rule is off. */
export const DtSwingRules = z.object({
  /** the signal: a daily close above the highest high of this many days before it */
  breakout: z.number().int().positive(),
  /** stop = entry − stopAtr × the daily ATR of atrN days */
  stopAtr: z.number().positive(),
  atrN: z.number().int().positive(),
  /** take profit this many times the stop distance above the entry */
  tpR: z.number().positive().nullable(),
  /** early exit: a daily close under the lowest low of this many days before it */
  trailLow: z.number().int().positive().nullable(),
  /** the market gate: BTC's daily close above its average of this many days */
  gateMa: z.number().int().positive().nullable(),
  /** days the limit buy waits to fill */
  fillDays: z.number().positive(),
  maxHoldDays: z.number().positive().nullable(),
});
export type DtSwingRules = z.infer<typeof DtSwingRules>;

export const DtSwingSizing = z.object({
  /** % of the capital lost when a trade hits its stop */
  riskPct: z.number().positive(),
  /** most of the capital in one coin, % */
  maxPosPct: z.number().positive(),
  /** most setups followed at once */
  maxPositions: z.number().int().positive().nullable(),
});
export type DtSwingSizing = z.infer<typeof DtSwingSizing>;

/** The market gate on the scanned day: BTC's close against its average. */
export const DtSwingGate = z.object({
  open: z.boolean(),
  close: z.number().positive(),
  ma: z.number().positive().nullable(),
  /** how far the close is from the average, % (negative = under it) */
  gapPct: z.number().finite().nullable(),
  maDays: z.number().int().positive().nullable(),
});
export type DtSwingGate = z.infer<typeof DtSwingGate>;

/** A breakout of the scanned day, as the rules priced it. */
export const DtSwingCandidate = z.object({
  symbol: z.string(),
  entry: z.number().positive(),
  stop_loss: z.number().positive(),
  take_profit: z.number().positive(),
  /** the high of the days before that the close broke */
  level: z.number().positive(),
  /** daily ATR and the stop distance, % of the entry */
  atrPct: z.number().finite(),
  stopPct: z.number().finite(),
  /** the position the rules suggest, % of the trading capital */
  sizePct: z.number().finite(),
  /** reward:risk at the target, after fees */
  rr: z.number().finite(),
  /** % move over the last 30 days */
  strength: z.number().finite(),
});
export type DtSwingCandidate = z.infer<typeof DtSwingCandidate>;

/** Claude's review of a setup; it never changes the prices. take → risk medium · caution → risk · skip → high_risk. */
export const DT_SWING_VERDICTS = ['take', 'caution', 'skip'] as const;
export type DtSwingVerdict = (typeof DT_SWING_VERDICTS)[number];

/** A swing signal's analysis. */
export const DtSwing = z.object({
  system: z.string().regex(/^swing/),
  verdict: z.enum(DT_SWING_VERDICTS),
  /** the UTC day whose close gave the signal, YYYY-MM-DD */
  day: z.string(),
  rules: DtSwingRules,
  sizing: DtSwingSizing,
  gate: DtSwingGate,
  candidate: DtSwingCandidate,
});
export type DtSwing = z.infer<typeof DtSwing>;

/** The swing plan in a signal's analysis; null for a manual setup or one of the old day-trading kind. */
export function swingOf(analysis: unknown): DtSwing | null {
  const p = DtSwing.safeParse(analysis);
  return p.success ? p.data : null;
}

/** What one daily scan saw, kept on its run: why there is, or is not, something to buy today. */
export const DtRunScan = z.object({
  system: z.string().max(40),
  /** the UTC day whose close was scanned, YYYY-MM-DD */
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gate: DtSwingGate,
  rules: DtSwingRules,
  sizing: DtSwingSizing,
  /** setups the rules are following (waiting to fill or held), of the most they allow */
  slots: z.object({ used: z.number().int().nonnegative(), max: z.number().int().positive().nullable() }),
  /** the day's breakouts: sent = handed in as a signal · no_slot = no room left · running = that coin already has a setup */
  breakouts: z.array(z.object({ symbol: z.string().max(20), state: z.enum(['sent', 'no_slot', 'running']) })).max(100),
  /** every scanned coin, nearest to its breakout first: % its close is under the level (≤ 0 = above it) */
  coins: z.array(z.object({ symbol: z.string().max(20), close: z.number().positive(), toBreakoutPct: z.number().finite().nullable() })).max(100),
  /** real orders still open although the rules already sold (the agent never closes them on its own) */
  toClose: z
    .array(z.object({ symbol: z.string().max(20), exitPrice: z.number().positive().nullable(), sizeUsdt: z.number().nonnegative(), boughtAt: z.number().positive().nullable() }))
    .max(50),
});
export type DtRunScan = z.infer<typeof DtRunScan>;

/** The scanned day in one word: gate_shut = no new buys · no_breakout · no_room = breakouts, but every slot is taken · setups. */
export type DtSwingDay = 'gate_shut' | 'no_breakout' | 'no_room' | 'setups';
export function swingDay(scan: Pick<DtRunScan, 'gate' | 'breakouts'>): DtSwingDay {
  if (!scan.gate.open) return 'gate_shut';
  if (scan.breakouts.some((b) => b.state === 'sent')) return 'setups';
  return scan.breakouts.some((b) => b.state === 'no_slot') ? 'no_room' : 'no_breakout';
}

/**
 * Where a signal stands on paper (the agent's grading, not a real order). A swing setup: waiting = its limit buy has
 * not filled · holding = filled, the stop, target and trail are being watched · checking = the fill window is over
 * and the agent has not reported yet · rule_exit = sold by the trail (stored as outcome "expired"). Any other signal:
 * live until its validity is over, then ended, or its outcome.
 */
export type DtSignalStage = 'waiting' | 'holding' | 'checking' | 'rule_exit' | 'live' | 'ended' | DtSignalOutcome;
export function signalStage(s: { outcome: DtSignalOutcome | null; filledAt: string | null; validTo: string }, swing: boolean, now = Date.now()): DtSignalStage {
  const open = Date.parse(s.validTo) > now;
  if (!swing) return s.outcome ?? (open ? 'live' : 'ended');
  if (s.outcome) return s.outcome === 'expired' ? 'rule_exit' : s.outcome;
  if (s.filledAt) return 'holding';
  return open ? 'waiting' : 'checking';
}

/**
 * The trail of a held swing setup today: the lowest low of the last `n` closed UTC days (a daily close under it says
 * sell). `days` newest first, as GET price-days gives them; null unless those n days are all there, one after the
 * other, up to yesterday (or today, UTC).
 */
export function trailLevel(days: { day: string; low: number }[], n: number | null, now = Date.now()): number | null {
  if (!n || days.length < n) return null;
  const DAY = 86_400_000;
  const t = days.slice(0, n).map((d) => Date.parse(`${d.day}T00:00:00Z`));
  if (now - t[0] >= 2 * DAY || t[0] > now) return null;
  for (let i = 1; i < n; i++) if (t[i - 1] - t[i] !== DAY) return null;
  return Math.min(...days.slice(0, n).map((d) => d.low));
}

// ---- agent writes ----

export const DtAgentSignal = z
  .object({
    symbol: DtSymbol,
    entry: price,
    take_profit: price,
    stop_loss: price,
    confidence: DtConfidence,
    risk: DtRisk,
    rationale: z.string().trim().min(1).max(4000),
    /** what the agent's analysis saw (trend, zones, volume, candles, RSI, checklist), kept for later study */
    analysis: z.record(z.unknown()).default({}),
    /** 30m candles up to the signal, oldest first */
    chart: DtCandles.default([]),
    validHours: z.number().int().min(1).max(168).default(24),
  })
  .refine(isLong, LONG_MSG);
export type DtAgentSignal = z.infer<typeof DtAgentSignal>;

/**
 * POST /agent/daytrading/signals: one analysis run (stored with its market overview) and its signals. A run may have
 * no signals: the swing rules often say "nothing to buy today", and the overview says why.
 */
export const DtAgentSignals = z.object({
  overview: z.string().trim().min(1).max(8000),
  /** who made it, e.g. "claude-opus-5-5 · studio-hq Swing Trader" */
  model: z.string().trim().min(1).max(60),
  signals: z.array(DtAgentSignal).max(50),
  /** what the Swing Trader's daily scan saw (the gate, the breakouts, the coins nearest to one); shown as "Today" */
  scan: DtRunScan.optional(),
});
export type DtAgentSignals = z.infer<typeof DtAgentSignals>;

/**
 * PATCH /agent/daytrading/signals/:id: how the signal played out (graded by the agent), and more chart. Taken once the
 * signal's validity is over; earlier only for a setup that filled and already ended (stop, target or trail).
 */
export const DtSignalResult = z.object({
  outcome: DtSignalOutcome,
  filledAt: z.string().datetime().nullable().default(null),
  exitPrice: price.nullable().default(null),
  rMultiple: z.number().finite().nullable().default(null),
  /** 30m candles after the last stored one, up to the close; appended to the chart */
  chart: DtCandles.default([]),
});
export type DtSignalResult = z.infer<typeof DtSignalResult>;

/**
 * PATCH /agent/daytrading/signals/:id/fill: the setup's limit buy filled on paper (the agent saw the price reach the
 * entry) and it is held now; its result comes later.
 */
export const DtSignalFill = z.object({ filledAt: z.string().datetime() });
export type DtSignalFill = z.infer<typeof DtSignalFill>;

/** A setup you make by hand on the page (this app fetches its 30m chart from Binance's public data). */
export const DtManualSignal = z
  .object({
    symbol: DtSymbol,
    entry: price,
    take_profit: price,
    stop_loss: price,
    risk: DtRisk,
    rationale: z.string().trim().max(4000).default(''),
    validHours: z.number().int().min(1).max(168).default(24),
  })
  .refine(isLong, LONG_MSG);
export type DtManualSignal = z.infer<typeof DtManualSignal>;

// ---- paging ----

/** Newest first, keyset-paged on the row id (UUID v7, so time-ordered): pass the last page's nextCursor. */
export const DtPageQuery = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type DtPageQuery = z.infer<typeof DtPageQuery>;

// ---- orders ----

/** pending = limit buy on the book · open = filled, TP/SL (OCO) working · closed = done (see closeReason). */
export const DT_ORDER_STATUSES = ['pending', 'open', 'closed'] as const;
export type DtOrderStatus = (typeof DT_ORDER_STATUSES)[number];
/** sold = sold on the exchange by hand (an order placed there, not from this app) */
export const DT_ORDER_CLOSE_REASONS = ['tp', 'sl', 'manual', 'sold', 'cancelled', 'expired', 'rejected'] as const;
export type DtOrderCloseReason = (typeof DT_ORDER_CLOSE_REASONS)[number];
/** app = placed here, from a signal or by hand (Setup → Limit buys) · exchange = placed on the exchange by hand, synced in (no signal, risk, TP/SL) */
export const DT_ORDER_SOURCES = ['app', 'exchange'] as const;
export type DtOrderSource = (typeof DT_ORDER_SOURCES)[number];
/** who placed an app order: the page (user) or the Day Trader agent */
export const DT_ORDER_PLACED_BY = ['user', 'agent'] as const;
export type DtOrderPlacedBy = (typeof DT_ORDER_PLACED_BY)[number];

/** Signals: all, or ordering = with a limit buy waiting to fill. */
export const DtSignalQuery = DtPageQuery.extend({ filter: z.enum(['all', 'ordering']).default('all') });
export type DtSignalQuery = z.infer<typeof DtSignalQuery>;

/** Order history holds positions only (bought): open = held now · closed = sold · all. Buys waiting are on Setup. */
/**
 * A time range over positions: those held at some point in [from, to] (bought by `to`, and still open or sold after
 * `from`). Either end may be left out (from = the start, to = now).
 */
export const DtRange = z
  .object({ from: z.string().datetime({ offset: true }).optional(), to: z.string().datetime({ offset: true }).optional() })
  .refine((v) => !v.from || !v.to || Date.parse(v.from) < Date.parse(v.to), { message: 'From must be before to', path: ['to'] });
export type DtRange = z.infer<typeof DtRange>;

export const DtOrderQuery = DtPageQuery.extend({
  status: z.enum(['all', 'open', 'closed']).default('all'),
  /** one coin only (its chart marks its buys) */
  symbol: DtSymbol.optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
}).refine((v) => !v.from || !v.to || Date.parse(v.from) < Date.parse(v.to), { message: 'From must be before to', path: ['to'] });
export type DtOrderQuery = z.infer<typeof DtOrderQuery>;

/** The report over a range of positions (Order history cards); unrealised P&L is priced live on the page from `open`. */
export interface DtOrdersSummary {
  /** P&L of positions sold in the range */
  realisedUsdt: number;
  /** positions sold in the range: all, with a profit, with a loss */
  closed: number;
  wins: number;
  losses: number;
  /** USDT spent on the positions in the range (open and sold) */
  boughtUsdt: number;
  /** positions in the range still held: what the page needs to price them */
  open: { id: string; symbol: string; heldQty: number; costLeftUsdt: number }[];
}

/** Why you did it, in your own words: what the agent learns your way of trading from (Journal). */
const reason = z.string().trim().max(2000);

/** Place a real limit buy for a signal; size defaults to the size setup for its risk level, any size may be asked for. */
export const DtPlaceOrder = z.object({
  signalId: z.string().uuid(),
  sizeUsdt: z.number().positive().finite().optional(),
  reason: reason.optional(),
});
export type DtPlaceOrder = z.infer<typeof DtPlaceOrder>;

/**
 * A limit buy placed by hand (Setup → Limit buys), with no signal: at `price` for the coin, any size (defaults to the
 * size setup for the risk level picked). GTC: it waits until it fills or is
 * cancelled. TP and SL, when given, go on the exchange once it fills; they can also be set on the position later.
 */
export const DtLimitBuy = z
  .object({
    symbol: DtSymbol,
    price,
    risk: DtRisk,
    sizeUsdt: z.number().positive().finite().optional(),
    tp: price.nullable().optional(),
    sl: price.nullable().optional(),
    reason: reason.optional(),
    /** the chart it was placed from, when it was */
    timeframe: z.enum(DT_CHART_INTERVALS).optional(),
  })
  .refine((v) => v.tp == null || v.tp > v.price, { message: 'Take profit must be above the buy price', path: ['tp'] })
  .refine((v) => v.sl == null || v.sl < v.price, { message: 'Stop loss must be below the buy price', path: ['sl'] });
export type DtLimitBuy = z.infer<typeof DtLimitBuy>;

/**
 * TP and / or SL for a held position: a price sets it, null removes it, left out keeps it. On the exchange, TP alone
 * is a limit sell, SL alone a stop-limit sell, both one OCO.
 */
export const DtSetExits = z
  .object({ tp: price.nullable().optional(), sl: price.nullable().optional(), reason: reason.optional() })
  .refine((v) => v.tp !== undefined || v.sl !== undefined, { message: 'Give tp, sl or both', path: ['tp'] })
  .refine((v) => v.tp == null || v.sl == null || v.sl < v.tp, { message: 'Stop loss must be below take profit', path: ['sl'] });
export type DtSetExits = z.infer<typeof DtSetExits>;

/** Cancelling a waiting buy or selling a held position at market, with why. */
export const DtCloseOrder = z.object({ reason: reason.optional() });
export type DtCloseOrder = z.infer<typeof DtCloseOrder>;

/** Last prices of up to 50 pairs: `symbols=ETHUSDT,NEARUSDT`. */
export const DtPricesQuery = z.object({
  symbols: z
    .string()
    .transform((v) => [...new Set(v.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))])
    .pipe(z.array(DtSymbol).min(1).max(50)),
});
export type DtPricesQuery = z.infer<typeof DtPricesQuery>;
/** symbol → last traded price on the exchange (a pair it does not list is left out) */
export type DtPrices = Record<string, number>;

/**
 * Profit of an open position if what is still held sold at `price` now: held coins at that price less an estimated
 * sale fee (DT_FEE_PCT), less what the position still has to earn back (the buy cost of the coins it can sell and fees,
 * less what partial sales brought; dust left in the wallet is out of it). null when nothing is held.
 */
export function unrealisedPnl(o: { heldQty: number | null; costLeftUsdt: number | null }, price: number): number | null {
  if (o.heldQty == null || o.costLeftUsdt == null || !(price > 0)) return null;
  return Number((o.heldQty * price * (1 - DT_FEE_PCT / 100) - o.costLeftUsdt).toFixed(8));
}

// ---- market: coin stats and daily swings ----

/** A coin's moves, from Binance's public data: the last 24 hours (rolling), and 7 / 30 / 90 days (from the daily closes). */
export interface DtCoinStats {
  symbol: string;
  /** % moves; null when Binance has no data for the pair */
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  change90d: number | null;
}

/**
 * One UTC day of a coin: its open, high, low and close, and how far it moved from the open, up to the high
 * (upPct ≥ 0) and down to the low (downPct ≤ 0). Recorded every day at 00:00 UTC for the coins of the list.
 */
export interface DtPriceDay {
  symbol: string;
  /** YYYY-MM-DD, UTC */
  day: string;
  open: number;
  high: number;
  low: number;
  close: number;
  upPct: number;
  downPct: number;
}

/** Daily swings, newest first: one coin or all, the last `days` days (default 30). */
export const DtPriceDayQuery = z.object({
  symbol: DtSymbol.optional(),
  days: z.coerce.number().int().min(1).max(365).default(30),
});
export type DtPriceDayQuery = z.infer<typeof DtPriceDayQuery>;

/**
 * How many candles a coin's chart loads (enough history for the SR channel indicator's 290-bar loopback; the chart
 * opens on the last ~120).
 */
export const DT_CHART_CANDLES = 600;
/** GET candles: the coin's last DT_CHART_CANDLES candles as DtCandle[], oldest first, the last one still open. */
export const DtCandleQuery = z.object({ symbol: DtSymbol, interval: z.enum(DT_CHART_INTERVALS).default('1d') });
export type DtCandleQuery = z.infer<typeof DtCandleQuery>;

// ---- size setup ----

const usdt = z.number().min(0).max(1_000_000).finite();
/** Default USDT of an order, per risk level (only fills the size in, never a cap); 0 = no default. */
export const DtSizeRow = z.object({ safe: usdt, medium: usdt, risk: usdt, high_risk: usdt });
export type DtSizeRow = z.infer<typeof DtSizeRow>;

/** maxOpenUsdt: no longer used (sizes are defaults only); kept optional so older clients still save. */
export const DtGlobalSizeInput = z.object({ row: DtSizeRow, maxOpenUsdt: usdt.optional() });
export type DtGlobalSizeInput = z.infer<typeof DtGlobalSizeInput>;

export const DtCoinSizeInput = z.object({ row: DtSizeRow });
export type DtCoinSizeInput = z.infer<typeof DtCoinSizeInput>;

// ---- watchlist & notebook: the agent's inputs and memory, kept here (edited on the page, read/written by the agent) ----

export const DtWatchAdd = z.object({ symbol: DtSymbol });
export type DtWatchAdd = z.infer<typeof DtWatchAdd>;
/** A coin's stars: yours, 1 to 5; 0 = not rated. The Setup tab lists the coins by them, most stars first. */
export const DT_MAX_RATING = 5;
/** PATCH watchlist/:symbol: switch the coin's analysis on or off, rate it, or both. */
export const DtWatchSet = z
  .object({ enabled: z.boolean().optional(), rating: z.number().int().min(0).max(DT_MAX_RATING).optional() })
  .refine((v) => v.enabled !== undefined || v.rating !== undefined, { message: 'Give enabled, rating or both', path: ['enabled'] });
export type DtWatchSet = z.infer<typeof DtWatchSet>;

/** you = written on the page · lesson = written by the agent from its graded signals */
export const DT_NOTE_SOURCES = ['you', 'lesson'] as const;
export type DtNoteSource = (typeof DT_NOTE_SOURCES)[number];
export const DtNoteInput = z.object({
  text: z.string().trim().min(1).max(2000),
  /** what the note rests on (e.g. "12 signals: missed volume → 2 TP / 7 SL") */
  evidence: z.string().trim().max(2000).default(''),
});
export type DtNoteInput = z.infer<typeof DtNoteInput>;
export const DtNoteUpdate = z.object({ text: z.string().trim().min(1).max(2000) });
export type DtNoteUpdate = z.infer<typeof DtNoteUpdate>;

/** For the agent: to_grade = validity over and no result yet (oldest first) · graded (newest first) · all (newest first). */
export const DtAgentSignalQuery = DtPageQuery.extend({ state: z.enum(['all', 'to_grade', 'graded']).default('all') });
export type DtAgentSignalQuery = z.infer<typeof DtAgentSignalQuery>;

// ---- outputs ----

export interface DtRun {
  id: string;
  date: string;
  overview: string | null;
  model: string | null;
  /** what the Swing Trader's scan saw; null for a run from before it, or of another kind */
  scan: DtRunScan | null;
  createdAt: string;
}

export interface DtSignal {
  id: string;
  runId: string | null;
  source: DtSignalSource;
  symbol: string;
  entry: number;
  tp: number;
  sl: number;
  /** reward:risk after fees */
  rr: number;
  risk: DtRisk;
  confidence: DtConfidence | null;
  rationale: string;
  validFrom: string;
  validTo: string;
  outcome: DtSignalOutcome | null;
  filledAt: string | null;
  exitPrice: number | null;
  rMultiple: number | null;
  gradedAt: string | null;
  createdAt: string;
  /** how many 30m candles the chart holds */
  chartCandles: number;
  /** the swing plan it was made with (from its analysis); null for a manual setup or one of the old day-trading kind */
  swing: DtSwing | null;
  /** the latest real order for it (null when none, and on writes) */
  order: DtSignalOrder | null;
}

/** What a signal's order is doing, as listed with it: waiting to fill (cancel it in Setup), bought, or ended unfilled. */
export interface DtSignalOrder {
  id: string;
  status: DtOrderStatus;
  /** limit price */
  price: number;
  sizeUsdt: number;
  /** bought (any of it) */
  filled: boolean;
  closeReason: DtOrderCloseReason | null;
  error: string | null;
}

/** A signal with its 30m chart and what the agent's analysis saw. */
export interface DtSignalDetail extends DtSignal {
  analysis: Record<string, unknown>;
  chart: DtCandle[];
}

/** A signal as the agent reads it back: with its analysis, without the chart. */
export interface DtAgentSignalRow extends DtSignal {
  analysis: Record<string, unknown>;
}

export interface DtWatchItem {
  symbol: string;
  /** analysed every morning */
  enabled: boolean;
  /** your stars, 1 to 5; 0 = not rated */
  rating: number;
  addedAt: string;
  /** Claude trades this coin on its own (off unless you switch it on), with at most this much */
  autoTrade: boolean;
  autoBudgetUsdt: number | null;
}

export interface DtNote {
  id: string;
  text: string;
  evidence: string;
  source: DtNoteSource;
  createdAt: string;
  updatedAt: string;
}

export interface DtOrder {
  id: string;
  source: DtOrderSource;
  /** null for a buy placed on the exchange by hand, and for orders from before this was recorded */
  placedBy: DtOrderPlacedBy | null;
  signalId: string | null;
  symbol: string;
  status: DtOrderStatus;
  /** null for an order synced from the exchange */
  risk: DtRisk | null;
  /** USDT committed to the limit buy */
  sizeUsdt: number;
  /** limit price */
  price: number;
  qty: number;
  /** null for an order synced from the exchange (its TP / SL, if any, are orders there) */
  tp: number | null;
  sl: number | null;
  filledQty: number | null;
  filledPrice: number | null;
  filledAt: string | null;
  /** coins sold so far (a position synced from the exchange may be sold in parts there) */
  soldQty: number | null;
  /**
   * coins bought that are too few to sell (under one lot step once the fee in the coin is taken): they stay in the
   * wallet and are left out of the profit; null on orders from before this was recorded
   */
  dustQty: number | null;
  /** coins still held, while open (bought less fees in the coin, less what was sold); null otherwise */
  heldQty: number | null;
  /** USDT the open position still has to earn back: the buy cost of the coins it can sell and fees, less what sales brought; null unless open */
  costLeftUsdt: number | null;
  /** average sale price */
  exitPrice: number | null;
  closedAt: string | null;
  closeReason: DtOrderCloseReason | null;
  /** realised profit in USDT after fees paid in USDT or the coin, once closed */
  pnlUsdt: number | null;
  exchangeOrderId: string | null;
  /** the last problem syncing with the exchange (retried every minute) */
  error: string | null;
  /** null = no expiry (an order synced from the exchange) */
  validTo: string | null;
  createdAt: string;
}

/** Where a buy came from: the Day Trader agent (llm), the page (app), or the exchange's own app by hand (exchange). */
export const DT_BUY_SOURCES = ['llm', 'app', 'exchange'] as const;
export type DtBuySource = (typeof DT_BUY_SOURCES)[number];

/** One buy of a DCA run (a filled order), with how it ended if it is sold. */
export interface DtPositionBuy {
  orderId: string;
  /** when it filled */
  at: string;
  price: number;
  qty: number;
  /** USDT it cost */
  usdt: number;
  source: DtBuySource;
  /** the run's average buy price once this buy is in */
  avgAfter: number;
  /** its take profit and stop loss as they stand (or stood at the end) */
  tp: number | null;
  sl: number | null;
  status: DtOrderStatus;
  soldQty: number | null;
  exitPrice: number | null;
  closedAt: string | null;
  closeReason: DtOrderCloseReason | null;
  pnlUsdt: number | null;
}

/**
 * A DCA run of one coin: from a buy filled while the coin was not held, with every buy after it, until everything
 * bought in it is sold. Its id is its first buy's order id. Order history → Positions.
 */
export interface DtPosition {
  id: string;
  symbol: string;
  status: 'open' | 'closed';
  firstBuyAt: string;
  /** the last sale once closed; null while held */
  lastSaleAt: string | null;
  /** oldest first */
  buys: DtPositionBuy[];
  boughtUsdt: number;
  boughtQty: number;
  avgPrice: number;
  /** while held: coins held and the USDT still to earn back (for the live unrealised P&L); null once closed */
  heldQty: number | null;
  costLeftUsdt: number | null;
  soldQty: number;
  /** P&L of the buys already sold */
  realisedUsdt: number;
}

export interface DtSizeSetup {
  global: { row: DtSizeRow; maxOpenUsdt: number };
  coins: { symbol: string; row: DtSizeRow }[];
}

export interface DtExchangeStatus {
  /** an exchange's keys are set on the server (BINGX_API_KEY / _SECRET, or BINANCE_API_KEY / _SECRET) */
  configured: boolean;
  exchange: 'binance' | 'bingx' | null;
  testnet: boolean;
  ok: boolean;
  usdtFree: number | null;
  usdtLocked: number | null;
  /** USDT in pending and open orders placed from this app (orders synced from the exchange are left out) */
  openUsdt: number;
  /** the same per coin */
  openBySymbol: Record<string, number>;
  error: string | null;
}

export interface DtOverview {
  latestRun: DtRun | null;
  agentSeenAt: string | null;
  exchangeConfigured: boolean;
}

// ---- Review: your judgement of past positions, for the agent to learn from (docs/v2/day-trading-v4.md §7.1) ----

/** A rating is about the decision (when and how it was bought), not about its profit. */
export const DT_RATINGS = ['good', 'medium', 'bad'] as const;
export const DtRating = z.enum(DT_RATINGS);
export type DtRating = z.infer<typeof DtRating>;

/** The order id of a position's buy: our UUID, or the exchange's id for an order from before this app followed it. */
export const DtReviewKey = z.string().regex(/^[A-Za-z0-9-]{1,64}$/, 'An order id');

export const DtReviewInput = z.object({ rating: DtRating, comment: z.string().trim().max(2000).default('') });
export type DtReviewInput = z.infer<typeof DtReviewInput>;

/** noreason: a buy of yours in it has no reason yet. unreviewed also lists the positions bought into again since they were rated. */
export const DT_REVIEW_FILTERS = ['noreason', 'unreviewed', 'all', ...DT_RATINGS] as const;
export type DtReviewFilter = (typeof DT_REVIEW_FILTERS)[number];
export const DtReviewQuery = z.object({
  filter: z.enum(DT_REVIEW_FILTERS).default('unreviewed'),
  symbol: DtSymbol.optional(),
  /** key of the last item of the page before */
  cursor: DtReviewKey.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type DtReviewQuery = z.infer<typeof DtReviewQuery>;

export interface DtReview {
  rating: DtRating;
  comment: string;
  /** how many buys the position had when it was rated */
  buys: number;
  updatedAt: string;
}

export interface DtReviewItem {
  /** the position's first buy: what a review is saved under */
  key: string;
  /** rebuilt from orders older than what this app follows; its fees are estimated */
  past: boolean;
  position: DtPosition;
  review: DtReview | null;
  /** bought into again since it was rated */
  stale: boolean;
  /** why you bought, moved the exits and sold, oldest first */
  notes: DtJournalEntry[];
}

export interface DtReviewCounts {
  unreviewed: number;
  total: number;
  /** positions with a buy of yours that has no reason yet */
  noReason: number;
}

/** buy / sell: the reason of that order's buy or sale · exits: its TP / SL changed · skip: a coin looked at and passed on. */
export const DT_JOURNAL_KINDS = ['buy', 'exits', 'sell', 'skip'] as const;
export type DtJournalKind = (typeof DT_JOURNAL_KINDS)[number];

export interface DtJournalEntry {
  id: string;
  kind: DtJournalKind;
  symbol: string;
  /** null for a skip */
  orderId: string | null;
  /** '' = not written yet */
  reason: string;
  /** buy: the plan when it was placed · exits: the exits after the change, and before it */
  detail: {
    price?: number;
    sizeUsdt?: number;
    tp?: number | null;
    sl?: number | null;
    before?: { tp: number | null; sl: number | null };
    timeframe?: DtChartInterval;
  };
  /** when it was done */
  at: string;
  /** when the reason was written; null while there is none */
  notedAt: string | null;
}

/** The reason of a buy or a sale, written or changed afterwards. */
export const DtOrderNoteInput = z.object({ kind: z.enum(['buy', 'sell']), reason });
export type DtOrderNoteInput = z.infer<typeof DtOrderNoteInput>;
export const DtJournalInput = z.object({ reason });
export type DtJournalInput = z.infer<typeof DtJournalInput>;
/** A coin you looked at and did not buy, with why: what you leave alone is half of how you trade. */
export const DtSkipInput = z.object({ symbol: DtSymbol, reason: reason.pipe(z.string().min(1, 'Say why')) });
export type DtSkipInput = z.infer<typeof DtSkipInput>;

export interface DtReviewPage extends Page<DtReviewItem> {
  /** over every position, whatever the filter */
  counts: DtReviewCounts;
  /** every coin with a position, A→Z */
  symbols: string[];
}

export interface DtReviewSaved {
  key: string;
  review: DtReview;
  counts: DtReviewCounts;
}

/** POST reviews/import: what reading the exchange's older orders brought in. */
export interface DtPastImport {
  /** filled orders read now that were not here yet */
  added: number;
  /** all old orders kept, and the date of the first one */
  total: number;
  oldest: string | null;
  /** how far back the exchange was asked */
  readBackTo: string;
  /** why it stopped before a year back; null when it read the whole year */
  stopped: string | null;
}

// ---- Coin facts: how far each coin has gone on falling, measured on its daily candles (design v4 §4.1) ----

/** Drops below the 30-day high (%) the facts are measured at. */
export const DT_DROPS = [10, 20, 30, 40, 50] as const;
/** Fewer separate falls than this behind a number: it is not given. */
export const DT_MIN_EPISODES = 8;

/** What came after the price first closed this far below its 30-day high. % are from that close, over the next 30 days. */
export interface DtFallFacts {
  /** one of DT_DROPS */
  drop: number;
  /** separate falls behind these numbers, at least 30 days apart */
  episodes: number;
  /** half of the falls stopped above this further drop; null under DT_MIN_EPISODES falls */
  mid: number | null;
  /** 8 of 10 did */
  bad: number | null;
  /** 19 of 20 did; the group's only (one coin has too few falls) */
  veryBad: number | null;
  /** % of the falls that went up 10% before going down 10% more, and the usual (median) days it took */
  bounced: number | null;
  bounceDays: number | null;
}

/** The bad level tried on the past: guessed at every old fall from what was known then. */
export interface DtFallCheck {
  drop: number;
  tests: number;
  /** % of them where the price stayed above it (80 = as it should be) */
  held: number | null;
}

export interface DtCoinFacts {
  symbol: string;
  /** daily candles measured, and the first day */
  days: number;
  firstDay: string;
  falls: DtFallFacts[];
  /** falls of 30% or more: how long until the price was back at the high it fell from */
  recovery: { falls: number; back: number; medianDays: number | null; medianDepth: number | null };
  /** high against low of a day, last 180 days: the usual (median), and the one only 1 day in 20 passes */
  range: { usual: number; abnormal: number };
  /** the last 365 days against BTC: how closely it moves with it (1 = always), and its move when BTC moves 1%; null for BTC */
  btc: { correlation: number; beta: number } | null;
}

export interface DtFacts {
  computedAt: string | null;
  /** all coins of the list together: the main numbers (one coin's own past did not predict better) */
  group: { coins: number; falls: DtFallFacts[]; checks: DtFallCheck[] } | null;
  coins: DtCoinFacts[];
}

// ---- Auto trade: Claude trades the coins you switched on, on its own, inside a budget per coin ----

/** The switch of one coin. On needs a budget; off cancels Claude's waiting buys there and leaves what it holds with its TP. */
export const DtAutoSet = z.discriminatedUnion('on', [
  z.object({ on: z.literal(true), budgetUsdt: z.number().positive().max(1_000_000) }),
  z.object({ on: z.literal(false) }),
]);
export type DtAutoSet = z.infer<typeof DtAutoSet>;

/** Limits this app holds Claude to on one coin, whatever it decides. */
export const DT_AUTO_MAX_LIVE = 5;
export const DT_AUTO_MAX_BUYS_24H = 6;

const autoBase = {
  /** made by the agent: sending the same decision twice carries it out once */
  id: z.string().uuid(),
  /** the same for every decision of one run */
  runId: z.string().uuid(),
  reason: z.string().trim().min(1).max(4000),
};
export const DtAutoDecide = z.discriminatedUnion('action', [
  z.object({
    ...autoBase,
    action: z.literal('buy'),
    symbol: DtSymbol,
    price,
    sizeUsdt: z.number().positive().finite(),
    tp: price,
    sl: price.nullable().default(null),
    risk: DtRisk,
    /** the buy is cancelled when it has not filled by then */
    validHours: z.number().int().min(1).max(336).default(168),
    /** the low of the next 30 days it expects to hold 8 times of 10 */
    expectedLow: price.nullable().default(null),
  }),
  z.object({ ...autoBase, action: z.literal('cancel'), symbol: DtSymbol, orderId: z.string().uuid() }),
  z.object({ ...autoBase, action: z.literal('exits'), symbol: DtSymbol, orderId: z.string().uuid(), tp: price.optional(), sl: price.nullable().optional() }),
  z.object({ ...autoBase, action: z.literal('sell'), symbol: DtSymbol, orderId: z.string().uuid() }),
  z.object({ ...autoBase, action: z.literal('hold'), symbol: DtSymbol }),
  /** what the whole run saw */
  z.object({ ...autoBase, action: z.literal('note') }),
]);
export type DtAutoDecide = z.infer<typeof DtAutoDecide>;
export type DtAutoAction = DtAutoDecide['action'];

export interface DtAutoDecision {
  id: string;
  runId: string;
  at: string;
  /** null for a note */
  symbol: string | null;
  action: DtAutoAction;
  reason: string;
  /** the prices and size of the decision, as sent */
  detail: { price?: number; sizeUsdt?: number; tp?: number; sl?: number | null; risk?: DtRisk; expectedLow?: number | null };
  /** refused = this app did not carry it out (a limit, the switch, or the exchange): `message` says why */
  status: 'pending' | 'done' | 'refused';
  message: string | null;
  orderId: string | null;
}

export interface DtAutoCoin {
  symbol: string;
  budgetUsdt: number;
  /** in Claude's waiting buys and held positions on it */
  usedUsdt: number;
  /** closed trades since it was switched on; a loss takes from the budget, a profit does not add to it */
  realisedUsdt: number;
  leftUsdt: number;
  price: number | null;
  since: string;
}

export interface DtAutoState {
  coins: DtAutoCoin[];
  /** Claude's own orders: waiting or held, then the last closed ones */
  live: DtOrder[];
  closed: DtOrder[];
  /** newest first */
  decisions: DtAutoDecision[];
}

// ---- Your style: what the agent learned from your journal, and how well it can copy you ----

/** Buys of yours with a reason that the agent needs before it may buy on its own. */
export const DT_STYLE_MIN_NOTED = 30;

/** One buy of yours as the agent reads it to learn from (GET agent/daytrading/journal). */
export interface DtTradeCase {
  orderId: string;
  symbol: string;
  /** from before this app followed the exchange: rebuilt, fees estimated */
  past: boolean;
  placedAt: string;
  filledAt: string | null;
  price: number;
  sizeUsdt: number;
  /** the exits planned when it was placed, or as they stand when that was not recorded */
  tp: number | null;
  sl: number | null;
  timeframe: DtChartInterval | null;
  reason: string;
  reasonAt: string | null;
  /** 1 = opened the position, 2 and more = bought into it again (DCA); null while not filled */
  buyNo: number | null;
  avgBefore: number | null;
  status: DtOrderStatus;
  exitPrice: number | null;
  closedAt: string | null;
  closeReason: DtOrderCloseReason | null;
  pnlUsdt: number | null;
  /** what you changed on it later, oldest first */
  changes: { at: string; kind: 'exits' | 'sell'; tp: number | null; sl: number | null; reason: string }[];
  /** your rating of the position it belongs to */
  rating: DtRating | null;
  comment: string;
}
export interface DtAgentJournal {
  /** oldest first; only your own buys, never the agent's */
  cases: DtTradeCase[];
  skips: { id: string; symbol: string; at: string; reason: string }[];
}

export const DT_STYLE_TOPICS = ['coin', 'entry', 'size', 'tp', 'dca', 'exit', 'stay_out'] as const;
export const DtStyleTopic = z.enum(DT_STYLE_TOPICS);
export type DtStyleTopic = z.infer<typeof DtStyleTopic>;

/** draft: the agent's, replaced each time it learns · confirmed / edited / rejected / answered: yours, it never changes them. */
export type DtStyleState = 'draft' | 'confirmed' | 'edited' | 'rejected' | 'answered';

export interface DtStyleTrade {
  orderId: string;
  symbol: string;
  at: string;
}
export interface DtStyleItem {
  id: string;
  kind: 'rule' | 'question';
  topic: DtStyleTopic;
  text: string;
  state: DtStyleState;
  /** your answer to a question */
  answer: string;
  /** trades of yours that show it, and that go against it */
  fits: DtStyleTrade[];
  against: DtStyleTrade[];
  updatedAt: string;
}

/** How often the agent, shown only the market of that moment, would have done what you did. */
export interface DtExamScore {
  tests: number;
  /** picked the coin you bought */
  hits: number;
  /** what blind guessing would have got */
  chance: number;
  /** on the hits: the middle distance (%) between its entry, TP and yours; null without any */
  entryOff: number | null;
  tpOff: number | null;
}
export interface DtExam {
  orderId: string;
  /** the coin you bought, and when you placed it */
  symbol: string;
  at: string;
  /** the coins it could pick from */
  options: string[];
  /** null: it would have bought nothing */
  pick: string | null;
  entry: number | null;
  tp: number | null;
  why: string;
  yours: { price: number; tp: number | null };
  takenAt: string;
}
export interface DtStyle {
  /** your way of trading in a few sentences; null until it learned once */
  summary: { text: string; at: string; trades: number } | null;
  items: DtStyleItem[];
  /** buys of yours, and those with a reason; the agent buys on its own from `needed` noted ones on */
  buys: { total: number; noted: number; needed: number };
  exams: { all: DtExamScore; last30: DtExamScore; recent: DtExam[] };
}

const styleText = z.string().trim().min(1).max(1000);
/** A rule in your own words. */
export const DtStyleInput = z.object({ topic: DtStyleTopic, text: styleText });
export type DtStyleInput = z.infer<typeof DtStyleInput>;
/** state draft gives a rule back to the agent; a new text makes it yours; an answer closes a question. */
export const DtStylePatch = z
  .object({ text: styleText.optional(), state: z.enum(['draft', 'confirmed', 'rejected']).optional(), answer: styleText.optional() })
  .refine((v) => v.text !== undefined || v.state !== undefined || v.answer !== undefined, { message: 'Nothing to change' });
export type DtStylePatch = z.infer<typeof DtStylePatch>;

const caseIds = z.array(DtReviewKey).max(200).default([]);
/** What the agent learned: replaces its own drafts and open questions, and leaves yours alone. */
export const DtAgentStyle = z.object({
  summary: z.string().trim().min(1).max(3000),
  trades: z.number().int().min(0),
  rules: z.array(z.object({ topic: DtStyleTopic, text: styleText, fits: caseIds, against: caseIds })).max(40),
  questions: z.array(z.object({ topic: DtStyleTopic, text: styleText, about: caseIds })).max(5),
});
export type DtAgentStyle = z.infer<typeof DtAgentStyle>;

export const DtAgentExams = z.object({
  items: z
    .array(
      z.object({
        orderId: DtReviewKey,
        symbol: DtSymbol,
        at: z.string().datetime(),
        options: z.array(DtSymbol).min(2).max(20),
        pick: DtSymbol.nullable(),
        entry: price.nullable(),
        tp: price.nullable(),
        why: z.string().trim().max(2000),
        yours: z.object({ price, tp: price.nullable() }),
      }),
    )
    .min(1)
    .max(50),
});
export type DtAgentExams = z.infer<typeof DtAgentExams>;

// ---- your analyses (the Analyze tab) ----

/** What you wrote about the market or a coin, with screenshots (their /api/uploads/images addresses, in order). */
export const DtAnalysisInput = z
  .object({
    text: z.string().trim().max(50_000),
    images: z.array(z.string().max(500).regex(/^\/api\/uploads\/images\/[\w-]+$/, 'Upload the image first')).max(20, 'At most 20 images').default([]),
  })
  .refine((a) => a.text || a.images.length, { message: 'Write something or add an image', path: ['text'] });
export type DtAnalysisInput = z.infer<typeof DtAnalysisInput>;

export interface DtAnalysis extends DtAnalysisInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}
