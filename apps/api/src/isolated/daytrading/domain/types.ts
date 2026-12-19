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
const DAY_MS = 24 * HOUR_MS;
/** Vietnam is UTC+7 all year. */
const VN_OFFSET_MS = 7 * HOUR_MS;

/** Start (UTC ms) of the Vietnam calendar day that holds `ms`: one agent signal per coin per such day. */
export const vnDayStart = (ms: number) => Math.floor((ms + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS;
export const vnDayEnd = (ms: number) => vnDayStart(ms) + DAY_MS;
