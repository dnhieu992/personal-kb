import { describe, expect, it } from 'vitest';
import { buySource, groupRuns, type RunRow } from './positions';

const t = (h: number) => new Date(Date.UTC(2026, 11, 20, h));
let n = 0;
const buy = (o: Partial<RunRow> & { symbol?: string; at: number; price: number; qty: number }): RunRow => ({
  id: `0000000${n++}`,
  symbol: o.symbol ?? 'ETHUSDT',
  source: o.source ?? 'app',
  placedBy: o.placedBy === undefined ? 'user' : o.placedBy,
  status: o.status ?? 'open',
  filledAt: t(o.at),
  closedAt: o.closedAt ?? null,
  filledQty: o.qty,
  filledPrice: o.price,
  buyQuote: o.price * o.qty,
  soldQty: o.soldQty ?? null,
  exitPrice: o.exitPrice ?? null,
  closeReason: o.closeReason ?? null,
  pnlUsdt: o.pnlUsdt ?? null,
  heldQty: o.status === 'closed' ? null : (o.heldQty ?? o.qty),
  costLeftUsdt: o.status === 'closed' ? null : (o.costLeftUsdt ?? o.price * o.qty),
  tp: o.tp ?? null,
  sl: o.sl ?? null,
});

describe('DCA runs', () => {
  it('groups DCA buys of one coin into one run', () => {
    const rows = [
      buy({ at: 1, price: 100, qty: 1, status: 'closed', closedAt: t(5), soldQty: 1, exitPrice: 104, closeReason: 'tp', pnlUsdt: 3.9 }),
      buy({ at: 2, price: 90, qty: 1, placedBy: 'agent' }),
      buy({ at: 3, price: 80, qty: 2, source: 'exchange', placedBy: null }),
    ];
    const [run, ...rest] = groupRuns(rows);
    expect(rest).toHaveLength(0);
    expect(run).toMatchObject({
      id: rows[0].id,
      symbol: 'ETHUSDT',
      status: 'open',
      firstBuyAt: t(1).toISOString(),
      lastSaleAt: null,
      boughtQty: 4,
      boughtUsdt: 350,
      avgPrice: 87.5,
      heldQty: 3,
      costLeftUsdt: 250,
      soldQty: 1,
      realisedUsdt: 3.9,
    });
    expect(run.buys.map((b) => [b.source, b.avgAfter])).toEqual([
      ['app', 100],
      ['llm', 95],
      ['exchange', 87.5],
    ]);
    expect(run.buys[0]).toMatchObject({ status: 'closed', exitPrice: 104, closeReason: 'tp', pnlUsdt: 3.9, usdt: 100 });
  });

  it('splits runs when the coin was flat in between', () => {
    const rows = [
      buy({ at: 1, price: 100, qty: 1, status: 'closed', closedAt: t(2), pnlUsdt: 1 }),
      buy({ at: 3, price: 101, qty: 1 }),
    ];
    const runs = groupRuns(rows);
    expect(runs.map((r) => [r.id, r.status])).toEqual([
      [rows[1].id, 'open'],
      [rows[0].id, 'closed'],
    ]);
    expect(runs[1]).toMatchObject({ lastSaleAt: t(2).toISOString(), heldQty: null, costLeftUsdt: null, realisedUsdt: 1 });
  });

  it('keeps coins apart', () => {
    const runs = groupRuns([buy({ at: 1, price: 100, qty: 1 }), buy({ symbol: 'SOLUSDT', at: 2, price: 10, qty: 3 })]);
    expect(runs.map((r) => [r.symbol, r.buys.length])).toEqual([
      ['SOLUSDT', 1],
      ['ETHUSDT', 1],
    ]);
  });

  it('run stays open while any buy is held, and later sales of older buys keep it together', () => {
    const rows = [
      buy({ at: 1, price: 100, qty: 1 }),
      buy({ at: 2, price: 100, qty: 1, status: 'closed', closedAt: t(3), pnlUsdt: 0.5 }),
      buy({ at: 4, price: 100, qty: 1 }),
    ];
    const runs = groupRuns(rows);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: 'open', heldQty: 2 });
  });

  it('tells where a buy came from; older rows without placedBy count as the app', () => {
    expect(buySource({ source: 'exchange', placedBy: null })).toBe('exchange');
    expect(buySource({ source: 'app', placedBy: 'agent' })).toBe('llm');
    expect(buySource({ source: 'app', placedBy: 'user' })).toBe('app');
    expect(buySource({ source: 'app', placedBy: null })).toBe('app');
  });
});
