import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { DtGlobalSizeInput, DtSizeRow, DtSizeSetup } from '@pkb/contracts';
import { Repository } from 'typeorm';
import { toSizeRow } from './dt-mappers';
import { DtSizeSetupEntity } from './dt-size-setup.entity';

export const GLOBAL = '*';
const ZERO: DtSizeRow = { safe: 0, medium: 0, risk: 0, high_risk: 0 };

const columns = (row: DtSizeRow) => ({ safe: row.safe, medium: row.medium, risk: row.risk, highRisk: row.high_risk });

/** Order size caps by risk level: one global row, and a whole row per coin that overrides it. */
@Injectable()
export class SizeSetupService {
  constructor(@InjectRepository(DtSizeSetupEntity) private readonly rows: Repository<DtSizeSetupEntity>) {}

  async get(): Promise<DtSizeSetup> {
    const all = await this.rows.find({ order: { symbol: 'ASC' } });
    const g = all.find((r) => r.symbol === GLOBAL);
    return {
      global: { row: g ? toSizeRow(g) : ZERO, maxOpenUsdt: g?.maxOpenUsdt ?? 0 },
      coins: all.filter((r) => r.symbol !== GLOBAL).map((r) => ({ symbol: r.symbol, row: toSizeRow(r) })),
    };
  }

  async putGlobal(dto: DtGlobalSizeInput): Promise<DtSizeSetup> {
    await this.rows.save({ symbol: GLOBAL, ...columns(dto.row), maxOpenUsdt: dto.maxOpenUsdt, updatedAt: new Date() });
    return this.get();
  }

  async putCoin(symbol: string, row: DtSizeRow): Promise<DtSizeSetup> {
    await this.rows.save({ symbol, ...columns(row), maxOpenUsdt: null, updatedAt: new Date() });
    return this.get();
  }

  async removeCoin(symbol: string): Promise<DtSizeSetup> {
    if (symbol === GLOBAL) throw new NotFoundException('The global setup cannot be removed.');
    const r = await this.rows.delete({ symbol });
    if (!r.affected) throw new NotFoundException(`${symbol} has no setup of its own.`);
    return this.get();
  }
}
