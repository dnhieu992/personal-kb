import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { DtCoinSizeInput, DtGlobalSizeInput, DtManualSignal, DtOrderQuery, DtPageQuery, DtPlaceOrder, DtSymbol, type DtOverview } from '@pkb/contracts';
import { AgentTokenService } from '../../platform/auth/agent-token.service';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { OrdersService } from './orders.service';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';

/** Finance → Day Trading, for the page (login session). The agent has its own routes (DaytradingAgentController). */
@Controller('daytrading')
export class DaytradingController {
  constructor(
    private readonly signals: SignalsService,
    private readonly orders: OrdersService,
    private readonly sizes: SizeSetupService,
    private readonly agents: AgentTokenService,
  ) {}

  @Get('overview')
  async overview(): Promise<DtOverview> {
    return { latestRun: await this.signals.latestRun(), agentSeenAt: await this.agents.lastSeen(), exchangeConfigured: this.orders.configured };
  }

  // ---- signals ----

  @Get('signals')
  signalList(@Query(new ZodPipe(DtPageQuery)) q: DtPageQuery) {
    return this.signals.list(q);
  }

  @Get('signals/:id')
  signal(@Param('id', ParseUUIDPipe) id: string) {
    return this.signals.detail(id);
  }

  @Post('signals')
  manual(@Body(new ZodPipe(DtManualSignal)) dto: DtManualSignal) {
    return this.signals.manual(dto);
  }

  // ---- orders ----

  @Get('orders')
  orderList(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.list(q);
  }

  @Post('orders')
  place(@Body(new ZodPipe(DtPlaceOrder)) dto: DtPlaceOrder) {
    return this.orders.place(dto);
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.close(id);
  }

  @Get('exchange')
  exchange() {
    return this.orders.status();
  }

  // ---- size setup ----

  @Get('setup')
  setup() {
    return this.sizes.get();
  }

  @Put('setup')
  putGlobal(@Body(new ZodPipe(DtGlobalSizeInput)) dto: DtGlobalSizeInput) {
    return this.sizes.putGlobal(dto);
  }

  @Put('setup/:symbol')
  putCoin(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string, @Body(new ZodPipe(DtCoinSizeInput)) dto: DtCoinSizeInput) {
    return this.sizes.putCoin(symbol, dto.row);
  }

  @Delete('setup/:symbol')
  removeCoin(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string) {
    return this.sizes.removeCoin(symbol);
  }
}
