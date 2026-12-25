import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { DtAgentExams, DtAgentSignalQuery, DtAgentSignals, DtAgentStyle, DtAutoDecide, DtNoteInput, DtOrderQuery, DtPlaceOrder, DtPriceDayQuery, DtReviewQuery, DtSignalFill, DtSignalResult } from '@pkb/contracts';
import { AgentRoute } from '../../platform/auth/agent.decorator';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { OrdersService } from './orders.service';
import { AutoTradeService } from './auto-trade.service';
import { FactsService } from './facts.service';
import { JournalService } from './journal.service';
import { MarketService } from './market.service';
import { NotesService } from './notes.service';
import { ReviewsService } from './reviews.service';
import { SignalsService } from './signals.service';
import { SizeSetupService } from './size-setup.service';
import { StyleService } from './style.service';
import { WatchlistService } from './watchlist.service';

/**
 * Agent API for the Day Trader agent (studio-hq): agent token only (`Authorization: Bearer pkb_agt_…`), never the
 * login session; every call is logged in agent_call. The agent keeps no data of its own: its watchlist, journal (the
 * signals with their analysis and results) and notebook are read here.
 * read: watchlist, notebook, signals, orders, size setup, daily swings · write: signals, their results, lessons into the notebook ·
 * trade: decide on the coins switched to auto trade, place and close real orders (the agent's size is held to the default size of the setup; on the page any size goes).
 */
@Controller('agent/daytrading')
export class DaytradingAgentController {
  constructor(
    private readonly signals: SignalsService,
    private readonly orders: OrdersService,
    private readonly sizes: SizeSetupService,
    private readonly watchlist: WatchlistService,
    private readonly notes: NotesService,
    private readonly market: MarketService,
    private readonly reviews: ReviewsService,
    private readonly facts: FactsService,
    private readonly auto: AutoTradeService,
    private readonly journal: JournalService,
    private readonly style: StyleService,
  ) {}

  @Get('watchlist')
  @AgentRoute('daytrading:read')
  watch() {
    return this.watchlist.list();
  }

  /** Each coin's daily swing from the open (up to the high, down to the low, %), newest first. */
  @Get('price-days')
  @AgentRoute('daytrading:read')
  priceDays(@Query(new ZodPipe(DtPriceDayQuery)) q: DtPriceDayQuery) {
    return this.market.priceDays(q);
  }

  @Get('notes')
  @AgentRoute('daytrading:read')
  noteList() {
    return this.notes.list();
  }

  /** A lesson the agent drew from its graded signals. */
  @Post('notes')
  @AgentRoute('daytrading:write')
  lesson(@Body(new ZodPipe(DtNoteInput)) dto: DtNoteInput) {
    return this.notes.add(dto, 'lesson');
  }

  /** How the coins of the list have moved, measured on their daily candles. */
  @Get('coins/facts')
  @AgentRoute('daytrading:read')
  coinFacts() {
    return this.facts.get();
  }

  /** Past positions with the owner's rating and comment (read only: the agent never rates). */
  @Get('reviews')
  @AgentRoute('daytrading:read')
  reviewList(@Query(new ZodPipe(DtReviewQuery)) q: DtReviewQuery) {
    return this.reviews.list(q);
  }

  /** The owner's own buys with why, what became of them and the rating; and the coins passed on. Read only. */
  @Get('journal')
  @AgentRoute('daytrading:read')
  cases() {
    return this.journal.cases();
  }

  /** The owner's rules as learned so far, with what the owner said about them, and the tests taken. */
  @Get('style')
  @AgentRoute('daytrading:read')
  styleGet() {
    return this.style.get();
  }

  /** What the agent learned: replaces its own drafts and open questions, never what the owner touched. */
  @Post('style')
  @AgentRoute('daytrading:write')
  @HttpCode(200)
  learned(@Body(new ZodPipe(DtAgentStyle)) dto: DtAgentStyle) {
    return this.style.learned(dto);
  }

  /** Tests on trades of the owner's it had not seen; the first test of a trade is kept. */
  @Post('exams')
  @AgentRoute('daytrading:write')
  @HttpCode(200)
  tested(@Body(new ZodPipe(DtAgentExams)) dto: DtAgentExams) {
    return this.style.tested(dto);
  }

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

  /** The setup's limit buy filled on paper (a swing setup is held for days before its result). */
  @Patch('signals/:id/fill')
  @AgentRoute('daytrading:write')
  fill(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(DtSignalFill)) dto: DtSignalFill) {
    return this.signals.fill(id, dto);
  }

  @Get('signals')
  @AgentRoute('daytrading:read')
  list(@Query(new ZodPipe(DtAgentSignalQuery)) q: DtAgentSignalQuery) {
    return this.signals.agentList(q);
  }

  @Get('orders')
  @AgentRoute('daytrading:read')
  orderList(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.orders.list(q, false);
  }

  @Get('setup')
  @AgentRoute('daytrading:read')
  setup() {
    return this.sizes.get();
  }

  /** The coins Claude trades on its own (switched on by the owner), their budgets, its orders and past decisions. */
  @Get('auto')
  @AgentRoute('daytrading:read')
  autoState() {
    return this.auto.state(true);
  }

  /** One decision on such a coin: checked against the switch, the budget and the prices, carried out, and recorded. */
  @Post('auto/decisions')
  @AgentRoute('daytrading:trade')
  @HttpCode(200)
  autoDecide(@Body(new ZodPipe(DtAutoDecide)) dto: DtAutoDecide) {
    return this.auto.decide(dto);
  }

  @Post('orders')
  @AgentRoute('daytrading:trade')
  place(@Body(new ZodPipe(DtPlaceOrder)) dto: DtPlaceOrder) {
    return this.orders.place(dto, 'agent');
  }

  @Post('orders/:id/close')
  @AgentRoute('daytrading:trade')
  @HttpCode(200)
  close(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.close(id);
  }
}
