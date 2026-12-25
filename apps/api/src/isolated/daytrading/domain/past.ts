import { DT_FEE_PCT, type DtPosition } from '@pkb/contracts';
import { allocateSale } from './exchange-sync';
import { groupRuns, type RunRow } from './positions';

/** An order filled on the exchange before this app followed it (dt_past_trade). */
export interface PastTrade {
  exchangeOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  /** USDT spent or received */
  quote: number;
  at: Date;
}

const FEE = DT_FEE_PCT / 100;
/** A leftover worth less than this is dust: the buy counts as sold. */
const DUST_USDT = 1;

/**
 * The positions behind old exchange orders, newest first: each coin's buys, sales shared out over them oldest first,
 * grouped into DCA runs like the ones held today (groupRuns). The fees were not read, so they are estimated at
 * DT_FEE_PCT: in the coin on a buy, in USDT on a sale. Sales of coins bought before the history starts are left out.
 */
export function pastRuns(trades: PastTrade[]): DtPosition[] {
  const rows: RunRow[] = [];
  const bySymbol = new Map<string, PastTrade[]>();
  for (const t of trades) bySymbol.set(t.symbol, [...(bySymbol.get(t.symbol) ?? []), t]);
  for (const list of bySymbol.values()) {
    // at the same moment the buy comes first
    list.sort((a, b) => a.at.getTime() - b.at.getTime() || (a.side === b.side ? 0 : a.side === 'BUY' ? -1 : 1));
    const lots: { t: PastTrade; got: number; left: number; soldQuote: number; closedAt: Date | null }[] = [];
    for (const t of list) {
      if (!(t.qty > 0)) continue;
      if (t.side === 'BUY') {
        const got = t.qty * (1 - FEE);
        lots.push({ t, got, left: got, soldQuote: 0, closedAt: null });
        continue;
      }
      const price = t.quote / t.qty;
      const { parts } = allocateSale(lots.filter((l) => !l.closedAt).map((l) => ({ id: l.t.exchangeOrderId, left: l.left })), t.qty);
      for (const p of parts) {
        const l = lots.find((x) => x.t.exchangeOrderId === p.id)!;
        l.left -= p.qty;
        l.soldQuote += p.qty * price;
        if (l.left * price < DUST_USDT) l.closedAt = t.at;
      }
    }
    for (const l of lots) {
      const sold = l.got - l.left;
      const closed = l.closedAt !== null;
      const brought = l.soldQuote * (1 - FEE);
      rows.push({
        id: l.t.exchangeOrderId,
        symbol: l.t.symbol,
        source: 'exchange',
        placedBy: null,
        status: closed ? 'closed' : 'open',
        filledAt: l.t.at,
        closedAt: l.closedAt,
        filledQty: l.t.qty,
        filledPrice: l.t.quote / l.t.qty,
        buyQuote: l.t.quote,
        soldQty: sold > 0 ? sold : null,
        exitPrice: sold > 0 ? l.soldQuote / sold : null,
        closeReason: closed ? 'sold' : null,
        // dust left in the wallet is out of the profit, as for the orders followed today
        pnlUsdt: closed ? brought - (l.t.quote * sold) / l.got : null,
        heldQty: closed ? null : l.left,
        costLeftUsdt: closed ? null : l.t.quote - brought,
        tp: null,
        sl: null,
      });
    }
  }
  return groupRuns(rows).sort((a, b) => b.firstBuyAt.localeCompare(a.firstBuyAt));
}
