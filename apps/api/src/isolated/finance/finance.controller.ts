import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put } from '@nestjs/common';
import { AssetCategoryInput, AssetTransactionInput, CoinId, HoldingNoteInput, PortfolioInput, TransactionInput, TransactionInputParsed, TransactionUpdate, TransferInput } from '@pkb/contracts';
import { ZodPipe } from '../../platform/http/zod.pipe';
import { FinanceAssetService } from './finance-asset.service';
import { FinanceService } from './finance.service';

/** Finance → My Portfolio. */
@Controller('finance')
export class FinanceController {
  constructor(
    private readonly service: FinanceService,
    private readonly assets: FinanceAssetService,
  ) {}

  @Get('portfolios')
  list() {
    return this.service.list();
  }

  @Post('portfolios')
  create(@Body(new ZodPipe(PortfolioInput)) dto: PortfolioInput) {
    return this.service.create(dto);
  }

  @Get('portfolios/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }

  @Patch('portfolios/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(PortfolioInput)) dto: PortfolioInput) {
    return this.service.update(id, dto);
  }

  @Delete('portfolios/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }

  @Post('portfolios/:id/transactions')
  addTransaction(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(TransactionInput)) dto: TransactionInputParsed) {
    return this.service.addTransaction(id, dto);
  }

  @Put('portfolios/:id/notes/:coinId')
  setNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('coinId', new ZodPipe(CoinId)) coinId: string,
    @Body(new ZodPipe(HoldingNoteInput)) dto: HoldingNoteInput,
  ) {
    return this.service.setNote(id, coinId, dto.note);
  }

  @Post('portfolios/:id/transfer')
  transfer(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(TransferInput)) dto: TransferInput) {
    return this.service.transfer(id, dto);
  }

  @Patch('transactions/:id')
  updateTransaction(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(TransactionUpdate)) dto: TransactionUpdate) {
    return this.service.updateTransaction(id, dto);
  }

  @Delete('transactions/:id')
  removeTransaction(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeTransaction(id);
  }

  // ── Asset ledger (deposits) ──

  @Get('assets')
  assetSummary() {
    return this.assets.summary();
  }

  @Post('assets/transactions')
  addAssetTransaction(@Body(new ZodPipe(AssetTransactionInput)) dto: AssetTransactionInput) {
    return this.assets.createTransaction(dto);
  }

  @Delete('assets/transactions/:id')
  removeAssetTransaction(@Param('id', ParseUUIDPipe) id: string) {
    return this.assets.removeTransaction(id);
  }

  @Post('assets/categories')
  addAssetCategory(@Body(new ZodPipe(AssetCategoryInput)) dto: AssetCategoryInput) {
    return this.assets.createCategory(dto);
  }

  @Delete('assets/categories/:id')
  removeAssetCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.assets.removeCategory(id);
  }
}
