import { DT_RISKS, DtRisk, DtSymbol } from '@pkb/contracts';
import { z } from 'zod';
import type { ClientTool } from '../../platform/ai/ai-api-loop';
import type { BinanceClient, Interval } from './binance.client';
import { netRR, roundToTick } from './domain/rules';
import { DAY_MS, type Candle, type Draft } from './domain/types';

/**
 * Planner = claude: Claude reads raw Binance prices through tools and writes one limit buy per coin.
 * The code only checks the plan (SL < entry < TP, entry at or below the price), rounds it to the
 * tick grid and grades it afterwards like any other plan.
 */

const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

export function candlesCsv(cs: Candle[]): string {
  return ['open_time_utc,open,high,low,close,quote_volume', ...cs.map((c) => `${stamp(c.openTime)},${c.open},${c.high},${c.low},${c.close},${Math.round(c.quoteVolume)}`)].join('\n');
}

// ---- tools ----

const INTERVALS = ['15m', '1h', '4h', '1d', '1w'] as const;
const DEPTH_LIMITS = [5, 10, 20, 50, 100];

function symbolOf(v: unknown): string {
  const r = DtSymbol.safeParse(v);
  if (!r.success) throw new Error(`symbol must be a Binance spot USDT pair such as ETHUSDT (got ${JSON.stringify(v)})`);
  return r.data;
}

type Market = Pick<BinanceClient, 'last' | 'ticker24h' | 'depth'>;

export function marketTools(binance: Market, now: () => number = Date.now): ClientTool[] {
  const obj = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const symbol = { type: 'string', description: 'Binance spot USDT pair, e.g. ETHUSDT or BTCUSDT' };
  return [
    {
      name: 'get_candles',
      description:
        'Closed candles (klines) of a Binance spot pair, oldest first, as CSV: open time (UTC), open, high, low, close, quote volume in USDT. ' +
        'Use several timeframes: 1w/1d for the big picture, 4h/1h for structure and levels, 15m for the last hours.',
      inputSchema: obj({ symbol, interval: { type: 'string', enum: [...INTERVALS] }, limit: { type: 'integer', description: 'How many candles, 10-300.' } }),
      run: async (input) => {
        const i = input as { symbol: unknown; interval: unknown; limit: unknown };
        const s = symbolOf(i.symbol);
        if (!INTERVALS.includes(i.interval as (typeof INTERVALS)[number])) throw new Error(`interval must be one of ${INTERVALS.join(', ')}`);
        const limit = Math.min(300, Math.max(10, Math.round(Number(i.limit) || 100)));
        const cs = await binance.last(s, i.interval as Interval, limit, now());
        return `${s} ${i.interval}, ${cs.length} closed candles\n${candlesCsv(cs)}`;
      },
    },
    {
      name: 'get_ticker',
      description: 'The live price of a pair: last trade, best bid / ask, 24h high, low, change and quote volume.',
      inputSchema: obj({ symbol }),
      run: async (input) => {
        const t = await binance.ticker24h(symbolOf((input as { symbol: unknown }).symbol));
        return `${t.symbol} at ${stamp(now())} UTC: last ${t.last}, bid ${t.bid}, ask ${t.ask}; 24h high ${t.high}, low ${t.low}, change ${t.changePct}%, quote volume ${Math.round(t.quoteVolume)} USDT`;
      },
    },
    {
      name: 'get_order_book',
      description: 'The order book: best bid and ask levels as price x quantity (base asset).',
      inputSchema: obj({ symbol, limit: { type: 'integer', description: 'Levels per side, 5-100.' } }),
      run: async (input) => {
        const i = input as { symbol: unknown; limit: unknown };
        const s = symbolOf(i.symbol);
        const limit = DEPTH_LIMITS.find((l) => l >= Number(i.limit)) ?? 100;
        const d = await binance.depth(s, limit);
        const side = (rows: [number, number][]) => rows.map(([p, q]) => `${p} x ${q}`).join('\n');
        return `${s} order book (${limit} levels)\nASKS (lowest first)\n${side(d.asks)}\nBIDS (highest first)\n${side(d.bids)}`;
      },
    },
  ];
}

// ---- answer ----

export const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    overview: { type: 'string', description: 'The market today as you read it from the prices, Vietnamese, 2-5 sentences.' },
    plans: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          symbol: { type: 'string' },
          entry: { type: 'number', description: 'Limit buy price, at or below the current price.' },
          take_profit: { type: 'number' },
          stop_loss: { type: 'number' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'], description: 'How good the setup itself is.' },
          risk: { type: 'string', enum: [...DT_RISKS], description: 'How dangerous this order is today (see the system prompt).' },
          rationale: { type: 'string', description: 'Vietnamese, 2-4 sentences: what you see in the price and why these levels.' },
        },
        required: ['symbol', 'entry', 'take_profit', 'stop_loss', 'confidence', 'risk', 'rationale'],
        additionalProperties: false,
      },
    },
  },
  required: ['overview', 'plans'],
  additionalProperties: false,
};

