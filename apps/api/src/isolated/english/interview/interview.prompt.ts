import type { InterviewEnglishChange, InterviewReport } from '@pkb/contracts';

/**
 * Interview Check prompts + schemas, as pure functions (tested). The technical review is the
 * main part; the English pass is secondary and only feeds the review queue.
 */

const str = { type: 'string' } as const;
const num = { type: 'number' } as const;
const obj = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const arr = (items: unknown) => ({ type: 'array', items });

/** The technical review, plus a title/tags for the topic. */
export interface TechnicalReview extends InterviewReport {
  title: string;
  tags: string[];
}

export const REPORT_SCHEMA = obj({
  title: str,
  tags: arr(str),
  score: num,
  verdict: str,
  scores: obj({ accuracy: num, depth: num, tradeoffs: num, clarity: num }),
  strengths: arr(obj({ quote: str, point: str })),
  mistakes: arr(obj({ quote: str, problem: str, correction: str, severity: { type: 'string', enum: ['critical', 'minor'] } })),
  gaps: arr(obj({ topic: str, why: str })),
  learn: arr(obj({ concept: str, explanation: str, apply: str })),
  followUps: arr(str),
  progress: str,
});

export const TECHNICAL_SYSTEM =
  'You are a senior/staff software engineer interviewing a candidate for a SENIOR software engineer role. ' +
  'The candidate (a Vietnamese engineer) wrote a technical article in English: either about work they did and ' +
  'how they did it, or explaining an architecture / technology / concept. Review it the way you would judge a ' +
  'candidate explaining this in a senior interview. Judge the technical content only — ignore English mistakes ' +
  'unless they make a statement technically wrong or ambiguous.\n\n' +
  'Be rigorous and honest, not polite: a vague or hand-wavy explanation is not senior-level. Check every claim ' +
  'against how the technology really behaves (defaults, guarantees, failure modes, versions). Prefer concrete ' +
  'corrections over generic advice.\n\n' +
  'Return:\n' +
  '- title: a short, specific English title for the article (max 80 chars).\n' +
  '- tags: 1–4 lowercase topic tags, e.g. "architecture", "database", "kafka", "caching".\n' +
  '- score: 0–100 at the SENIOR bar (90+ = would impress a senior panel; 70–89 = solid, some gaps; ' +
  '50–69 = mid-level, misses important points; <50 = significant errors or too shallow).\n' +
  '- verdict: one line as an interviewer would summarise it, starting with "At Senior bar:".\n' +
  '- scores: 0–10 each. accuracy = no wrong facts; depth = explains WHY, not only WHAT; tradeoffs = downsides, ' +
  'alternatives, when NOT to use it, failure modes, operational concerns; clarity = structure, easy to follow.\n' +
  '- strengths: what is correct and worth keeping. quote = a short exact excerpt from the article (verbatim), ' +
  'point = why it is good.\n' +
  '- mistakes: every technically wrong, misleading or imprecise statement. quote = the exact excerpt (verbatim), ' +
  'problem = what is wrong and why, correction = the correct statement (ready to paste into the article), ' +
  'severity = critical (a senior interviewer would mark you down hard) or minor.\n' +
  '- gaps: what a senior interviewer would expect to hear but the article does not cover (topic + why it matters).\n' +
  '- learn: 2–5 concepts, techniques or tools the author probably does not know yet that apply directly to what ' +
  'the article describes. concept = name, explanation = what it is (short), apply = how it would improve THIS ' +
  'work/explanation concretely.\n' +
  '- followUps: 2–3 probing follow-up questions you would ask next in the interview, in English.\n' +
  '- progress: if a previous review is given, 1–3 sentences on what improved and what is still missing; ' +
  'otherwise an empty string.\n\n' +
  'Language: write problem, correction, point, why, explanation, apply, verdict and progress in Vietnamese, ' +
  'keeping technical terms in English. quote stays exactly as in the article. title, tags and followUps in English.';

/** What the reviewer sees: the article, and the previous review of the same topic if any. */
export function technicalUser(content: string, previous?: { content: string; report: InterviewReport } | null): string {
  const parts = [`=== ARTICLE (Markdown) ===\n${content}`];
  if (previous) {
    const r = previous.report;
    parts.push(
      '=== PREVIOUS REVIEW OF AN EARLIER VERSION ===\n' +
        `Score: ${r.score}/100. Verdict: ${r.verdict}\n` +
        (r.mistakes.length ? `Mistakes:\n${r.mistakes.map((m) => `- [${m.severity}] "${m.quote}" — ${m.problem}`).join('\n')}\n` : '') +
        (r.gaps.length ? `Gaps:\n${r.gaps.map((g) => `- ${g.topic}`).join('\n')}\n` : '') +
        'Score the new version on its own merits, and say in `progress` what changed.',
    );
  }
  return parts.join('\n\n');
}

const clamp = (n: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(n) || 0)));

