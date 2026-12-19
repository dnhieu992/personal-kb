import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { DtAgentSignals, DtOrderQuery, DtPageQuery, DtPlaceOrder, DtSignalResult } from '@pkb/contracts';
import { AgentRoute } from '../../platform/auth/agent.decorator';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { OrdersService } from './orders.service';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';

/**
 * Agent API for the Day Trader agent (studio-hq): agent token only (`Authorization: Bearer pkb_agt_…`), never the
 * login session; every call is logged in agent_call. read: signals, orders, size setup · write: signals and their
 * results · trade: place and close real orders (within the same size caps as the page).
 */
@Controller('agent/daytrading')
export class DaytradingAgentController {
  constructor(
    private readonly signals: SignalsService,
    private readonly orders: OrdersService,
    private readonly sizes: SizeSetupService,
  ) {}

  @Post('signals')
  @AgentRoute('daytrading:write')
  submit(@Body(new ZodPipe(DtAgentSignals)) dto: DtAgentSignals) {
    return this.signals.submit(dto);
  }

  @Patch('signals/:id')
  @AgentRoute('daytrading:write')
  result(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtSignalResult)) dto: DtSignalResult) {
    return this.signals.result(id, dto);
  }

  @Get('signals')
  @AgentRoute('daytrading:read')
  list(@Query(new ZodPipe(DtPageQuery)) q: DtPageQuery) {
    return this.signals.list(q);
  }

  @Get('orders')
  @AgentRoute('daytrading:read')
  orderList(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.list(q);
  }

  @Get('setup')
  @AgentRoute('daytrading:read')
  setup() {
    return this.sizes.get();
  }

  @Post('orders')
  @AgentRoute('daytrading:trade')
  place(@Body(new ZodPipe(DtPlaceOrder)) dto: DtPlaceOrder) {
    return this.orders.place(dto);
  }

  @Post('orders/:id/close')
  @AgentRoute('daytrading:trade')
  @HttpCode(200)
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.close(id);
  }
}
