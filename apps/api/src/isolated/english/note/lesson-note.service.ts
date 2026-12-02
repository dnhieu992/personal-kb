import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { CefrLevel, CreateLessonNoteInput, LessonNote, LessonNoteSection, UpdateLessonNoteInput } from '@pkb/contracts';
import { FindOptionsWhere, Repository } from 'typeorm';
import { newId } from '../../../platform/database/ids';
import { CourseLesson } from '../course/entities/course-lesson.entity';
import { LessonNoteEntity } from './lesson-note.entity';

/** Notes written on lessons and while reviewing; listed newest first (an activity log at /english/notes). */
@Injectable()
export class LessonNoteService {
  constructor(
    @InjectRepository(LessonNoteEntity) private readonly notes: Repository<LessonNoteEntity>,
    @InjectRepository(CourseLesson) private readonly lessons: Repository<CourseLesson>,
  ) {}

  async list(filter: { lessonId?: string; section?: string } = {}): Promise<LessonNote[]> {
    const where: FindOptionsWhere<LessonNoteEntity> = {};
    if (filter.lessonId) where.lessonId = filter.lessonId;
    if (filter.section) where.section = filter.section;
    const rows = await this.notes.find({
      where,
      // UUID v7 ids are time-ordered: the tie-break for notes saved in the same millisecond
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return rows.map(toDto);
  }

  async create(dto: CreateLessonNoteInput): Promise<LessonNote> {
    const lesson = dto.lessonId
      ? await this.lessons.findOne({ where: { id: dto.lessonId }, select: { id: true, title: true, level: true } })
      : null;
    if (dto.lessonId && !lesson) throw new NotFoundException('Lesson not found');
    if (!lesson && !dto.context) throw new BadRequestException('A note needs a lessonId or a context');
    const row = await this.notes.save(
      this.notes.create({
        id: newId(),
        lessonId: lesson?.id ?? null,
        lessonTitle: lesson?.title ?? dto.context!,
        level: lesson?.level ?? null,
        section: dto.section ?? null,
        content: dto.content,
      }),
    );
    return toDto(row);
  }

  async update(id: string, dto: UpdateLessonNoteInput): Promise<LessonNote> {
    const row = await this.find(id);
    row.content = dto.content;
    return toDto(await this.notes.save(row));
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    await this.find(id);
    await this.notes.delete({ id });
    return { deleted: true };
  }

  private async find(id: string): Promise<LessonNoteEntity> {
    const row = await this.notes.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Note not found');
    return row;
  }
}

function toDto(r: LessonNoteEntity): LessonNote {
  return {
    id: r.id,
    lessonId: r.lessonId,
    lessonTitle: r.lessonTitle,
    level: (r.level as CefrLevel | null) ?? null,
    section: (r.section as LessonNoteSection | null) ?? null,
    content: r.content,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
