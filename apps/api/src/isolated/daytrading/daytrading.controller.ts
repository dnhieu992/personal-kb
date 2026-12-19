import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { DtBacktestInput, DtMemoryInput, DtPlanImport, DtSettingsInput, DtSymbol, DtWatchlistInput, DtWatchlistToggle } from '@pkb/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { DaytradingRunner } from './daytrading.runner';
import { DaytradingService } from './daytrading.service';

/** Finance → Day Trading (dry run: plans and their grades, never an order). */
@Controller('daytrading')
export class DaytradingController {
  constructor(
    private readonly service: DaytradingService,
    private readonly runner: DaytradingRunner,
  ) {}

  @Get('overview')
  overview() {
    return this.service.overview();
  }

  // ---- watchlist ----

  @Get('watchlist')
  watchlist() {
    return this.service.watchlist();
  }

  @Post('watchlist')
  add(@Body(new ZodPipe(DtWatchlistInput)) dto: DtWatchlistInput) {
    return this.service.addSymbol(dto.symbol);
  }

  @Patch('watchlist/:symbol')
  toggle(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string, @Body(new ZodPipe(DtWatchlistToggle)) dto: DtWatchlistToggle) {
    return this.service.toggleSymbol(symbol, dto.enabled);
  }

  @Delete('watchlist/:symbol')
  @HttpCode(204)
  remove(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string) {
    return this.service.removeSymbol(symbol);
  }

  // ---- runs ----

  @Post('runs')
  run() {
    return this.runner.startAnalysis();
  }

  /** Store a plan Claude made outside the server (same checks as an API-made plan). */
  @Post('runs/import')
  importPlan(@Body(new ZodPipe(DtPlanImport)) dto: DtPlanImport) {
    return this.runner.importPlan(dto);
  }

  @Get('runs')
  runs(@Query('limit') limit?: string) {
    return this.service.listRuns(limit ? Number(limit) || 30 : 30);
  }

  @Get('runs/:id/plans')
  plans(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.runPlans(id);
  }

  @Get('journal')
  journal() {
    return this.service.journal();
  }

  // ---- backtests and proposals ----

  @Get('backtests')
  backtests() {
    return this.service.listBacktests();
  }

  @Post('backtests')
  backtest(@Body(new ZodPipe(DtBacktestInput)) dto: DtBacktestInput) {
    return this.runner.startBacktest(dto.days);
  }

  @Post('lessons')
  lessons() {
    return this.runner.startLessons();
  }

  @Get('proposals')
  proposals() {
    return this.service.listProposals();
  }

  @Post('proposals/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.approve(id);
  }

  @Post('proposals/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.reject(id);
  }

  @Get('params')
  params() {
    return this.service.paramsVersions();
  }

  @Post('params/:version/restore')
  restore(@Param('version', ParseIntPipe) version: number) {
    return this.service.restoreVersion(version);
  }

  // ---- memory and settings ----

  @Get('memory')
  memory() {
    return this.service.memory();
  }

  @Put('memory')
  saveMemory(@Body(new ZodPipe(DtMemoryInput)) dto: DtMemoryInput) {
    return this.service.saveMemory(dto.body);
  }

  @Put('settings')
  settings(@Body(new ZodPipe(DtSettingsInput)) dto: DtSettingsInput) {
    return this.service.saveSettings(dto);
  }
}
