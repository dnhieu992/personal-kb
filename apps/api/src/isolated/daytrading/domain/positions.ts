import type { DtBuySource, DtOrderCloseReason, DtOrderPlacedBy, DtOrderSource, DtOrderStatus, DtPosition, DtPositionBuy } from '@pkb/contracts';

/** A filled order, as the DCA runs need it. */
export interface RunRow {
  id: string;
  symbol: string;
  source: DtOrderSource;
  placedBy: DtOrderPlacedBy | null;
  status: DtOrderStatus;
  filledAt: Date;
  closedAt: Date | null;
  filledQty: number;
  filledPrice: number;
  buyQuote: number | null;
  soldQty: number | null;
  exitPrice: number | null;
  closeReason: DtOrderCloseReason | null;
  pnlUsdt: number | null;
  heldQty: number | null;
  costLeftUsdt: number | null;
  tp: number | null;
  sl: number | null;
}

/** exchange: bought by hand on the exchange · llm: placed by the agent · app: placed on the page (or before this was recorded). */
export function buySource(r: Pick<RunRow, 'source' | 'placedBy'>): DtBuySource {
  if (r.source === 'exchange') return 'exchange';
  return r.placedBy === 'agent' ? 'llm' : 'app';
}

const r8 = (n: number) => Number(n.toFixed(8));
const px = (n: number) => Number(n.toPrecision(12));

/**
 * The DCA runs over filled orders, newest first (by id). Per coin, by fill time: a buy filled after every earlier buy
 * of the run was sold starts a new run; otherwise it joins the run (held at the same time = one position).
 */
export function groupRuns(rows: RunRow[]): DtPosition[] {
  const bySymbol = new Map<string, RunRow[]>();
  for (const r of rows) bySymbol.set(r.symbol, [...(bySymbol.get(r.symbol) ?? []), r]);
  const runs: DtPosition[] = [];
  for (const list of bySymbol.values()) {
    list.sort((a, b) => a.filledAt.getTime() - b.filledAt.getTime() || a.id.localeCompare(b.id));
    let run: RunRow[] = [];
    let end = -Infinity;
    for (const r of list) {
      if (run.length && r.filledAt.getTime() > end) {
        runs.push(toRun(run));
        run = [];
        end = -Infinity;
      }
      run.push(r);
      end = Math.max(end, r.closedAt?.getTime() ?? Infinity);
    }
    if (run.length) runs.push(toRun(run));
  }
  return runs.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

function toRun(rows: RunRow[]): DtPosition {
  let qty = 0;
  let usdt = 0;
  const buys: DtPositionBuy[] = rows.map((r) => {
    const cost = r.buyQuote ?? r.filledPrice * r.filledQty;
    qty += r.filledQty;
    usdt += cost;
    return {
      orderId: r.id,
      at: r.filledAt.toISOString(),
      price: r.filledPrice,
      qty: r.filledQty,
      usdt: r8(cost),
      source: buySource(r),
      avgAfter: px(usdt / qty),
      tp: r.tp,
      sl: r.sl,
      status: r.status,
      soldQty: r.soldQty,
      exitPrice: r.exitPrice,
      closedAt: r.closedAt?.toISOString() ?? null,
      closeReason: r.closeReason,
      pnlUsdt: r.pnlUsdt,
    };
  });
  const open = rows.filter((r) => r.status !== 'closed');
  const sum = (f: (r: RunRow) => number | null, of = rows) => of.reduce((n, r) => n + (f(r) ?? 0), 0);
  const lastSale = Math.max(...rows.map((r) => r.closedAt?.getTime() ?? 0));
  return {
    id: rows.reduce((a, r) => (r.id < a ? r.id : a), rows[0].id),
    symbol: rows[0].symbol,
    status: open.length ? 'open' : 'closed',
    firstBuyAt: rows[0].filledAt.toISOString(),
    lastSaleAt: open.length ? null : new Date(lastSale).toISOString(),
    buys,
    boughtUsdt: r8(usdt),
    boughtQty: px(qty),
    avgPrice: px(usdt / qty),
    heldQty: open.length ? px(sum((r) => r.heldQty, open)) : null,
    costLeftUsdt: open.length ? r8(sum((r) => r.costLeftUsdt, open)) : null,
    soldQty: px(sum((r) => r.soldQty)),
    realisedUsdt: r8(sum((r) => (r.status === 'closed' ? r.pnlUsdt : null))),
  };
}
