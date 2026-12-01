import { describe, expect, it } from 'vitest';
import { describeExercise, lessonContext, type LessonForAsk } from './lesson-ask.prompt';

const lesson: LessonForAsk = {
  title: 'Talking about finished work',
  level: 'B1',
  grammar: 'Present perfect',
  vocabTheme: 'Deployments',
  objective: 'Report what you have done',
  theory: 'Use **have + V3**.',
  vocab: [{ word: 'deploy', ipa: '/dɪˈplɔɪ/', pos: 'verb', meaning: 'triển khai', example: 'We deployed it.' }],
  phrases: [{ en: "I've just pushed the fix.", vi: 'Tôi vừa đẩy bản sửa.' }],
  exercises: [
    { type: 'mcq', prompt: 'I ___ the fix.', options: ['have pushed', 'pushed'], answer: ['have pushed'], pairs: [], explanation: 'Result now.' },
  ],
};

describe('lessonContext', () => {
  it('includes the lesson, theory, vocab and phrases', () => {
    const c = lessonContext(lesson, {});
    expect(c).toContain('Present perfect');
    expect(c).toContain('have + V3');
    expect(c).toContain('deploy (verb): triển khai');
    expect(c).toContain("I've just pushed the fix.");
    expect(c).not.toContain('exercise the learner is asking about');
  });

  it('adds the asked exercise and the learner answer', () => {
    const c = lessonContext(lesson, { section: 'practice', exerciseIndex: 0, userAnswer: 'pushed' });
    expect(c).toContain('Exercise 1 (type: mcq)');
    expect(c).toContain('Correct answer(s): have pushed');
    expect(c).toContain('The learner answered: pushed');
  });

  it('ignores an exercise index out of range', () => {
    expect(lessonContext(lesson, { exerciseIndex: 9 })).not.toContain('Exercise 10');
  });

  it('truncates a very long theory', () => {
    const c = lessonContext({ ...lesson, theory: 'x'.repeat(20_000) }, {});
    expect(c.length).toBeLessThan(14_000);
  });
});

describe('describeExercise', () => {
  it('lists pairs for a match exercise', () => {
    const d = describeExercise({ type: 'match', prompt: '', options: [], answer: [], pairs: [{ left: 'a', right: 'b' }], explanation: '' }, 2);
    expect(d).toContain('Pairs: a = b');
  });
});
