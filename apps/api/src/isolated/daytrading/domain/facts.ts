import { DT_DROPS, DT_MIN_EPISODES, type DtCoinFacts, type DtFallCheck, type DtFallFacts } from '@pkb/contracts';

/**
 * How coins have moved, measured on daily candles (design v4 §4.1). Counted by separate falls, not by days: twenty
 * days in a row inside one fall are one case. Nothing here looks past the day it speaks of, except to measure what
 * came next.
 */

export interface DayCandle {
  openTime: number;
  high: number;
  low: number;
  close: number;
}

const DAY = 86_400_000;
/** Days of the high fallen from, of the look ahead, and between two falls counted as separate. */
const SPAN = 30;
const BOUNCE = 0.1;
/** Falls that must be known before the bad level is tried on the next one. */
const MIN_KNOWN = 30;

/** Quantile with interpolation; NaN when empty. */
export function quantile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const l = Math.floor(i);
  return s[l] + (s[Math.min(l + 1, s.length - 1)] - s[l]) * (i - l);
}
const pct = (v: number) => Number((v * 100).toFixed(1));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

export interface Episode {
  /** open time of the day it closed that far down */
  at: number;
  /** how much further the low went within 30 days, 0.12 = 12% */
  further: number;
  /** up 10% before 10% more down; null when neither happened yet */
  bounced: boolean | null;
  bounceDays: number | null;
  /** days until a high reached the old 30-day high again; null = not yet */
  backDays: number | null;
  /** from that high to the lowest price until it was back (or until now) */
  depth: number;
}

/** The separate falls of at least `drop` (0.2 = 20%) below the 30-day high, each with 30 days after it. */
export function episodes(k: DayCandle[], drop: number): Episode[] {
  const out: Episode[] = [];
  for (let i = SPAN; i + SPAN < k.length; i++) {
    let high = 0;
    for (let j = i - SPAN + 1; j <= i; j++) high = Math.max(high, k[j].high);
    const c = k[i].close;
    if (1 - c / high < drop) continue;
    let low = Infinity;
    for (let j = i + 1; j <= i + SPAN; j++) low = Math.min(low, k[j].low);
    const e: Episode = { at: k[i].openTime, further: Math.max(0, 1 - low / c), bounced: null, bounceDays: null, backDays: null, depth: 0 };
    for (let j = i + 1; j < k.length; j++) {
      // both on one day: which came first is not known, so it counts as the fall
      if (k[j].low <= c * (1 - BOUNCE)) e.bounced = false;
      else if (k[j].high >= c * (1 + BOUNCE)) [e.bounced, e.bounceDays] = [true, j - i];
      if (e.bounced !== null) break;
    }
    let bottom = k[i].low;
    for (let j = i + 1; j < k.length && e.backDays === null; j++) {
      bottom = Math.min(bottom, k[j].low);
      if (k[j].high >= high) e.backDays = j - i;
    }
    e.depth = 1 - bottom / high;
    out.push(e);
    i += SPAN - 1;
  }
  return out;
}

/** `group`: over many coins, so the 1-in-20 level can be given too. */
function fallFacts(drop: number, eps: Episode[], group: boolean): DtFallFacts {
  const enough = eps.length >= DT_MIN_EPISODES;
  const at = (p: number) => pct(quantile(eps.map((e) => e.further), p));
  const known = eps.filter((e) => e.bounced !== null);
  const up = known.filter((e) => e.bounced);
  return {
    drop,
    episodes: eps.length,
    mid: enough ? at(0.5) : null,
    bad: enough ? at(0.8) : null,
    veryBad: group && enough ? at(0.95) : null,
    bounced: known.length >= DT_MIN_EPISODES ? Math.round((100 * up.length) / known.length) : null,
    bounceDays: known.length >= DT_MIN_EPISODES && up.length ? Math.round(quantile(up.map((e) => e.bounceDays!), 0.5)) : null,
  };
}

/** Walks the group's past: at each fall, the 80% level of the falls whose 30 days were over by then, against what came. */
export function checkBadLevel(drop: number, eps: Episode[]): DtFallCheck {
  const byTime = [...eps].sort((a, b) => a.at - b.at);
  const known: number[] = [];
  let next = 0;
  let tests = 0;
  let held = 0;
  for (const e of byTime) {
    while (byTime[next].at + SPAN * DAY < e.at) known.push(byTime[next++].further);
    if (known.length < MIN_KNOWN) continue;
    tests++;
    if (e.further <= quantile(known, 0.8)) held++;
  }
  return { drop, tests, held: tests ? Math.round((100 * held) / tests) : null };
}

/** Daily moves (log) of the last 365 days on the days both have. */
function withBtc(k: DayCandle[], btc: DayCandle[]): DtCoinFacts['btc'] {
  const closes = new Map(btc.map((c) => [c.openTime, c.close]));
  const x: number[] = [];
  const y: number[] = [];
  for (let i = Math.max(1, k.length - 365); i < k.length; i++) {
    const [now, before] = [closes.get(k[i].openTime), closes.get(k[i - 1].openTime)];
    if (!now || !before) continue;
    x.push(Math.log(now / before));
    y.push(Math.log(k[i].close / k[i - 1].close));
  }
  if (x.length < SPAN) return null;
  const [mx, my] = [mean(x), mean(y)];
  const cov = mean(x.map((v, i) => (v - mx) * (y[i] - my)));
  const [vx, vy] = [mean(x.map((v) => (v - mx) ** 2)), mean(y.map((v) => (v - my) ** 2))];
  if (!(vx > 0 && vy > 0)) return null;
  return { correlation: Number((cov / Math.sqrt(vx * vy)).toFixed(2)), beta: Number((cov / vx).toFixed(2)) };
}

/** The facts of every coin and of all of them together. `candles`: closed days, oldest first, by symbol. */
export function measure(candles: Map<string, DayCandle[]>, btc: DayCandle[]): { group: { coins: number; falls: DtFallFacts[]; checks: DtFallCheck[] }; coins: DtCoinFacts[] } {
  const pool = new Map<number, Episode[]>(DT_DROPS.map((d) => [d, []]));
  const coins: DtCoinFacts[] = [];
  for (const [symbol, k] of candles) {
    if (!k.length) continue;
    const own = new Map(DT_DROPS.map((d) => [d, episodes(k, d / 100)]));
    for (const [d, eps] of own) pool.get(d)!.push(...eps);
    const deep = own.get(30)!;
    const back = deep.filter((e) => e.backDays !== null);
    const ranges = k.slice(-180).map((c) => c.high / c.low - 1);
    coins.push({
      symbol,
      days: k.length,
      firstDay: new Date(k[0].openTime).toISOString().slice(0, 10),
      falls: DT_DROPS.map((d) => fallFacts(d, own.get(d)!, false)),
      recovery: {
        falls: deep.length,
        back: back.length,
        medianDays: back.length ? Math.round(quantile(back.map((e) => e.backDays!), 0.5)) : null,
        medianDepth: deep.length ? pct(quantile(deep.map((e) => e.depth), 0.5)) : null,
      },
      range: { usual: pct(quantile(ranges, 0.5)), abnormal: pct(quantile(ranges, 0.95)) },
      btc: symbol === 'BTCUSDT' ? null : withBtc(k, btc),
    });
  }
  return {
    group: { coins: coins.length, falls: DT_DROPS.map((d) => fallFacts(d, pool.get(d)!, true)), checks: DT_DROPS.map((d) => checkBadLevel(d, pool.get(d)!)) },
    coins: coins.sort((a, b) => a.symbol.localeCompare(b.symbol)),
  };
}
