/**
 * "Support Resistance Channels" (LonesomeTheBlue's TradingView indicator, "SRchannel"), ported as a pure function.
 *
 * Pivot highs / lows over `pivotPeriod` bars each side are kept for `loopback` bars. On the last bar that confirmed a
 * pivot, every pivot grows a channel from the pivots within `maxWidthPct` % of the last 300 bars' range; its strength
 * is 20 per pivot in it plus one per bar of the loopback whose high or low touches it. The strongest channels that
 * do not overlap win, at most `maxNumber` of them. Each is resistance when price is under it, support when above,
 * "inside" when price is in it.
 */

export const SR_SOURCES = ['high-low', 'close-open'] as const;
export type SrSource = (typeof SR_SOURCES)[number];

export interface SrChannelOptions {
  /** bars each side of a pivot */
  pivotPeriod: number;
  /** High/Low: wicks · Close/Open: candle bodies */
  source: SrSource;
  /** widest channel, % of the last 300 bars' high-low range */
  maxWidthPct: number;
  /** pivots a channel needs (each is worth 20 strength) */
  minStrength: number;
  maxNumber: number;
  /** bars back that pivots and touches count for */
  loopback: number;
}

/** The indicator's own defaults. */
export const SR_DEFAULTS: SrChannelOptions = {
  pivotPeriod: 10,
  source: 'high-low',
  maxWidthPct: 5,
  minStrength: 1,
  maxNumber: 6,
  loopback: 290,
};

/** Bounds for the settings form. */
export const SR_LIMITS: Record<Exclude<keyof SrChannelOptions, 'source'>, { min: number; max: number; step: number }> = {
  pivotPeriod: { min: 4, max: 30, step: 1 },
  maxWidthPct: { min: 1, max: 8, step: 1 },
  minStrength: { min: 1, max: 10, step: 1 },
  maxNumber: { min: 1, max: 10, step: 1 },
  loopback: { min: 100, max: 400, step: 1 },
};

export type SrKind = 'resistance' | 'support' | 'inside';

export interface SrChannel {
  hi: number;
  lo: number;
  strength: number;
  kind: SrKind;
}

/** A bar: open, high, low, close. */
export interface SrBar {
  o: number;
  h: number;
  l: number;
  c: number;
}

const RANGE_BARS = 300;
const MAX_CHANNELS = 10;

/** Pivot at `i` (needs `n` bars each side): above every bar to its left, not below any to its right. */
function isPivot(src: number[], i: number, n: number, high: boolean): boolean {
  const v = src[i];
  for (let k = 1; k <= n; k++) {
    const left = src[i - k];
    const right = src[i + k];
    if (high ? !(v > left && v >= right) : !(v < left && v <= right)) return false;
  }
  return true;
}

/** The channels as the indicator draws them on the last bar, strongest first. Bars oldest first. */
export function srChannels(bars: SrBar[], opts: SrChannelOptions = SR_DEFAULTS): SrChannel[] {
  const n = Math.max(1, Math.floor(opts.pivotPeriod));
  if (bars.length < 2 * n + 1) return [];
  const body = opts.source === 'close-open';
  const src1 = bars.map((b) => (body ? Math.max(b.c, b.o) : b.h));
  const src2 = bars.map((b) => (body ? Math.min(b.c, b.o) : b.l));

  // pivots by the bar that confirmed them (n bars after the pivot); a high wins a bar that has both
  const pivots: { val: number; at: number }[] = [];
  for (let at = 2 * n; at < bars.length; at++) {
    const i = at - n;
    if (isPivot(src1, i, n, true)) pivots.push({ val: src1[i], at });
    else if (isPivot(src2, i, n, false)) pivots.push({ val: src2[i], at });
  }
  if (!pivots.length) return [];

  // the state on the last bar that confirmed a pivot: the pivots of its loopback, newest first
  const last = pivots[pivots.length - 1].at;
  const vals = pivots.filter((p) => last - p.at <= opts.loopback).map((p) => p.val).reverse();

  let top = -Infinity;
  let bottom = Infinity;
  for (let k = Math.max(0, last - RANGE_BARS + 1); k <= last; k++) {
    top = Math.max(top, bars[k].h);
    bottom = Math.min(bottom, bars[k].l);
  }
  const cwidth = ((top - bottom) * opts.maxWidthPct) / 100;

  // each pivot's channel: the pivots that fit with it, and its strength
  const cands = vals.map((v) => {
    let lo = v;
    let hi = v;
    let strength = 0;
    for (const cpp of vals) {
      const width = cpp <= hi ? hi - cpp : cpp - lo;
      if (width <= cwidth) {
        if (cpp <= hi) lo = Math.min(lo, cpp);
        else hi = Math.max(hi, cpp);
        strength += 20;
      }
    }
    for (let y = 0; y <= opts.loopback && last - y >= 0; y++) {
      const b = bars[last - y];
      if ((b.h <= hi && b.h >= lo) || (b.l <= hi && b.l >= lo)) strength++;
    }
    return { hi, lo, strength };
  });

  // the strongest first; a channel taken knocks out every candidate with an edge inside it
  const picked: { hi: number; lo: number; strength: number }[] = [];
  const score = cands.map((c) => c.strength);
  while (picked.length < MAX_CHANNELS) {
    let best = -1;
    for (let y = 0; y < cands.length; y++) {
      if (score[y] >= opts.minStrength * 20 && (best < 0 || score[y] > score[best])) best = y;
    }
    if (best < 0) break;
    const { hi, lo } = cands[best];
    picked.push({ hi, lo, strength: score[best] });
    cands.forEach((c, y) => {
      if ((c.hi <= hi && c.hi >= lo) || (c.lo <= hi && c.lo >= lo)) score[y] = -1;
    });
  }

  const close = bars[bars.length - 1].c;
  return picked
    .sort((a, b) => b.strength - a.strength)
    .slice(0, Math.max(0, Math.floor(opts.maxNumber)))
    .map((c) => ({
      ...c,
      kind: c.hi > close && c.lo > close ? 'resistance' : c.hi < close && c.lo < close ? 'support' : 'inside',
    }));
}
