import { Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { AiApiCall, CreditSummary, CreditTopup, CreditTopupInput, PRICES_CHECKED_ON, summarizeSpend } from '@pkb/contracts';
import { DataSource } from 'typeorm';
import { ENV, Env } from '../config/config';
import { newId } from '../database/ids';
import { ZodPipe } from '../http/zod.pipe';
import { AiCallEntity } from './ai-call.entity';
import { AiCreditTopupEntity } from './ai-credit-topup.entity';
import { AiGateway } from './ai.gateway';

const n = (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

const toTopup = (t: AiCreditTopupEntity): CreditTopup => ({ id: t.id, amountUsd: n(t.amountUsd), note: t.note, createdAt: t.createdAt.toISOString() });

const toCall = (c: AiCallEntity): AiApiCall => ({
  id: c.id,
  module: c.module,
  purpose: c.purpose,
  model: c.model,
  status: c.status,
  error: c.error,
  costUsd: n(c.costUsd),
  inputTokens: c.inputTokens ?? 0,
  outputTokens: c.outputTokens ?? 0,
  cacheReadTokens: c.cacheReadTokens ?? 0,
  cacheWriteTokens: c.cacheWriteTokens ?? 0,
  webSearchRequests: c.webSearchRequests ?? 0,
  durationMs: c.durationMs,
  createdAt: c.createdAt.toISOString(),
});

/** AI credit page: API-key spending (ai_call billing = 'api') against hand-recorded top-ups. */
@Controller('ai/credit')
export class AiCreditController {
  constructor(
    private readonly db: DataSource,
    private readonly ai: AiGateway,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  async summary(): Promise<CreditSummary> {
    const m = this.db.manager;
    const topups = await m.find(AiCreditTopupEntity, { order: { createdAt: 'DESC' } });
    const [tot] = await this.db.query("SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM ai_call WHERE billing = 'api'");
    const last30 = await m
      .createQueryBuilder(AiCallEntity, 'c')
      .where("c.billing = 'api' AND c.createdAt > :since", { since: new Date(Date.now() - 31 * 86_400_000) })
      .getMany();
    const grouped = async (col: 'module' | 'model') =>
      (await this.db.query(
        `SELECT ${col} AS k, COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS calls FROM ai_call WHERE billing = 'api' GROUP BY ${col} ORDER BY cost DESC`,
      )) as { k: string; cost: string; calls: string }[];
    const recent = await m.find(AiCallEntity, { where: { billing: 'api' }, order: { createdAt: 'DESC' }, take: 50 });
    const creditedUsd = topups.reduce((s, t) => s + n(t.amountUsd), 0);
    const spentUsd = n(tot.spent);
    return {
      creditedUsd,
      spentUsd,
      remainingUsd: topups.length ? creditedUsd - spentUsd : null,
      ...summarizeSpend(last30.map(toCall), new Date(), this.env.APP_TZ),
      byModule: (await grouped('module')).map((r) => ({ module: r.k, costUsd: n(r.cost), calls: n(r.calls) })),
      byModel: (await grouped('model')).map((r) => ({ model: r.k, costUsd: n(r.cost), calls: n(r.calls) })),
      apiKeyConfigured: this.ai.apiKeyConfigured(),
      pricesCheckedOn: PRICES_CHECKED_ON,
      topups: topups.map(toTopup),
      recent: recent.map(toCall),
    };
  }

  @Post('topups')
  async addTopup(@Body(new ZodPipe(CreditTopupInput)) dto: CreditTopupInput): Promise<CreditTopup> {
    const id = newId();
    await this.db.manager.insert(AiCreditTopupEntity, { id, amountUsd: dto.amountUsd.toFixed(4), note: dto.note ?? null });
    return toTopup((await this.db.manager.findOneByOrFail(AiCreditTopupEntity, { id }))!);
  }

  @Delete('topups/:id')
  @HttpCode(204)
  async removeTopup(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const r = await this.db.manager.delete(AiCreditTopupEntity, { id });
    if (!r.affected) throw new NotFoundException('Top-up not found');
  }
}
