import type { DtExam, DtExamScore } from '@pkb/contracts';

const middle = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return Number((s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2).toFixed(2));
};
const off = (theirs: number, yours: number) => Math.abs(theirs / yours - 1) * 100;

/** Same coin or not, against blind guessing (one in as many as it could pick from); prices only where the coin is the same. */
export function examScore(exams: Pick<DtExam, 'symbol' | 'options' | 'pick' | 'entry' | 'tp' | 'yours'>[]): DtExamScore {
  const hit = exams.filter((e) => e.pick === e.symbol);
  return {
    tests: exams.length,
    hits: hit.length,
    chance: Number(exams.reduce((n, e) => n + 1 / e.options.length, 0).toFixed(1)),
    entryOff: middle(hit.flatMap((e) => (e.entry ? [off(e.entry, e.yours.price)] : []))),
    tpOff: middle(hit.flatMap((e) => (e.tp && e.yours.tp ? [off(e.tp, e.yours.tp)] : []))),
  };
}
