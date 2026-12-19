import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { DtAgentPlans, DtLessonInput, DtRequestDone } from '@pkb/contracts';
import { AgentRoute } from '../../platform/auth/agent.decorator';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { DaytradingService } from './daytrading.service';

/**
 * Agent API for the Day Trader agent (studio-hq): agent token only (`Authorization: Bearer pkb_agt_…`), never the
 * login session. Every call is logged in agent_call. Placing real orders (scope daytrading:trade) comes later.
 */
@Controller('agent/daytrading')
export class DaytradingAgentController {
  constructor(private readonly service: DaytradingService) {}

  @Get('context')
  @AgentRoute('daytrading:read')
  context() {
    return this.service.agentContext();
  }

  @Post('plans')
  @AgentRoute('daytrading:write')
  plans(@Body(new ZodPipe(DtAgentPlans)) dto: DtAgentPlans) {
    return this.service.submitPlans(dto);
  }

  @Post('requests/:id/claim')
  @AgentRoute('daytrading:write')
  @HttpCode(200)
  claim(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.claimRequest(id);
  }

  @Post('requests/:id/done')
  @AgentRoute('daytrading:write')
  @HttpCode(200)
  done(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtRequestDone)) dto: DtRequestDone) {
    return this.service.finishRequest(id, dto);
  }

  @Post('lessons')
  @AgentRoute('daytrading:write')
  lesson(@Body(new ZodPipe(DtLessonInput)) dto: DtLessonInput) {
    return this.service.proposeLesson(dto);
  }
}
