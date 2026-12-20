/**
 * The Order history report over a range [from, to]: realised P&L of the positions sold in it (with wins and losses),
 * USDT spent on every position in it, and the ones still held (priced live on the page for the unrealised P&L).
 * Positions given are those held at some point in the range (see DtRange).
 */
export interface ReportRow {
  id: string;
  symbol: string;
  status: 'pending' | 'open' | 'closed';
  buyQuote: number | null;
  buyQuoteFee: number | null;
  closedAt: Date | null;
  pnlUsdt: number | null;
  heldQty: number | null;
  costLeftUsdt: number | null;
}

export function summarise(rows: ReportRow[], from: number, to: number) {
  let realised = 0;
  let closed = 0;
  let wins = 0;
  let losses = 0;
  let bought = 0;
  const open: { id: string; symbol: string; heldQty: number; costLeftUsdt: number }[] = [];
  for (const r of rows) {
    bought += (r.buyQuote ?? 0) + (r.buyQuoteFee ?? 0);
    if (r.status === 'open' && r.heldQty !== null && r.costLeftUsdt !== null) {
      open.push({ id: r.id, symbol: r.symbol, heldQty: r.heldQty, costLeftUsdt: r.costLeftUsdt });
      continue;
    }
    const at = r.closedAt?.getTime();
    if (r.status !== 'closed' || at === undefined || at < from || at > to || r.pnlUsdt === null) continue;
    realised += r.pnlUsdt;
    closed++;
    if (r.pnlUsdt > 0) wins++;
    else if (r.pnlUsdt < 0) losses++;
  }
  const r8 = (n: number) => Number(n.toFixed(8));
  return { realisedUsdt: r8(realised), closed, wins, losses, boughtUsdt: r8(bought), open };
}
