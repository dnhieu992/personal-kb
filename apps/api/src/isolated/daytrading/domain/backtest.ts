import type { DtMetrics, DtParams } from '@pkb/contracts';
import { gradePlan } from './grading';
import { analyze, btcDowntrend } from './rules';
import { Candle, DAY_MS, Draft, Grade, HOUR_MS } from './types';

export interface CoinHistory {
  d1: Candle[];
  h4: Candle[];
  h1: Candle[];
  /** Grading candles for the backtest (15m keeps a 180-day download small; the live grading uses 1m). */
  m15: Candle[];
  tickSize: number;
}

export interface History {
  btc: { d1: Candle[]; h4: Candle[] };
  coins: Record<string, CoinHistory>;
}

export interface Trade {
  symbol: string;
  /** decision time: 00:00 UTC of the day */
  day: number;
  draft: Draft;
  grade: Grade | null;
}

export interface BacktestResult {
  from: number;
  to: number;
  overall: DtMetrics;
  bySymbol: Record<string, DtMetrics>;
  bySetup: Record<string, DtMetrics>;
  trades: Trade[];
}

/** Merges every `n` consecutive candles into one (used to build higher timeframes from 15m in tests). */
export function aggregate(candles: Candle[], n: number): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i + n <= candles.length; i += n) {
    const part = candles.slice(i, i + n);
    out.push({
      openTime: part[0].openTime,
      open: part[0].open,
      high: Math.max(...part.map((c) => c.high)),
      low: Math.min(...part.map((c) => c.low)),
      close: part[n - 1].close,
      volume: part.reduce((s, c) => s + c.volume, 0),
      quoteVolume: part.reduce((s, c) => s + c.quoteVolume, 0),
      closeTime: part[n - 1].closeTime,
    });
  }
  return out;
}

/** Trading metrics in R over graded plans, in time order. A win is a filled trade with r > 0. */
export function metrics(grades: { outcome: string; r: number | null }[]): DtMetrics {
  const filled = grades.filter((g) => g.outcome !== 'not_filled' && g.r !== null);
  const wins = filled.filter((g) => (g.r ?? 0) > 0).length;
  let totalR = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  let streak = 0;
  let maxLosingStreak = 0;
  for (const g of filled) {
    totalR += g.r!;
    peak = Math.max(peak, totalR);
    maxDrawdownR = Math.max(maxDrawdownR, peak - totalR);
    streak = g.r! > 0 ? 0 : streak + 1;
    maxLosingStreak = Math.max(maxLosingStreak, streak);
  }
  const r = (x: number) => Math.round(x * 1e4) / 1e4;
  return {
    plans: grades.length,
    filled: filled.length,
    fillRate: grades.length ? r(filled.length / grades.length) : 0,
    wins,
    winRate: filled.length ? r(wins / filled.length) : 0,
    expectancyR: filled.length ? r(totalR / filled.length) : 0,
    totalR: r(totalR),
    maxLosingStreak,
    maxDrawdownR: r(maxDrawdownR),
  };
}

function sumQuoteVolume(h1: Candle[], from: number, to: number): number {
  let v = 0;
  for (const c of windowOf(h1, from, to)) if (c.closeTime < to) v += c.quoteVolume;
  return v;
}

const group = (trades: Trade[], key: (t: Trade) => string | null) => {
  const out: Record<string, DtMetrics> = {};
  const buckets = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = key(t);
    if (k === null) continue;
    buckets.set(k, [...(buckets.get(k) ?? []), t]);
  }
  for (const [k, ts] of buckets) out[k] = metrics(ts.map((t) => t.grade!));
  return out;
};

/**
 * Replays the rules day by day over [from, to): one decision per coin at 00:00 UTC using only candles
 * closed by then, each long graded on the 15m candles of the following 24 hours.
 */
