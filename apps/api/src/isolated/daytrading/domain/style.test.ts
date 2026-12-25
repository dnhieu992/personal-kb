import { describe, expect, it } from 'vitest';
import { examScore } from './style';

const e = (o: Partial<Parameters<typeof examScore>[0][number]>) => ({ symbol: 'ICPUSDT', options: ['ICPUSDT', 'ETHUSDT', 'NEARUSDT', 'LINKUSDT'], pick: 'ICPUSDT', entry: 5, tp: 5.5, yours: { price: 5, tp: 5.5 }, ...o });

describe('exam score', () => {
  it('counts the same coin against blind guessing, and compares prices on those only', () => {
    const s = examScore([e({}), e({ entry: 5.1, tp: null }), e({ entry: 4.8, yours: { price: 5, tp: null } }), e({ pick: 'ETHUSDT', entry: 3000, tp: 3300 }), e({ pick: null, entry: null, tp: null })]);
    expect(s).toEqual({ tests: 5, hits: 3, chance: 1.3, entryOff: 2, tpOff: 0 });
  });
  it('has nothing to say without tests', () => {
    expect(examScore([])).toEqual({ tests: 0, hits: 0, chance: 0, entryOff: null, tpOff: null });
  });
});
