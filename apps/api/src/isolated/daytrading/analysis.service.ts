import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtAnalysis, DtAnalysisInput, DtPageQuery, Page } from '@pkb/contracts';
import { LessThan, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { DtAnalysisEntity } from './dt-analysis.entity';
import { page } from './paging';

/** Your own analyses: written, changed and deleted by you on the page; nothing else touches them. */
@Injectable()
export class AnalysisService {
  constructor(@InjectRepository(DtAnalysisEntity) private readonly rows: Repository<DtAnalysisEntity>) {}

  async list(q: DtPageQuery): Promise<Page<DtAnalysis>> {
    const rows = await this.rows.find({ where: q.cursor ? { id: LessThan(q.cursor) } : {}, order: { id: 'DESC' }, take: q.limit + 1 });
    return page(rows, q.limit, toAnalysis);
  }

  async add(dto: DtAnalysisInput): Promise<DtAnalysis> {
    const now = new Date();
    const row: DtAnalysisEntity = { id: newId(), text: dto.text, images: dto.images, createdAt: now, updatedAt: now };
    await this.rows.insert(row);
    return toAnalysis(row);
  }

  async update(id: string, dto: DtAnalysisInput): Promise<DtAnalysis> {
    const row = await this.rows.findOneBy({ id });
    if (!row) throw new NotFoundException('Analysis not found.');
    const next: DtAnalysisEntity = { ...row, text: dto.text, images: dto.images, updatedAt: new Date() };
    await this.rows.save(next);
    return toAnalysis(next);
  }

  async remove(id: string): Promise<void> {
    if (!(await this.rows.delete({ id })).affected) throw new NotFoundException('Analysis not found.');
  }
}

const toAnalysis = (r: DtAnalysisEntity): DtAnalysis => ({
  id: r.id,
  text: r.text,
  images: r.images,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});
