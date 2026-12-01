import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import {
  CreateInterviewTopicInput,
  EvaluateInterviewInput,
  InterviewChatInput,
  UpdateInterviewTopicInput,
} from '@pkb/contracts';
import { ZodPipe } from '../../../platform/http/zod.pipe';
import { InterviewService } from './interview.service';

@Controller('english/interview')
export class InterviewController {
  constructor(private readonly service: InterviewService) {}

  @Get('topics')
  list() {
    return this.service.list();
  }

  @Post('topics')
  create(@Body(new ZodPipe(CreateInterviewTopicInput)) dto: CreateInterviewTopicInput) {
    return this.service.create(dto);
  }

  @Get('topics/:id')
  get(@Param('id') id: string) {
    return this.service.get(id);
  }

  @Patch('topics/:id')
  update(@Param('id') id: string, @Body(new ZodPipe(UpdateInterviewTopicInput)) dto: UpdateInterviewTopicInput) {
    return this.service.update(id, dto);
  }

  @Delete('topics/:id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }

  /** Starts a background review; poll GET reviews/:id until it is READY or FAILED. */
  @Post('topics/:id/evaluate')
  evaluate(@Param('id') id: string, @Body(new ZodPipe(EvaluateInterviewInput)) dto: EvaluateInterviewInput) {
    return this.service.evaluate(id, dto.content);
  }

  @Get('reviews/:id')
  review(@Param('id') id: string) {
    return this.service.review(id);
  }

  @Post('reviews/:id/chat')
  chat(@Param('id') id: string, @Body(new ZodPipe(InterviewChatInput)) dto: InterviewChatInput) {
    return this.service.chat(id, dto);
  }
}
