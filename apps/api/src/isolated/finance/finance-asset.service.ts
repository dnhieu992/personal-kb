import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AssetCategoryInput,
  AssetSummary,
  AssetTransaction,
  AssetTransactionInput,
  buildAssetSummary,
  computeHoldings,
  Holding,
} from '@pkb/contracts';
import { Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { FinanceAssetCategory } from './finance-asset-category.entity';
import { FinanceAssetTransaction } from './finance-asset-transaction.entity';
import { FinanceTransaction } from './finance-transaction.entity';

const toTx = (t: FinanceAssetTransaction): AssetTransaction => ({
  id: t.id,
  type: t.type,
  amountUsdt: t.amountUsdt,
  fromCategoryId: t.fromCategoryId,
  toCategoryId: t.toCategoryId,
  note: t.note,
  occurredAt: t.occurredAt.toISOString(),
});

/** The asset ledger ("deposits"): categories + deposit/withdraw/transfer rows; the summary also reads the portfolios. */
@Injectable()
export class FinanceAssetService {
  constructor(
    @InjectRepository(FinanceAssetCategory) private readonly categories: Repository<FinanceAssetCategory>,
    @InjectRepository(FinanceAssetTransaction) private readonly ledger: Repository<FinanceAssetTransaction>,
    @InjectRepository(FinanceTransaction) private readonly coinTxs: Repository<FinanceTransaction>,
  ) {}

  /** Every coin position of every portfolio (one row per portfolio × coin). */
  private async allHoldings(): Promise<Holding[]> {
    const rows = await this.coinTxs.find();
    const byPortfolio = new Map<string, FinanceTransaction[]>();
    for (const r of rows) byPortfolio.set(r.portfolioId, [...(byPortfolio.get(r.portfolioId) ?? []), r]);
    return [...byPortfolio.values()].flatMap((list) =>
      computeHoldings(list.map((t) => ({ ...t, transactedAt: t.transactedAt.toISOString() }))),
    );
  }

  async summary(): Promise<AssetSummary> {
    const [cats, txs, holdings] = await Promise.all([this.categories.find(), this.ledger.find(), this.allHoldings()]);
    return buildAssetSummary(cats, txs.map(toTx), holdings);
  }

  private async requireCategory(id: string | null | undefined) {
    if (!id) return null;
    if (!(await this.categories.exist({ where: { id } }))) throw new NotFoundException('Category not found');
    return id;
  }

  async createTransaction(input: AssetTransactionInput): Promise<AssetTransaction> {
    const now = new Date();
    const row = this.ledger.create({
      id: newId(),
      type: input.type,
      amountUsdt: input.amountUsdt,
      fromCategoryId: await this.requireCategory(input.fromCategoryId),
      toCategoryId: await this.requireCategory(input.toCategoryId),
      note: input.note || null,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : now,
      createdAt: now,
    });
    return toTx(await this.ledger.save(row));
  }

  async removeTransaction(id: string) {
    const res = await this.ledger.delete(id);
    if (!res.affected) throw new NotFoundException('Transaction not found');
    return { deleted: true };
  }

  async createCategory(input: AssetCategoryInput) {
    if (await this.categories.exist({ where: { key: input.key } })) throw new ConflictException(`Danh mục "${input.key}" đã tồn tại`);
    const max = await this.categories.maximum('sortOrder');
    return this.categories.save(
      this.categories.create({ id: newId(), key: input.key, label: input.label, sortOrder: (max ?? 0) + 1, createdAt: new Date() }),
    );
  }

  /** Only an unused category can go: the ledger is append-only and must stay reconstructible. */
  async removeCategory(id: string) {
    const used = await this.ledger.count({ where: [{ fromCategoryId: id }, { toCategoryId: id }] });
    if (used > 0) throw new ConflictException(`Danh mục đang có ${used} giao dịch — xoá các giao dịch đó trước`);
    const res = await this.categories.delete(id);
    if (!res.affected) throw new NotFoundException('Category not found');
    return { deleted: true };
  }
}
