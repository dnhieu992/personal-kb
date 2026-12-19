import type { DtOrderCloseReason, DtOrderStatus } from "@pkb/contracts";
import { Column, Entity, Index, PrimaryColumn } from "typeorm";
import { decimal } from "./decimal";

/**
 * A real exchange order placed from a signal (phase 3). Nothing writes here until exchange keys exist; the table and
 * its paged list come first so the page is ready. Listed newest first by id (UUID v7), filtered by status.
 */
@Entity("dt_order")
@Index("idx_dt_order_status", ["status", "id"])
@Index("idx_dt_order_plan", ["planId"])
export class DtOrderEntity {
  @PrimaryColumn({ type: "char", length: 36 }) id: string;
  @Column({ type: "char", length: 36, nullable: true }) planId: string | null;
  @Column({ type: "varchar", length: 20 }) symbol: string;
  @Column({ type: "varchar", length: 10 }) status: DtOrderStatus;
  @Column({ type: "decimal", precision: 30, scale: 12, transformer: decimal })
  price: number;
  @Column({ type: "decimal", precision: 30, scale: 12, transformer: decimal })
  qty: number;
  @Column({
    type: "decimal",
    precision: 30,
    scale: 12,
    nullable: true,
    transformer: decimal,
  })
  tp: number | null;
  @Column({
    type: "decimal",
    precision: 30,
    scale: 12,
    nullable: true,
    transformer: decimal,
  })
  sl: number | null;
  @Column({
    type: "decimal",
    precision: 30,
    scale: 12,
    nullable: true,
    transformer: decimal,
  })
  filledPrice: number | null;
  @Column({ type: "datetime", precision: 3, nullable: true })
  filledAt: Date | null;
  @Column({
    type: "decimal",
    precision: 30,
    scale: 12,
    nullable: true,
    transformer: decimal,
  })
  exitPrice: number | null;
  @Column({ type: "datetime", precision: 3, nullable: true })
  closedAt: Date | null;
  @Column({ type: "varchar", length: 10, nullable: true })
  closeReason: DtOrderCloseReason | null;
  @Column({
    type: "decimal",
    precision: 30,
    scale: 8,
    nullable: true,
    transformer: decimal,
  })
  pnlUsdt: number | null;
  @Column({ type: "varchar", length: 64, nullable: true }) exchangeOrderId:
    string | null;
  @Column({ type: "datetime", precision: 3 }) createdAt: Date;
}
