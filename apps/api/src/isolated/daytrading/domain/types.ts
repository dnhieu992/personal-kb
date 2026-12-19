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

export const HOUR_MS = 3_600_000;
export const THIRTY_MIN_MS = 30 * 60_000;
