import { DT_SETUPS, type DtMetrics, type DtNoTradeReason, type DtSetup } from '@pkb/contracts';
import { z } from 'zod';
import type { Draft } from './domain/types';

/** Vietnamese one-liners for plans the rules decided on their own. */
export function noTradeText(reason: DtNoTradeReason | 'setup', ind: Record<string, number>): string {
  switch (reason) {
    case 'btc_downtrend':
      return 'BTC đang giảm (dưới EMA50 ngày và EMA20 4h < EMA50 4h): đứng ngoài cả watchlist.';
    case 'trend':
      return 'Chưa có xu hướng tăng (giá ngày dưới EMA50 hoặc EMA20 4h dưới EMA50 4h).';
    case 'liquidity':
      return `Thanh khoản thấp: volume 24h ${Math.round((ind.quote_volume ?? 0) / 1e6)}M USDT.`;
    case 'volatility':
      return `Biến động ngoài vùng cho phép: ATR 1h = ${ind.atr_pct ?? '?'}% giá.`;
    case 'no_setup':
      return 'Không có điểm vào đạt điều kiện (pullback hoặc breakout-retest).';
    case 'rr':
      return `R:R sau phí chỉ ${ind.best_rr ?? '?'}, dưới mức tối thiểu.`;
    case 'disabled':
      return 'Setup của coin này đang bị tắt theo đề xuất đã duyệt.';
    case 'no_data':
      return 'Không lấy được dữ liệu Binance cho cặp này (không tồn tại, đang tạm ngưng, hoặc lịch sử quá ngắn).';
    default:
      return 'Lệnh do bộ quy tắc tạo (chưa có Claude duyệt).';
  }
}

/** The stored rationale of a plan the rules made without Claude. */
export function planText(d: Draft): string {
  if (d.setup === 'daily_limit' && d.reason !== 'setup') {
    const gap = d.indicators.entry_gap_atr;
    return `Lệnh hằng ngày: không có setup đạt chuẩn nên đặt chờ mua ở hỗ trợ gần nhất${gap !== undefined ? ` (${gap} ATR dưới giá)` : ''}, rủi ro cao hơn. Bộ lọc không đạt: ${noTradeText(d.reason, d.indicators)}`;
  }
  return noTradeText(d.reason, d.indicators);
}

// ---- daily review ----

/** The plans Claude reviews: strict-setup limit buys. Daily limit orders are rules-only by design. */
export const reviewCandidates = (drafts: Draft[]): Draft[] => drafts.filter((d) => d.verdict === 'long' && d.setup !== 'daily_limit');

export const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    overview: { type: 'string', description: 'Market overview for today, Vietnamese, 2-5 sentences.' },
    decisions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          symbol: { type: 'string' },
          decision: { type: 'string', enum: ['keep', 'skip'] },
          rationale: { type: 'string', description: 'Vietnamese, 1-3 sentences.' },
        },
        required: ['symbol', 'decision', 'rationale'],
        additionalProperties: false,
      },
    },
  },
  required: ['overview', 'decisions'],
  additionalProperties: false,
};

