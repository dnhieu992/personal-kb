import type { DtJournal, DtMetrics } from '@pkb/contracts';
import { metrics } from './metrics';

/** A graded long plan, as far as the journal needs it (oldest first). */
export interface JournalRow {
  symbol: string;
  setup: string | null;
  outcome: string | null;
  rMultiple: number | null;
  /** agent plans only */
  risk: string | null;
  /** agent plans only: low / medium / high */
  confidence: string | null;
}

const CONFIDENCE_LABEL: Record<number, string> = { 1: 'low', 2: 'medium', 3: 'high' };
/** The stored confidence number (indicators.confidence) as its label. */
export const confidenceLabel = (n: number | undefined | null) => (n ? (CONFIDENCE_LABEL[n] ?? null) : null);

function by(rows: JournalRow[], key: (r: JournalRow) => string | null): Record<string, DtMetrics> {
  const buckets = new Map<string, JournalRow[]>();
  for (const r of rows) {
    const k = key(r);
    if (k !== null) buckets.set(k, [...(buckets.get(k) ?? []), r]);
  }
  return Object.fromEntries([...buckets].map(([k, rs]) => [k, m(rs)]));
}

const m = (rows: JournalRow[]) => metrics(rows.map((r) => ({ outcome: r.outcome ?? 'not_filled', r: r.rMultiple })));

/** The stats journal over graded long plans. */
export function journal(rows: JournalRow[]): Omit<DtJournal, 'recent'> {
  return {
    overall: m(rows),
    bySymbol: by(rows, (r) => r.symbol),
    bySetup: by(rows, (r) => r.setup),
    byRisk: by(rows, (r) => r.risk),
    byConfidence: by(rows, (r) => r.confidence),
  };
}

const line = (label: string, x: DtMetrics) =>
  `${label}: plans ${x.plans}, filled ${x.filled}, win ${(x.winRate * 100).toFixed(0)}%, expectancy ${x.expectancyR.toFixed(2)}R, total ${x.totalR.toFixed(2)}R, max losing streak ${x.maxLosingStreak}`;

/** Compact text of the journal for prompts. */
export function journalText(j: Omit<DtJournal, 'recent'>): string {
  const out = [line('ALL', j.overall)];
  for (const [k, v] of Object.entries(j.bySymbol)) out.push(line(`coin ${k}`, v));
  for (const [k, v] of Object.entries(j.bySetup)) out.push(line(`setup ${k}`, v));
  for (const [k, v] of Object.entries(j.byRisk)) out.push(line(`risk ${k}`, v));
  for (const [k, v] of Object.entries(j.byConfidence)) out.push(line(`confidence ${k}`, v));
  return out.join('\n');
}
