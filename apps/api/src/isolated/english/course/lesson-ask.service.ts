import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { AskLessonInput } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { AiGateway } from '../../../platform/ai/ai.gateway';
import { CourseLesson, LessonStatus } from './entities/course-lesson.entity';
import { lessonContext } from './lesson-ask.prompt';

/** A tutor answering a question in context: accurate and clear, not a long essay — a mid-size model. */
const MODEL = 'claude-sonnet-5-5';

/**
 * "Ask Agent": a tutor chat on one lesson. Stateless — the browser sends the chat so far;
 * nothing is stored. One headless Claude turn per question.
 */
@Injectable()
export class LessonAskService {
  constructor(
    @InjectRepository(CourseLesson) private readonly lessons: Repository<CourseLesson>,
    private readonly ai: AiGateway,
  ) {}

  async ask(id: string, input: AskLessonInput): Promise<{ answer: string }> {
    this.ai.assertEnabled();
    const lesson = await this.lessons.findOne({ where: { id } });
    if (!lesson) throw new NotFoundException('Lesson not found');
    if (lesson.status !== LessonStatus.READY) throw new NotFoundException('This lesson has no content yet');

    const hasAnswer = input.exerciseIndex !== undefined && !!input.userAnswer;
    const system =
      'You are a friendly English tutor in "English for IT", a course for a Vietnamese software engineer ' +
      `around CEFR ${lesson.level}. Answer the learner's questions about the lesson below: grammar, vocabulary, ` +
      'pronunciation, usage, why an answer is right or wrong, the difference between similar forms.\n' +
      'Rules:\n' +
      '- Answer in Vietnamese (the learner usually writes Vietnamese); keep English examples in English. ' +
      'If the learner writes in English, still explain in Vietnamese but you may mirror simple English.\n' +
      '- Be concise and concrete: a short explanation, then 2–3 example sentences from real IT work ' +
      '(stand-ups, PRs, Slack, tickets). Use Markdown (bold, lists, short tables when comparing).\n' +
      '- Stay on English learning. If asked something unrelated, answer briefly and steer back.\n' +
      (input.exerciseIndex !== undefined
        ? hasAnswer
          ? '- The learner already answered the exercise: you may explain the correct answer and their mistake.\n'
          : '- The learner has NOT answered the exercise yet: give hints and explain the rule, but do not reveal ' +
            'the correct answer unless they explicitly ask for it.\n'
        : '') +
      '\n=== LESSON CONTEXT ===\n' +
      lessonContext(lesson, input);

    const history = input.history
      .slice(-10)
      .map((m) => `${m.role === 'user' ? 'Learner' : 'Tutor'}: ${m.content}`)
      .join('\n\n');
    const user = history ? `Conversation so far:\n${history}\n\nLearner: ${input.question}` : input.question;

    const { text } = await this.ai.ask({
      module: 'english',
      purpose: 'course.ask',
      model: MODEL,
      system,
      user,
      timeoutMs: 2 * 60_000,
    });
    const answer = text.trim();
    if (!answer) throw new ServiceUnavailableException('The AI returned no answer — please try again.');
    return { answer };
  }
}
