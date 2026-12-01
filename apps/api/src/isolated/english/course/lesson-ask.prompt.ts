import type { AskLessonInput } from '@pkb/contracts';
import type { Exercise, UsefulPhrase, VocabItem } from './course.types';

/** The lesson fields the tutor reads (a CourseLesson row fits). */
export interface LessonForAsk {
  title: string;
  level: string;
  grammar: string;
  vocabTheme: string;
  objective: string;
  theory: string | null;
  vocab: VocabItem[] | null;
  phrases: UsefulPhrase[] | null;
  exercises: Exercise[] | null;
}

/** Keep the prompt bounded: the theory is the part the learner asks about most. */
const MAX_THEORY = 12_000;

/** One exercise as plain text for the tutor (it sees the answer; the learner may not yet). */
export function describeExercise(ex: Exercise, n: number): string {
  const lines = [`Exercise ${n} (type: ${ex.type})`];
  if (ex.passage) lines.push(`Passage: ${ex.passage}`);
  if (ex.prompt) lines.push(`Prompt: ${ex.prompt}`);
  if (ex.options?.length) lines.push(`Options: ${ex.options.join(' | ')}`);
  if (ex.pairs?.length) lines.push(`Pairs: ${ex.pairs.map((p) => `${p.left} = ${p.right}`).join('; ')}`);
  if (ex.answer?.length) lines.push(`Correct answer(s): ${ex.answer.join(' | ')}`);
  if (ex.explanation) lines.push(`Explanation: ${ex.explanation}`);
  return lines.join('\n');
}

/** Builds the tutor's context: the lesson, and the exercise being asked about. */
export function lessonContext(lesson: LessonForAsk, input: Pick<AskLessonInput, 'section' | 'exerciseIndex' | 'userAnswer'>): string {
  const parts = [
    `Lesson: ${lesson.title} (CEFR ${lesson.level})`,
    `Grammar point: ${lesson.grammar}`,
    `Vocabulary theme: ${lesson.vocabTheme}`,
    `Objective: ${lesson.objective}`,
  ];
  if (lesson.theory) {
    const t = lesson.theory.length > MAX_THEORY ? `${lesson.theory.slice(0, MAX_THEORY)}\n…` : lesson.theory;
    parts.push(`--- Theory (Markdown) ---\n${t}`);
  }
  if (lesson.vocab?.length) {
    parts.push(`--- Vocabulary ---\n${lesson.vocab.map((v) => `${v.word} (${v.pos}): ${v.meaning} — e.g. "${v.example}"`).join('\n')}`);
  }
  if (lesson.phrases?.length) {
    parts.push(`--- Useful phrases ---\n${lesson.phrases.map((p) => `${p.en} — ${p.vi}`).join('\n')}`);
  }
  if (input.section) parts.push(`The learner is on the "${input.section}" tab.`);
  const ex = input.exerciseIndex !== undefined ? lesson.exercises?.[input.exerciseIndex] : undefined;
  if (ex) {
    parts.push(`--- The exercise the learner is asking about ---\n${describeExercise(ex, input.exerciseIndex! + 1)}`);
    parts.push(input.userAnswer ? `The learner answered: ${input.userAnswer}` : 'The learner has not answered it yet.');
  }
  return parts.join('\n\n');
}
