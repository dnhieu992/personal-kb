import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinanceAssetCategory } from './finance-asset-category.entity';
import { FinanceAssetTransaction } from './finance-asset-transaction.entity';
import { FinanceAssetService } from './finance-asset.service';
import { FinanceHoldingNote } from './finance-holding-note.entity';
import { FinancePortfolio } from './finance-portfolio.entity';
import { FinanceTransaction } from './finance-transaction.entity';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

/** ISOLATED: Finance → My Portfolio (tables finance_portfolio, finance_transaction, finance_holding_note, finance_asset_category, finance_asset_transaction). */
@Module({
  imports: [TypeOrmModule.forFeature([FinancePortfolio, FinanceTransaction, FinanceHoldingNote, FinanceAssetCategory, FinanceAssetTransaction])],
  controllers: [FinanceController],
  providers: [FinanceService, FinanceAssetService],
})
export class FinanceModule {}
