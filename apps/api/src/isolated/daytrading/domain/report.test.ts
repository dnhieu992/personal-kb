import { describe, expect, it } from 'vitest';
import { type ReportRow, summarise } from './report';

const row = (o: Partial<ReportRow>): ReportRow => ({
  id: 'x',
  symbol: 'ETHUSDT',
  status: 'closed',
  buyQuote: 20,
  buyQuoteFee: 0,
  closedAt: new Date(150),
  pnlUsdt: 1,
  heldQty: null,
  costLeftUsdt: null,
  ...o,
});

describe('summarise', () => {
  it('realised P&L, wins and losses of positions sold in the range; open ones kept to price live; all bought', () => {
    const s = summarise(
      [
        row({ id: 'a', pnlUsdt: 2.5 }),
        row({ id: 'b', pnlUsdt: -1 }),
        row({ id: 'c', pnlUsdt: 0 }),
        row({ id: 'late', pnlUsdt: 9, closedAt: new Date(500) }), // sold after the range: not realised in it
        row({ id: 'o', status: 'open', closedAt: null, pnlUsdt: null, heldQty: 0.2, costLeftUsdt: 15, buyQuoteFee: 0.02 }),
      ],
      100,
      200,
    );
    expect(s).toEqual({
      realisedUsdt: 1.5,
      closed: 3,
      wins: 1,
      losses: 1,
      boughtUsdt: 100.02,
      open: [{ id: 'o', symbol: 'ETHUSDT', heldQty: 0.2, costLeftUsdt: 15 }],
    });
  });
});
