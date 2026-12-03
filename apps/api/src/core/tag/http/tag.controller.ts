import { Controller, Get } from '@nestjs/common';
import { TagService } from '../application/tag.service';

@Controller('tags')
export class TagController {
  constructor(private readonly tags: TagService) {}

  /** All tag names (notes + tasks), for tag-input suggestions. */
  @Get('names')
  names() {
    return this.tags.names();
  }
}
