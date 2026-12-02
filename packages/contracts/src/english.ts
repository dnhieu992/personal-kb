import { z } from 'zod';

/**
 * English module contracts (isolated module: nothing here references tasks or notes).
 * Request schemas only — the response shapes of the ported English pages are typed in
 * apps/web/src/features/english/api.ts, as they were in v1.
 */
export const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const CefrLevel = z.enum(CEFR_LEVELS);
export type CefrLevel = z.infer<typeof CefrLevel>;

/** Reviewable card kinds (a JOURNAL entry is not a card). */
export const CARD_KINDS = ['SENTENCE', 'GRAMMAR', 'MISTAKE', 'VOCAB'] as const;
export const CardKind = z.enum(CARD_KINDS);
export type CardKind = z.infer<typeof CardKind>;

// ---- course ----
export const SetGoalInput = z.object({
  startLevel: CefrLevel.optional(),
  targetLevel: CefrLevel,
  weeklyLessons: z.number().int().min(1).max(30),
  weakFirst: z.boolean().optional(),
});
export type SetGoalInput = z.infer<typeof SetGoalInput>;

export const SubmitPlacementInput = z.object({ answers: z.record(z.string()) });
export type SubmitPlacementInput = z.infer<typeof SubmitPlacementInput>;
export const EfsetScoreInput = z.object({ score: z.number().int().min(0).max(100) });
export type EfsetScoreInput = z.infer<typeof EfsetScoreInput>;

export const ReviewResultInput = z.object({
  lessonId: z.string().uuid(),
  index: z.number().int().min(0),
  correct: z.boolean(),
  answer: z.record(z.unknown()).optional(),
});
export const SubmitReviewInput = z.object({ results: z.array(ReviewResultInput).max(60) });
export type SubmitReviewInput = z.infer<typeof SubmitReviewInput>;

export const SubmitAttemptInput = z.object({
  correct: z.number().int().min(0),
  total: z.number().int().min(1),
  answers: z.array(z.unknown()).optional(),
  quick: z.boolean().optional(),
});
export type SubmitAttemptInput = z.infer<typeof SubmitAttemptInput>;
export const GradeWritingInput = z.object({ index: z.number().int().min(0), text: z.string().trim().min(1).max(1000) });
export type GradeWritingInput = z.infer<typeof GradeWritingInput>;
/** "Ask Agent" on a lesson: a question about the lesson (or one exercise), with the chat so far. */
export const AskLessonInput = z.object({
  question: z.string().trim().min(1).max(2000),
  /** earlier turns of this chat, oldest first */
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(8000) }))
    .max(20)
    .default([]),
  /** what the learner is looking at: a section, or one exercise (index into lesson.exercises) */
  section: z.enum(['theory', 'vocab', 'practice', 'listening']).optional(),
  exerciseIndex: z.number().int().min(0).optional(),
  /** the learner's answer to that exercise, as text, if they gave one */
  userAnswer: z.string().max(2000).optional(),
});
export type AskLessonInput = z.infer<typeof AskLessonInput>;
export const AskLessonResult = z.object({ answer: z.string() });
export type AskLessonResult = z.infer<typeof AskLessonResult>;
export const GradeSummaryInput = z.object({
  text: z.string().trim().min(1).max(4000),
  questionsCorrect: z.number().int().min(0).optional(),
});
export type GradeSummaryInput = z.infer<typeof GradeSummaryInput>;

// ---- phrases ----
export const CreatePhraseInput = z.object({
  phrase: z.string().trim().min(1).max(255),
  meaning: z.string().min(1),
  example: z.string().nullable().optional(),
  active: z.boolean().optional(),
});
export type CreatePhraseInput = z.infer<typeof CreatePhraseInput>;
export const UpdatePhraseInput = CreatePhraseInput.partial();
export type UpdatePhraseInput = z.infer<typeof UpdatePhraseInput>;

// ---- games ----
export const GameProgressInput = z.object({ data: z.record(z.unknown()) });
export type GameProgressInput = z.infer<typeof GameProgressInput>;

// ---- journal & cards ----
export const ImageRefSchema = z.object({
  key: z.string().max(500),
  url: z.string().max(1000),
  name: z.string().max(255).optional(),
  size: z.number().optional(),
  type: z.string().max(200).optional(),
});
export const CreateJournalInput = z.object({
  text: z.string().trim().min(1).max(100_000),
  images: z.array(ImageRefSchema).max(20).default([]),
});
export type CreateJournalInput = z.infer<typeof CreateJournalInput>;

