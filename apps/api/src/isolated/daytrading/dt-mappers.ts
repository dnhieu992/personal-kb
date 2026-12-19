import { DtParams, type DtBacktest, type DtParamsVersion, type DtPlan, type DtProposal, type DtRun, type DtWatchlistItem } from '@pkb/contracts';
import type { DtBacktestEntity } from './dt-backtest.entity';
import type { DtParamsEntity } from './dt-params.entity';
import type { DtPlanEntity } from './dt-plan.entity';
import type { DtProposalEntity } from './dt-proposal.entity';
import type { DtRunEntity } from './dt-run.entity';
import type { DtWatchlistEntity } from './dt-watchlist.entity';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toWatchlist = (w: DtWatchlistEntity): DtWatchlistItem => ({ symbol: w.symbol, enabled: !!w.enabled, addedAt: w.addedAt.toISOString() });

export const toRun = (r: DtRunEntity): DtRun => ({
  id: r.id,
  date: r.date,
  status: r.status,
  paramsVersion: r.paramsVersion,
  overview: r.overview,
  btcDowntrend: r.btcDowntrend === null ? null : !!r.btcDowntrend,
  model: r.model,
  costUsd: r.costUsd,
  error: r.error,
  createdAt: r.createdAt.toISOString(),
  finishedAt: iso(r.finishedAt),
});

export const toPlan = (p: DtPlanEntity): DtPlan => ({
  id: p.id,
  runId: p.runId,
  symbol: p.symbol,
  verdict: p.verdict,
  setup: p.setup,
  entry: p.entry,
  tp: p.tp,
  sl: p.sl,
  rr: p.rr,
  reason: p.reason,
  indicators: p.indicators,
  rationale: p.rationale,
  claudeDecision: p.claudeDecision,
  risk: p.risk ?? null,
  paramsVersion: p.paramsVersion,
  validFrom: p.validFrom.toISOString(),
  validTo: p.validTo.toISOString(),
  outcome: p.outcome,
  filledAt: iso(p.filledAt),
  exitPrice: p.exitPrice,
  rMultiple: p.rMultiple,
  gradedAt: iso(p.gradedAt),
});

/** Params saved before a field existed get that field's default (e.g. daily_limit on). */
const withDefaults = (raw: DtParams): DtParams => {
  const r = DtParams.safeParse(raw);
  return r.success ? r.data : raw;
};

export const toParams = (p: DtParamsEntity): DtParamsVersion => ({ version: p.version, params: withDefaults(p.params), source: p.source, active: !!p.active, createdAt: p.createdAt.toISOString() });

export const toProposal = (p: DtProposalEntity): DtProposal => ({
  id: p.id,
  kind: p.kind,
  summary: p.summary,
  baseVersion: p.baseVersion,
  after: p.after,
  metrics: p.metrics,
  status: p.status,
  createdAt: p.createdAt.toISOString(),
  decidedAt: iso(p.decidedAt),
});

export const toBacktest = (b: DtBacktestEntity): DtBacktest => ({
  id: b.id,
  status: b.status,
  days: b.days,
  symbols: b.symbols,
  paramsVersion: b.paramsVersion,
  overall: b.result?.overall ?? null,
  bySymbol: b.result?.bySymbol ?? null,
  bySetup: b.result?.bySetup ?? null,
  proposalId: b.proposalId,
  error: b.error,
  createdAt: b.createdAt.toISOString(),
  finishedAt: iso(b.finishedAt),
});
