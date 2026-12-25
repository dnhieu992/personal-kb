import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  DtAutoSet,
  DtBacktestId,
  DtCandleQuery,
  DtCoinSizeInput,
  DtGlobalSizeInput,
  DtLimitBuy,
  DtManualSignal,
  DtNoteInput,
  DtNoteUpdate,
  DtOrderQuery,
  DtPageQuery,
  DtPlaceOrder,
  DtPriceDayQuery,
  DtPricesQuery,
  DtRange,
  DtReviewInput,
  DtReviewKey,
  DtReviewQuery,
  DtSetExits,
  DtSignalQuery,
  DtSymbol,
  DtWatchAdd,
  DtWatchSet,
  type DtOverview,
} from '@pkb/contracts';
import { AgentTokenService } from '../../platform/auth/agent-token.service';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { AutoTradeService } from './auto-trade.service';
import { BacktestsService } from './backtests.service';
import { FactsService } from './facts.service';
import { MarketService } from './market.service';
import { OrdersService } from './orders.service';
import { NotesService } from './notes.service';
import { ReviewsService } from './reviews.service';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';
import { WatchlistService } from './watchlist.service';

/** Finance → Day Trading, for the page (login session). The agent has its own routes (DaytradingAgentController). */
@Controller('daytrading')
export class DaytradingController {
  constructor(
    private readonly signals: SignalsService,
    private readonly orders: OrdersService,
    private readonly sizes: SizeSetupService,
    private readonly agents: AgentTokenService,
    private readonly watchlist: WatchlistService,
    private readonly notes: NotesService,
    private readonly market: MarketService,
    private readonly reviews: ReviewsService,
    private readonly facts: FactsService,
    private readonly auto: AutoTradeService,
    private readonly backtests: BacktestsService,
  ) {}

  @Get('overview')
  async overview(): Promise<DtOverview> {
    return { latestRun: await this.signals.latestRun(), agentSeenAt: await this.agents.lastSeen(), exchangeConfigured: this.orders.configured };
  }

  // ---- signals ----

  @Get('signals')
  signalList(@Query(new ZodPipe(DtSignalQuery)) q: DtSignalQuery) {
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

  @Get('orders/summary')
  orderSummary(@Query(new ZodPipe(DtRange)) r: DtRange) {
    return this.orders.summary(r);
  }

  /** DCA runs: each coin's buys from the first while not held until all are sold (Order history → Positions). */
  @Get('orders/positions')
  orderPositions(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.positions(q);
  }

  /** Limit buys waiting that no signal shows (placed from Setup, or by hand on the exchange). */
  @Get('orders/waiting')
  orderWaiting() {
    return this.orders.waiting();
  }

  @Get('orders')
  orderList(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.list(q);
  }

  @Post('orders')
  place(@Body(new ZodPipe(DtPlaceOrder)) dto: DtPlaceOrder) {
    return this.orders.place(dto);
  }

  /** A limit buy placed by hand from Setup, without a signal. */
  @Post('orders/limit')
  limitBuy(@Body(new ZodPipe(DtLimitBuy)) dto: DtLimitBuy) {
    return this.orders.limitBuy(dto);
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.close(id);
  }

  @Post('orders/:id/exits')
  @HttpCode(200)
  setExits(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtSetExits)) dto: DtSetExits) {
    return this.orders.setExits(id, dto);
  }

  /** 24h / 7d / 30d moves of the coins of the list (Setup). */
  @Get('coins/stats')
  coinStats() {
    return this.market.stats();
  }

  /** How the coins of the list have moved: falls, recoveries, daily range, link with BTC (measured weekly). */
  @Get('coins/facts')
  coinFacts() {
    return this.facts.get();
  }

  /** Each coin's daily swing from the open (up to the high, down to the low), newest first. */
  @Get('price-days')
  priceDays(@Query(new ZodPipe(DtPriceDayQuery)) q: DtPriceDayQuery) {
    return this.market.priceDays(q);
  }

  /** A coin's chart: its last candles in one timeframe, the open one too. */
  @Get('candles')
  candles(@Query(new ZodPipe(DtCandleQuery)) q: DtCandleQuery) {
    return this.market.candles(q);
  }

  @Get('prices')
  prices(@Query(new ZodPipe(DtPricesQuery)) q: DtPricesQuery) {
    return this.orders.prices(q.symbols);
  }

  @Get('exchange')
  exchange() {
    return this.orders.status();
  }

  // ---- review (your judgement of past positions) ----

  @Get('reviews')
  reviewList(@Query(new ZodPipe(DtReviewQuery)) q: DtReviewQuery) {
    return this.reviews.list(q);
  }

  /** Reads the exchange's orders from before the app followed them, for Review only. */
  @Post('reviews/import')
  @HttpCode(200)
  reviewImport() {
    return this.reviews.importPast();
  }

  /** `key`: the order id of any buy of the position. */
  @Put('reviews/:key')
  review(@Param('key', new ZodPipe(DtReviewKey)) key: string, @Body(new ZodPipe(DtReviewInput)) dto: DtReviewInput) {
    return this.reviews.save(key, dto);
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

  // ---- watchlist (what the agent analyses) ----

  @Get('watchlist')
  watch() {
    return this.watchlist.list();
  }

  @Post('watchlist')
  watchAdd(@Body(new ZodPipe(DtWatchAdd)) dto: DtWatchAdd) {
    return this.watchlist.add(dto.symbol);
  }

  @Patch('watchlist/:symbol')
  watchSet(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string, @Body(new ZodPipe(DtWatchSet)) dto: DtWatchSet) {
    return this.watchlist.set(symbol, dto);
  }

  @Delete('watchlist/:symbol')
  async watchRemove(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string) {
    // Claude's waiting buys go with the coin
    await this.auto.offIfOn(symbol);
    return this.watchlist.remove(symbol);
  }

  // ---- auto trade (Claude on its own, on the coins switched on) ----

  @Get('auto')
  autoState() {
    return this.auto.state();
  }

  @Put('watchlist/:symbol/auto')
  autoSet(@Param('symbol', new ZodPipe(DtSymbol)) symbol: string, @Body(new ZodPipe(DtAutoSet)) dto: DtAutoSet) {
    return this.auto.set(symbol, dto);
  }

  /** Switches every coin off. */
  @Post('auto/stop')
  @HttpCode(200)
  autoStop() {
    return this.auto.stopAll();
  }

  // ---- backtests (dry runs the agent made on the past) ----

  @Get('backtests')
  backtestList() {
    return this.backtests.list();
  }

  @Get('backtests/:id')
  backtest(@Param('id', new ZodPipe(DtBacktestId)) id: string) {
    return this.backtests.get(id);
  }

  // ---- notebook (the agent reads it before analysing) ----

  @Get('notes')
  noteList() {
    return this.notes.list();
  }

  @Post('notes')
  noteAdd(@Body(new ZodPipe(DtNoteInput)) dto: DtNoteInput) {
    return this.notes.add(dto, 'you');
  }

  @Patch('notes/:id')
  noteUpdate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtNoteUpdate)) dto: DtNoteUpdate) {
    return this.notes.update(id, dto.text);
  }

  @Delete('notes/:id')
  @HttpCode(204)
  noteRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.notes.remove(id);
  }
}
