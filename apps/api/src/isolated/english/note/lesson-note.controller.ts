import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CreateLessonNoteInput, UpdateLessonNoteInput } from '@pkb/contracts';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { LessonNoteService } from './lesson-note.service';

@Controller('english/notes')
export class LessonNoteController {
  constructor(private readonly service: LessonNoteService) {}

  /** All notes, newest first; `?lessonId=` narrows to one lesson, `?section=review` to review notes. */
  @Get()
  list(@Query('lessonId') lessonId?: string, @Query('section') section?: string) {
    return this.service.list({ lessonId: lessonId || undefined, section: section || undefined });
  }

  @Post()
  create(@Body(new ZodPipe(CreateLessonNoteInput)) dto: CreateLessonNoteInput) {
    return this.service.create(dto);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body(new ZodPipe(UpdateLessonNoteInput)) dto: UpdateLessonNoteInput) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }
}