/** Clamp scores, drop empty items, cap list sizes — the model's JSON is trusted only so far. */
export function normalizeReview(r: TechnicalReview): TechnicalReview {
  const nonEmpty = <T>(xs: T[] | undefined, keep: (x: T) => unknown, max: number) => (xs ?? []).filter(keep).slice(0, max);
  return {
    title: (r.title ?? '').trim().slice(0, 255),
    tags: [...new Set((r.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 4).map((t) => t.slice(0, 40)),
    score: clamp(r.score, 100),
    verdict: (r.verdict ?? '').trim(),
    scores: {
      accuracy: clamp(r.scores?.accuracy, 10),
      depth: clamp(r.scores?.depth, 10),
      tradeoffs: clamp(r.scores?.tradeoffs, 10),
      clarity: clamp(r.scores?.clarity, 10),
    },
    strengths: nonEmpty(r.strengths, (s) => s.point, 20),
    mistakes: nonEmpty(r.mistakes, (m) => m.problem, 30).map((m) => ({ ...m, severity: m.severity === 'critical' ? 'critical' : 'minor' })),
    gaps: nonEmpty(r.gaps, (g) => g.topic, 15),
    learn: nonEmpty(r.learn, (l) => l.concept, 8),
    followUps: nonEmpty(r.followUps, (f) => f.trim(), 5),
    progress: (r.progress ?? '').trim(),
  };
}

// ---------- English (secondary) ----------

export const ENGLISH_SCHEMA = obj({
  corrected: str,
  changes: arr(
    obj({
      original: str,
      replacement: str,
      kind: { type: 'string', enum: ['grammar', 'vocab', 'vietnamese', 'spelling', 'style'] },
      note: str,
      remember: { type: 'boolean' },
    }),
  ),
});

export const ENGLISH_SYSTEM =
  'You proofread a technical article written in English by a Vietnamese software engineer preparing for ' +
  'interviews in English. Text inside ⟦…⟧ is code, a link or an image: copy every ⟦…⟧ token exactly, never ' +
  'change, move or drop one. Keep the Markdown structure exactly as written.\n\n' +
  'Fix grammar and spelling, unnatural or wrong word choices (prefer how senior engineers really say it in ' +
  'design docs and interviews), and Vietnamese words mixed into the English. Do NOT rewrite correct, clear ' +
  "sentences for style; keep the writer's voice, technical terms and identifiers. Small, targeted edits only. " +
  'Do not change technical claims, even wrong ones (another reviewer handles those).\n\n' +
  'Return:\n' +
  '- corrected: the whole article with all fixes applied (same ⟦…⟧ tokens, same structure).\n' +
  '- changes: one item per edit, in reading order. original = the exact text as it appears (long enough to be ' +
  'unique, at most one sentence), replacement = what it becomes, kind, note = one short Vietnamese sentence ' +
  'explaining why. remember = true only when it is worth a review flashcard: a grammar pattern the writer is ' +
  'likely to repeat, a word or collocation they clearly did not know, a Vietnamese word they could not say in ' +
  'English. false for typos, one-off slips and pure style.\n' +
  'If there are no mistakes, return the article unchanged with an empty list.';

const key = (c: Pick<InterviewEnglishChange, 'original' | 'replacement'>) =>
  `${c.original.trim().toLowerCase()}→${c.replacement.trim().toLowerCase()}`;

/**
 * The fixes to file as review cards: flagged `remember`, and only in text that is new since the
 * earlier reviews of this topic. The model cuts `original` differently on every run, so matching
 * earlier fixes alone is not enough: a fix whose text was already in an evaluated version was
 * filed (or judged) then — re-evaluating an unchanged sentence must not add cards again.
 */
export function newMistakes(
  current: InterviewEnglishChange[],
  earlier: InterviewEnglishChange[],
  earlierContents: string[] = [],
): InterviewEnglishChange[] {
  const seen = new Set(earlier.filter((c) => c.remember).map(key));
  const out: InterviewEnglishChange[] = [];
  for (const c of current) {
    if (!c.remember) continue;
    const k = key(c);
    if (seen.has(k) || earlierContents.some((text) => text.includes(c.original))) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

// ---------- chat ----------

const MAX_ARTICLE = 40_000;

/** The interviewer in the chat: has read the article and its own review; does not re-score. */
export function chatSystem(content: string, report: InterviewReport): string {
  const article = content.length > MAX_ARTICLE ? `${content.slice(0, MAX_ARTICLE)}\n…` : content;
  return (
    'You are the senior software engineer who just reviewed the candidate\'s technical article (Senior bar) and ' +
    'are now talking with them, like the discussion part of an interview.\n' +
    'Behave like a real interviewer:\n' +
    '- Probe: when their answer is vague, ask a sharper follow-up; when something in the article is unclear, ' +
    'ask what they meant.\n' +
    '- When they push back, weigh the argument on technical merit. Concede clearly when they are right, explain ' +
    'concretely (with examples, numbers, failure scenarios) when they are not. Never agree just to be nice.\n' +
    '- When they answer one of your follow-up questions, assess the answer briefly (what is right, what a senior ' +
    'would add), then optionally ask one deeper question.\n' +
    '- The score is not changed in this chat: if they convince you, tell them to put that point into the article ' +
    'and evaluate again.\n' +
    '- Reply in the language the candidate writes in (Vietnamese or English); keep technical terms in English. ' +
    'Be concise; use Markdown (lists, code blocks) when it helps.\n\n' +
    `=== ARTICLE ===\n${article}\n\n` +
    `=== YOUR REVIEW ===\n${JSON.stringify(report)}`
  );
}

export function chatUser(history: { role: 'user' | 'assistant'; content: string }[], question: string): string {
  const past = history
    .slice(-16)
    .map((m) => `${m.role === 'user' ? 'Candidate' : 'Interviewer'}: ${m.content}`)
    .join('\n\n');
  return past ? `Conversation so far:\n${past}\n\nCandidate: ${question}` : question;
}

/** First non-empty line of the article, stripped of Markdown markers — a draft's title. */
export function excerpt(content: string, max = 120): string {
  const line = content.split('\n').map((l) => l.replace(/^[#>*\-\s`]+/, '').trim()).find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}
