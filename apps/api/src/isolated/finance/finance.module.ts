import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FinanceHoldingNote } from './finance-holding-note.entity';
import { FinancePortfolio } from './finance-portfolio.entity';
import { FinanceTransaction } from './finance-transaction.entity';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';

/** ISOLATED: Finance → My Portfolio (tables finance_portfolio, finance_transaction, finance_holding_note). */
@Module({
  imports: [TypeOrmModule.forFeature([FinancePortfolio, FinanceTransaction, FinanceHoldingNote])],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
