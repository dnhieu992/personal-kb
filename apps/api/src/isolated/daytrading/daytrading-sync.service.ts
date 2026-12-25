import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { ENV, Env } from '../../platform/config/config';
import { FactsService } from './facts.service';
import { MarketService } from './market.service';
import { OrdersService } from './orders.service';

/**
 * Follows real orders on the exchange every minute (only when the exchange keys are set), and records each coin's
 * daily swing at 00:00 UTC (caught up at start too).
 */
@Injectable()
export class DaytradingSyncService implements OnModuleInit {
  private readonly logger = new Logger('DaytradingSync');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly scheduler: SchedulerRegistry,
    private readonly orders: OrdersService,
    private readonly market: MarketService,
    private readonly facts: FactsService,
  ) {}

  onModuleInit() {
    this.schedulePriceDays();
    this.scheduleSync();
  }

  private schedulePriceDays() {
    if (!this.env.DAYTRADING_PRICE_DAY_CRON) return;
    const run = async () => {
      await this.market.recordDays().catch((e: Error) => this.logger.error(`daily swings failed: ${e.message}`));
      // measures only when a week old or a coin joined
      await this.facts.refresh().catch((e: Error) => this.logger.error(e.message));
    };
    const job = new CronJob(this.env.DAYTRADING_PRICE_DAY_CRON, () => void run(), null, false, 'UTC');
    this.scheduler.addCronJob('daytrading-price-days', job);
    job.start();
    // catch up days missed while the app was down (not in tests: they build the module without the env)
    if (this.env.NODE_ENV !== 'test') setTimeout(() => void run(), 10_000).unref();
    this.logger.log(`daily swings scheduled (${this.env.DAYTRADING_PRICE_DAY_CRON} UTC)`);
  }

  private scheduleSync() {
    if (!this.orders.configured || !this.env.DAYTRADING_SYNC_CRON) return;
    const job = new CronJob(
      this.env.DAYTRADING_SYNC_CRON,
      () => void this.orders.sync().catch((e: Error) => this.logger.error(`sync failed: ${e.message}`)),
      null,
      false,
      this.env.APP_TZ,
    );
    this.scheduler.addCronJob('daytrading-sync', job);
    job.start();
    this.logger.log(`order sync scheduled (${this.env.DAYTRADING_SYNC_CRON}) on ${this.env.BINANCE_TRADE_URL}`);
  }
}
