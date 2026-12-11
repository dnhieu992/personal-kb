import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  AMOUNT_EPSILON,
  CoinTransaction,
  computeHolding,
  computeHoldings,
  Holding,
  Portfolio,
  PortfolioDetail,
  PortfolioInput,
  PortfolioSummary,
  TRANSFER_NOTE_PREFIX,
  TransactionInputParsed,
  TransactionUpdate,
  TransferInput,
} from '@pkb/contracts';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { newId } from '../../platform/database/ids';
import { FinanceHoldingNote } from './finance-holding-note.entity';
import { FinancePortfolio } from './finance-portfolio.entity';
import { FinanceTransaction } from './finance-transaction.entity';

const toPortfolio = (p: FinancePortfolio): Portfolio => ({
  id: p.id,
  name: p.name,
  description: p.description,
  totalCapital: p.totalCapital,
  createdAt: p.createdAt.toISOString(),
});

const toTx = (t: FinanceTransaction): CoinTransaction => ({
  id: t.id,
  portfolioId: t.portfolioId,
  coinId: t.coinId,
  type: t.type,
  price: t.price,
  amount: t.amount,
  totalValue: t.totalValue,
  fee: t.fee,
  note: t.note,
  images: t.images ?? [],
  transactedAt: t.transactedAt.toISOString(),
  createdAt: t.createdAt.toISOString(),
});