export const PlanOutput = z.object({
  overview: z.string(),
  plans: z.array(
    z.object({
      symbol: z.string(),
      entry: z.number(),
      take_profit: z.number(),
      stop_loss: z.number(),
      confidence: z.enum(['low', 'medium', 'high']),
      risk: DtRisk,
      rationale: z.string(),
    }),
  ),
});
export type PlanOutput = z.infer<typeof PlanOutput>;

export const PLANNER_SYSTEM = `You are an experienced crypto spot day trader making today's plan for one person. It is a dry run: no order is placed. Every plan is graded afterwards on real 1-minute prices: it fills when price trades at or below the entry; after that, whichever of take profit or stop loss is touched first decides it (both in the same minute counts as the stop); a position still open after 24 hours is closed at the last price. Fees are 0.1% per side.

For every coin in the watchlist, give exactly one limit BUY valid for the next 24 hours: entry at or below the current price, take profit above it, stop loss below it.

Read the market yourself from raw prices with the tools: candles on several timeframes (1w, 1d, 4h, 1h, 15m), the live ticker and the order book, for each coin and for BTCUSDT, which drives the market. Do not build the plan on indicator rules (RSI, MACD or moving-average thresholds): the person has tested those many times and they did not work. Work from price action: market structure, support and resistance that price has actually respected, ranges, breakouts and failed breakouts, liquidity sweeps, the size and speed of recent moves, volume, how far price can realistically travel in 24 hours, and what BTC is doing. You may search the web a few times for events that move price today (token unlocks, listings or delistings, hacks, major macro releases).

Make each plan worth taking: an entry price is likely to reach within the day if the idea is right, a stop where the idea is proven wrong, a target price can reach within the day. When the picture is poor, still give the most sensible plan and mark it confidence "low". Learn from the journal of past plans (it is also broken down by risk level) and from the notebook.

Give every plan a risk level, judged honestly. A plan is required every day, so the risk level is how the person knows which orders to skip or size down:
- "safe": with the trend on the higher timeframes and with BTC, at a level price has clearly respected more than once, normal volatility, good liquidity, no event ahead.
- "medium": a sound setup with one clear weakness (for example against the daily trend but with the 4h, a level tested only once, or BTC sitting just under resistance).
- "risk": several weaknesses: against the higher-timeframe trend or BTC, after an extended move, a wide stop, thin liquidity, or an event nearby.
- "high_risk": there is no setup worth taking today; the order exists only because one is required (falling knife, no respected level, extreme volatility, very thin liquidity, or a major event). Always use "high_risk" for such a forced plan.

Write the overview and every rationale in Vietnamese. Hand in the answer with the submit tool: one plan per watchlist coin.`;

export function plannerPrompt(input: { now: number; symbols: string[]; feePct: number; stats: string; recent: string[]; memory: string }): string {
  return [
    `Now: ${stamp(input.now)} UTC. The plans are valid from now until ${stamp(input.now + DAY_MS)} UTC.`,
    `Watchlist: ${input.symbols.join(', ')}`,
    `Fee: ${input.feePct}% per side.`,
    '',
    'Journal statistics of past graded plans (setup "claude" = your own plans):',
    input.stats || '(no graded plans yet)',
    '',
    'Your most recent graded plans:',
    ...(input.recent.length ? input.recent : ['(none yet)']),
    '',
    'Notebook (approved lessons):',
    input.memory || '(empty)',
  ].join('\n');
}

/** How far above the current price an entry may be (price moved while Claude was thinking): it fills at once. */
const ABOVE_TOLERANCE = 0.005;
/** An entry deeper than this below the price is not a day trade. */
const MAX_GAP = 0.3;
const CONFIDENCE = { low: 1, medium: 2, high: 3 } as const;

export interface CheckedPlan {
  draft: Draft;
  rationale: string;
}

/** Turns Claude's answer into one draft per watchlist coin; a missing or unsound plan becomes no trade (invalid). */
export function checkPlans(out: PlanOutput, symbols: string[], quotes: Map<string, { price: number; tickSize: number }>, feePct: number): CheckedPlan[] {
  const bySymbol = new Map<string, PlanOutput['plans'][number]>();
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
