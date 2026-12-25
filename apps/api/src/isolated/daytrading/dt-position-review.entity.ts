import type { DtRating } from '@pkb/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Your judgement of a position, kept under its first buy's order id: positions are worked out from the orders each
 * time, so they have no id that lasts.
 */
@Entity('dt_position_review')
export class DtPositionReviewEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 }) buyId: string;
  @Column({ type: 'varchar', length: 10 }) rating: DtRating;
  @Column({ type: 'text' }) comment: string;
  /** buys in the position when it was rated: more now = worth another look */
  @Column({ type: 'int' }) buys: number;
  @Column({ type: 'datetime', precision: 3 }) createdAt: Date;
  @Column({ type: 'datetime', precision: 3 }) updatedAt: Date;
}
