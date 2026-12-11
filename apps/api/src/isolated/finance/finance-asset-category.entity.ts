import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A place capital sits (Spot, Wallet, …) in the asset ledger. Data, not code: new ones are added in the UI. */
@Entity('finance_asset_category')
export class FinanceAssetCategory {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ length: 30, unique: true }) key: string;
  @Column({ length: 60 }) label: string;
  @Column({ type: 'int', default: 0 }) sortOrder: number;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
}
