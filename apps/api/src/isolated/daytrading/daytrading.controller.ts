import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import {
  DtMemoryInput,
  DtOrderQuery,
  DtPageQuery,
  DtRequestInput,
  DtSymbol,
  DtWatchlistInput,
  DtWatchlistToggle,
} from "@pkb/contracts";
import { AgentTokenService } from "../../platform/auth/agent-token.service";
import { ZodPipe } from "../../platform/http/zod.pipe";
import { DaytradingHistoryService } from "./daytrading-history.service";
import { DaytradingService } from "./daytrading.service";

/** Finance → Day Trading, for the page (login session). The agent has its own routes (DaytradingAgentController). */
@Controller("daytrading")
export class DaytradingController {
  constructor(
    private readonly service: DaytradingService,
    private readonly agents: AgentTokenService,
    private readonly history: DaytradingHistoryService,
  ) {}

  @Get("overview")
  async overview() {
    return this.service.overview(await this.agents.lastSeen());
  }

  // ---- watchlist ----

  @Get("watchlist")
  watchlist() {
    return this.service.watchlist();
  }

  @Post("watchlist")
  add(@Body(new ZodPipe(DtWatchlistInput)) dto: DtWatchlistInput) {
    return this.service.addSymbol(dto.symbol);
  }

  @Patch("watchlist/:symbol")
  toggle(
    @Param("symbol", new ZodPipe(DtSymbol)) symbol: string,
    @Body(new ZodPipe(DtWatchlistToggle)) dto: DtWatchlistToggle,
  ) {
    return this.service.toggleSymbol(symbol, dto.enabled);
  }

  @Delete("watchlist/:symbol")
  @HttpCode(204)
  remove(@Param("symbol", new ZodPipe(DtSymbol)) symbol: string) {
    return this.service.removeSymbol(symbol);
  }

  // ---- signals and orders (keyset-paged, newest first) ----

  @Get("signals")
  signals(@Query(new ZodPipe(DtPageQuery)) q: DtPageQuery) {
    return this.history.signals(q);
  }

  @Get("orders")
  orders(@Query(new ZodPipe(DtOrderQuery)) q: DtOrderQuery) {
    return this.history.orders(q);
  }

  // ---- runs and journal ----

  @Get("runs")
  runs(@Query("limit") limit?: string) {
    return this.service.listRuns(limit ? Number(limit) || 30 : 30);
  }

  @Get("runs/:id/plans")
  plans(@Param("id", ParseUUIDPipe) id: string) {
    return this.service.runPlans(id);
  }

  @Get("journal")
  journal() {
    return this.service.journal();
  }

  // ---- "ask the agent to analyse now" ----

  @Post("requests")
  request(@Body(new ZodPipe(DtRequestInput)) dto: DtRequestInput) {
    return this.service.createRequest(dto.note);
  }

  @Get("requests")
  requests() {
    return this.service.listRequests();
  }

  // ---- lessons and notebook ----

  @Get("proposals")
  proposals() {
    return this.service.listProposals();
  }

  @Post("proposals/:id/approve")
  approve(@Param("id", ParseUUIDPipe) id: string) {
    return this.service.approve(id);
  }

  @Post("proposals/:id/reject")
  reject(@Param("id", ParseUUIDPipe) id: string) {
    return this.service.reject(id);
  }

  @Get("memory")
  memory() {
    return this.service.memory();
  }

  @Put("memory")
  saveMemory(@Body(new ZodPipe(DtMemoryInput)) dto: DtMemoryInput) {
    return this.service.saveMemory(dto.body);
  }
}
