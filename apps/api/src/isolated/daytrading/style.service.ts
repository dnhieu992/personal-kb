import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DT_STYLE_MIN_NOTED, type DtAgentExams, type DtAgentStyle, type DtExam, type DtStyle, type DtStyleInput, type DtStyleItem, type DtStylePatch, type DtStyleTrade } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { examScore } from './domain/style';
import { DtExamEntity } from './dt-exam.entity';
import { DtStyleEntity } from './dt-style.entity';
import { JournalService } from './journal.service';

const RECENT = 30;

const toExam = (e: DtExamEntity): DtExam => ({
  orderId: e.orderId, symbol: e.symbol, at: e.at.toISOString(), options: e.options, pick: e.pick, entry: e.entry, tp: e.tp, why: e.why, yours: e.yours, takenAt: e.takenAt.toISOString(),
});

/**
 * Your style: the rules the agent draws from your journal and the questions it has. A rule you confirmed, changed or
 * turned down, one you wrote, and a question you answered are yours: learning again replaces only what is its own.
 */
@Injectable()
export class StyleService {
  constructor(
    private readonly journal: JournalService,
    @InjectRepository(DtStyleEntity) private readonly rows: Repository<DtStyleEntity>,
    @InjectRepository(DtExamEntity) private readonly exams: Repository<DtExamEntity>,
  ) {}

  async get(): Promise<DtStyle> {
    const [rows, exams, { cases }] = await Promise.all([this.rows.find({ order: { createdAt: 'ASC', id: 'ASC' } }), this.exams.find({ order: { at: 'DESC' } }), this.journal.cases()]);
    const byId = new Map(cases.map((c): [string, DtStyleTrade] => [c.orderId, { orderId: c.orderId, symbol: c.symbol, at: c.placedAt }]));
    const trades = (ids: string[] = []) => ids.flatMap((id) => byId.get(id) ?? []);
    const s = rows.find((r) => r.kind === 'summary');
    const list = exams.map(toExam);
    return {
      summary: s ? { text: s.text, at: s.updatedAt.toISOString(), trades: s.detail.trades ?? 0 } : null,
      items: rows.flatMap((r): DtStyleItem[] =>
        r.kind === 'summary' || r.topic === ''
          ? []
          : [{ id: r.id, kind: r.kind, topic: r.topic, text: r.text, state: r.state, answer: r.answer, fits: trades(r.detail.fits), against: trades(r.detail.against), updatedAt: r.updatedAt.toISOString() }],
      ),
      // a buy that never filled has no place in the Journal to write a reason: it counts only when it came with one
      buys: { total: cases.filter((c) => c.filledAt || c.reason).length, noted: cases.filter((c) => c.reason).length, needed: DT_STYLE_MIN_NOTED },
      exams: { all: examScore(list), last30: examScore(list.slice(0, 30)), recent: list.slice(0, RECENT) },
    };
  }

  // ---- yours ----

  async add(dto: DtStyleInput): Promise<DtStyle> {
    const now = new Date();
    await this.rows.insert({ id: newId(), kind: 'rule', topic: dto.topic, text: dto.text, state: 'edited', answer: '', detail: {}, createdAt: now, updatedAt: now });
    return this.get();
  }

  async patch(id: string, dto: DtStylePatch): Promise<DtStyle> {
    const r = await this.item(id);
    if (r.kind === 'question' ? dto.answer === undefined : dto.answer !== undefined) throw new BadRequestException(r.kind === 'question' ? 'A question takes an answer.' : 'A rule takes no answer.');
    if (r.kind === 'question') Object.assign(r, { answer: dto.answer, state: 'answered' });
    else {
      if (dto.text !== undefined && dto.text !== r.text) Object.assign(r, { text: dto.text, state: 'edited' });
      if (dto.state) r.state = dto.state;
    }
    await this.rows.update({ id }, { text: r.text, state: r.state, answer: r.answer, updatedAt: new Date() });
    return this.get();
  }

  async remove(id: string): Promise<DtStyle> {
    await this.item(id);
    await this.rows.delete({ id });
    return this.get();
  }

  private async item(id: string): Promise<DtStyleEntity> {
    const r = await this.rows.findOneBy({ id });
    if (!r || r.kind === 'summary') throw new NotFoundException('Not found.');
    return r;
  }

  // ---- the agent's ----

  async learned(dto: DtAgentStyle): Promise<DtStyle> {
    const now = new Date();
    const row = (o: Partial<DtStyleEntity> & Pick<DtStyleEntity, 'kind' | 'topic' | 'text'>): DtStyleEntity => ({ id: newId(), state: 'draft', answer: '', detail: {}, createdAt: now, updatedAt: now, ...o });
    await this.rows.manager.transaction(async (m) => {
      const repo = m.getRepository(DtStyleEntity);
      await repo.delete({ state: 'draft' });
      await repo.insert([
        row({ kind: 'summary', topic: '', text: dto.summary, detail: { trades: dto.trades } }),
        ...dto.rules.map((r) => row({ kind: 'rule', topic: r.topic, text: r.text, detail: { fits: r.fits, against: r.against } })),
        ...dto.questions.map((q) => row({ kind: 'question', topic: q.topic, text: q.text, detail: { fits: q.about } })),
      ]);
    });
    return this.get();
  }

  /** The first test of a trade counts: later ones could know the answer. */
  async tested(dto: DtAgentExams): Promise<DtStyle> {
    const takenAt = new Date();
    await this.exams.createQueryBuilder().insert().orIgnore().values(dto.items.map((e) => ({ ...e, at: new Date(e.at), takenAt }))).execute();
    return this.get();
  }
}
