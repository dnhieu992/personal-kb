import type { InterviewEnglishChange, InterviewReport } from '@pkb/contracts';
import { describe, expect, it } from 'vitest';
import { chatSystem, chatUser, excerpt, newMistakes, normalizeReview, technicalUser, type TechnicalReview } from './interview.prompt';

const report: InterviewReport = {
  score: 62,
  verdict: 'At Senior bar: solid basics, misses failure modes.',
  scores: { accuracy: 7, depth: 5, tradeoffs: 4, clarity: 8 },
  strengths: [{ quote: 'outbox table', point: 'đúng' }],
  mistakes: [{ quote: 'Kafka guarantees exactly-once', problem: 'Chỉ trong transaction', correction: '…', severity: 'critical' }],
  gaps: [{ topic: 'Consumer idempotency', why: 'retry' }],
  learn: [],
  followUps: ['What happens if the relay crashes?'],
  progress: '',
};

const change = (original: string, replacement: string, remember: boolean): InterviewEnglishChange => ({
  original,
  replacement,
  kind: 'grammar',
  note: 'n',
  remember,
});

describe('technicalUser', () => {
  it('sends only the article on the first review', () => {
    const u = technicalUser('# Outbox\nWe use it.');
    expect(u).toContain('=== ARTICLE (Markdown) ===\n# Outbox');
    expect(u).not.toContain('PREVIOUS REVIEW');
  });

  it('adds the previous score, mistakes and gaps when re-evaluating', () => {
    const u = technicalUser('v2', { content: 'v1', report });
    expect(u).toContain('Score: 62/100');
    expect(u).toContain('[critical] "Kafka guarantees exactly-once"');
    expect(u).toContain('- Consumer idempotency');
    expect(u).toContain('progress');
  });
});

describe('normalizeReview', () => {
  it('clamps scores, lowercases/dedupes tags and drops empty items', () => {
    const r = normalizeReview({
      ...report,
      title: '  Outbox pattern  ',
      tags: ['Kafka', 'kafka', ' Architecture ', '', 'a', 'b', 'c'],
      score: 140.4,
      scores: { accuracy: -3, depth: 7.6, tradeoffs: 11, clarity: 5 },
      strengths: [{ quote: 'x', point: '' }, { quote: 'y', point: 'ok' }],
      mistakes: [{ quote: 'q', problem: 'p', correction: 'c', severity: 'major' as 'critical' }],
      followUps: ['  ', 'Why?'],
    } as TechnicalReview);
    expect(r.title).toBe('Outbox pattern');
    expect(r.tags).toEqual(['kafka', 'architecture', 'a', 'b']);
    expect(r.score).toBe(100);
    expect(r.scores).toEqual({ accuracy: 0, depth: 8, tradeoffs: 10, clarity: 5 });
    expect(r.strengths).toHaveLength(1);
    expect(r.mistakes[0].severity).toBe('minor');
    expect(r.followUps).toEqual(['Why?']);
  });
});

describe('newMistakes', () => {
  it('keeps only fixes flagged remember', () => {
    expect(newMistakes([change('a', 'b', true), change('c', 'd', false)], [])).toEqual([change('a', 'b', true)]);
  });

  it('skips fixes already filed from an earlier review (case/space-insensitive) and duplicates', () => {
    const out = newMistakes(
      [change('He go ', 'He goes', true), change('x', 'y', true), change('x', 'y', true)],
      [change('he go', 'he goes', true), change('x', 'y', false)],
    );
    expect(out).toEqual([change('x', 'y', true)]);
  });

  it('skips fixes in text that an earlier review already saw, however the model cut them', () => {
    const v1 = 'Our provider send webhooks. It retry.';
    const v2 = 'Our provider send webhooks. It retry. We stores events.';
    const out = newMistakes(
      [change('provider send', 'provider sends', true), change('We stores', 'We store', true)],
      [change('Our provider send webhooks', 'Our provider sends webhooks', true)],
      [v1],
    );
    expect(out.map((c) => c.original)).toEqual(['We stores']);
    expect(v2).toContain('We stores');
  });
});

describe('chat', () => {
  it('gives the interviewer the article and its review', () => {
    const s = chatSystem('# Outbox', report);
    expect(s).toContain('=== ARTICLE ===\n# Outbox');
    expect(s).toContain('"score":62');
    expect(s).toContain('not changed in this chat');
  });

  it('formats the history as an interview transcript', () => {
    expect(chatUser([], 'Hi')).toBe('Hi');
    expect(chatUser([{ role: 'user', content: 'Q' }, { role: 'assistant', content: 'A' }], 'Next')).toBe(
      'Conversation so far:\nCandidate: Q\n\nInterviewer: A\n\nCandidate: Next',
    );
  });
});

describe('excerpt', () => {
  it('takes the first non-empty line without Markdown markers', () => {
    expect(excerpt('\n\n## Idempotent webhooks\nbody')).toBe('Idempotent webhooks');
    expect(excerpt('')).toBe('');
    expect(excerpt('x'.repeat(200), 10)).toBe(`${'x'.repeat(9)}…`);
  });
});
