import { type DtAgentSignalRow, type DtNote, type DtOrder, type DtRun, type DtSignal, type DtSignalDetail, type DtSizeRow, type DtWatchItem, swingOf } from '@pkb/contracts';
import { tradedCost } from './domain/orders';
import type { DtNoteEntity } from './dt-note.entity';
import type { DtOrderEntity } from './dt-order.entity';
import type { DtRunEntity } from './dt-run.entity';
import type { DtSignalEntity } from './dt-signal.entity';
import type { DtSizeSetupEntity } from './dt-size-setup.entity';
import type { DtWatchlistEntity } from './dt-watchlist.entity';

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const toRun = (r: DtRunEntity): DtRun => ({ id: r.id, date: r.date, overview: r.overview, model: r.model, scan: r.scan ?? null, createdAt: r.createdAt.toISOString() });

/** `swing` is read from the analysis, so it is null when the row was loaded without it (analysis is not selected by default). */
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
  swing: swingOf(s.analysis),
  order: null,
});

export const toSignalDetail = (s: DtSignalEntity): DtSignalDetail => ({ ...toSignal(s), analysis: (s.analysis ?? {}) as Record<string, unknown>, chart: s.chart ?? [] });

export const toAgentSignal = (s: DtSignalEntity): DtAgentSignalRow => ({ ...toSignal(s), analysis: (s.analysis ?? {}) as Record<string, unknown> });

export const toWatch = (w: DtWatchlistEntity): DtWatchItem => ({ symbol: w.symbol, enabled: w.enabled, rating: w.rating ?? 0, addedAt: w.addedAt.toISOString(), autoTrade: !!w.autoTrade, autoBudgetUsdt: w.autoBudgetUsdt ?? null });

export const toNote = (n: DtNoteEntity): DtNote => ({
  id: n.id,
  text: n.text,
  evidence: n.evidence,
  source: n.source,
  createdAt: n.createdAt.toISOString(),
  updatedAt: n.updatedAt.toISOString(),
});

/**
 * What an open position still holds and has to earn back (the web prices it live for its unrealised P&L): the cost of
 * the coins it can sell, so dust left in the wallet is no loss, exactly as in the profit once it is closed.
 */
export const held = (o: DtOrderEntity): Pick<DtOrder, 'heldQty' | 'costLeftUsdt'> =>
  o.status !== 'open'
    ? { heldQty: null, costLeftUsdt: null }
    : {
        heldQty: Math.max(0, Number(((o.sellQty ?? o.filledQty ?? 0) - (o.soldQty ?? 0)).toPrecision(12))),
        costLeftUsdt: Number((tradedCost(o) + (o.buyQuoteFee ?? 0) - ((o.sellQuote ?? 0) - (o.sellQuoteFee ?? 0))).toFixed(8)),
      };

export const toOrder = (o: DtOrderEntity): DtOrder => ({
  id: o.id,
  source: o.source,
  placedBy: o.placedBy,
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
  soldQty: o.soldQty,
  dustQty: o.dustQty,
  ...held(o),
  exitPrice: o.exitPrice,
  closedAt: iso(o.closedAt),
  closeReason: o.closeReason,
  pnlUsdt: o.pnlUsdt,
  exchangeOrderId: o.exchangeOrderId,
  error: o.error,
  validTo: iso(o.validTo),
  createdAt: o.createdAt.toISOString(),
});

export const toSizeRow = (e: DtSizeSetupEntity): DtSizeRow => ({ safe: e.safe, medium: e.medium, risk: e.risk, high_risk: e.highRisk });
