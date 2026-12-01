import { ConflictException, Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  CreateInterviewTopicInput,
  InterviewChatInput,
  InterviewEnglish,
  InterviewReview,
  InterviewTopicDetail,
  InterviewTopicSummary,
  UpdateInterviewTopicInput,
} from '@pkb/contracts';
import { In, Repository } from 'typeorm';
import { AiGateway } from '../../../platform/ai/ai.gateway';
import { newId } from '../../../platform/database/ids';
import { CardService } from '../card/card.service';
import { applyChanges, protect } from '../check/check.service';
import { InterviewReviewEntity } from './interview-review.entity';
import { InterviewTopicEntity } from './interview-topic.entity';
import {
  chatSystem,
  chatUser,
  ENGLISH_SCHEMA,
  ENGLISH_SYSTEM,
  excerpt,
  newMistakes,
  normalizeReview,
  REPORT_SCHEMA,
  TECHNICAL_SYSTEM,
  technicalUser,
  type TechnicalReview,
} from './interview.prompt';

/** Judging technical accuracy at the Senior bar: the strongest model, thinking on. */
const REVIEW_MODEL = 'claude-opus-5-5';
/** The interviewer chat argues technical points too. */
const CHAT_MODEL = 'claude-opus-5-5';
/** English is the side dish: the same mid-size model as Check English. */
const ENGLISH_MODEL = 'claude-sonnet-5-5';

/**
 * Interview Check: the user writes a technical article; a senior-engineer reviewer scores it and
 * an English pass proofreads it (mistakes worth remembering become review cards). An evaluation
 * runs in the background — the row is PENDING until both passes settle; the web polls it.
 */
@Injectable()
export class InterviewService implements OnModuleInit {
  private readonly logger = new Logger('Interview');

  constructor(
    @InjectRepository(InterviewTopicEntity) private readonly topics: Repository<InterviewTopicEntity>,
    @InjectRepository(InterviewReviewEntity) private readonly reviews: Repository<InterviewReviewEntity>,
    private readonly cards: CardService,
    private readonly ai: AiGateway,
  ) {}

  /** A review still PENDING at boot was cut off by a restart: it will never finish. */
  async onModuleInit() {
    try {
      await this.reviews.update({ status: 'PENDING' }, { status: 'FAILED', error: 'Server restarted during the review — evaluate again.' });
    } catch (e) {
      this.logger.warn(`could not clear stale reviews: ${e.message}`);
    }
  }

  // ---------- topics ----------

  async list(): Promise<InterviewTopicSummary[]> {
    const topics = await this.topics.find({ order: { updatedAt: 'DESC' } });
    if (!topics.length) return [];
    const reviews = await this.reviews.find({
      where: { topicId: In(topics.map((t) => t.id)) },
      select: { id: true, topicId: true, status: true, score: true, createdAt: true },
      order: { createdAt: 'ASC' },
    });
    const by = new Map<string, InterviewReviewEntity[]>();
    for (const r of reviews) by.set(r.topicId, [...(by.get(r.topicId) ?? []), r]);
    return topics.map((t) => {
      const rs = by.get(t.id) ?? [];
      const latest = rs.at(-1);
      const scored = rs.filter((r) => r.status === 'READY').at(-1);
      return {
        id: t.id,
        title: t.title,
        tags: t.tags ?? [],
        excerpt: excerpt(t.content),
        latestScore: scored?.score ?? null,
        latestStatus: latest?.status ?? null,
        reviewCount: rs.filter((r) => r.status === 'READY').length,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      };
    });
  }

