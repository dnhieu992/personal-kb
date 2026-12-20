import { describe, expect, it } from 'vitest';
import { allocateSale, buyShape, classify, type Listed } from './exchange-sync';

const FROM = 1_000_000;
const none = { exchangeIds: new Set<string>(), clientIds: new Set<string>() };
const o = (p: Partial<Listed> = {}): Listed => ({
  orderId: '9',
  side: 'BUY',
  status: 'FILLED',
  clientOrderId: '',
  price: 2.385,
  origQty: 10.482,
  origQuoteQty: 0,
  executedQty: 10.482,
  quoteQty: 25,
  time: FROM + 1,
  ...p,
});

describe('classify', () => {
  it('tracks a hand buy that is working or filled at all; skips one cancelled unfilled', () => {
    expect(classify(o(), FROM, none)).toBe('track-buy');
    expect(classify(o({ status: 'NEW', executedQty: 0 }), FROM, none)).toBe('track-buy');
    expect(classify(o({ status: 'CANCELED', executedQty: 3 }), FROM, none)).toBe('track-buy');
    expect(classify(o({ status: 'CANCELED', executedQty: 0 }), FROM, none)).toBe('skip');
  });

  it('skips orders placed before the start and orders of this app (by exchange id or client id)', () => {
    expect(classify(o({ time: FROM - 1 }), FROM, none)).toBe('skip');
    expect(classify(o({ time: FROM }), FROM, none)).toBe('track-buy');
    expect(classify(o(), FROM, { exchangeIds: new Set(['9']), clientIds: new Set() })).toBe('skip');
    expect(classify(o({ clientOrderId: 'abc' }), FROM, { exchangeIds: new Set(), clientIds: new Set(['abc']) })).toBe('skip');
    expect(classify(o({ clientOrderId: '' }), FROM, { exchangeIds: new Set(), clientIds: new Set(['']) })).toBe('track-buy');
  });

  it('applies a sale once it is finished with something sold; a working one waits', () => {
    expect(classify(o({ side: 'SELL' }), FROM, none)).toBe('apply-sell');
    expect(classify(o({ side: 'SELL', status: 'CANCELED', executedQty: 1 }), FROM, none)).toBe('apply-sell');
    expect(classify(o({ side: 'SELL', status: 'PARTIALLY_FILLED', executedQty: 1 }), FROM, none)).toBe('skip');
    expect(classify(o({ side: 'SELL', status: 'CANCELED', executedQty: 0 }), FROM, none)).toBe('skip');
  });
});

describe('buyShape', () => {
  it('a limit buy keeps its price and quantity', () => {
    expect(buyShape(o())).toEqual({ price: 2.385, qty: 10.482, sizeUsdt: 24.99957 });
  });
  it('a market buy by amount: the average fill price, the amount asked for', () => {
    expect(buyShape(o({ price: 0, origQty: 0, origQuoteQty: 25, executedQty: 10, quoteQty: 24.9 }))).toEqual({ price: 2.49, qty: 10, sizeUsdt: 25 });
  });
  it('a market buy not filled yet has no price', () => {
    expect(buyShape(o({ price: 0, origQty: 5, executedQty: 0, quoteQty: 0 }))).toEqual({ price: 0, qty: 5, sizeUsdt: 0 });
  });
});

describe('allocateSale', () => {
  it('fills the oldest holdings first; the rest sold coins from before', () => {
    const h = [
      { id: 'a', left: 1 },
      { id: 'b', left: 0 },
      { id: 'c', left: 2 },
    ];
    expect(allocateSale(h, 0.4)).toEqual({ parts: [{ id: 'a', qty: 0.4 }], untracked: 0 });
    expect(allocateSale(h, 2.5)).toEqual({ parts: [{ id: 'a', qty: 1 }, { id: 'c', qty: 1.5 }], untracked: 0 });
    expect(allocateSale(h, 5)).toEqual({ parts: [{ id: 'a', qty: 1 }, { id: 'c', qty: 2 }], untracked: 2 });
    expect(allocateSale([], 5)).toEqual({ parts: [], untracked: 5 });
  });
});
