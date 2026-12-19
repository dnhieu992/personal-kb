import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { ENV, Env } from '../../platform/config/config';
import { OrdersService } from './orders.service';

/** Follows real orders on the exchange every minute (only when the exchange keys are set). */
@Injectable()
export class DaytradingSyncService implements OnModuleInit {
  private readonly logger = new Logger('DaytradingSync');

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly scheduler: SchedulerRegistry,
    private readonly orders: OrdersService,
  ) {}

  onModuleInit() {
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
