import type { DtOrder, DtRun, DtSignal, DtSignalDetail, DtSizeRow } from '@pkb/contracts';
import type { DtOrderEntity } from './dt-order.entity';
import type { DtRunEntity } from './dt-run.entity';
import type { DtSignalEntity } from './dt-signal.entity';
import type { DtSizeSetupEntity } from './dt-size-setup.entity';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toRun = (r: DtRunEntity): DtRun => ({ id: r.id, date: r.date, overview: r.overview, model: r.model, createdAt: r.createdAt.toISOString() });

export const toSignal = (s: DtSignalEntity): DtSignal => ({
  id: s.id,
  runId: s.runId,
  source: s.source,
  symbol: s.symbol,
  entry: s.entry,
  tp: s.tp,
  sl: s.sl,
  rr: s.rr,
  risk: s.risk,
  confidence: s.confidence,
  rationale: s.rationale,
  validFrom: s.validFrom.toISOString(),
  validTo: s.validTo.toISOString(),
  outcome: s.outcome,
  filledAt: iso(s.filledAt),
  exitPrice: s.exitPrice,
  rMultiple: s.rMultiple,
  gradedAt: iso(s.gradedAt),
  createdAt: s.createdAt.toISOString(),
  chartCandles: s.chartCandles,
});

export const toSignalDetail = (s: DtSignalEntity): DtSignalDetail => ({ ...toSignal(s), analysis: (s.analysis ?? {}) as Record<string, unknown>, chart: s.chart ?? [] });

export const toOrder = (o: DtOrderEntity): DtOrder => ({
  id: o.id,
  signalId: o.signalId,
  symbol: o.symbol,
  status: o.status,
  risk: o.risk,
  sizeUsdt: o.sizeUsdt,
  price: o.price,
  qty: o.qty,
  tp: o.tp,
  sl: o.sl,
  filledQty: o.filledQty,
  filledPrice: o.filledPrice,
  filledAt: iso(o.filledAt),
  exitPrice: o.exitPrice,
  closedAt: iso(o.closedAt),
  closeReason: o.closeReason,
  pnlUsdt: o.pnlUsdt,
  exchangeOrderId: o.exchangeOrderId,
  error: o.error,
  validTo: o.validTo.toISOString(),
  createdAt: o.createdAt.toISOString(),
});

export const toSizeRow = (e: DtSizeSetupEntity): DtSizeRow => ({ safe: e.safe, medium: e.medium, risk: e.risk, high_risk: e.highRisk });
