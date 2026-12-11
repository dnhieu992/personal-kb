import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The free-text note on one coin of a portfolio (the only per-holding state that is not derived). */
@Entity('finance_holding_note')
export class FinanceHoldingNote {
  @PrimaryColumn({ type: 'char', length: 36 }) portfolioId: string;
  @PrimaryColumn({ length: 20 }) coinId: string;
  @Column({ type: 'text' }) note: string;
}