export const UpdateCardInput = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  content: z.string().trim().min(1).max(5000).optional(),
  summary: z.string().max(5000).nullable().optional(),
  cefrLevel: CefrLevel.nullable().optional(),
  hard: z.boolean().optional(),
});
export type UpdateCardInput = z.infer<typeof UpdateCardInput>;

export const ReviewCardInput = z.object({ remembered: z.boolean() });
export const RequestImageUploadInput = z.object({
  filename: z.string().trim().min(1).max(255),
  mime: z.string().max(200).regex(/^image\//, 'Images only'),
  size: z.number().int().min(1).max(10 * 1024 * 1024),
});
export type RequestImageUploadInput = z.infer<typeof RequestImageUploadInput>;
export type ReviewCardInput = z.infer<typeof ReviewCardInput>;

// ---- Check English (core editors → English module, one-way over HTTP) ----
export const CHANGE_KINDS = ['grammar', 'vocab', 'vietnamese', 'spelling', 'style'] as const;
export const EnglishChange = z.object({
  original: z.string(),
  replacement: z.string(),
  kind: z.enum(CHANGE_KINDS),
  /** short Vietnamese explanation */
  note: z.string(),
});
export type EnglishChange = z.infer<typeof EnglishChange>;

export const CheckEnglishInput = z.object({ text: z.string().min(1).max(60_000) });
export type CheckEnglishInput = z.infer<typeof CheckEnglishInput>;
export const CheckEnglishResult = z.object({
  corrected: z.string(),
  changes: z.array(EnglishChange),
  cards: z.array(z.object({ front: z.string(), meaning: z.string(), kind: z.enum(['VOCAB', 'MISTAKE', 'GRAMMAR']), example: z.string() })),
});
export type CheckEnglishResult = z.infer<typeof CheckEnglishResult>;

/**
 * Accepted fixes become review cards. `source` is free text/URL (e.g. "note: Kafka notes",
 * "/notes/<id>") — the English module never holds a foreign key into core tables.
 */
export const RecordMistakesInput = z.object({
  changes: z.array(EnglishChange.pick({ original: true, replacement: true, kind: true, note: true })).max(50).default([]),
  cards: CheckEnglishResult.shape.cards.max(30).default([]),
  /** where it was met, e.g. "Note: Kafka rebalance notes" */
  source: z.string().max(300).optional(),
  /** in-app link back, e.g. "/notes/<id>" or "/projects/<id>?task=<id>" */
  sourceUrl: z.string().max(500).optional(),
});
export type RecordMistakesInput = z.infer<typeof RecordMistakesInput>;
export const RecordMistakesResult = z.object({ saved: z.number(), skipped: z.number() });
export type RecordMistakesResult = z.infer<typeof RecordMistakesResult>;

// ---- Interview Check ----
// The learner writes a technical article; a senior-engineer "interviewer" reviews it (main part)
// and its English is proofread on the side (mistakes feed /english/review).

export const CreateInterviewTopicInput = z.object({ content: z.string().max(100_000).default('') });
export type CreateInterviewTopicInput = z.infer<typeof CreateInterviewTopicInput>;
export const UpdateInterviewTopicInput = z.object({
  content: z.string().max(100_000).optional(),
  title: z.string().trim().min(1).max(255).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
});
export type UpdateInterviewTopicInput = z.infer<typeof UpdateInterviewTopicInput>;
/** Evaluate the article as sent (it is saved first, so autosave can't race the review). */
export const EvaluateInterviewInput = z.object({ content: z.string().trim().min(1).max(100_000) });
export type EvaluateInterviewInput = z.infer<typeof EvaluateInterviewInput>;

export const INTERVIEW_REVIEW_STATUSES = ['PENDING', 'READY', 'FAILED'] as const;
export const InterviewReviewStatus = z.enum(INTERVIEW_REVIEW_STATUSES);
export type InterviewReviewStatus = z.infer<typeof InterviewReviewStatus>;

/** The technical review: what a senior engineer would say, scored at the Senior bar. */
export const InterviewReport = z.object({
  /** 0–100 at the Senior bar */
  score: z.number(),
  /** one interviewer-style line */
  verdict: z.string(),
  scores: z.object({ accuracy: z.number(), depth: z.number(), tradeoffs: z.number(), clarity: z.number() }),
  strengths: z.array(z.object({ quote: z.string(), point: z.string() })),
  mistakes: z.array(
    z.object({ quote: z.string(), problem: z.string(), correction: z.string(), severity: z.enum(['critical', 'minor']) }),
  ),
  gaps: z.array(z.object({ topic: z.string(), why: z.string() })),
  learn: z.array(z.object({ concept: z.string(), explanation: z.string(), apply: z.string() })),
  followUps: z.array(z.string()),
  /** vs the previous review of this topic; '' on the first one */
  progress: z.string(),
});
export type InterviewReport = z.infer<typeof InterviewReport>;

export const InterviewEnglishChange = EnglishChange.extend({
  /** the model's call: worth a review card (a mistake the writer is likely to repeat) */
  remember: z.boolean(),
});
export type InterviewEnglishChange = z.infer<typeof InterviewEnglishChange>;
export const InterviewEnglish = z.object({ corrected: z.string(), changes: z.array(InterviewEnglishChange) });
export type InterviewEnglish = z.infer<typeof InterviewEnglish>;

export const InterviewReview = z.object({
  id: z.string(),
  topicId: z.string(),
  status: InterviewReviewStatus,
  error: z.string().nullable(),
  /** the article as it was evaluated */
  content: z.string(),
  score: z.number().nullable(),
  report: InterviewReport.nullable(),
  /** null when the English pass failed (the review still counts) */
  english: InterviewEnglish.nullable(),
  /** review cards filed from this review */
  cardsSaved: z.number(),
  createdAt: z.string(),
});
export type InterviewReview = z.infer<typeof InterviewReview>;

export const InterviewTopicSummary = z.object({
  id: z.string(),
  /** null until the first review names it */
  title: z.string().nullable(),
  tags: z.array(z.string()),
  /** first line of the article, for drafts */
  excerpt: z.string(),
  latestScore: z.number().nullable(),
  latestStatus: InterviewReviewStatus.nullable(),
  reviewCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewTopicSummary = z.infer<typeof InterviewTopicSummary>;

export const InterviewTopicDetail = z.object({
  id: z.string(),
  title: z.string().nullable(),
  tags: z.array(z.string()),
  content: z.string(),
  /** oldest first */
  reviews: z.array(InterviewReview),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type InterviewTopicDetail = z.infer<typeof InterviewTopicDetail>;

/** Chat with the interviewer about one review. Stateless: the browser sends the chat so far. */
export const InterviewChatInput = z.object({
  question: z.string().trim().min(1).max(4000),
  history: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(12_000) }))
    .max(30)
    .default([]),
});
export type InterviewChatInput = z.infer<typeof InterviewChatInput>;
export const InterviewChatResult = z.object({ answer: z.string() });
export type InterviewChatResult = z.infer<typeof InterviewChatResult>;

// ---- lesson notes ----
// Free-text notes the learner writes while studying a lesson or reviewing (/english/review);
// /english/notes lists them all, newest first.

export const LESSON_NOTE_SECTIONS = ['theory', 'vocab', 'practice', 'listening', 'review'] as const;
export const LessonNoteSection = z.enum(LESSON_NOTE_SECTIONS);
export type LessonNoteSection = z.infer<typeof LessonNoteSection>;

export const CreateLessonNoteInput = z.object({
  /** the lesson the note is about; optional for review notes (a vocab test has no lesson) */
  lessonId: z.string().min(1).max(36).optional(),
  section: LessonNoteSection.optional(),
  /** where the note was written when there is no lesson, e.g. "Kiểm tra từ vựng" */
  context: z.string().trim().min(1).max(255).optional(),
  content: z.string().trim().min(1).max(20_000),
});
export type CreateLessonNoteInput = z.infer<typeof CreateLessonNoteInput>;
export const UpdateLessonNoteInput = z.object({ content: z.string().trim().min(1).max(20_000) });
export type UpdateLessonNoteInput = z.infer<typeof UpdateLessonNoteInput>;

export const LessonNote = z.object({
  id: z.string(),
  /** null for a review note with no lesson, or once the lesson is gone; lessonTitle keeps the name it had */
  lessonId: z.string().nullable(),
  lessonTitle: z.string(),
  level: CefrLevel.nullable(),
  section: LessonNoteSection.nullable(),
  content: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LessonNote = z.infer<typeof LessonNote>;

// ---- diary ----
