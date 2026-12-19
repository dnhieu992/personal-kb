import type {
  DtOrder,
  DtPlan,
  DtProposal,
  DtRequest,
  DtRun,
  DtWatchlistItem,
} from "@pkb/contracts";
import type { DtOrderEntity } from "./dt-order.entity";
import type { DtPlanEntity } from "./dt-plan.entity";
import type { DtProposalEntity } from "./dt-proposal.entity";
import type { DtRequestEntity } from "./dt-request.entity";
import type { DtRunEntity } from "./dt-run.entity";
import type { DtWatchlistEntity } from "./dt-watchlist.entity";

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toWatchlist = (w: DtWatchlistEntity): DtWatchlistItem => ({
  symbol: w.symbol,
  enabled: !!w.enabled,
  addedAt: w.addedAt.toISOString(),
});

export const toRun = (r: DtRunEntity): DtRun => ({
  id: r.id,
  date: r.date,
  status: r.status,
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
  validFrom: p.validFrom.toISOString(),
  validTo: p.validTo.toISOString(),
  outcome: p.outcome,
  filledAt: iso(p.filledAt),
  exitPrice: p.exitPrice,
  rMultiple: p.rMultiple,
  gradedAt: iso(p.gradedAt),
});

export const toProposal = (p: DtProposalEntity): DtProposal => ({
  id: p.id,
  kind: p.kind,
  summary: p.summary,
  evidence: p.evidence ?? null,
  status: p.status,
  createdAt: p.createdAt.toISOString(),
  decidedAt: iso(p.decidedAt),
});

export const toRequest = (r: DtRequestEntity): DtRequest => ({
  id: r.id,
  note: r.note,
  status: r.status,
  message: r.message,
  createdAt: r.createdAt.toISOString(),
  claimedAt: iso(r.claimedAt),
  doneAt: iso(r.doneAt),
});

export const toOrder = (o: DtOrderEntity): DtOrder => ({
  id: o.id,
  planId: o.planId,
  symbol: o.symbol,
  status: o.status,
  price: o.price,
  qty: o.qty,
  tp: o.tp,
  sl: o.sl,
  filledPrice: o.filledPrice,
  filledAt: iso(o.filledAt),
  exitPrice: o.exitPrice,
  closedAt: iso(o.closedAt),
  closeReason: o.closeReason,
  pnlUsdt: o.pnlUsdt,
  exchangeOrderId: o.exchangeOrderId,
  createdAt: o.createdAt.toISOString(),
});
