import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtBacktestItem, DtBacktestReport } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { DtBacktestReportEntity } from './dt-backtest-report.entity';

/** Dry runs the agent made on the past: kept and shown, nothing here trades or computes. */
@Injectable()
export class BacktestsService {
  constructor(@InjectRepository(DtBacktestReportEntity) private readonly rows: Repository<DtBacktestReportEntity>) {}

  async save(report: DtBacktestReport): Promise<{ id: string; trades: number }> {
    await this.rows.save({ id: report.id, report, updatedAt: new Date() });
    return { id: report.id, trades: report.trades.length };
  }

  /** The newest run first. */
  async list(): Promise<DtBacktestItem[]> {
    const rows = await this.rows.find();
    return rows
      .map(({ report: r }) => ({ id: r.id, symbol: r.symbol, createdAt: r.createdAt, from: r.segments[0].from, to: r.segments[r.segments.length - 1].to, buys: r.summary.buys, totalUsdt: r.summary.totalUsdt }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async get(id: string): Promise<DtBacktestReport> {
    const row = await this.rows.findOneBy({ id });
    if (!row) throw new NotFoundException('No such backtest.');
    return row.report;
  }
}
