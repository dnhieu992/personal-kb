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
  /** set on agent plans only */
  risk?: DtRisk | null;
}

export interface Grade {
  filled: boolean;
  filledAt: number | null;
  outcome: DtOutcome;
  exitPrice: number | null;
  r: number | null;
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
