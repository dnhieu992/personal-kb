import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  DtAnalysisInput,
  DtAutoSet,
  DtCandleQuery,
  DtCloseOrder,
  DtCoinSizeInput,
  DtGlobalSizeInput,
  DtJournalInput,
  DtLimitBuy,
  DtManualSignal,
  DtNoteInput,
  DtNoteUpdate,
  DtOrderNoteInput,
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
  DtSkipInput,
  DtStyleInput,
  DtStylePatch,
  DtSymbol,
  DtWatchAdd,
  DtWatchSet,
  type DtOverview,
} from '@pkb/contracts';
import { AgentTokenService } from '../../platform/auth/agent-token.service';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { AnalysisService } from './analysis.service';
import { AutoTradeService } from './auto-trade.service';
import { FactsService } from './facts.service';
import { JournalService } from './journal.service';
import { MarketService } from './market.service';
import { OrdersService } from './orders.service';
import { NotesService } from './notes.service';
import { ReviewsService } from './reviews.service';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';
import { StyleService } from './style.service';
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
    private readonly journal: JournalService,
    private readonly style: StyleService,
    private readonly analyses: AnalysisService,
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

  /** Limit buys waiting to fill, wherever they were placed (shown and cancelled in Setup). */
  @Get('orders/waiting')
  orderWaiting() {
    return this.orders.waiting();
  }

  @Get('orders')
  orderList(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.list(q);
  }

  @Post('orders')
  async place(@Body(new ZodPipe(DtPlaceOrder)) dto: DtPlaceOrder) {
    const o = await this.orders.place(dto);
    await this.journal.bought(o, dto.reason);
    return o;
  }

  /** A limit buy placed by hand from Setup, without a signal. */
  @Post('orders/limit')
  async limitBuy(@Body(new ZodPipe(DtLimitBuy)) dto: DtLimitBuy) {
    const o = await this.orders.limitBuy(dto);
    await this.journal.bought(o, dto.reason, dto.timeframe);
    return o;
  }

  @Post('orders/:id/close')
  @HttpCode(200)
  async close(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtCloseOrder)) dto: DtCloseOrder) {
    const o = await this.orders.close(id);
    if (o.closeReason === 'manual') await this.journal.sold(o, dto.reason);
    return o;
  }

  @Post('orders/:id/exits')
  @HttpCode(200)
  async setExits(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtSetExits)) dto: DtSetExits) {
    const before = await this.orders.one(id);
    const o = await this.orders.setExits(id, dto);
    await this.journal.exitsMoved(before, o, dto.reason);
    return o;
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

  // ---- journal (why you traded) ----

  /** The reason of a buy or a sale, ours or the exchange's, written afterwards. */
  @Put('journal/orders/:orderId')
  noteOrder(@Param('orderId', new ZodPipe(DtReviewKey)) orderId: string, @Body(new ZodPipe(DtOrderNoteInput)) dto: DtOrderNoteInput) {
    return this.journal.noteOrder(orderId, dto);
  }

  @Get('journal/skips')
  skips() {
    return this.journal.skips();
  }

  @Post('journal/skips')
  skip(@Body(new ZodPipe(DtSkipInput)) dto: DtSkipInput) {
    return this.journal.skip(dto);
  }

  @Delete('journal/skips/:id')
  @HttpCode(204)
  removeSkip(@Param('id', ParseUUIDPipe) id: string) {
    return this.journal.removeSkip(id);
  }

  @Put('journal/:id')
  note(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtJournalInput)) dto: DtJournalInput) {
    return this.journal.note(id, dto.reason);
  }

  // ---- your style (what the agent learned from the journal) ----

  @Get('style')
  styleGet() {
    return this.style.get();
  }

  @Post('style')
  styleAdd(@Body(new ZodPipe(DtStyleInput)) dto: DtStyleInput) {
    return this.style.add(dto);
  }

  @Patch('style/:id')
  stylePatch(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtStylePatch)) dto: DtStylePatch) {
    return this.style.patch(id, dto);
  }

  @Delete('style/:id')
  styleRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.style.remove(id);
  }

  // ---- your analyses (Analyze tab) ----

  @Get('analyses')
  analysisList(@Query(new ZodPipe(DtPageQuery)) q: DtPageQuery) {
    return this.analyses.list(q);
  }

  @Post('analyses')
  analysisAdd(@Body(new ZodPipe(DtAnalysisInput)) dto: DtAnalysisInput) {
    return this.analyses.add(dto);
  }

  @Put('analyses/:id')
  analysisUpdate(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtAnalysisInput)) dto: DtAnalysisInput) {
    return this.analyses.update(id, dto);
  }

  @Delete('analyses/:id')
  @HttpCode(204)
  analysisRemove(@Param('id', ParseUUIDPipe) id: string) {
    return this.analyses.remove(id);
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