export const ReviewOutput = z.object({
  overview: z.string(),
  decisions: z.array(z.object({ symbol: z.string(), decision: z.enum(['keep', 'skip']), rationale: z.string() })),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;

export const REVIEW_SYSTEM = `You review a crypto spot day-trading plan made by fixed rules. This is a dry run for one person; no order is placed.
For each candidate limit buy you decide "keep" or "skip" and give a short rationale. You may search the web for events that matter today (token unlocks, hacks, delistings, exchange problems, major macro releases) — at most a few searches, only when useful.
You never invent new trades and never change prices: entry, take profit and stop loss come from the rules.
Skip a candidate only for a concrete reason (an event, a conflict between timeframes visible in the numbers, a lesson from the notebook backed by its statistics). Otherwise keep it.
Write the overview and every rationale in Vietnamese. Hand in the answer with the submit tool, one decision per candidate symbol.`;

export function reviewPrompt(input: { date: string; btcDowntrend: boolean; drafts: Draft[]; stats: string; memory: string }): string {
  const longs = reviewCandidates(input.drafts);
  const others = input.drafts.filter((d) => !longs.includes(d));
  const fmt = (d: Draft) =>
    `- ${d.symbol}: ${d.setup}, entry ${d.entry}, TP ${d.tp}, SL ${d.sl}, net R:R ${d.rr}. Indicators: ${JSON.stringify(d.indicators)}`;
  return [
    `Plan date (UTC day, valid 24h from 00:00 UTC): ${input.date}`,
    `BTC downtrend filter: ${input.btcDowntrend ? 'ON' : 'off'}`,
    '',
    'Candidates (limit buys) to review:',
    ...longs.map(fmt),
    '',
    'Coins the rules already left out (for context only):',
    ...(others.length
      ? others.map((d) => (d.verdict === 'long' ? `- ${d.symbol}: daily_limit order (rules-only, not for review; strict filter failed: ${d.reason})` : `- ${d.symbol}: ${d.reason}`))
      : ['- none']),
    '',
    'Journal statistics of past graded plans:',
    input.stats || '(no graded plans yet)',
    '',
    'Notebook (approved lessons):',
    input.memory || '(empty)',
  ].join('\n');
}

/**
 * Applies Claude's decisions to the long drafts. A candidate Claude left out keeps `null` (counts as kept);
 * decisions for symbols that are not candidates are ignored.
 */
export function applyReview(drafts: Draft[], review: ReviewOutput): Map<string, { decision: 'keep' | 'skip'; rationale: string }> {
  const candidates = new Set(reviewCandidates(drafts).map((d) => d.symbol));
  const out = new Map<string, { decision: 'keep' | 'skip'; rationale: string }>();
  for (const d of review.decisions) {
    const symbol = d.symbol.trim().toUpperCase();
    if (candidates.has(symbol) && !out.has(symbol)) out.set(symbol, { decision: d.decision, rationale: d.rationale.trim() });
  }
  return out;
}

// ---- weekly lessons ----

/** Smallest group a lesson may cite. */
export const MIN_LESSON_TRADES = 20;

export const LESSONS_SCHEMA = {
  type: 'object',
  properties: {
    lessons: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string', description: 'The lesson in Vietnamese, citing its numbers.' },
          group: { type: 'string', description: 'The journal group it is based on, e.g. "coin SOLUSDT" or "setup breakout_retest".' },
          trades: { type: 'integer', description: 'Filled trades in that group.' },
        },
        required: ['text', 'group', 'trades'],
        additionalProperties: false,
      },
    },
    disable: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          symbol: { type: 'string' },
          setup: { type: 'string', enum: [...DT_SETUPS] },
          reason: { type: 'string', description: 'Vietnamese, with numbers.' },
        },
        required: ['symbol', 'setup', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['lessons', 'disable'],
  additionalProperties: false,
};

export const LessonsOutput = z.object({
  lessons: z.array(z.object({ text: z.string(), group: z.string(), trades: z.number() })),
  disable: z.array(z.object({ symbol: z.string(), setup: z.enum(DT_SETUPS), reason: z.string() })),
});
export type LessonsOutput = z.infer<typeof LessonsOutput>;

export const LESSONS_SYSTEM = `You study the journal of a rule-based crypto spot day-trading dry run and write lessons for its notebook.
A lesson must rest on a journal group with at least ${MIN_LESSON_TRADES} filled trades and must quote that group's numbers; write nothing from smaller samples.
You may also suggest switching a setup off for one coin when its group (coin × setup) clearly loses over at least ${MIN_LESSON_TRADES} filled trades.
Nothing you write changes the rules by itself: the person approves each item. Write in Vietnamese. Hand in the answer with the submit tool; empty lists are a fine answer.`;

export function lessonsPrompt(stats: string, bySymbolSetup: Record<string, DtMetrics>, memory: string): string {
  return [
    'Journal statistics:',
    stats,
    '',
    'By coin × setup (filled trades in each):',
    ...Object.entries(bySymbolSetup).map(([k, m]) => `- ${k}: filled ${m.filled}, win ${(m.winRate * 100).toFixed(0)}%, expectancy ${m.expectancyR}R, total ${m.totalR}R`),
    '',
    'Current notebook:',
    memory || '(empty)',
  ].join('\n');
}

/** Keeps only items whose sample is big enough according to the journal itself (Claude's own counts are not trusted). */
export function filterLessons(
  out: LessonsOutput,
  filledInGroup: (group: string) => number | null,
  filledInSymbolSetup: (symbol: string, setup: DtSetup) => number,
): LessonsOutput {
  return {
    lessons: out.lessons.filter((l) => (filledInGroup(l.group) ?? 0) >= MIN_LESSON_TRADES),
    disable: out.disable.filter((d) => filledInSymbolSetup(d.symbol.toUpperCase(), d.setup) >= MIN_LESSON_TRADES),
  };
}