/** ISOLATED finance: portfolios + ledger. Holdings are always replayed from the ledger (`computeHoldings`). */
@Injectable()
export class FinanceService {
  constructor(
    @InjectRepository(FinancePortfolio) private readonly portfolios: Repository<FinancePortfolio>,
    @InjectRepository(FinanceTransaction) private readonly txs: Repository<FinanceTransaction>,
    @InjectRepository(FinanceHoldingNote) private readonly notes: Repository<FinanceHoldingNote>,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  private async portfolioRow(id: string, m: EntityManager = this.db.manager) {
    const row = await m.findOne(FinancePortfolio, { where: { id } });
    if (!row) throw new NotFoundException('Portfolio not found');
    return row;
  }

  private async holdingsOf(portfolioId: string, txs?: FinanceTransaction[]): Promise<Holding[]> {
    const ledger = txs ?? (await this.txs.find({ where: { portfolioId } }));
    const notes = await this.notes.find({ where: { portfolioId } });
    return computeHoldings(
      ledger.map(toTx),
      Object.fromEntries(notes.map((n) => [n.coinId, n.note])),
    );
  }

  async list(): Promise<PortfolioSummary[]> {
    const rows = await this.portfolios.find({ order: { createdAt: 'ASC' } });
    return Promise.all(rows.map(async (p) => ({ ...toPortfolio(p), holdings: await this.holdingsOf(p.id) })));
  }

  async detail(id: string): Promise<PortfolioDetail> {
    const portfolio = await this.portfolioRow(id);
    const ledger = await this.txs.find({ where: { portfolioId: id }, order: { transactedAt: 'DESC', createdAt: 'DESC' } });
    return { portfolio: toPortfolio(portfolio), holdings: await this.holdingsOf(id, ledger), transactions: ledger.map(toTx) };
  }

  async create(input: PortfolioInput): Promise<Portfolio> {
    const row = this.portfolios.create({
      id: newId(),
      name: input.name,
      description: input.description || null,
      totalCapital: input.totalCapital ?? null,
      createdAt: new Date(),
    });
    return toPortfolio(await this.portfolios.save(row));
  }

  async update(id: string, input: PortfolioInput): Promise<Portfolio> {
    const row = await this.portfolioRow(id);
    row.name = input.name;
    if (input.description !== undefined) row.description = input.description || null;
    if (input.totalCapital !== undefined) row.totalCapital = input.totalCapital;
    return toPortfolio(await this.portfolios.save(row));
  }

  async remove(id: string) {
    const res = await this.portfolios.delete(id);
    if (!res.affected) throw new NotFoundException('Portfolio not found');
    return { deleted: true };
  }

  private async heldAmount(m: EntityManager, portfolioId: string, coinId: string, exceptId?: string) {
    const list = await m.find(FinanceTransaction, { where: { portfolioId, coinId } });
    return computeHolding(list.filter((t) => t.id !== exceptId).map(toTx));
  }

  async addTransaction(portfolioId: string, input: TransactionInputParsed): Promise<CoinTransaction> {
    return this.db.transaction(async (m) => {
      await this.portfolioRow(portfolioId, m);
      if (input.type === 'sell') {
        const { totalAmount } = await this.heldAmount(m, portfolioId, input.coinId);
        if (input.amount > totalAmount + AMOUNT_EPSILON) {
          throw new BadRequestException(`Cannot sell ${input.amount} ${input.coinId} — only ${+totalAmount.toFixed(8)} held`);
        }
      }
      const now = new Date();
      const row = m.create(FinanceTransaction, {
        id: newId(),
        portfolioId,
        coinId: input.coinId,
        type: input.type,
        price: input.price,
        amount: input.amount,
        totalValue: input.price * input.amount,
        fee: input.fee,
        note: input.note || null,
        images: input.images,
        transactedAt: input.transactedAt ? new Date(input.transactedAt) : now,
        createdAt: now,
      });
      return toTx(await m.save(row));
    });
  }

  async updateTransaction(id: string, input: TransactionUpdate): Promise<CoinTransaction> {
    const row = await this.txs.findOne({ where: { id } });
    if (!row) throw new NotFoundException('Transaction not found');
    if (input.type !== undefined) row.type = input.type;
    if (input.price !== undefined) row.price = input.price;
    if (input.amount !== undefined) row.amount = input.amount;
    if (input.fee !== undefined) row.fee = input.fee;
    if (input.note !== undefined) row.note = input.note || null;
    if (input.transactedAt !== undefined) row.transactedAt = new Date(input.transactedAt);
    row.totalValue = row.price * row.amount;
    return toTx(await this.txs.save(row));
  }

  async removeTransaction(id: string) {
    const res = await this.txs.delete(id);
    if (!res.affected) throw new NotFoundException('Transaction not found');
    return { deleted: true };
  }

  async setNote(portfolioId: string, coinId: string, note: string | null) {
    await this.portfolioRow(portfolioId);
    if (note) await this.notes.save({ portfolioId, coinId, note });
    else await this.notes.delete({ portfolioId, coinId });
    return { coinId, note: note || null };
  }

  /**
   * Moves a coin to another portfolio. Whole position (no amount, or all of it): every transaction
   * and the note change portfolio, so history follows. Part of it: a sell/buy pair at the source's
   * average cost, both noted `[transfer]` — zero realized PnL, the target inherits the cost basis.
   */
  async transfer(sourceId: string, input: TransferInput) {
    if (sourceId === input.targetPortfolioId) throw new BadRequestException('Source and target portfolios must differ');
    return this.db.transaction(async (m) => {
      await this.portfolioRow(sourceId, m);
      await this.portfolioRow(input.targetPortfolioId, m);
      const { coinId, targetPortfolioId } = input;
      const held = await this.heldAmount(m, sourceId, coinId);

      if (input.amount == null || input.amount >= held.totalAmount - AMOUNT_EPSILON) {
        const res = await m.update(FinanceTransaction, { portfolioId: sourceId, coinId }, { portfolioId: targetPortfolioId });
        if (!res.affected) throw new NotFoundException(`No ${coinId} in this portfolio`);
        const note = await m.findOne(FinanceHoldingNote, { where: { portfolioId: sourceId, coinId } });
        if (note) {
          await m.delete(FinanceHoldingNote, { portfolioId: sourceId, coinId });
          const existing = await m.findOne(FinanceHoldingNote, { where: { portfolioId: targetPortfolioId, coinId } });
          if (!existing) await m.save(FinanceHoldingNote, { portfolioId: targetPortfolioId, coinId, note: note.note });
        }
        return { coinId, full: true };
      }

      if (held.totalAmount <= 0) throw new BadRequestException(`No ${coinId} left to transfer`);
      const now = new Date();
      const leg = (portfolioId: string, type: 'buy' | 'sell', note: string) =>
        m.create(FinanceTransaction, {
          id: newId(),
          portfolioId,
          coinId,
          type,
          price: held.avgCost,
          amount: input.amount!,
          totalValue: held.avgCost * input.amount!,
          fee: 0,
          note,
          images: [],
          transactedAt: now,
          createdAt: now,
        });
      await m.save([
        leg(sourceId, 'sell', `${TRANSFER_NOTE_PREFIX} to portfolio ${targetPortfolioId}`),
        leg(targetPortfolioId, 'buy', `${TRANSFER_NOTE_PREFIX} from portfolio ${sourceId}`),
      ]);
      return { coinId, full: false };
    });
  }
}
