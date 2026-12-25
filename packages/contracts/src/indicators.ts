/**
 * Chart indicators as TradingView computes them, for the coin chart: RSI (its built-in, with the smoothing line,
 * Bollinger Bands and regular divergences) and a volume study after FxCanli's Volume (Hacim): volume against its
 * average, with the 1×, 2× and 3× levels. Pure functions over candles, oldest first; null where a value is not
 * defined yet (too few bars).
 */

export interface IndBar {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export const MA_TYPES = ['sma', 'ema', 'smma', 'wma'] as const;
export type MaType = (typeof MA_TYPES)[number];

/** A moving average of a series that may start with nulls (counted from its first value). */
export function movingAverage(values: (number | null)[], length: number, type: MaType): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  const start = values.findIndex((v) => v != null);
  if (start < 0 || length < 1) return out;
  const xs = values.slice(start).map((v) => v ?? 0);
  if (xs.length < length) return out;
  const seed = xs.slice(0, length).reduce((a, b) => a + b, 0) / length;
  if (type === 'sma') {
    let sum = seed * length;
    out[start + length - 1] = seed;
    for (let i = length; i < xs.length; i++) {
      sum += xs[i] - xs[i - length];
      out[start + i] = sum / length;
    }
  } else if (type === 'wma') {
    const w = (length * (length + 1)) / 2;
    for (let i = length - 1; i < xs.length; i++) {
      let s = 0;
      for (let k = 0; k < length; k++) s += xs[i - k] * (length - k);
      out[start + i] = s / w;
    }
  } else {
    // ema and smma (RMA, Wilder's) are seeded with the SMA of the first bars, as in Pine
    const alpha = type === 'ema' ? 2 / (length + 1) : 1 / length;
    let prev = seed;
    out[start + length - 1] = seed;
    for (let i = length; i < xs.length; i++) {
      prev = alpha * xs[i] + (1 - alpha) * prev;
      out[start + i] = prev;
    }
  }
  return out;
}

/** Population standard deviation over a window (Pine's ta.stdev), null until the window is full. */
function stdev(values: (number | null)[], length: number): (number | null)[] {
  return values.map((_, i) => {
    if (i < length - 1) return null;
    const win = values.slice(i - length + 1, i + 1);
    if (win.some((v) => v == null)) return null;
    const xs = win as number[];
    const m = xs.reduce((a, b) => a + b, 0) / length;
    return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / length);
  });
}

// ---------- RSI ----------

export const RSI_SOURCES = ['close', 'open', 'high', 'low', 'hl2', 'hlc3', 'ohlc4'] as const;
export type RsiSource = (typeof RSI_SOURCES)[number];
/** The smoothing line: none, a moving average, or an SMA with Bollinger Bands around it. */
export const RSI_MA_TYPES = ['none', 'sma', 'sma-bb', 'ema', 'smma', 'wma'] as const;
export type RsiMaType = (typeof RSI_MA_TYPES)[number];

export interface RsiOptions {
  length: number;
  source: RsiSource;
  divergence: boolean;
  maType: RsiMaType;
  maLength: number;
  bbMult: number;
}
export const RSI_DEFAULTS: RsiOptions = { length: 14, source: 'close', divergence: false, maType: 'sma', maLength: 14, bbMult: 2 };
export const RSI_LIMITS = {
  length: { min: 1, max: 200, step: 1 },
  maLength: { min: 1, max: 200, step: 1 },
  bbMult: { min: 0.1, max: 10, step: 0.1 },
} as const;

export function sourceOf(b: IndBar, s: RsiSource): number {
  switch (s) {
    case 'open':
      return b.o;
    case 'high':
      return b.h;
    case 'low':
      return b.l;
    case 'hl2':
      return (b.h + b.l) / 2;
    case 'hlc3':
      return (b.h + b.l + b.c) / 3;
    case 'ohlc4':
      return (b.o + b.h + b.l + b.c) / 4;
    default:
      return b.c;
  }
}

/** RSI with Wilder's smoothing (Pine's ta.rsi): defined from bar `length` on. */
export function rsi(src: number[], length: number): (number | null)[] {
  const up: (number | null)[] = src.map((v, i) => (i === 0 ? null : Math.max(v - src[i - 1], 0)));
  const down: (number | null)[] = src.map((v, i) => (i === 0 ? null : Math.max(src[i - 1] - v, 0)));
  const u = movingAverage(up, length, 'smma');
  const d = movingAverage(down, length, 'smma');
  return src.map((_, i) => {
    const a = u[i];
    const b = d[i];
    if (a == null || b == null) return null;
    return b === 0 ? 100 : a === 0 ? 0 : 100 - 100 / (1 + a / b);
  });
}

export interface RsiDivergence {
  /** Bar of the newer pivot (where it is drawn) and of the older one it is compared with. */
  idx: number;
  from: number;
  kind: 'bull' | 'bear';
}

/** Pivots of TradingView's RSI divergence: 5 bars each side; the older pivot 5 to 60 bars back. */
const LB = 5;
const RANGE = { min: 5, max: 60 };

function pivots(xs: (number | null)[], low: boolean): number[] {
  const out: number[] = [];
  for (let i = LB; i < xs.length - LB; i++) {
    const v = xs[i];
    if (v == null) continue;
    let ok = true;
    for (let k = 1; k <= LB && ok; k++) {
      const l = xs[i - k];
      const r = xs[i + k];
      if (l == null || r == null) ok = false;
      else if (low ? !(v < l && v <= r) : !(v > l && v >= r)) ok = false;
    }
    if (ok) out.push(i);
  }
  return out;
}

/**
 * Regular divergences: bullish when the RSI makes a higher low while the price makes a lower low, bearish when the
 * RSI makes a lower high while the price makes a higher high, between two pivots in a row.
 */
