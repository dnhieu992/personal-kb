import { DT_ENTRY_ABOVE_TOLERANCE_PCT, DT_ENTRY_MAX_GAP_PCT, type DtAgentPlans } from '@pkb/contracts';
import type { Draft } from './types';

/**
 * The checks on a plan the agent submits: one limit buy per watchlist coin, rounded to the tick grid,
 * SL < entry < TP, entry at (or a hair above) the price and not absurdly far below. The analysis itself is the
 * agent's (studio-hq); this is only the gate before a plan is stored and graded.
 */

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Net reward:risk of a long after `feePct` % on each side (what a TP hit is worth in R). */
export function netRR(entry: number, tp: number, sl: number, feePct: number): number {
  const f = feePct / 100;
  return (tp * (1 - f) - entry * (1 + f)) / (entry * (1 + f) - sl * (1 - f));
}

/** Rounds to the exchange tick size with decimal-safe integer math. `mode` floor keeps a stop or target conservative. */
export function roundToTick(price: number, tickSize: number, mode: 'nearest' | 'floor' = 'nearest'): number {
  if (!(tickSize > 0)) return price;
  const decimals = Math.max(0, Math.ceil(-Math.log10(tickSize) - 1e-9));
  const steps = price / tickSize;
  const n = mode === 'floor' ? Math.floor(steps + 1e-9) : Math.round(steps);
  return Number((n * tickSize).toFixed(Math.min(decimals, 12)));
}

/** How far above the current price an entry may be (price moved while the agent was thinking): it fills at once. */
const ABOVE_TOLERANCE = DT_ENTRY_ABOVE_TOLERANCE_PCT / 100;
/** An entry deeper than this below the price is not a day trade. */
const MAX_GAP = DT_ENTRY_MAX_GAP_PCT / 100;
const CONFIDENCE = { low: 1, medium: 2, high: 3 } as const;

export interface CheckedPlan {
  draft: Draft;
  rationale: string;
}

/** Turns the agent's plans into one draft per watchlist coin; a missing or unsound plan becomes no trade (invalid). */
export function checkPlans(out: Pick<DtAgentPlans, 'plans'>, symbols: string[], quotes: Map<string, { price: number; tickSize: number }>, feePct: number): CheckedPlan[] {
  const bySymbol = new Map<string, DtAgentPlans['plans'][number]>();
  for (const p of out.plans) {
    const s = p.symbol.trim().toUpperCase();
    if (!bySymbol.has(s)) bySymbol.set(s, p);
  }
  return symbols.map((symbol) => {
    const invalid = (why: string): CheckedPlan => ({
      draft: { symbol, verdict: 'no_trade', setup: null, entry: null, tp: null, sl: null, rr: null, reason: 'invalid', indicators: {}, risk: null },
      rationale: why,
    });
    const p = bySymbol.get(symbol);
    if (!p) return invalid('Claude không trả kế hoạch cho coin này.');
    const q = quotes.get(symbol);
    const said = `Claude đề xuất entry ${p.entry}, TP ${p.take_profit}, SL ${p.stop_loss}. ${p.rationale}`;
    if (!q || !(q.price > 0)) return invalid(`Không lấy được giá hiện tại để kiểm tra. ${said}`);
    const entry = roundToTick(p.entry, q.tickSize);
    const tp = roundToTick(p.take_profit, q.tickSize, 'floor');
    const sl = roundToTick(p.stop_loss, q.tickSize, 'floor');
    if (!(sl > 0 && sl < entry && entry < tp)) return invalid(`Bị loại: cần SL < entry < TP. ${said}`);
    if (entry > q.price * (1 + ABOVE_TOLERANCE)) return invalid(`Bị loại: entry cao hơn giá hiện tại ${q.price} (lệnh mua limit phải ở dưới giá). ${said}`);
    if (entry < q.price * (1 - MAX_GAP)) return invalid(`Bị loại: entry quá xa giá hiện tại ${q.price} cho một lệnh trong ngày. ${said}`);
    return {
      draft: {
        symbol,
        verdict: 'long',
        setup: 'claude',
        reason: 'setup',
        entry,
        tp,
        sl,
        rr: r4(netRR(entry, tp, sl, feePct)),
        indicators: { price: q.price, confidence: CONFIDENCE[p.confidence], entry_gap_pct: r4(((q.price - entry) / q.price) * 100) },
        risk: p.risk,
      },
      rationale: p.rationale.trim(),
    };
  });
}
