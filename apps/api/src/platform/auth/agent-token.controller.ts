import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { AgentTokenInput } from '@pkb/contracts';
import { ZodPipe } from '../http/zod.pipe';
import { AgentTokenService } from './agent-token.service';

/** Managing agent tokens (login session only: an agent token cannot open these). */
@Controller('agent-tokens')
export class AgentTokenController {
  constructor(private readonly tokens: AgentTokenService) {}

  @Get()
  list() {
    return this.tokens.list();
  }

  @Post()
  create(@Body(new ZodPipe(AgentTokenInput)) dto: AgentTokenInput) {
    return this.tokens.create(dto);
  }

  @Post(':id/revoke')
  revoke(@Param('id', ParseUUIDPipe) id: string) {
    return this.tokens.revoke(id);
  }

  @Get('calls')
  calls(@Query('limit') limit?: string) {
    return this.tokens.calls(limit ? Number(limit) || 100 : 100);
  }
}
