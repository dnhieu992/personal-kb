import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The measured facts of a coin (DtCoinFacts), or of all coins together under '*'; null when Binance has no such pair. */
@Entity('dt_coin_facts')
export class DtCoinFactsEntity {
  @PrimaryColumn({ type: 'varchar', length: 20 }) symbol: string;
  @Column({ type: 'json', nullable: true }) facts: unknown;
  @Column({ type: 'datetime', precision: 3 }) computedAt: Date;
}
