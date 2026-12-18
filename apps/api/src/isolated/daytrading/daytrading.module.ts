import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BinanceClient } from './binance.client';
import { DaytradingController } from './daytrading.controller';
import { DaytradingRunner } from './daytrading.runner';
import { DaytradingService } from './daytrading.service';
import { DtBacktestEntity } from './dt-backtest.entity';
import { DtMemoryEntity } from './dt-memory.entity';
import { DtParamsEntity } from './dt-params.entity';
import { DtPlanEntity } from './dt-plan.entity';
import { DtProposalEntity } from './dt-proposal.entity';
import { DtRunEntity } from './dt-run.entity';
import { DtSettingEntity } from './dt-setting.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';

/**
 * ISOLATED: Finance → Day Trading (tables dt_*). Dry run only: public Binance market data, no exchange keys,
 * no orders. Claude reviews through AiGateway.askApi (API key, counted against the AI credit).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([DtWatchlistEntity, DtParamsEntity, DtRunEntity, DtPlanEntity, DtProposalEntity, DtBacktestEntity, DtMemoryEntity, DtSettingEntity]),
  ],
  controllers: [DaytradingController],
  providers: [DaytradingService, DaytradingRunner, { provide: BinanceClient, useFactory: () => new BinanceClient() }],
})
export class DaytradingModule {}
