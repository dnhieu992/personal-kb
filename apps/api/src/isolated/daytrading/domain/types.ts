import type { DtNoTradeReason, DtOutcome, DtRisk, DtSetup } from '@pkb/contracts';

/** One kline. Times are epoch ms; `closeTime` is the last ms of the candle (Binance convention). */
export interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteVolume: number;
  closeTime: number;
}

/** What the rules see for one coin at decision time. */
export interface Snapshot {
  symbol: string;
  d1: Candle[];
  h4: Candle[];
  h1: Candle[];
  /** Quote volume over the 24h before the decision (USDT). */
  quoteVolume24h: number;
  tickSize: number;
}

/** A plan before it is stored: a limit buy (`long`) or `no_trade` with the reason. */
export interface Draft {
  symbol: string;
  verdict: 'long' | 'no_trade';
  setup: DtSetup | null;
  entry: number | null;
  tp: number | null;
  sl: number | null;
  rr: number | null;
  reason: DtNoTradeReason | 'setup';
  indicators: Record<string, number>;
  /** set on Claude plans only */
  risk?: DtRisk | null;
}

export interface Grade {
  filled: boolean;
  filledAt: number | null;
  outcome: DtOutcome;
  exitPrice: number | null;
  r: number | null;
}

/** Candles the rules look back on, per timeframe — the live job fetches exactly this much. */
export const WINDOW = { d1: 120, h4: 120, h1: 200 } as const;

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
