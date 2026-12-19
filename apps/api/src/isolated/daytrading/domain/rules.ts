import type { DtParams, DtSetup } from '@pkb/contracts';
import { atr, ema, last, nearestAbove, nearestBelow, pivots, rsi, vwapSince } from './indicators';
import { DAY_MS, Draft, Snapshot, WINDOW } from './types';
import type { Candle } from './types';

/** Net reward:risk of a long after `feePct` % per side. */
export function netRR(entry: number, tp: number, sl: number, feePct: number): number {
  const f = feePct / 100;
  return (tp * (1 - f) - entry * (1 + f)) / (entry * (1 + f) - sl * (1 - f));
}

/** The take-profit that gives exactly `rr` net reward:risk after fees (inverse of `netRR`). */
export function tpForNetRR(entry: number, sl: number, rr: number, feePct: number): number {
  const f = feePct / 100;
  return (rr * (entry * (1 + f) - sl * (1 - f)) + entry * (1 + f)) / (1 - f);
}

/** Rounds to the exchange tick size with decimal-safe integer math. `mode` floor keeps a stop or target conservative. */
export function roundToTick(price: number, tickSize: number, mode: 'nearest' | 'floor' = 'nearest'): number {
  if (!(tickSize > 0)) return price;
  const decimals = Math.max(0, Math.ceil(-Math.log10(tickSize) - 1e-9));
  const steps = price / tickSize;
  const n = mode === 'floor' ? Math.floor(steps + 1e-9) : Math.round(steps);
  return Number((n * tickSize).toFixed(Math.min(decimals, 12)));
}

/** Candles closed by `at`, at most the last `n`. */
export function closedBy(candles: Candle[], at: number, n: number): Candle[] {
  let hi = candles.length;
  // candles are ascending: binary search the first one still open at `at`
  let lo = 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].closeTime <= at) lo = mid + 1;
    else hi = mid;
  }
  return candles.slice(Math.max(0, lo - n), lo);
}

/** BTC in a downtrend on both the daily and the 4h: then nothing in the watchlist is traded. */
export function btcDowntrend(btc: { d1: Candle[]; h4: Candle[] }, at: number): boolean {
  const d1 = closedBy(btc.d1, at, WINDOW.d1);
  const h4 = closedBy(btc.h4, at, WINDOW.h4);
  if (d1.length < 51 || h4.length < 51) return false;
  const dailyBelow = last(d1.map((c) => c.close)) < last(ema(d1.map((c) => c.close), 50));
  const h4c = h4.map((c) => c.close);
  const h4Down = last(ema(h4c, 20)) < last(ema(h4c, 50));
  return dailyBelow && h4Down;
}

