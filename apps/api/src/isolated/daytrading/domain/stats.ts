import type { DtJournal, DtMetrics } from '@pkb/contracts';
import { metrics } from './backtest';

/** A graded long plan, as far as the journal needs it (oldest first). */
export interface JournalRow {
  symbol: string;
  setup: string | null;
  outcome: string | null;
  rMultiple: number | null;
  claudeDecision: 'keep' | 'skip' | null;
  paramsVersion: number;
  btcDowntrend: boolean | null;
  risk: string | null;
}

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
    byClaude: {
      keep: m(rows.filter((r) => r.claudeDecision === 'keep')),
      skip: m(rows.filter((r) => r.claudeDecision === 'skip')),
      none: m(rows.filter((r) => r.claudeDecision === null)),
    },
    byParamsVersion: by(rows, (r) => String(r.paramsVersion)),
    byBtc: { up: m(rows.filter((r) => !r.btcDowntrend)), down: m(rows.filter((r) => r.btcDowntrend)) },
    byRisk: by(rows, (r) => r.risk),
  };
}

const line = (label: string, x: DtMetrics) =>
  `${label}: plans ${x.plans}, filled ${x.filled}, win ${(x.winRate * 100).toFixed(0)}%, expectancy ${x.expectancyR.toFixed(2)}R, total ${x.totalR.toFixed(2)}R, max losing streak ${x.maxLosingStreak}`;

/** Compact text of the journal for prompts. */
export function journalText(j: Omit<DtJournal, 'recent'>): string {
  const out = [line('ALL', j.overall)];
  for (const [k, v] of Object.entries(j.bySymbol)) out.push(line(`coin ${k}`, v));
  for (const [k, v] of Object.entries(j.bySetup)) out.push(line(`setup ${k}`, v));
  out.push(line('Claude kept', j.byClaude.keep), line('Claude skipped', j.byClaude.skip), line('no Claude review', j.byClaude.none));
  for (const [k, v] of Object.entries(j.byParamsVersion)) out.push(line(`params v${k}`, v));
  for (const [k, v] of Object.entries(j.byRisk ?? {})) out.push(line(`risk ${k}`, v));
  return out.join('\n');
}
