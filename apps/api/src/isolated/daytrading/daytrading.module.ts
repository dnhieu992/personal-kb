import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ENV, Env } from '../../platform/config/config';
import { AnalysisService } from './analysis.service';
import { AutoTradeService } from './auto-trade.service';
import { BinanceTradeClient } from './binance-trade.client';
import { BinanceClient } from './binance.client';
import { BingxTradeClient } from './bingx-trade.client';
import { DaytradingAgentController } from './daytrading-agent.controller';
import { DaytradingSyncService } from './daytrading-sync.service';
import { DaytradingController } from './daytrading.controller';
import { DtAnalysisEntity } from './dt-analysis.entity';
import { DtAutoDecisionEntity } from './dt-auto-decision.entity';
import { DtCoinFactsEntity } from './dt-coin-facts.entity';
import { DtExamEntity } from './dt-exam.entity';
import { DtExchangeSellEntity } from './dt-exchange-sell.entity';
import { DtJournalEntity } from './dt-journal.entity';
import { DtNoteEntity } from './dt-note.entity';
import { DtOrderEntity } from './dt-order.entity';
import { DtPastTradeEntity } from './dt-past-trade.entity';
import { DtPositionReviewEntity } from './dt-position-review.entity';
import { DtPriceDayEntity } from './dt-price-day.entity';
import { DtRunEntity } from './dt-run.entity';
import { DtSignalEntity } from './dt-signal.entity';
import { DtSizeSetupEntity } from './dt-size-setup.entity';
import { DtStyleEntity } from './dt-style.entity';
import { DtWatchlistEntity } from './dt-watchlist.entity';
import type { TradeExchange } from './exchange';
import { DT_IMPORT_FROM, DT_TRADE, OrdersService } from './orders.service';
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
 * ISOLATED: Finance → Day Trading (tables dt_*), v3. The Day Trader agent (studio-hq) analyses and writes signals
 * through the Agent API (/agent/daytrading/*) and keeps nothing of its own: its watchlist and notebook live here
 * too. This app shows the signals, holds the exchange connection (keys in env),
 * places and follows real orders on BingX or Binance (whichever keys are set), and caps their size by risk level.
 * Orders placed on the exchange by hand (since DAYTRADING_IMPORT_FROM) are synced into the same history. No analysis and no model calls here.
 */
@Module({
  imports: [TypeOrmModule.forFeature([DtRunEntity, DtSignalEntity, DtOrderEntity, DtSizeSetupEntity, DtWatchlistEntity, DtNoteEntity, DtExchangeSellEntity, DtPriceDayEntity, DtPositionReviewEntity, DtPastTradeEntity, DtCoinFactsEntity, DtAutoDecisionEntity, DtJournalEntity, DtStyleEntity, DtExamEntity, DtAnalysisEntity])],
  controllers: [DaytradingController, DaytradingAgentController],
  providers: [
    SignalsService,
    SizeSetupService,
    WatchlistService,
    NotesService,
    OrdersService,
    ReviewsService,
    JournalService,
    StyleService,
    AnalysisService,
    AutoTradeService,
    MarketService,
    FactsService,
    DaytradingSyncService,
    { provide: BinanceClient, useFactory: () => new BinanceClient() },
    { provide: DT_IMPORT_FROM, inject: [ENV], useFactory: (env: Env): number | null => (env.DAYTRADING_IMPORT_FROM ? Date.parse(env.DAYTRADING_IMPORT_FROM) : null) },
    {
      provide: DT_TRADE,
      inject: [ENV],
      useFactory: (env: Env): TradeExchange | null => {
        if (env.BINGX_API_KEY && env.BINGX_API_SECRET) return new BingxTradeClient({ apiKey: env.BINGX_API_KEY, apiSecret: env.BINGX_API_SECRET, baseUrl: env.BINGX_TRADE_URL });
        if (env.BINANCE_API_KEY && env.BINANCE_API_SECRET) return new BinanceTradeClient({ apiKey: env.BINANCE_API_KEY, apiSecret: env.BINANCE_API_SECRET, baseUrl: env.BINANCE_TRADE_URL });
        return null;
      },
    },
  ],
})
export class DaytradingModule {}
