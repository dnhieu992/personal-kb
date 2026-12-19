import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtNote, DtNoteInput, DtNoteSource } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { toNote } from './dt-mappers';
import { DtNoteEntity } from './dt-note.entity';

/** The agent's notebook: your notes (page) and its lessons (Agent API). The agent reads every note before it analyses. */
@Injectable()
export class NotesService {
  constructor(@InjectRepository(DtNoteEntity) private readonly rows: Repository<DtNoteEntity>) {}

  async list(): Promise<DtNote[]> {
    return (await this.rows.find({ order: { id: 'ASC' } })).map(toNote);
  }

  async add(dto: DtNoteInput, source: DtNoteSource): Promise<DtNote> {
    const now = new Date();
    const row: DtNoteEntity = { id: newId(), text: dto.text, evidence: dto.evidence, source, createdAt: now, updatedAt: now };
    await this.rows.insert(row);
    return toNote(row);
  }

  async update(id: string, text: string): Promise<DtNote> {
    const row = await this.rows.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Note not found.');
    const next = { ...row, text, updatedAt: new Date() };
    await this.rows.save(next);
    return toNote(next);
  }

  async remove(id: string): Promise<void> {
    const r = await this.rows.delete({ id });
    if (!r.affected) throw new NotFoundException('Note not found.');
  }
}