export function backtest(h: History, p: DtParams, from: number, to: number): BacktestResult {
  const trades: Trade[] = [];
  for (let day = Math.floor(from / DAY_MS) * DAY_MS; day < to; day += DAY_MS) {
    const btcDown = btcDowntrend(h.btc, day);
    for (const [symbol, c] of Object.entries(h.coins)) {
      const draft = analyze({ symbol, d1: c.d1, h4: c.h4, h1: c.h1, quoteVolume24h: sumQuoteVolume(c.h1, day - 24 * HOUR_MS, day), tickSize: c.tickSize }, btcDown, p, day);
      const grade =
        draft.verdict === 'long'
          ? gradePlan({ entry: draft.entry!, tp: draft.tp!, sl: draft.sl!, validFrom: day, validTo: day + DAY_MS }, windowOf(c.m15, day, day + DAY_MS), p.feePct)
          : null;
      trades.push({ symbol, day, draft, grade });
    }
  }
  const longs = trades.filter((t) => t.grade);
  return {
    from,
    to,
    overall: metrics(longs.map((t) => t.grade!)),
    bySymbol: group(longs, (t) => t.symbol),
    bySetup: group(longs, (t) => t.draft.setup),
    trades,
  };
}

function windowOf(candles: Candle[], from: number, to: number): Candle[] {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].openTime < from) lo = mid + 1;
    else hi = mid;
  }
  const out: Candle[] = [];
  for (let i = lo; i < candles.length && candles[i].openTime < to; i++) out.push(candles[i]);
  return out;
}

/** 70% of [from, to) for choosing, the rest for checking; on a UTC day boundary. */
export function splitPoint(from: number, to: number): number {
  const days = Math.floor((to - from) / DAY_MS);
  return from + Math.floor(days * 0.7) * DAY_MS;
}

const GRID = {
  minRR: [1.5, 1.8, 2.2],
  rsiMin: [35, 40, 45],
  slMaxAtr: [1.0, 1.5, 2.0],
  /** the strict setups; daily_limit keeps the current value */
  setups: [
    { pullback: true, breakout_retest: true },
    { pullback: true, breakout_retest: false },
    { pullback: false, breakout_retest: true },
  ],
};
export const GRID_SIZE = GRID.minRR.length * GRID.rsiMin.length * GRID.slMaxAtr.length * GRID.setups.length;

/** The minimum validation sample before a parameter change is worth proposing. */
export const MIN_VALIDATION_FILLS = 30;

export interface TuneResult {
  split: number;
  current: { train: DtMetrics; validation: DtMetrics };
  best: { params: DtParams; train: DtMetrics; validation: DtMetrics };
  changed: (keyof DtParams)[];
}

/**
 * Walk-forward tuning: pick the grid point with the best train expectancy, then keep it only if it
 * also beats the current params on the unseen validation part, with at least 30 filled trades there.
 */
export function tune(h: History, current: DtParams, from: number, to: number): TuneResult | null {
  const split = splitPoint(from, to);
  let best: { params: DtParams; train: DtMetrics } | null = null;
  for (const minRR of GRID.minRR)
    for (const rsiMin of GRID.rsiMin)
      for (const slMaxAtr of GRID.slMaxAtr)
        for (const setups of GRID.setups) {
          const params: DtParams = { ...current, minRR, rsiMin, slMaxAtr, setups: { ...setups, daily_limit: current.setups.daily_limit } };
          const train = backtest(h, params, from, split).overall;
          if (train.filled === 0) continue;
          if (!best || train.expectancyR > best.train.expectancyR) best = { params, train };
        }
  if (!best) return null;
  const changed = (['minRR', 'rsiMin', 'slMaxAtr', 'setups'] as const).filter((k) => JSON.stringify(best!.params[k]) !== JSON.stringify(current[k]));
  if (!changed.length) return null;
  const validation = backtest(h, best.params, split, to).overall;
  if (validation.filled < MIN_VALIDATION_FILLS) return null;
  const currentTrain = backtest(h, current, from, split).overall;
  const currentValidation = backtest(h, current, split, to).overall;
  if (!(validation.expectancyR > currentValidation.expectancyR)) return null;
  return { split, current: { train: currentTrain, validation: currentValidation }, best: { ...best, validation }, changed };
}