  async get(id: string): Promise<InterviewTopicDetail> {
    const t = await this.topic(id);
    const rs = await this.reviews.find({ where: { topicId: id }, order: { createdAt: 'ASC' } });
    return {
      id: t.id,
      title: t.title,
      tags: t.tags ?? [],
      content: t.content,
      reviews: rs.map(toReview),
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  }

  async create(input: CreateInterviewTopicInput): Promise<InterviewTopicDetail> {
    const id = newId();
    await this.topics.insert({ id, title: null, tags: [], content: input.content ?? '' });
    return this.get(id);
  }

  async update(id: string, input: UpdateInterviewTopicInput): Promise<InterviewTopicDetail> {
    const t = await this.topic(id);
    if (input.content !== undefined) t.content = input.content;
    if (input.title !== undefined) t.title = input.title;
    if (input.tags !== undefined) t.tags = [...new Set(input.tags.map((x) => x.toLowerCase()))];
    await this.topics.save(t);
    return this.get(id);
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    await this.topic(id);
    await this.topics.delete(id); // reviews cascade; review cards already filed stay
    return { deleted: true };
  }

  // ---------- evaluate ----------

  async evaluate(id: string, content: string): Promise<InterviewReview> {
    this.ai.assertEnabled();
    const t = await this.topic(id);
    if (await this.reviews.exist({ where: { topicId: id, status: 'PENDING' } })) {
      throw new ConflictException('A review of this topic is already running.');
    }
    t.content = content;
    await this.topics.save(t);
    const row = this.reviews.create({ id: newId(), topicId: id, status: 'PENDING', error: null, content, score: null, report: null, english: null, cardsSaved: 0 });
    await this.reviews.insert(row);
    void this.run(row.id).catch((e) => this.logger.error(`review ${row.id}: ${e.message}`));
    return toReview(row);
  }

  async review(id: string): Promise<InterviewReview> {
    const r = await this.reviews.findOneBy({ id });
    if (!r) throw new NotFoundException('Review not found');
    return toReview(r);
  }

  /** Both passes in parallel; the technical one decides READY/FAILED, English is best-effort. */
  private async run(reviewId: string): Promise<void> {
    const row = await this.reviews.findOneByOrFail({ id: reviewId });
    const earlier = await this.reviews.find({ where: { topicId: row.topicId, status: 'READY' }, order: { createdAt: 'ASC' } });
    const previous = earlier.at(-1);

    const [tech, english] = await Promise.allSettled([
      this.technical(row.content, previous?.report ? { content: previous.content, report: previous.report } : null),
      this.english(row.content),
    ]);
    if (english.status === 'rejected') this.logger.warn(`review ${reviewId}: English pass failed: ${english.reason?.message}`);

    if (tech.status === 'rejected') {
      await this.reviews.update(reviewId, {
        status: 'FAILED',
        error: String(tech.reason?.message ?? tech.reason).slice(0, 2000),
        english: english.status === 'fulfilled' ? english.value : null,
      });
      return;
    }

    const { title, tags, ...report } = tech.value;
    const topic = await this.topics.findOneBy({ id: row.topicId });
    if (!topic) return; // deleted while the review ran (its reviews went with it)
    if (!topic.title && title) topic.title = title;
    if (!topic.tags?.length && tags.length) topic.tags = tags;
    await this.topics.save(topic);

    let cardsSaved = 0;
    if (english.status === 'fulfilled') {
      const fresh = newMistakes(
        english.value.changes,
        earlier.flatMap((r) => r.english?.changes ?? []),
        earlier.map((r) => r.content),
      );
      if (fresh.length) {
        try {
          const res = await this.cards.recordMistakes({
            changes: fresh.slice(0, 50).map(({ original, replacement, kind, note }) => ({ original, replacement, kind, note })),
            cards: [],
            source: `Interview Check: ${topic.title ?? title}`.slice(0, 300),
            sourceUrl: `/english/interview/${topic.id}`,
          });
          cardsSaved = res.saved;
        } catch (e) {
          this.logger.warn(`review ${reviewId}: could not file cards: ${e.message}`);
        }
      }
    }

    await this.reviews.update(reviewId, {
      status: 'READY',
      error: null,
      score: report.score,
      report,
      english: english.status === 'fulfilled' ? english.value : null,
      cardsSaved,
    });
  }

  private async technical(content: string, previous: Parameters<typeof technicalUser>[1]): Promise<TechnicalReview> {
    const { data } = await this.ai.ask<TechnicalReview>({
      module: 'english',
      purpose: 'interview.review',
      model: REVIEW_MODEL,
      system: TECHNICAL_SYSTEM,
      user: technicalUser(content, previous),
      schema: REPORT_SCHEMA,
      effort: 'high',
      timeoutMs: 8 * 60_000,
    });
    if (!data?.verdict) throw new Error('The reviewer returned no result — please try again.');
    return normalizeReview(data);
  }

  /** Same placeholder trick as Check English: code, links and images come back byte-for-byte. */
  private async english(content: string): Promise<InterviewEnglish> {
    const { text, restore, restoreAll } = protect(content);
    const { data } = await this.ai.ask<InterviewEnglish>({
      module: 'english',
      purpose: 'interview.english',
      model: ENGLISH_MODEL,
      system: ENGLISH_SYSTEM,
      user: text,
      schema: ENGLISH_SCHEMA,
      effort: 'medium',
      timeoutMs: 5 * 60_000,
    });
    if (!data?.corrected) throw new Error('The English pass returned no result');
    const changes = (data.changes ?? [])
      .map((c) => ({ ...c, original: restore(c.original) ?? c.original, replacement: restore(c.replacement) ?? c.replacement }))
      .filter((c) => c.original && c.original !== c.replacement && content.includes(c.original));
    return { corrected: restoreAll(data.corrected) ?? applyChanges(content, changes), changes };
  }

  // ---------- chat ----------

  async chat(reviewId: string, input: InterviewChatInput): Promise<{ answer: string }> {
    this.ai.assertEnabled();
    const r = await this.reviews.findOneBy({ id: reviewId });
    if (!r) throw new NotFoundException('Review not found');
    if (r.status !== 'READY' || !r.report) throw new ConflictException('This review is not ready yet.');
    const { text } = await this.ai.ask({
      module: 'english',
      purpose: 'interview.chat',
      model: CHAT_MODEL,
      system: chatSystem(r.content, r.report),
      user: chatUser(input.history, input.question),
      effort: 'medium',
      timeoutMs: 4 * 60_000,
    });
    const answer = text.trim();
    if (!answer) throw new ServiceUnavailableException('The AI returned no answer — please try again.');
    return { answer };
  }

  private async topic(id: string): Promise<InterviewTopicEntity> {
    const t = await this.topics.findOneBy({ id });
    if (!t) throw new NotFoundException('Topic not found');
    return t;
  }
}

function toReview(r: InterviewReviewEntity): InterviewReview {
  return {
    id: r.id,
    topicId: r.topicId,
    status: r.status,
    error: r.error,
    content: r.content,
    score: r.score,
    report: r.report,
    english: r.english,
    cardsSaved: r.cardsSaved,
    createdAt: (r.createdAt ?? new Date()).toISOString(),
  };
}
