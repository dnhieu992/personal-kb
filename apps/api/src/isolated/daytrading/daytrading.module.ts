import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BinanceClient } from './binance.client';
import { DaytradingAgentController } from './daytrading-agent.controller';
import { DaytradingHistoryService } from './daytrading-history.service';
import { DaytradingController } from './daytrading.controller';
import { DaytradingGrader } from './daytrading.grader';
import { DaytradingService } from './daytrading.service';
import { DtMemoryEntity } from './dt-memory.entity';
import { DtOrderEntity } from './dt-order.entity';
import { DtPlanEntity } from './dt-plan.entity';
import { DtProposalEntity } from './dt-proposal.entity';
import { DtRequestEntity } from './dt-request.entity';
import { DtRunEntity } from './dt-run.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';

/**
 * ISOLATED: Finance → Day Trading (tables dt_*). This app manages; the Day Trader agent in studio-hq analyses and
 * talks to it through the Agent API (/agent/daytrading/*). Public Binance market data only: no exchange keys,
 * real orders only once exchange keys exist (phase 3). No model calls here.
 */
@Module({
  imports: [TypeOrmModule.forFeature([DtWatchlistEntity, DtRunEntity, DtPlanEntity, DtProposalEntity, DtMemoryEntity, DtRequestEntity, DtOrderEntity])],
  controllers: [DaytradingController, DaytradingAgentController],
  providers: [DaytradingService, DaytradingHistoryService, DaytradingGrader, { provide: BinanceClient, useFactory: () => new BinanceClient() }],
})
export class DaytradingModule {}