export function rsiDivergences(bars: IndBar[], r: (number | null)[]): RsiDivergence[] {
  const out: RsiDivergence[] = [];
  const scan = (low: boolean) => {
    const ps = pivots(r, low);
    for (let k = 1; k < ps.length; k++) {
      const p = ps[k];
      const q = ps[k - 1];
      const gap = p - q;
      if (gap < RANGE.min || gap > RANGE.max) continue;
      const rp = r[p]!;
      const rq = r[q]!;
      if (low && rp > rq && bars[p].l < bars[q].l) out.push({ idx: p, from: q, kind: 'bull' });
      if (!low && rp < rq && bars[p].h > bars[q].h) out.push({ idx: p, from: q, kind: 'bear' });
    }
  };
  scan(true);
  scan(false);
  return out.sort((a, b) => a.idx - b.idx);
}

export interface RsiStudy {
  rsi: (number | null)[];
  ma: (number | null)[];
  upper: (number | null)[];
  lower: (number | null)[];
  divergences: RsiDivergence[];
}

export function rsiStudy(bars: IndBar[], o: RsiOptions): RsiStudy {
  const r = rsi(
    bars.map((b) => sourceOf(b, o.source)),
    o.length,
  );
  const none = bars.map(() => null);
  const ma = o.maType === 'none' ? none : movingAverage(r, o.maLength, o.maType === 'sma-bb' ? 'sma' : o.maType);
  let upper: (number | null)[] = none;
  let lower: (number | null)[] = none;
  if (o.maType === 'sma-bb') {
    const sd = stdev(r, o.maLength);
    upper = ma.map((m, i) => (m == null || sd[i] == null ? null : m + o.bbMult * sd[i]!));
    lower = ma.map((m, i) => (m == null || sd[i] == null ? null : m - o.bbMult * sd[i]!));
  }
  return { rsi: r, ma, upper, lower, divergences: o.divergence ? rsiDivergences(bars, r) : [] };
}

// ---------- Volume ----------

export const VOLUME_MA_TYPES = ['sma', 'ema'] as const;
export type VolumeMaType = (typeof VOLUME_MA_TYPES)[number];

export interface VolumeOptions {
  length: number;
  maType: VolumeMaType;
  showLevels: boolean;
  /** Mark the bars whose volume reaches 2× / 3× the average. */
  mark2x: boolean;
  mark3x: boolean;
}
export const VOLUME_DEFAULTS: VolumeOptions = { length: 21, maType: 'sma', showLevels: true, mark2x: true, mark3x: true };
export const VOLUME_LIMITS = { length: { min: 1, max: 500, step: 1 } } as const;

export interface VolumeStudy {
  /** The average volume (the 1× level). */
  avg: (number | null)[];
  /** How many times the average each bar's volume reaches: 0 (under it), 1, 2 or 3 (3× or more). */
  level: (0 | 1 | 2 | 3)[];
  up: boolean[];
}

export function volumeStudy(bars: IndBar[], o: Pick<VolumeOptions, 'length' | 'maType'>): VolumeStudy {
  const avg = movingAverage(
    bars.map((b) => b.v),
    o.length,
    o.maType,
  );
  const level = bars.map((b, i): 0 | 1 | 2 | 3 => {
    const a = avg[i];
    if (a == null || a <= 0) return 0;
    const x = b.v / a;
    return x >= 3 ? 3 : x >= 2 ? 2 : x >= 1 ? 1 : 0;
  });
  return { avg, level, up: bars.map((b) => b.c >= b.o) };
}

// ---------- UT Bot ----------

export interface UtBotOptions {
  /** How many ATRs the stop trails the close by: smaller = closer, more signals. */
  key: number;
  atrLength: number;
}
export const UT_BOT_DEFAULTS: UtBotOptions = { key: 3, atrLength: 10 };
export const UT_BOT_LIMITS = {
  key: { min: 0.1, max: 20, step: 0.1 },
  atrLength: { min: 1, max: 200, step: 1 },
} as const;

/** Average true range with Wilder's smoothing (Pine's ta.atr); the first bar's range is its high less its low. */
export function atr(bars: IndBar[], length: number): (number | null)[] {
  const tr = bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))));
  return movingAverage(tr, length, 'smma');
}

export interface UtBotStudy {
  /** The trailing stop: under the price while it is up, over it while it is down. */
  stop: (number | null)[];
  up: boolean[];
  signals: { idx: number; side: 'buy' | 'sell' }[];
}

/**
 * TradingView's UT Bot: a stop trails the close by `key` ATRs and only moves with the trend; a close through it flips
 * the trend, which is the Buy (up through it) or Sell (down through it).
 */
export function utBotStudy(bars: IndBar[], o: UtBotOptions): UtBotStudy {
  const range = atr(bars, o.atrLength);
  const stop: (number | null)[] = bars.map(() => null);
  const up = bars.map(() => true);
  const signals: UtBotStudy['signals'] = [];
  for (let i = 0; i < bars.length; i++) {
    const r = range[i];
    if (r == null) continue;
    const c = bars[i].c;
    const gap = o.key * r;
    const was = i > 0 ? stop[i - 1] : null;
    if (was == null) {
      stop[i] = c - gap;
      continue;
    }
    const before = bars[i - 1].c;
    if (c > was) stop[i] = before > was ? Math.max(was, c - gap) : c - gap;
    else stop[i] = c < was && before < was ? Math.min(was, c + gap) : c + gap;
    up[i] = c > stop[i]!;
    if (c > stop[i]! && before <= was) signals.push({ idx: i, side: 'buy' });
    if (c < stop[i]! && before >= was) signals.push({ idx: i, side: 'sell' });
  }
  return { stop, up, signals };
}