interface Candidate {
  setup: DtSetup;
  entry: number;
  sl: number;
  tp: number;
  rr: number;
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/**
 * The day-trading rules (docs/v2/day-trading.md §Phương pháp) for one coin at decision time `at`:
 * the strict setups first; when none qualifies, the daily limit order (if switched on).
 * Uses only candles closed by `at`, so the same function drives the live run and the backtest.
 */
export function analyze(s: Snapshot, btcDown: boolean, p: DtParams, at: number): Draft {
  const d = strict(s, btcDown, p, at);
  if (d.verdict === 'long' || d.reason === 'no_data') return d;
  if (!p.setups.daily_limit || (p.disabled[s.symbol] ?? []).includes('daily_limit')) return d;
  return dailyLimit(s, p, at, d) ?? d;
}

/** Below price by at least this many 1h ATRs, so a daily limit is a real pullback buy, not a market buy. */
const DAILY_MIN_GAP_ATR = 0.25;

/**
 * The daily limit order for a coin the strict rules left out: entry at the highest support
 * (EMA20/EMA50 1h, today's VWAP, 1h/4h pivot lows) between 0.25 and `dailyMaxAtr` ATRs below the
 * price, else 1 ATR below. SL as for the strict setups; TP at the nearest resistance when that
 * still gives `minRR`, else at `fallbackRR` net. `reason` keeps the filter it waived.
 */
function dailyLimit(s: Snapshot, p: DtParams, at: number, blocked: Draft): Draft | null {
  const h1 = closedBy(s.h1, at, WINDOW.h1);
  const h4 = closedBy(s.h4, at, WINDOW.h4);
  const h1c = h1.map((c) => c.close);
  const close = last(h1c);
  const atrH1 = last(atr(h1, 14));
  if (!(atrH1 > 0) || !(close > 0)) return null;

  const piv1 = pivots(h1);
  const piv4 = pivots(h4);
  const vwap = vwapSince(h1, Math.floor(at / DAY_MS) * DAY_MS);
  const levels = [last(ema(h1c, 20)), last(ema(h1c, 50)), vwap, ...piv1.lows.map((x) => x.price), ...piv4.lows.map((x) => x.price)].filter(
    (l) => Number.isFinite(l) && close - l >= DAILY_MIN_GAP_ATR * atrH1 && close - l <= p.dailyMaxAtr * atrH1,
  );
  const entry = roundToTick(levels.length ? Math.max(...levels) : close - atrH1, s.tickSize);
  if (!(entry > 0 && entry < close)) return null;

  const lows = [...piv1.lows, ...piv4.lows].map((x) => x.price);
  const highs = [...piv1.highs, ...piv4.highs].map((x) => x.price);
  const pivotLow = nearestBelow(lows, entry);
  let dist = pivotLow !== null ? entry - (pivotLow - 0.1 * atrH1) : p.slMaxAtr * atrH1;
  dist = Math.min(Math.max(dist, p.slMinAtr * atrH1), p.slMaxAtr * atrH1);
  const sl = roundToTick(entry - dist, s.tickSize, 'floor');
  if (!(sl > 0)) return null;
  const resistance = nearestAbove(highs, entry);
  const atResistance = resistance !== null ? roundToTick(resistance, s.tickSize, 'floor') : null;
  const tp =
    atResistance !== null && atResistance - entry <= 4 * atrH1 && netRR(entry, atResistance, sl, p.feePct) >= p.minRR
      ? atResistance
      : roundToTick(tpForNetRR(entry, sl, p.fallbackRR, p.feePct), s.tickSize, 'floor');
  const ind: Record<string, number> = { ...blocked.indicators, entry_gap_atr: r4((close - entry) / atrH1) };
  if (Number.isFinite(vwap)) ind.vwap = r4(vwap);
  return { symbol: s.symbol, verdict: 'long', reason: blocked.reason, setup: 'daily_limit', entry, tp, sl, rr: r4(netRR(entry, tp, sl, p.feePct)), indicators: ind };
}

/** The strict setups (pullback, breakout-retest) behind every filter. */
function strict(s: Snapshot, btcDown: boolean, p: DtParams, at: number): Draft {
  const d1 = closedBy(s.d1, at, WINDOW.d1);
  const h4 = closedBy(s.h4, at, WINDOW.h4);
  const h1 = closedBy(s.h1, at, WINDOW.h1);
  const base = { symbol: s.symbol, setup: null, entry: null, tp: null, sl: null, rr: null };
  if (d1.length < 51 || h4.length < 51 || h1.length < 60) return { ...base, verdict: 'no_trade', reason: 'no_data', indicators: {} };

  const h1c = h1.map((c) => c.close);
  const close = last(h1c);
  const ema20h1 = ema(h1c, 20);
  const ema50h1 = ema(h1c, 50);
  const rsiH1 = rsi(h1c, 14);
  const atrH1 = last(atr(h1, 14));
  const h4c = h4.map((c) => c.close);
  const ind: Record<string, number> = {
    close,
    ema20_1h: r4(last(ema20h1)),
    ema50_1h: r4(last(ema50h1)),
    ema20_4h: r4(last(ema(h4c, 20))),
    ema50_4h: r4(last(ema(h4c, 50))),
    ema50_1d: r4(last(ema(d1.map((c) => c.close), 50))),
    close_1d: last(d1.map((c) => c.close)),
    rsi_1h: r4(last(rsiH1)),
    atr_1h: r4(atrH1),
    atr_pct: r4((atrH1 / close) * 100),
    quote_volume: Math.round(s.quoteVolume24h),
  };
  const noTrade = (reason: Draft['reason']): Draft => ({ ...base, verdict: 'no_trade', reason, indicators: ind });

  if (btcDown) return noTrade('btc_downtrend');
  if (!(ind.close_1d > ind.ema50_1d && ind.ema20_4h > ind.ema50_4h)) return noTrade('trend');
  if (s.quoteVolume24h < p.minQuoteVolume) return noTrade('liquidity');
  if (ind.atr_pct < p.minAtrPct || ind.atr_pct > p.maxAtrPct) return noTrade('volatility');

  const off = p.disabled[s.symbol] ?? [];
  const allowed = (['pullback', 'breakout_retest'] as const).filter((x) => p.setups[x] && !off.includes(x));
  if (!allowed.length) return noTrade('disabled');

  const piv1 = pivots(h1);
  const piv4 = pivots(h4);
  const lows = piv1.lows.map((x) => x.price);
  const highs = [...piv1.highs.map((x) => x.price), ...piv4.highs.map((x) => x.price)];

  const entries: { setup: DtSetup; entry: number }[] = [];
  if (allowed.includes('pullback') && close > last(ema50h1) && last(rsiH1) >= p.rsiMin && last(rsiH1) <= p.rsiMax) {
    const dayStart = Math.floor(at / DAY_MS) * DAY_MS;
    const vwap = vwapSince(h1, dayStart);
    if (Number.isFinite(vwap)) ind.vwap = r4(vwap);
    const supports = [last(ema20h1), vwap, nearestBelow(lows, close) ?? NaN].filter(
      (l) => Number.isFinite(l) && l < close && close - l <= p.supportMaxAtr * atrH1,
    );
    if (supports.length) entries.push({ setup: 'pullback', entry: Math.max(...supports) });
  }
  if (allowed.includes('breakout_retest')) {
    const level = breakoutLevel(h1, piv1.highs, p);
    if (level !== null && level < close) entries.push({ setup: 'breakout_retest', entry: level });
  }
  if (!entries.length) return noTrade('no_setup');

  const candidates: Candidate[] = entries.map(({ setup, entry: rawEntry }) => {
    const entry = roundToTick(rawEntry, s.tickSize);
    const pivotLow = nearestBelow(lows, entry);
    let dist = pivotLow !== null ? entry - (pivotLow - 0.1 * atrH1) : p.slMaxAtr * atrH1;
    dist = Math.min(Math.max(dist, p.slMinAtr * atrH1), p.slMaxAtr * atrH1);
    const sl = roundToTick(entry - dist, s.tickSize, 'floor');
    const resistance = nearestAbove(highs, entry);
    const rawTp = resistance !== null && resistance - entry <= 4 * atrH1 ? resistance : tpForNetRR(entry, sl, p.fallbackRR, p.feePct);
    const tp = roundToTick(rawTp, s.tickSize, 'floor');
    return { setup, entry, sl, tp, rr: r4(netRR(entry, tp, sl, p.feePct)) };
  });
  const best = candidates.sort((a, b) => b.rr - a.rr)[0];
  if (best.rr < p.minRR) {
    ind.best_rr = best.rr;
    return noTrade('rr');
  }
  return { symbol: s.symbol, verdict: 'long', reason: 'setup', setup: best.setup, entry: best.entry, tp: best.tp, sl: best.sl, rr: best.rr, indicators: ind };
}

/**
 * The most recent breakout in the last `breakoutLookback` 1h candles: a candle closing above a pivot
 * high formed before it, on volume ≥ breakoutVolMult × the 20-candle average. Returns that level.
 */
function breakoutLevel(h1: Candle[], highs: { i: number; price: number }[], p: DtParams): number | null {
  const from = Math.max(21, h1.length - p.breakoutLookback);
  for (let j = h1.length - 1; j >= from; j--) {
    const avgVol = h1.slice(j - 20, j).reduce((sum, c) => sum + c.volume, 0) / 20;
    if (!(h1[j].volume >= p.breakoutVolMult * avgVol)) continue;
    // pivots confirmed before j (3 candles to the right) that this candle closed above while the previous one did not
    const broken = highs.filter((h) => h.i + 3 < j && h1[j].close > h.price && h1[j - 1].close <= h.price);
    if (broken.length) return Math.max(...broken.map((h) => h.price));
  }
  return null;
}
