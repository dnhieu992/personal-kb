import { describe, expect, it } from 'vitest';
import { checkBadLevel, episodes, measure, quantile, type DayCandle, type Episode } from './facts';

const DAY = 86_400_000;
/** One candle per close; high and low 1% around it unless given. */
const days = (closes: number[], over: Record<number, Partial<DayCandle>> = {}): DayCandle[] =>
  closes.map((close, i) => ({ openTime: i * DAY, close, high: close * 1.01, low: close * 0.99, ...over[i] }));
const flat = (n: number, v = 100) => Array<number>(n).fill(v);

describe('separate falls below the 30-day high', () => {
  it('counts one long fall once and measures how much further it went', () => {
    // day 35 closes 20.8% under the high of 101, the low two days later is 70
    const k = days([...flat(35), 80, 75, 72, ...flat(40, 78)], { 37: { low: 70 } });
    const [e, ...rest] = episodes(k, 0.2);
    expect(rest).toHaveLength(0);
    expect(e.at).toBe(35 * DAY);
    expect(e.further).toBeCloseTo(1 - 70 / 80, 9);
    expect(e.bounced).toBe(false);
    expect(e.backDays).toBeNull();
    expect(e.depth).toBeCloseTo(1 - 70 / 101, 9);
  });

  it('sees a bounce, the days it took, and the way back to the old high', () => {
    const k = days([...flat(35), 80, 82, 90, 95, 102, ...flat(40, 100)]);
    const [e] = episodes(k, 0.2);
    expect(e).toMatchObject({ bounced: true, bounceDays: 2, backDays: 4 });
    expect(e.further).toBe(0);
  });

  it('calls it a fall when one day went 10% both ways', () => {
    const k = days([...flat(35), 80, ...flat(40, 80)], { 36: { high: 95, low: 70 } });
    expect(episodes(k, 0.2)[0].bounced).toBe(false);
  });

  it('leaves out a fall without its 30 days after, and too short a history', () => {
    expect(episodes(days([...flat(35), 80, ...flat(29, 80)]), 0.2)).toEqual([]);
    expect(episodes(days(flat(10)), 0.1)).toEqual([]);
  });
});

describe('the bad level tried on the past', () => {
  const ep = (d: number, further: number): Episode => ({ at: d * DAY, further, bounced: null, bounceDays: null, backDays: null, depth: 0 });
  it('only uses falls whose 30 days were over', () => {
    // 30 known falls of 10%; a worse one on day 100, then one like it 10 days later: still unknown, so both break it
    const eps = [...Array.from({ length: 30 }, (_, i) => ep(i, 0.1)), ep(100, 0.5), ep(110, 0.5), ep(120, 0.1)];
    expect(checkBadLevel(20, eps)).toEqual({ drop: 20, tests: 3, held: 33 });
  });
  it('gives nothing without enough known falls', () => {
    expect(checkBadLevel(20, [ep(0, 0.1), ep(90, 0.1)])).toEqual({ drop: 20, tests: 0, held: null });
    expect(checkBadLevel(20, [])).toEqual({ drop: 20, tests: 0, held: null });
  });
});

describe('facts of the list', () => {
  /** falls 20% every 40 days, back up in between */
  const saw = (n: number, amp: number) => days(Array.from({ length: n }, (_, i) => (i % 40 < 32 ? 100 : 100 * (1 - amp))));

  it('gives no number under 8 falls, and pools the coins for the group', () => {
    const { group, coins } = measure(new Map([['AUSDT', saw(250, 0.25)], ['BTCUSDT', saw(250, 0.25)]]), saw(250, 0.25));
    const a = coins[0].falls.find((f) => f.drop === 20)!;
    expect(a.episodes).toBeLessThan(8);
    expect([a.mid, a.bad, a.veryBad, a.bounced]).toEqual([null, null, null, null]);
    const g = group.falls.find((f) => f.drop === 20)!;
    expect(g.episodes).toBe(2 * a.episodes);
    expect(g.bad).not.toBeNull();
    expect(g.veryBad).not.toBeNull();
  });

  it('measures the link with BTC, none for BTC itself, and survives a new coin', () => {
    const btc = saw(400, 0.1);
    const twice = btc.map((c) => ({ ...c, close: c.close ** 2 }));
    const { coins } = measure(new Map([['BTCUSDT', btc], ['NEWUSDT', saw(5, 0.1)], ['XUSDT', twice]]), btc);
    expect(coins.map((c) => [c.symbol, c.btc])).toEqual([['BTCUSDT', null], ['NEWUSDT', null], ['XUSDT', { correlation: 1, beta: 2 }]]);
    expect(coins[0].range.usual).toBeCloseTo(2, 1);
  });

  it('quantile interpolates', () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([], 0.5)).toBeNaN();
  });
});
