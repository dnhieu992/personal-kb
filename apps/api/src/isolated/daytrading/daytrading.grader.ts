import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DT_FEE_PCT } from '@pkb/contracts';
import { CronJob } from 'cron';
import { In, IsNull, LessThanOrEqual, Repository } from 'typeorm';
import { ENV, Env } from '../../platform/config/config';
import { BinanceClient } from './binance.client';
import { gradePlan } from './domain/grading';
import { DtPlanEntity } from './dt-plan.entity';
import { DtRunEntity } from './dt-run.entity';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Grades every long plan whose 24 hours are over, on 1-minute candles: hourly (DAYTRADING_GRADE_CRON), on its own,
 * whether or not the agent made a plan that day.
 */
@Injectable()
export class DaytradingGrader implements OnModuleInit, OnApplicationBootstrap {
  private readonly logger = new Logger('Daytrading');
  private grading = false;

  constructor(
    private readonly binance: BinanceClient,
    private readonly scheduler: SchedulerRegistry,
    @Inject(ENV) private readonly env: Env,
    @InjectRepository(DtPlanEntity) private readonly plans: Repository<DtPlanEntity>,
    @InjectRepository(DtRunEntity) private readonly runs: Repository<DtRunEntity>,
  ) {}

  onModuleInit() {
    if (!this.env.DAYTRADING_GRADE_CRON) return;
    const job = new CronJob(this.env.DAYTRADING_GRADE_CRON, () => void this.gradeDue(), null, false, this.env.APP_TZ);
    this.scheduler.addCronJob('daytrading-grade', job);
    job.start();
  }

  /** Runs of the old in-process planner that a restart left open are closed (nothing runs them any more). */
  async onApplicationBootstrap() {
    try {
      await this.runs.update({ status: In(['queued', 'running']) }, { status: 'failed', error: 'Interrupted (old planner).', finishedAt: new Date() });
    } catch (e) {
      this.logger.warn(`could not close unfinished runs: ${msg(e)}`);
    }
  }

  async gradeDue(): Promise<number> {
    if (this.grading) return 0;
    this.grading = true;
    let graded = 0;
    try {
      const due = await this.plans.find({ where: { verdict: 'long', gradedAt: IsNull(), validTo: LessThanOrEqual(new Date()) }, order: { validTo: 'ASC' }, take: 200 });
      for (const p of due) {
        try {
          const candles = await this.binance.range(p.symbol, '1m', p.validFrom.getTime(), p.validTo.getTime());
          const g = gradePlan({ entry: p.entry!, tp: p.tp!, sl: p.sl!, validFrom: p.validFrom.getTime(), validTo: p.validTo.getTime() }, candles, DT_FEE_PCT);
          await this.plans.update(
            { id: p.id },
            { outcome: g.outcome, filledAt: g.filledAt ? new Date(g.filledAt) : null, exitPrice: g.exitPrice, rMultiple: g.r, gradedAt: new Date() },
          );
          graded++;
        } catch (e) {
          this.logger.warn(`grading ${p.symbol} ${p.id} skipped: ${msg(e)}`);
        }
      }
      if (graded) this.logger.log(`graded ${graded} plan(s)`);
    } catch (e) {
      this.logger.error(`grading failed: ${msg(e)}`);
    } finally {
      this.grading = false;
    }
    return graded;
  }
}
