import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** Money added to the Anthropic API account (by hand: the API has no balance endpoint for normal keys). */
@Entity('ai_credit_topup')
export class AiCreditTopupEntity {
  @PrimaryColumn({ type: 'char', length: 36 }) id: string;
  @Column({ name: 'amount_usd', type: 'decimal', precision: 12, scale: 4 }) amountUsd: string;
  @Column({ type: 'varchar', length: 200, nullable: true }) note: string | null;
  @CreateDateColumn({ name: 'created_at', precision: 3 }) createdAt: Date;
}
